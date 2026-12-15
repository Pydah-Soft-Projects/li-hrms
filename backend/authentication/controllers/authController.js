const User = require('../../users/model/User');
const Employee = require('../../employees/model/Employee');
const RoleAssignment = require('../../workspaces/model/RoleAssignment');
const Role = require('../../users/model/Role');
const Settings = require('../../settings/model/Settings');
const LoginAudit = require('../model/LoginAudit');
const passwordNotificationService = require('../../shared/services/passwordNotificationService');
const {
  issueAuthTokens,
  logLoginAttempt,
  bumpTokenVersionAndDestroySession,
} = require('../services/authSessionHelper');
const sessionService = require('../services/sessionService');
const tokenService = require('../services/tokenService');

function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function detectPlatform(req) {
  const platformHeader = req.headers['x-app-platform'] || '';
  const userAgent = req.headers['user-agent'] || '';
  if (platformHeader.toLowerCase() === 'mobile') return 'mobile';
  if (platformHeader.toLowerCase() === 'web') return 'web';
  if (/Expo|React-Native|okhttp|Dart/i.test(userAgent)) return 'mobile';
  if (userAgent && /Mozilla|Chrome|Safari|Firefox|Edge/i.test(userAgent)) return 'web';
  return 'unknown';
}

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
/** Resolve effective permissions from custom roles and user overrides */
const resolveFeatureControl = (user) => {
  if (!user) return [];
  let effectivePermissions = [...(user.featureControl || [])];

  if (user.customRoles && Array.isArray(user.customRoles)) {
    user.customRoles.forEach((role) => {
      if (role.isActive && Array.isArray(role.activeModules)) {
        effectivePermissions = [...new Set([...effectivePermissions, ...role.activeModules])];
      }
    });
  }

  return effectivePermissions;
};

/**
 * When a User record is deactivated, cross-check whether a linked Employee
 * record is still active so the person can still log in as an employee.
 */
async function findActiveLinkedEmployee(userDoc, includePassword = false) {
  if (!userDoc) return null;
  const orConditions = [];
  if (userDoc.employeeRef) orConditions.push({ _id: userDoc.employeeRef });
  if (userDoc.employeeId) orConditions.push({ emp_no: String(userDoc.employeeId).toUpperCase() });
  if (!orConditions.length) return null;

  let query = Employee.findOne({ $or: orConditions, is_active: { $ne: false } });
  if (includePassword) {
    query = query.select('+password');
  }
  const emp = await query;
  if (!emp) return null;

  if (emp.leftDate) {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    if (new Date(emp.leftDate) < startOfToday) {
      return null;
    }
  }
  return emp;
}

exports.login = async (req, res) => {
  try {
    const { identifier: bodyIdentifier, email, password } = req.body;
    const identifier = bodyIdentifier || email; // support both identifier and email keys

    console.log(`[AuthLogin] Attempting login for identifier: ${identifier}`);

    // Validate input
    if (!identifier || !password) {
      console.warn(`[AuthLogin] Missing identifier or password`);
      return res.status(400).json({
        success: false,
        message: 'Please provide email/username/emp_no and password',
      });
    }

    let user = null;
    let userType = null;

    // 1. CHECK USER COLLECTION FIRST (Requirement: Hierarchy check validation in users first)
    console.log(`[AuthLogin] Checking User collection for ${identifier}...`);
    // Search by email, name (username), or employeeId (emp_no)
    user = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { name: identifier },
        { employeeId: identifier.toUpperCase() }
      ],
    }).select('+password').populate('customRoles');

    if (user) {
      userType = 'user';
      console.log(`[AuthLogin] Found matched record in User collection.`);
    }

    // 2. CHECK EMPLOYEE COLLECTION AS FALLBACK
    if (!user) {
      console.log(`[AuthLogin] Checking Employee collection for ${identifier}...`);
      // Search by emp_no or email
      user = await Employee.findOne({
        $or: [
          { emp_no: identifier.toUpperCase() },
          { email: identifier.toLowerCase() }
        ],
      }).select('+password');

      if (user) {
        userType = 'employee';
        console.log(`[AuthLogin] Found matched record in Employee collection.`);
      }
    }

    if (!user) {
      console.warn(`[AuthLogin] Identifier ${identifier} not found in any collection`);
      await logLoginAttempt({
        identifier,
        success: false,
        reason: 'user_not_found',
        req,
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    console.log(`[AuthLogin] Found ${userType} for identifier ${identifier}: ID ${user._id}`);

    // If User account is deactivated, cross-check if linked Employee record is still active
    if (userType === 'user' && !user.isActive) {
      const activeEmployeeFallback = await findActiveLinkedEmployee(user, true);
      if (activeEmployeeFallback) {
        console.log(`[AuthLogin] User account is inactive; falling back to active Employee ${activeEmployeeFallback.emp_no}`);
        user = activeEmployeeFallback;
        userType = 'employee';
      }
    }

    // Check if user/employee is active
    const isActive = userType === 'user' ? user.isActive : user.is_active;
    if (!isActive) {
      console.warn(`[AuthLogin] Found ${userType} is inactive: ${identifier}`);
      await logLoginAttempt({
        identifier,
        userId: user._id,
        userType,
        success: false,
        reason: 'inactive',
        req,
      });
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated. Please contact administrator',
      });
    }

    // Employee: treat as deactivated after last working date (resignation date)
    if (userType === 'employee' && user.leftDate) {
      const startOfToday = new Date();
      startOfToday.setUTCHours(0, 0, 0, 0);
      if (new Date(user.leftDate) < startOfToday) {
        return res.status(401).json({
          success: false,
          message: 'Your last working date has passed. Account is deactivated.',
        });
      }
    }

    // Check password
    console.log(`[AuthLogin] Verifying password for ${userType} ${identifier}...`);
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      console.warn(`[AuthLogin] Password mismatch for ${userType} ${identifier}. Provided length: ${password?.length}, Stored hash present: ${!!user.password}`);
      await logLoginAttempt({
        identifier,
        userId: user._id,
        userType,
        success: false,
        reason: 'invalid_password',
        req,
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Geofence check for Mobile Login (Exempt Super Admin)
    const detectedPlatform = detectPlatform(req);
    const isSuperAdminRole = user.role === 'super_admin' || user.role === 'superadmin';
    if (detectedPlatform === 'mobile' && !isSuperAdminRole) {
      const geofenceDoc = await Settings.findOne({ key: 'mobile_login_geofence' }).lean();
      const geofence = geofenceDoc?.value || { enabled: false };
      if (geofence.enabled) {
        const lat = req.body?.latitude ?? req.headers['x-user-latitude'];
        const lng = req.body?.longitude ?? req.headers['x-user-longitude'];
        const parsedLat = Number(lat);
        const parsedLng = Number(lng);

        if (lat == null || lng == null || !Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
          await logLoginAttempt({
            identifier,
            userId: user._id,
            userType,
            success: false,
            reason: 'missing_geofence_coordinates',
            req,
          });
          return res.status(403).json({
            success: false,
            code: 'OUTSIDE_GEOFENCE',
            message: 'GPS location is required to sign in from the mobile app within company geofence.',
          });
        }

        const distance = haversineDistanceMeters(
          parsedLat,
          parsedLng,
          geofence.latitude,
          geofence.longitude
        );

        if (distance > geofence.radiusMeters) {
          await logLoginAttempt({
            identifier,
            userId: user._id,
            userType,
            success: false,
            reason: `outside_geofence_${Math.round(distance)}m`,
            req,
          });
          return res.status(403).json({
            success: false,
            code: 'OUTSIDE_GEOFENCE',
            message: `Login denied: You are ${Math.round(distance)} meters away from the allowed geofence area (${geofence.locationName || 'Company Area'}, radius: ${geofence.radiusMeters}m).`,
          });
        }
      }
    }

    console.log(`[AuthLogin] Login successful for ${userType} ${identifier}`);

    await logLoginAttempt({
      identifier,
      userId: user._id,
      userType,
      success: true,
      req,
    });

    // Update last login on the correct record: if user is upgraded from employee, update Employee only; else update the logged-in entity
    const now = new Date();
    if (userType === 'user') {
      if (user.employeeRef) {
        await Employee.findByIdAndUpdate(user.employeeRef, { lastLogin: now });
      } else {
        await User.updateOne({ _id: user._id }, { $set: { lastLogin: now } });
      }
    } else {
      await Employee.updateOne({ _id: user._id }, { $set: { lastLogin: now } });
    }

    // Issue session-backed tokens (single active device)
    const tokens = await issueAuthTokens(user, userType, req);

    let resolvedEmpNo = userType === 'employee' ? user.emp_no : user.employeeId;
    if (userType === 'user' && !resolvedEmpNo && user.employeeRef) {
      const emp = await Employee.findById(user.employeeRef).select('emp_no').lean();
      if (emp) {
        resolvedEmpNo = emp.emp_no;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        token: tokens.accessToken,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        user: {
          id: user._id,
          email: user.email,
          name: userType === 'user' ? user.name : user.employee_name,
          role: userType === 'user' ? user.role : 'employee',
          roles: userType === 'user' ? user.roles : ['employee'],
          department: userType === 'employee' ? user.department_id : undefined,
          emp_no: resolvedEmpNo,
          employeeRef: userType === 'user' ? user.employeeRef : undefined,
          type: userType,
          featureControl: userType === 'user' ? resolveFeatureControl(user) : undefined,
          dataScope: userType === 'user' ? user.dataScope : 'own',
          divisionMapping: userType === 'user' ? user.divisionMapping : undefined,
          managedHolidayGroupIds: userType === 'user'
            ? (user.managedHolidayGroupIds || []).map((id) => id.toString())
            : undefined,
          holidayDivisionMapping: userType === 'user' ? (user.holidayDivisionMapping || []) : undefined,
          profileApprovalConfig: userType === 'user' ? (user.profileApprovalConfig || { allFields: true, allowedFields: [] }) : undefined,
          phone_number: userType === 'employee' ? user.phone_number : (user.employeeRef ? (await Employee.findById(user.employeeRef))?.phone_number || null : null),
        },
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error during login',
      error: error.message,
    });
  }
};

// @desc    Get current user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    let user = await User.findById(req.user.userId)
      .select('-password')
      .populate('customRoles');

    let userType = 'user';

    if (!user) {
      user = await Employee.findById(req.user.userId)
        .populate('department_id', 'name code')
        .populate('designation_id', 'name code');
      userType = 'employee';
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Account not found',
      });
    }

    let profilePhoto = user.profilePhoto || null;
    let joined = user.createdAt || null;
    let lastLogin = user.lastLogin || null;

    if (userType === 'user' && user.employeeRef) {
      const emp = await Employee.findById(user.employeeRef).select('profilePhoto doj createdAt lastLogin').lean();
      if (emp) {
        if (emp.profilePhoto) profilePhoto = emp.profilePhoto;
        joined = emp.doj || emp.createdAt || null;
        lastLogin = emp.lastLogin || null;
      }
    } else if (userType === 'employee') {
      joined = user.doj || user.createdAt || null;
      lastLogin = user.lastLogin || null;
    }

    let resolvedEmpNo = userType === 'employee' ? user.emp_no : user.employeeId;
    if (userType === 'user' && !resolvedEmpNo && user.employeeRef) {
      const emp = await Employee.findById(user.employeeRef).select('emp_no').lean();
      if (emp) {
        resolvedEmpNo = emp.emp_no;
      }
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: user._id,
          email: user.email,
          name: userType === 'user' ? user.name : user.employee_name,
          role: userType === 'user' ? user.role : 'employee',
          roles: userType === 'user' ? user.roles : ['employee'],
          department: userType === 'employee' ? user.department_id : undefined,
          emp_no: resolvedEmpNo,
          employeeRef: userType === 'user' ? user.employeeRef : undefined,
          type: userType,
          featureControl: userType === 'user' ? resolveFeatureControl(user) : undefined,
          isActive: user.isActive,
          dataScope: userType === 'user' ? user.dataScope : 'own',
          divisionMapping: userType === 'user' ? user.divisionMapping : undefined,
          managedHolidayGroupIds: userType === 'user'
            ? (user.managedHolidayGroupIds || []).map((id) => id.toString())
            : undefined,
          holidayDivisionMapping: userType === 'user' ? (user.holidayDivisionMapping || []) : undefined,
          profileApprovalConfig: userType === 'user' ? (user.profileApprovalConfig || { allFields: true, allowedFields: [] }) : undefined,
          profilePhoto,
          createdAt: joined,
          lastLogin,
          phone_number: userType === 'employee' ? user.phone_number : (user.employeeRef ? (await Employee.findById(user.employeeRef).select('phone_number'))?.phone_number || null : null),
        },
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching user data',
      error: error.message,
    });
  }
};

// @desc    SSO login: verify external token and create local session
// @route   POST /api/auth/sso-login
// @access  Public
exports.ssoLogin = async (req, res) => {
  try {
    const { encryptedToken } = req.body;

    if (!encryptedToken) {
      return res.status(400).json({
        success: false,
        message: 'SSO token is required',
      });
    }

    let verifyUrl = process.env.SSO_VERIFY_URL || process.env.CRM_SSO_VERIFY_URL;
    if (!verifyUrl) {
      console.warn('[SSOLogin] SSO_VERIFY_URL (or CRM_SSO_VERIFY_URL) is not configured');
      return res.status(503).json({
        success: false,
        message: 'SSO is not configured. Please set SSO_VERIFY_URL.',
      });
    }

    // Ensure path is correctly appended if missing
    if (!verifyUrl.endsWith('/auth/verify-token')) {
      verifyUrl = verifyUrl.replace(/\/$/, '') + '/auth/verify-token';
    }

    // Verify token with external CRM/auth gateway
    console.log(`[SSOLogin] Calling SSO verify URL: ${verifyUrl}`);
    let verifyResponse;
    try {
      verifyResponse = await fetch(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ encryptedToken }),
      });
    } catch (fetchError) {
      console.error('[SSOLogin] Failed to reach SSO verify endpoint:', fetchError.message);
      return res.status(502).json({
        success: false,
        message: 'Could not verify SSO token. Please try again.',
      });
    }

    if (!verifyResponse.ok) {
      console.error(`[SSOLogin] SSO verify endpoint returned status ${verifyResponse.status}`);
      const errorText = await verifyResponse.text();
      console.error(`[SSOLogin] Error response: ${errorText}`);
      return res.status(401).json({
        success: false,
        message: `SSO verification failed (Status: ${verifyResponse.status}). Please check your configuration.`,
      });
    }

    const verifyResult = await verifyResponse.json();

    if (!verifyResult.success || !verifyResult.valid) {
      console.warn(`[SSOLogin] SSO verification failed: ${verifyResult.message || 'Invalid or expired token'}`);
      return res.status(401).json({
        success: false,
        message: verifyResult.message || 'Invalid or expired SSO token',
      });
    }

    const { userId, role: externalRole, expiresAt, email: externalEmail } = verifyResult.data || {};

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Invalid SSO token payload',
      });
    }

    // Optional: reject if token already expired
    if (expiresAt) {
      const expiryTime = new Date(expiresAt).getTime();
      if (Date.now() >= expiryTime) {
        return res.status(401).json({
          success: false,
          message: 'SSO token has expired',
        });
      }
    }

    const mongoose = require('mongoose');
    let user = null;
    let userType = null;

    // Resolve to our User or Employee: try by _id, then email, then employeeId/emp_no
    if (mongoose.Types.ObjectId.isValid(userId) && String(new mongoose.Types.ObjectId(userId)) === String(userId)) {
      user = await User.findById(userId).select('+password').populate('customRoles');
      if (user) userType = 'user';
      if (!user) {
        user = await Employee.findById(userId).select('+password');
        if (user) userType = 'employee';
      }
    }

    if (!user && (externalEmail || userId.includes('@'))) {
      const email = (externalEmail || userId).toLowerCase();
      user = await User.findOne({ email }).select('+password').populate('customRoles');
      if (user) userType = 'user';
      if (!user) {
        user = await Employee.findOne({ email }).select('+password');
        if (user) userType = 'employee';
      }
    }

    if (!user) {
      user = await User.findOne({
        $or: [
          { employeeId: userId.toUpperCase() },
          { name: userId },
        ],
      }).select('+password').populate('customRoles');
      if (user) userType = 'user';
    }

    if (!user) {
      user = await Employee.findOne({
        $or: [
          { emp_no: userId.toUpperCase() },
          { employee_name: userId },
        ],
      }).select('+password');
      if (user) userType = 'employee';
    }

    if (!user) {
      console.warn('[SSOLogin] No local user found for SSO userId:', userId);
      return res.status(401).json({
        success: false,
        message: 'User not found in HRMS. Please contact administrator.',
      });
    }

    if (userType === 'user' && !user.isActive) {
      const activeEmployeeFallback = await findActiveLinkedEmployee(user, true);
      if (activeEmployeeFallback) {
        user = activeEmployeeFallback;
        userType = 'employee';
      }
    }

    const isActive = userType === 'user' ? user.isActive : user.is_active;
    if (!isActive) {
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated. Please contact administrator',
      });
    }

    const now = new Date();
    if (userType === 'user') {
      if (user.employeeRef) {
        await Employee.findByIdAndUpdate(user.employeeRef, { lastLogin: now });
      } else {
        await User.updateOne({ _id: user._id }, { $set: { lastLogin: now } });
      }
    } else {
      await Employee.updateOne({ _id: user._id }, { $set: { lastLogin: now } });
    }

    const tokens = await issueAuthTokens(user, userType, req);

    let workspaces = [];
    let activeWorkspace = null;

    if (userType === 'user') {
      try {
        const assignments = await RoleAssignment.getUserWorkspaces(user._id);
        workspaces = assignments.map((assignment) => ({
          _id: assignment.workspaceId._id,
          name: assignment.workspaceId.name,
          code: assignment.workspaceId.code,
          type: assignment.workspaceId.type,
          description: assignment.workspaceId.description,
          theme: assignment.workspaceId.theme,
          modules: assignment.workspaceId.modules?.filter((m) => m.isEnabled) || [],
          defaultModuleCode: assignment.workspaceId.defaultModuleCode,
          role: assignment.role,
          isPrimary: assignment.isPrimary,
        }));
        activeWorkspace = user.activeWorkspaceId
          ? workspaces.find((w) => w._id.toString() === user.activeWorkspaceId.toString())
          : workspaces.find((w) => w.isPrimary) || workspaces[0];
      } catch (wsError) {
        console.log('Workspaces not configured yet:', wsError.message);
      }
    } else {
      try {
        const Workspace = require('../../workspaces/model/Workspace');
        const empWorkspace = await Workspace.findOne({ code: 'EMP' });
        if (empWorkspace) {
          activeWorkspace = {
            _id: empWorkspace._id,
            name: empWorkspace.name,
            code: empWorkspace.code,
            type: empWorkspace.type,
            role: 'employee',
          };
          workspaces = [activeWorkspace];
        }
      } catch (wsError) {
        console.log('Error fetching employee workspace:', wsError.message);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        token: tokens.accessToken,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        user: {
          id: user._id,
          email: user.email,
          name: userType === 'user' ? user.name : user.employee_name,
          role: userType === 'user' ? user.role : 'employee',
          roles: userType === 'user' ? user.roles : ['employee'],
          department: userType === 'employee' ? user.department_id : undefined,
          emp_no: userType === 'employee' ? user.emp_no : user.employeeId,
          type: userType,
          featureControl: userType === 'user' ? resolveFeatureControl(user) : undefined,
          dataScope: userType === 'user' ? user.dataScope : 'own',
          divisionMapping: userType === 'user' ? user.divisionMapping : undefined,
          managedHolidayGroupIds: userType === 'user'
            ? (user.managedHolidayGroupIds || []).map((id) => id.toString())
            : undefined,
          holidayDivisionMapping: userType === 'user' ? (user.holidayDivisionMapping || []) : undefined,
          profileApprovalConfig: userType === 'user' ? (user.profileApprovalConfig || { allFields: true, allowedFields: [] }) : undefined,
          loginMethod: 'sso',
        },
        workspaces,
        activeWorkspace,
      },
    });
  } catch (error) {
    console.error('[SSOLogin] Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error during SSO login',
      error: error.message,
    });
  }
};

// @desc    Change password
// @route   PUT /api/auth/change-password
// @access  Private
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide current and new password',
      });
    }

    if (String(newPassword).length < 4) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 4 characters',
      });
    }

    let user = await User.findById(req.user.userId).select('+password');
    let userType = 'user';

    if (!user) {
      user = await Employee.findById(req.user.userId).select('+password');
      userType = 'employee';
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Account not found',
      });
    }

    // Verify current password
    const isPasswordValid = await user.comparePassword(currentPassword);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect',
      });
    }

    // Update password and invalidate all sessions
    user.password = newPassword;
    await bumpTokenVersionAndDestroySession(user, userType);

    // Sync to employee record if logged in as user and has a linked employee
    if (userType === 'user' && (user.employeeRef || user.employeeId)) {
      try {
        const Employee = require('../../employees/model/Employee');
        const employee = await Employee.findOne({
          $or: [
            ...(user.employeeRef ? [{ _id: user.employeeRef }] : []),
            ...(user.employeeId ? [{ emp_no: user.employeeId }] : [])
          ]
        });
        if (employee) {
          employee.password = newPassword;
          employee.plain_password = newPassword;
          await employee.save();
          console.log(`[AuthController] Syncing changed password to employee ${employee.emp_no}`);
        }
      } catch (empUpdateErr) {
        console.error('[AuthController] Failed to update password in Employee collection:', empUpdateErr.message);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Password changed successfully. Please login again on all devices.',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error changing password',
      error: error.message,
    });
  }
};

// @desc    Verify identifier - returns non-sensitive info for confirmation
// @route   POST /api/auth/verify-identifier
// @access  Public
exports.verifyIdentifier = async (req, res) => {
  try {
    const { identifier } = req.body;
    if (!identifier) {
      return res.status(400).json({ success: false, message: 'Identifier is required' });
    }

    const User = require('../../users/model/User');
    const Employee = require('../../employees/model/Employee');
    const Department = require('../../departments/model/Department');

    let record = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { name: identifier },
        { employeeId: identifier.toUpperCase() }
      ]
    }).populate('employeeRef');

    let type = 'user';
    if (!record) {
      record = await Employee.findOne({
        $or: [
          { emp_no: identifier.toUpperCase() },
          { email: identifier.toLowerCase() },
          { phone_number: identifier }
        ]
      }).populate('department_id');
      type = 'employee';
    }

    if (!record) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }

    // Masking helpers
    const maskEmail = (email) => {
      if (!email) return null;
      const parts = email.split('@');
      if (parts.length !== 2) return email;
      const [name, domain] = parts;
      return `${name.substring(0, 2)}****@${domain}`;
    };
    const maskPhone = (phone) => {
      if (!phone) return null;
      const p = String(phone);
      return `${p.substring(0, 2)}******${p.slice(-2)}`;
    };

    let name, departmentName, email, phone;
    if (type === 'user') {
      name = record.name;
      if (record.employeeRef) {
        const emp = record.employeeRef;
        const dept = await Department.findById(emp.department_id);
        departmentName = dept ? dept.name : 'User';
        email = emp.email || record.email;
        phone = emp.phone_number;
      } else {
        departmentName = 'System User';
        email = record.email;
        phone = record.phone_number;
      }
    } else {
      name = record.employee_name;
      departmentName = record.department_id ? record.department_id.name : 'N/A';
      email = record.email;
      phone = record.phone_number;
    }

    res.status(200).json({
      success: true,
      data: {
        name,
        department: departmentName,
        email: maskEmail(email),
        phone: maskPhone(phone),
        hasEmail: !!email,
        hasPhone: !!phone
      }
    });
  } catch (error) {
    console.error('[VerifyIdentifier] Error:', error);
    res.status(500).json({ success: false, message: 'Error verifying account' });
  }
};

// @desc    Forgot password - reset and notify via Email and SMS
// @route   POST /api/auth/forgot-password
// @access  Public
exports.forgotPassword = async (req, res) => {
  try {
    const { identifier } = req.body;

    if (!identifier) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email, username, emp_no, or phone number',
      });
    }

    const User = require('../../users/model/User');
    const Employee = require('../../employees/model/Employee');
    const passwordNotificationService = require('../../shared/services/passwordNotificationService');

    let userBase = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { name: identifier },
        { employeeId: identifier.toUpperCase() }
      ],
    });

    let userType = 'user';
    if (!userBase) {
      userBase = await Employee.findOne({
        $or: [
          { emp_no: identifier.toUpperCase() },
          { email: identifier.toLowerCase() },
          { phone_number: identifier }
        ],
      });
      if (userBase) userType = 'employee';
    }

    if (!userBase) {
      return res.status(404).json({ success: false, message: 'No account found' });
    }

    if (userType === 'user' && !userBase.isActive) {
      const activeEmployeeFallback = await findActiveLinkedEmployee(userBase, false);
      if (activeEmployeeFallback) {
        userBase = activeEmployeeFallback;
        userType = 'employee';
      }
    }

    if (userType === 'user' ? !userBase.isActive : !userBase.is_active) {
      return res.status(401).json({ success: false, message: 'Account is deactivated' });
    }

    // Generate new password
    const newPassword = await passwordNotificationService.generatePassword(
      userType === 'employee' ? userBase : (userBase.employeeRef ? await Employee.findById(userBase.employeeRef) : null)
    );

    // Update password and invalidate existing sessions
    userBase.password = newPassword;
    await bumpTokenVersionAndDestroySession(userBase, userType);

    // Sync to employee record if logged in as user and has a linked employee
    if (userType === 'user' && (userBase.employeeRef || userBase.employeeId)) {
      try {
        const employee = await Employee.findOne({
          $or: [
            ...(userBase.employeeRef ? [{ _id: userBase.employeeRef }] : []),
            ...(userBase.employeeId ? [{ emp_no: userBase.employeeId }] : [])
          ]
        });
        if (employee) {
          employee.password = newPassword;
          employee.plain_password = newPassword;
          await employee.save();
          console.log(`[AuthController] Syncing forgot password to employee ${employee.emp_no}`);
        }
      } catch (empUpdateErr) {
        console.error('[AuthController] Failed to update password in Employee collection:', empUpdateErr.message);
      }
    }

    // Prepare notification data
    let notificationEmployee = null;
    if (userType === 'employee') {
      notificationEmployee = userBase;
    } else if (userBase.employeeRef) {
      notificationEmployee = await Employee.findById(userBase.employeeRef);
    } else {
      notificationEmployee = {
        employee_name: userBase.name,
        email: userBase.email,
        phone_number: userBase.phone_number,
        emp_no: userBase.employeeId || userBase.name || 'User',
      };
    }

    if (!notificationEmployee || (!notificationEmployee.email && !notificationEmployee.phone_number)) {
       return res.status(400).json({
         success: false,
         message: 'No contact information (email or phone) associated with this account.',
       });
    }

    // Try both Email and SMS
    const deliveryResult = await passwordNotificationService.sendCredentials(
      notificationEmployee,
      newPassword,
      { email: !!notificationEmployee.email, sms: !!notificationEmployee.phone_number },
      true // isReset = true
    );

    const successfulChannels = [];
    if (deliveryResult.email) successfulChannels.push('Email');
    if (deliveryResult.sms) successfulChannels.push('SMS');

    if (successfulChannels.length === 0) {
      return res.status(500).json({
        success: false,
        message: 'Failed to send notifications. Please contact support.',
        error: deliveryResult.error
      });
    }

    res.status(200).json({
      success: true,
      message: `Password reset successful. Check your ${successfulChannels.join(' and ')} for new credentials.`,
    });

  } catch (error) {
    console.error('[ForgotPassword] Error:', error);
    res.status(500).json({ success: false, message: 'Error during password reset' });
  }
};

// @desc    Refresh access token using refresh token
// @route   POST /api/auth/refresh
// @access  Public
exports.refresh = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token is required',
      });
    }

    const parsed = sessionService.parseRefreshToken(refreshToken);
    if (!parsed) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid refresh token',
      });
    }

    const refreshResult = await sessionService.refreshSession(parsed.userId, refreshToken);
    if (!refreshResult.ok) {
      return res.status(401).json({
        success: false,
        code: refreshResult.code,
        message: refreshResult.message,
      });
    }

    const accessToken = tokenService.generateAccessToken({
      userId: parsed.userId,
      sessionId: refreshResult.sessionId,
      tokenVersion: refreshResult.tokenVersion,
    });

    res.status(200).json({
      success: true,
      data: {
        token: accessToken,
        accessToken,
        refreshToken: refreshResult.newRefreshToken,
        expiresIn: tokenService.getAccessExpireSeconds(),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error refreshing token',
      error: error.message,
    });
  }
};

// @desc    Logout current session
// @route   POST /api/auth/logout
// @access  Private
exports.logout = async (req, res) => {
  try {
    if (req.user?.userId) {
      await sessionService.destroySession(req.user.userId.toString());
    }
    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error during logout',
      error: error.message,
    });
  }
};

// @desc    Get current session/device info
// @route   GET /api/auth/session
// @access  Private
exports.getSession = async (req, res) => {
  try {
    const sessionInfo = await sessionService.getSessionInfo(req.user.userId.toString());
    res.status(200).json({
      success: true,
      data: sessionInfo,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching session info',
      error: error.message,
    });
  }
};

// @desc    Get mobile login geofence config
// @route   GET /api/auth/geofence-config
// @access  Public
exports.getGeofenceConfig = async (req, res) => {
  try {
    const doc = await Settings.findOne({ key: 'mobile_login_geofence' }).lean();
    const defaults = {
      enabled: false,
      latitude: 16.9048,
      longitude: 82.2369,
      radiusMeters: 500,
      locationName: 'Head Office',
    };
    return res.status(200).json({
      success: true,
      data: doc?.value || defaults,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch geofence config',
      error: error.message,
    });
  }
};

// @desc    Get Web vs Mobile login metrics breakdown
// @route   GET /api/auth/login-metrics
// @access  Private (Admin/Superadmin)
exports.getLoginMetrics = async (req, res) => {
  try {
    const totalLogins = await LoginAudit.countDocuments();
    const webLogins = await LoginAudit.countDocuments({ platform: 'web', success: true });
    const mobileLogins = await LoginAudit.countDocuments({ platform: 'mobile', success: true });
    const failedLogins = await LoginAudit.countDocuments({ success: false });

    // Daily trend for last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const dailyAgg = await LoginAudit.aggregate([
      { $match: { createdAt: { $gte: thirtyDaysAgo } } },
      {
        $addFields: {
          dateStr: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' },
          },
        },
      },
      {
        $group: {
          _id: { date: '$dateStr', platform: '$platform', success: '$success' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.date': 1 } },
    ]);

    const dailyMap = {};
    dailyAgg.forEach((item) => {
      const d = item._id.date;
      if (!dailyMap[d]) {
        dailyMap[d] = { date: d, webSuccess: 0, mobileSuccess: 0, failed: 0 };
      }
      if (item._id.success) {
        if (item._id.platform === 'web') dailyMap[d].webSuccess += item.count;
        else if (item._id.platform === 'mobile') dailyMap[d].mobileSuccess += item.count;
      } else {
        dailyMap[d].failed += item.count;
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          totalLogins,
          webLogins,
          mobileLogins,
          failedLogins,
        },
        dailyTrend: Object.values(dailyMap),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch login metrics',
      error: error.message,
    });
  }
};


