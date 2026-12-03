const mongoose = require('mongoose');
const OD = require('../model/OD');
const LeaveSettings = require('../model/LeaveSettings');
const Employee = require('../../employees/model/Employee');
const User = require('../../users/model/User');
const {
  getEmployeeIdsInScope,
  checkJurisdiction,
  buildLeaveOdListScopeFilters,
  buildLeaveOdPendingOrgFilter,
} = require('../../shared/middleware/dataScopeMiddleware');
const Department = require('../../departments/model/Department');
const EmployeeHistory = require('../../employees/model/EmployeeHistory');
const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
const leaveRegisterService = require('../services/leaveRegisterService');
const { notifyWorkflowEvent } = require('../../notifications/services/notificationService');
const { assertEmployeeRangeRequestsEditable } = require('../../shared/services/payrollRequestLockService');
const { resolveLeaveTypeWorkflowSettings } = require('../../departments/services/divisionWorkflowResolver');
const { appendOdTrailPoints } = require('../services/odTrailService');
const { emitOdTrailUpdate } = require('../../shared/services/socketService');
const { isHolidayOrWeekOff, getHolidayWeekOffOdApplyContext, enrichCoOdWithAttendancePunchTimings } = require('../services/odHolidayApplyContextService');
const {
  classifyRegularOdFromEvidence,
  applyClassificationToOd,
  resolveAuthorityOdDecision,
  parseEvidenceInstant,
} = require('../services/odDurationClassificationService');
const { extractISTComponents, getAllDatesInRange, createISTDate, applyLeaveOdDateRangeOverlap, parseCalendarDateAsIST } = require('../../shared/utils/dateUtils');

function normalizeEvidencePayload(incoming) {
  if (!incoming || typeof incoming !== 'object') return null;
  const exifParsed = parseEvidenceInstant(incoming.exifDateTime);
  return {
    photoEvidence: incoming.photoEvidence || null,
    geoLocation: incoming.geoLocation || null,
    submittedAt: incoming.submittedAt ? new Date(incoming.submittedAt) : new Date(),
    exifDateTime: exifParsed,
  };
}

/** Regular (non-hours, non-CO-hours) OD gets duration classification at OUT. */
function isDurationClassifiableOd(od) {
  if (!od) return false;
  if (String(od.odType_extended || '') === 'hours') return false;
  return true;
}

/** Holiday / week-off for CO: roster row, half roster HOL, attendance status, or OD flagged CO-eligible on that calendar day (apply-time). */
async function dayQualifiesForHolidayWeekOffCo(od, attendanceDateYmd) {
  if (await isHolidayOrWeekOff(od.emp_no, attendanceDateYmd)) return true;
  const { getRosterHalfHolidayForEmployeeDate } = require('../services/odHalfHolidayRosterService');
  const halfCtx = await getRosterHalfHolidayForEmployeeDate(od.emp_no, attendanceDateYmd);
  if (halfCtx.hasHalfHoliday) return true;
  const raw = String(od.emp_no || '').trim();
  const variants = [...new Set([raw.toUpperCase(), raw].filter(Boolean))];
  const att = await AttendanceDaily.findOne({
    date: attendanceDateYmd,
    employeeNumber: variants.length ? { $in: variants } : raw.toUpperCase(),
  })
    .select('status')
    .lean();
  const st = String(att?.status || '').toUpperCase();
  if (st === 'HOLIDAY' || st === 'WEEK_OFF') return true;
  const fromStr = extractISTComponents(od.fromDate).dateStr;
  if (od.isCOEligible === true && attendanceDateYmd === fromStr) return true;
  return false;
}

const formatODDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
};

const buildODDateRangeText = (od) => {
  const from = formatODDate(od?.fromDate);
  const to = formatODDate(od?.toDate);
  if (!from && !to) return 'date not specified';
  if (from && to && from === to) return from;
  return `${from || '-'} to ${to || '-'}`;
};

const buildODDurationText = (od) => {
  if (!od) return '';
  if (od.odType_extended === 'hours' && od.durationHours != null) {
    const start = od.odStartTime ? ` (${od.odStartTime}` : '';
    const end = od.odEndTime ? `${start ? '-' : '('}${od.odEndTime}` : '';
    const timeRange = start || end ? `${start}${end})` : '';
    return `${Number(od.durationHours).toFixed(2)} hour(s)${timeRange}`;
  }
  if (od.isHalfDay) {
    const half = od.halfDayType === 'first_half' ? 'First Half' : od.halfDayType === 'second_half' ? 'Second Half' : 'Half Day';
    return `${Number(od.numberOfDays || 0.5)} day(s) (${half})`;
  }
  return `${Number(od.numberOfDays || 0)} day(s)`;
};

const buildODLocationText = (od) => {
  const locationParts = [];
  if (od?.placeVisited) locationParts.push(String(od.placeVisited).trim());
  if (Array.isArray(od?.placesVisited) && od.placesVisited.length > 0) {
    const names = od.placesVisited.map((p) => p?.name).filter(Boolean).join(', ');
    if (names) locationParts.push(names);
  }
  const effectiveGeo =
    od?.endEvidence?.geoLocation ||
    od?.startEvidence?.geoLocation ||
    od?.geoLocation;

  if (effectiveGeo?.address) {
    locationParts.push(String(effectiveGeo.address).trim());
  }
  if (effectiveGeo?.latitude != null && effectiveGeo?.longitude != null) {
    locationParts.push(`Lat ${effectiveGeo.latitude}, Lng ${effectiveGeo.longitude}`);
  }
  return locationParts.length ? locationParts.join(' | ') : 'Location not specified';
};

/** Portal user submitted the OD, or system OD (null appliedBy) for this employee. */
function isOdApplicantOwner(od, user) {
  if (!od || !user) return false;
  // If request was applied by hierarchy (manager/HOD/HR/admin), still allow
  // the employee owner to manage their own OD evidence updates.
  if (od.appliedBy && user._id && od.appliedBy.toString() === user._id.toString()) {
    return true;
  }
  const empId = od.employeeId?._id || od.employeeId;
  if (user.employeeRef && empId && empId.toString() === user.employeeRef.toString()) return true;
  if (empId && user._id && empId.toString() === user._id.toString()) return true;
  if (empId && user.userId && empId.toString() === user.userId.toString()) return true;
  if (user.employeeId && od.emp_no) {
    const a = String(user.employeeId).trim().toLowerCase();
    const b = String(od.emp_no).trim().toLowerCase();
    if (a && b && a === b) return true;
  }
  // Additional fallbacks for deployments that store employee number under different keys
  const userEmpNoCandidates = [
    user.emp_no,
    user.empNo,
    user.employeeNumber,
    user.employee_no,
    user.username,
    user.email,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  const odEmpNoCandidates = [
    od.emp_no,
    od.employeeId?.emp_no,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  if (userEmpNoCandidates.some((val) => odEmpNoCandidates.includes(val))) {
    return true;
  }
  return false;
}

/**
 * Find employee by emp_no (MongoDB only)
 */
const findEmployeeByEmpNo = async (empNo) => {
  if (!empNo) return null;
  return Employee.findOne({ emp_no: empNo });
};

// Helper to find employee by ID or emp_no (legacy support)
const findEmployeeByIdOrEmpNo = async (identifier) => {
  if (!identifier) return null;

  // Check if it's a valid MongoDB ObjectId
  if (mongoose.Types.ObjectId.isValid(identifier)) {
    const employee = await Employee.findById(identifier);
    if (employee) return employee;
  }

  // Try to find by emp_no as fallback
  return await findEmployeeByEmpNo(identifier);
};

// @desc    Validate if date is holiday/week-off for an employee; optional punch-based half/full for apply UI
// @route   GET /api/leaves/od/check-holiday
// @access  Private
exports.checkHoliday = async (req, res) => {
  try {
    const { date, employeeId, empNo } = req.query;

    if (!date) {
      return res.status(400).json({ success: false, error: 'Date is required' });
    }

    const s = String(date).trim();
    const dateStr = /^\d{4}-\d{2}-\d{2}/.test(s)
      ? s.substring(0, 10)
      : extractISTComponents(new Date(date)).dateStr;

    let employee = null;
    if (employeeId) {
      employee = await Employee.findById(employeeId);
    } else if (empNo) {
      employee = await findEmployeeByEmpNo(empNo);
    } else {
      // Fallback: self
      const identifier = req.user.employeeRef || req.user.employeeId;
      if (identifier) {
        employee = await findEmployeeByIdOrEmpNo(identifier);
      }
    }

    if (!employee) {
      return res.status(400).json({ success: false, error: 'Employee not found' });
    }

    const ctx = await getHolidayWeekOffOdApplyContext(employee.emp_no, dateStr);
    const isHolWo = ctx.isHolidayOrWeekOff;

    res.status(200).json({
      success: true,
      isHolidayOrWeekOff: isHolWo,
      message: isHolWo
        ? 'Selected day is holiday so this OD contributes to your compensatory off not on the working day.'
        : 'Regular working day',
      date: dateStr,
      hasPunches: ctx.hasPunches,
      suggestedOdTypeExtended: ctx.suggestedOdTypeExtended,
      totalWorkingHours: ctx.totalWorkingHours,
      punchContextDetail: ctx.punchContextDetail,
    });
  } catch (error) {
    console.error('Error in checkHoliday:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
};

/**
 * OD (On Duty) Controller
 * Handles CRUD operations and approval workflow
 */

const hasValidPhotoEvidence = (photoEvidence) => !!(photoEvidence && photoEvidence.url);
const hasValidGeoLocation = (geoLocation) =>
  !!(geoLocation && geoLocation.latitude != null && geoLocation.longitude != null);

// @desc    Get all ODs (with filters)
// @route   GET /api/od
// @access  Private
exports.getODs = async (req, res) => {
  try {
    const { status, employeeId, department, division, designation, placeVisited, fromDate, toDate, search, page = 1, limit = 20, odType, segment } = req.query;

    // Jurisdiction (stamped org OR current employee scope) + visibility (workflow OR same).
    // Stamped-org visibility keeps previous-org open ODs listable after transfer.
    const scopeFilter = req.scopeFilter || { isActive: true };
    const { jurisdictionFilter, visibilityFilter } = await buildLeaveOdListScopeFilters(
      req.user,
      scopeFilter
    );

    const filter = {
      $and: [
        jurisdictionFilter,
        visibilityFilter,
        { isActive: true }
      ]
    };

    if (status) filter.status = status;
    if (odType) filter.odType = odType;

    // Segment filter
    if (segment === 'co') {
      filter.isCOEligible = true;
    } else if (segment === 'hours') {
      filter.isCOEligible = { $ne: true };
      filter.odType_extended = 'hours';
    } else if (segment === 'regular') {
      filter.isCOEligible = { $ne: true };
      filter.odType_extended = { $ne: 'hours' };
    } else if (segment === 'shortfall') {
      // Duration shortfall / authority-consented day ODs (audit spotlight section)
      filter.odType_extended = { $ne: 'hours' };
      filter.$and = [
        ...(Array.isArray(filter.$and) ? filter.$and : []),
        {
          $or: [
            { 'durationClassification.requiresAuthorityDecision': true },
            { 'durationClassification.status': { $in: ['shortfall', 'authority_required'] } },
            { 'authorityConsent.0': { $exists: true } },
          ],
        },
      ];
    }
    if (employeeId && employeeId !== 'all') {
      const ids = String(employeeId).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.employeeId = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (department && department !== 'all') {
      const ids = String(department).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.department = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (division && division !== 'all') {
      const ids = String(division).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.division_id = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (designation && designation !== 'all') {
      const ids = String(designation).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.designation = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (placeVisited && String(placeVisited).trim()) {
      const placeRegex = new RegExp(`^${String(placeVisited).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      filter.placeVisited = placeRegex;
    }
    applyLeaveOdDateRangeOverlap(filter, fromDate, toDate);

    // Search: by emp_no or employee name (resolve employee ids)
    if (search && String(search).trim()) {
      const searchStr = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(searchStr, 'i');
      const matchedEmployees = await Employee.find({
        $or: [
          { emp_no: regex },
          { employee_name: regex },
          { first_name: regex },
          { last_name: regex }
        ]
      }).select('_id').lean();
      const ids = matchedEmployees.map(e => e._id);
      if (ids.length > 0) {
        filter.employeeId = { $in: ids };
      } else {
        filter.employeeId = { $in: [] };
      }
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [ods, total] = await Promise.all([
      OD.find(filter)
        .populate({
          path: 'employeeId',
          select: 'employee_name emp_no first_name last_name department_id division_id designation_id department',
          populate: [
            { path: 'department', select: 'name code' },
            { path: 'division', select: 'name code' },
            { path: 'designation', select: 'name code' },
          ]
        })
        .populate('department', 'name')
        .populate('designation', 'name')
        .populate('appliedBy', 'name email')
        .populate('assignedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      OD.countDocuments(filter),
    ]);

    const enrichedOds = await Promise.all(
      ods.map(async (od) => {
        const plain = od.toObject ? od.toObject() : od;
        return enrichCoOdWithAttendancePunchTimings(plain);
      })
    );

    res.status(200).json({
      success: true,
      count: enrichedOds.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      data: enrichedOds,
    });
  } catch (error) {
    console.error('Error fetching ODs:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch ODs',
    });
  }
};

// @desc    Get my ODs (for logged-in employee)
// @route   GET /api/od/my
// @access  Private
// Returns ODs applied BY me OR applied FOR me (by HOD/Manager/HR on my behalf)
exports.getMyODs = async (req, res) => {
  try {
    const { status, fromDate, toDate } = req.query;
    const orConditions = [{ appliedBy: req.user._id }];

    if (req.user.employeeRef) orConditions.push({ employeeId: req.user.employeeRef });
    if (req.user.employeeId) orConditions.push({ emp_no: String(req.user.employeeId).trim() });
    // Fallback: User may have emp_no but no employeeRef - resolve Employee by emp_no
    if (!req.user.employeeRef && req.user.employeeId) {
      const emp = await Employee.findOne({
        $or: [
          { emp_no: String(req.user.employeeId).trim() },
          { emp_no: { $regex: new RegExp(`^${String(req.user.employeeId).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }
        ]
      }).select('_id');
      if (emp) orConditions.push({ employeeId: emp._id });
    }

    const filter = {
      isActive: true,
      $or: orConditions,
    };

    if (status) filter.status = status;
    applyLeaveOdDateRangeOverlap(filter, fromDate, toDate);

    const ods = await OD.find(filter)
      .populate({
          path: 'employeeId',
          select: 'employee_name emp_no first_name last_name department_id division_id designation_id department',
          populate: [
            { path: 'department', select: 'name code' },
            { path: 'division', select: 'name code' },
            { path: 'designation', select: 'name code' },
          ]
        })
      .populate('department', 'name')
      .populate('designation', 'name')
      .populate('appliedBy', 'name email')
      .populate('assignedBy', 'name email')
      .sort({ createdAt: -1 });

    const enrichedOds = await Promise.all(
      ods.map(async (od) => {
        const plain = od.toObject ? od.toObject() : od;
        return enrichCoOdWithAttendancePunchTimings(plain);
      })
    );

    res.status(200).json({
      success: true,
      count: enrichedOds.length,
      data: enrichedOds,
    });
  } catch (error) {
    console.error('Error fetching my ODs:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch ODs',
    });
  }
};

// @desc    Get single OD
// @route   GET /api/od/:id
// @access  Private
exports.getOD = async (req, res) => {
  try {
    const od = await OD.findById(req.params.id)
      .populate({
          path: 'employeeId',
          select: 'employee_name emp_no first_name last_name email phone_number department_id division_id designation_id department',
          populate: [
            { path: 'department', select: 'name code' },
            { path: 'division', select: 'name code' },
            { path: 'designation', select: 'name code' },
          ]
        })
      .populate('department', 'name code')
      .populate('designation', 'name')
      .populate('appliedBy', 'name email')
      .populate('assignedBy', 'name email')
      .populate('workflow.history.actionBy', 'name email')
      .populate('approvals.hod.approvedBy', 'name email')
      .populate('approvals.hr.approvedBy', 'name email');

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    const enrichedOd = await enrichCoOdWithAttendancePunchTimings(od.toObject ? od.toObject() : od);

    res.status(200).json({
      success: true,
      data: enrichedOd,
    });
  } catch (error) {
    console.error('Error fetching OD:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch OD',
    });
  }
};

// @desc    Append GPS trail points for draft OD (continuous tracking)
// @route   POST /api/leaves/od/:id/location-trail
// @access  Private (OD employee owner only)
exports.appendODLocationTrail = async (req, res) => {
  try {
    const { points, client } = req.body || {};
    const result = await appendOdTrailPoints({
      odId: req.params.id,
      user: req.user,
      points,
      client,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, error: result.error || 'Failed to save trail' });
    }
    emitOdTrailUpdate({
      odId: req.params.id,
      points: result.normalized,
      trailLength: result.od.locationTrail.length,
    });

    res.status(200).json({
      success: true,
      message: 'Trail points saved',
      appended: result.normalized.length,
      trailLength: result.od.locationTrail.length,
    });
  } catch (error) {
    console.error('Error appending OD location trail:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to save trail',
    });
  }
};

// @desc    Apply for OD
// @route   POST /api/od
// @access  Private
exports.applyOD = async (req, res) => {
  try {
    const {
      odType,
      fromDate,
      toDate,
      purpose,
      placeVisited,
      placesVisited,
      contactNumber,
      isHalfDay,
      halfDayType,
      expectedOutcome,
      travelDetails,
      remarks,
      empNo, // Primary - emp_no for applying on behalf
      employeeId, // Legacy - for backward compatibility
      isAssigned, // If this is an assigned OD
      odType_extended, // NEW: Type of OD (full_day, half_day, hours)
      odStartTime, // NEW: OD start time (HH:MM format)
      odEndTime, // NEW: OD end time (HH:MM format)
      photoEvidence, // Start evidence photo (legacy key from frontend)
      geoLocation, // Start evidence location (legacy key from frontend)
      startEvidence,
      endEvidence,
    } = req.body;

    const startEvidencePayload = startEvidence || {
      photoEvidence: photoEvidence || null,
      geoLocation: geoLocation || null,
      submittedAt: new Date(),
    };

    // OD IN evidence is mandatory for draft creation
    if (!hasValidPhotoEvidence(startEvidencePayload?.photoEvidence) || !hasValidGeoLocation(startEvidencePayload?.geoLocation)) {
      return res.status(400).json({
        success: false,
        error: 'OD IN photo evidence and GPS location are required.',
      });
    }

    // Date policy: global OD settings only (division overrides apply to workflow, not calendar rules)
    const odGlobal = await LeaveSettings.getActiveSettings('od');
    const settings = odGlobal?.settings || {
      allowBackdated: false,
      maxBackdatedDays: 0,
      allowFutureDated: true,
      maxAdvanceDays: 365,
    };

    // Validate Date in IST calendar space (avoid server-local timezone drift)
    const todayIst = extractISTComponents(new Date()).dateStr;
    const fromIst = extractISTComponents(new Date(fromDate)).dateStr;
    const toIst = extractISTComponents(new Date(toDate || fromDate)).dateStr;
    const todayMid = createISTDate(todayIst, '00:00');
    const fromMid = createISTDate(fromIst, '00:00');
    const diffTime = fromMid - todayMid;
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

    // File upload option in User Management (LEAVE_OD:file or super_admin)
    const hasFileUploadPermission =
      req.user.role === 'super_admin' ||
      (Array.isArray(req.user.featureControl) && req.user.featureControl.includes('LEAVE_OD:file'));

    // 1. Backdate validation: When the date changes (past dates), only users with file upload option in user management can apply OD
    const isPastDate = diffDays < 0 || fromIst < todayIst || toIst < todayIst;
    if (isPastDate) {
      if (!hasFileUploadPermission) {
        return res.status(403).json({
          success: false,
          error: 'OD applications for past dates can only be applied by users with the file upload permission in User Management.'
        });
      }
      // Users with file upload permission in User Management are granted the back date apply option
      // and are not blocked by the past date capping configured for regular employees.
    }
    // 2. Future date validation
    else if (diffDays > 0) {
      if (!settings.allowFutureDated) {
        return res.status(400).json({
          success: false,
          error: 'Future dated OD applications are not allowed.'
        });
      }

      const advanceDays = diffDays;
      if (settings.maxAdvanceDays !== null && settings.maxAdvanceDays !== undefined && advanceDays > settings.maxAdvanceDays) {
        return res.status(400).json({
          success: false,
          error: `OD application can only be applied up to ${settings.maxAdvanceDays} days in advance.`
        });
      }
    }

    // Get employee
    let employee;

    // Use empNo as primary identifier (from frontend)
    if (empNo) {
      // Check if this is self-application
      const isSelf = req.user.emp_no && (req.user.emp_no === empNo || req.user.emp_no.toLowerCase() === empNo.toLowerCase());

      // Check if user has permission to apply for others
      // Allow hod, hr, sub_admin, super_admin to apply for anyone (Global Logic)
      // Manager is handled separately with detailed scoping
      const isGlobalAdmin = ['hr', 'sub_admin', 'super_admin'].includes(req.user.role);
      const isScopedAdmin = ['hod', 'manager'].includes(req.user.role);

      console.log(`[Apply OD] User ${req.user._id} (${req.user.role}) applying for employee ${empNo}`);

      // 0. SELF APPLICATION CHECK
      if (isSelf) {
        console.log(`[Apply OD] ✅ Self Application Authorization granted`);
        employee = await findEmployeeByEmpNo(empNo);
      }
      // 1. GLOBAL ADMIN CHECK
      else if (isGlobalAdmin) {
        console.log(`[Apply OD] ✅ Global Admin Authorization granted`);
        // We still need the employee for data populating later
        employee = await findEmployeeByEmpNo(empNo);
        if (employee) {
          await employee.populate([
            { path: 'division_id', select: 'name' },
            { path: 'department_id', select: 'name' }
          ]);
        }
      }
      // 2. SCOPED ADMIN CHECK (HOD/Manager)
      else if (isScopedAdmin) {
        // Find employee to check their division/department
        // We need to fetch the employee *before* authorization in this specific case to check scope
        const targetEmployee = await findEmployeeByEmpNo(empNo);

        if (!targetEmployee) {
          return res.status(400).json({
            success: false,
            error: 'Employee record not found for scope check'
          });
        }

        // Populate division and department for scope check and snapshotting
        await targetEmployee.populate([
          { path: 'division_id', select: 'name' },
          { path: 'department_id', select: 'name' }
        ]);

        employee = targetEmployee;

        const scopeUser = await User.findById(req.user._id).select('role divisionMapping').lean();
        const userForScope = scopeUser || req.user;
        let scopedEmployeeIds = await getEmployeeIdsInScope(userForScope);

        // Self-application safety: some deployments store employeeId as emp_no instead of ObjectId
        const isSelfScoped =
          (req.user.employeeRef && req.user.employeeRef.toString() === targetEmployee._id.toString()) ||
          (req.user.employeeId && req.user.employeeId.toString() === targetEmployee._id.toString()) ||
          (req.user.employeeId && targetEmployee.emp_no && String(req.user.employeeId).trim() === String(targetEmployee.emp_no).trim());

        let isInScope = isSelfScoped || scopedEmployeeIds.some(id => id.toString() === targetEmployee._id.toString());

        if (!isInScope && req.user.role === 'hod') {
          const empDeptId = (targetEmployee.department_id?._id || targetEmployee.department_id)?.toString();
          const empDivId = (targetEmployee.division_id?._id || targetEmployee.division_id)?.toString();
          if (empDeptId && empDivId) {
            const dept = await Department.findOne({
              _id: empDeptId,
              'divisionHODs.hod': req.user._id,
              'divisionHODs.division': empDivId
            }).select('_id');
            isInScope = !!dept;
          }
        }

        // Allow if current user is the reporting manager of this employee (apply on behalf of reportee)
        if (!isInScope && targetEmployee) {
          const reportingManagers = targetEmployee.dynamicFields?.reporting_to || targetEmployee.dynamicFields?.reporting_to_ || [];
          if (Array.isArray(reportingManagers) && reportingManagers.length > 0) {
            const reportingManagerIds = reportingManagers.map(m => (m._id || m).toString());
            const userStr = req.user._id?.toString();
            const userEmployeeIdStr = (req.user.employeeId || req.user.employeeRef)?.toString();
            if ((userStr && reportingManagerIds.includes(userStr)) ||
              (userEmployeeIdStr && reportingManagerIds.includes(userEmployeeIdStr))) {
              isInScope = true;
              console.log(`[Apply OD] ✅ User ${req.user._id} is reporting manager for employee ${empNo}`);
            }
          }
        }

        if (!isInScope) {
          console.log(`[Apply OD] ❌ ${req.user.role} blocked from applying for employee ${empNo} outside scope.`);
          return res.status(403).json({
            success: false,
            error: 'You are not authorized to apply for employees outside your assigned data scope (Division/Department).'
          });
        }

        console.log(`[Apply OD] ✅ ${req.user.role} Authorization granted (Scoped)`);
        // Store found employee to avoid re-fetching
        employee = targetEmployee;

      }
      // 3. WORKSPACE PERMISSION CHECK (Fallback)
      else {
        // Check workspace permissions if user has active workspace
        let hasWorkspacePermission = false;
        // ... (keep existing workspace permission logic if needed as strict fallback, 
        // or rely on the above checks. For safety, we keep the original block structure but wrapped)

        if (req.user.activeWorkspaceId) {
          try {
            const odSettings = await LeaveSettings.findOne({ type: 'od', isActive: true });
            if (odSettings?.settings?.workspacePermissions) {
              const workspaceIdStr = String(req.user.activeWorkspaceId);
              const permissions = odSettings.settings.workspacePermissions[workspaceIdStr];

              if (permissions) {
                if (typeof permissions === 'boolean') {
                  hasWorkspacePermission = permissions;
                } else {
                  hasWorkspacePermission = permissions.canApplyForOthers || false;
                }
              }
            }
          } catch (error) {
            console.error('[Apply OD] Error checking workspace permissions:', error);
          }
        }

        if (!hasWorkspacePermission) {
          console.log(`[Apply OD] ❌ Authorization denied - no role or workspace permission`);
          return res.status(403).json({
            success: false,
            error: 'Not authorized to apply OD for others',
          });
        }
        console.log(`[Apply OD] ✅ Workspace Authorization granted`);
        // Find employee by emp_no in MongoDB
        employee = await findEmployeeByEmpNo(empNo);
      }


    } else if (employeeId) {
      // Legacy: Check if user has permission to apply for others
      // Allow hod, hr, sub_admin, super_admin (backward compatibility)

      // Check if this is self-application
      const isSelf = req.user.employeeRef && req.user.employeeRef.toString() === employeeId.toString();

      const hasRolePermission = ['hod', 'hr', 'sub_admin', 'super_admin'].includes(req.user.role) || isSelf;

      console.log(`[Apply OD] User ${req.user._id} (${req.user.role}) applying for employee ${employeeId}(legacy)`);
      console.log(`[Apply OD] Has role permission: ${hasRolePermission} `);

      // Check workspace permissions if user has active workspace
      let hasWorkspacePermission = false;
      if (req.user.activeWorkspaceId) {
        try {
          const odSettings = await LeaveSettings.findOne({ type: 'od', isActive: true });
          if (odSettings?.settings?.workspacePermissions) {
            const workspaceIdStr = String(req.user.activeWorkspaceId);
            const permissions = odSettings.settings.workspacePermissions[workspaceIdStr];

            console.log(`[Apply OD] Checking workspace ${workspaceIdStr} permissions: `, permissions);

            if (permissions) {
              // Handle both old format (boolean) and new format (object)
              if (typeof permissions === 'boolean') {
                hasWorkspacePermission = permissions; // Old format: boolean means canApplyForOthers
              } else {
                hasWorkspacePermission = permissions.canApplyForOthers || false; // New format
              }
            }
          }
        } catch (error) {
          console.error('[Apply OD] Error checking workspace permissions:', error);
        }
      }

      console.log(`[Apply OD] Has workspace permission: ${hasWorkspacePermission} `);

      // User must have either role permission OR workspace permission
      if (!hasRolePermission && !hasWorkspacePermission) {
        console.log(`[Apply OD] ❌ Authorization denied - no role or workspace permission`);
        return res.status(403).json({
          success: false,
          error: 'Not authorized to apply OD for others',
        });
      }

      console.log(`[Apply OD] ✅ Authorization granted`);

      // Find employee by ID or emp_no
      employee = await findEmployeeByIdOrEmpNo(employeeId);
    } else {
      // Apply for self
      if (req.user.employeeRef) {
        employee = await findEmployeeByIdOrEmpNo(req.user.employeeRef);
      } else if (req.user.employeeId) {
        employee = await findEmployeeByEmpNo(req.user.employeeId);
      }
    }

    if (!employee) {
      return res.status(400).json({
        success: false,
        error: 'Employee record not found',
      });
    }

    // Populate division, department, designation so we have names for snapshot (avoids saving 'N/A')
    await employee.populate([
      { path: 'division_id', select: 'name' },
      { path: 'department_id', select: 'name' },
      { path: 'designation_id', select: 'name' },
    ]);

    const workflowSettings = await resolveLeaveTypeWorkflowSettings('od', employee.division_id?._id || employee.division_id);

    // Calculate number of days (store calendar bounds as IST midnight, same as Leave)
    const from = parseCalendarDateAsIST(fromDate);
    const to = parseCalendarDateAsIST(toDate);
    if (!from || !to) {
      return res.status(400).json({
        success: false,
        error: 'Invalid from/to date. Use YYYY-MM-DD.',
      });
    }
    let numberOfDays;
    let durationHours = null;

    // NEW: Handle hour-based OD
    if (odType_extended === 'hours' && odStartTime && odEndTime) {
      // Validate time format (HH:MM)
      const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
      if (!timeRegex.test(odStartTime) || !timeRegex.test(odEndTime)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid time format. Use HH:MM format (e.g., 10:00, 14:30)',
        });
      }

      // Parse start and end times
      const [startHour, startMin] = odStartTime.split(':').map(Number);
      const [endHour, endMin] = odEndTime.split(':').map(Number);
      const startMinutes = startHour * 60 + startMin;
      const endMinutes = endHour * 60 + endMin;

      // Validate: end time must be after start time
      if (endMinutes <= startMinutes) {
        return res.status(400).json({
          success: false,
          error: 'OD end time must be after start time',
        });
      }

      // Calculate duration in hours
      durationHours = (endMinutes - startMinutes) / 60;
      // Validate: duration should be reasonable (max 8 hours)
      if (durationHours > 8) {
        return res.status(400).json({
          success: false,
          error: 'OD duration cannot exceed 8 hours. Use full day or half day for longer periods',
        });
      }

      numberOfDays = durationHours / 8; // Convert to fraction of day
    } else if (isHalfDay) {
      numberOfDays = 0.5;
    } else {
      const diffTime = Math.abs(to - from);
      numberOfDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    }

    const fromStrEarly = extractISTComponents(from).dateStr;
    const toStrEarly = extractISTComponents(to).dateStr;
    if (odType_extended === 'hours') {
      if (fromStrEarly !== toStrEarly) {
        return res.status(400).json({
          success: false,
          error: 'Hour-based OD must be for a single day (from and to date must match).',
        });
      }
    }

    const resolvedOdTypeExtendedEarly =
      odType_extended || (isHalfDay ? 'half_day' : 'full_day');

    // Validate against Leave/OD conflicts
    const { validateODRequest, validateHoursOdAttendance } = require('../../shared/services/conflictValidationService');
    const validation = await validateODRequest(
      employee._id,
      employee.emp_no,
      from,
      to,
      isHalfDay || false,
      isHalfDay ? halfDayType : null,
      true, // approvedOnly = true for creation
      null,
      {
        ...(resolvedOdTypeExtendedEarly === 'hours'
          ? { odType_extended: 'hours', odStartTime, odEndTime }
          : {}),
        hasFileUploadPermission,
      }
    );

    // Block if there are errors (approved conflicts), but allow if only warnings (non-approved conflicts)
    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        error: validation.errors[0] || 'Validation failed',
        validationErrors: validation.errors,
        warnings: validation.warnings,
        conflictingLeaves: validation.conflictingLeaves,
      });
    }

    if (resolvedOdTypeExtendedEarly === 'hours' && odStartTime && odEndTime) {
      const hoursAttendanceValidation = await validateHoursOdAttendance(
        employee.emp_no,
        fromStrEarly,
        odStartTime,
        odEndTime
      );
      if (!hoursAttendanceValidation.isValid) {
        return res.status(400).json({
          success: false,
          error: hoursAttendanceValidation.errors[0] || 'Hour-based OD conflicts with attendance',
          validationErrors: hoursAttendanceValidation.errors,
          warnings: [...(validation.warnings || []), ...(hoursAttendanceValidation.warnings || [])],
        });
      }
    }

    const fromStr = fromStrEarly;
    const toStr = toStrEarly;
    const isSingleDayOd = fromStr === toStr;

    let resolvedIsHalfDay = Boolean(isHalfDay);
    let resolvedHalfDayType = isHalfDay ? halfDayType : null;
    let resolvedOdTypeExtended =
      odType_extended || (resolvedIsHalfDay ? 'half_day' : 'full_day');
    let resolvedNumberOfDays = numberOfDays;
    let halfHolidayOdRemark = null;

    if (isSingleDayOd && resolvedOdTypeExtended !== 'hours') {
      const { resolveOdApplyAgainstHalfHoliday } = require('../services/odHalfHolidayRosterService');
      const halfHolRes = await resolveOdApplyAgainstHalfHoliday(employee.emp_no, fromStr, {
        isHalfDay: resolvedIsHalfDay,
        halfDayType: resolvedHalfDayType,
        odType_extended: resolvedOdTypeExtended,
        numberOfDays: resolvedNumberOfDays,
      });
      if (!halfHolRes.ok) {
        return res.status(400).json({
          success: false,
          error: halfHolRes.error || 'OD conflicts with roster half holiday',
        });
      }
      if (halfHolRes.narrowed) {
        resolvedIsHalfDay = true;
        resolvedHalfDayType = halfHolRes.halfDayType;
        resolvedNumberOfDays = 0.5;
        resolvedOdTypeExtended = 'half_day';
        halfHolidayOdRemark = halfHolRes.remark || null;
      }

      const { resolveOdApplyAgainstHolidayPunchContext } = require('../services/odHolidayApplyContextService');
      const punchRes = await resolveOdApplyAgainstHolidayPunchContext(employee.emp_no, fromStr, {
        isHalfDay: resolvedIsHalfDay,
        halfDayType: resolvedHalfDayType,
        odType_extended: resolvedOdTypeExtended,
        numberOfDays: resolvedNumberOfDays,
      });
      if (!punchRes.ok) {
        return res.status(400).json({
          success: false,
          error: punchRes.error || 'OD conflicts with holiday/week-off attendance',
        });
      }
      if (punchRes.narrowed) {
        resolvedIsHalfDay = true;
        resolvedHalfDayType = punchRes.halfDayType;
        resolvedNumberOfDays = 0.5;
        resolvedOdTypeExtended = 'half_day';
        halfHolidayOdRemark = punchRes.remark || null;
      }
    }

    const isHalfDayOd =
      resolvedIsHalfDay ||
      resolvedOdTypeExtended === 'half_day' ||
      (resolvedNumberOfDays > 0 && resolvedNumberOfDays < 1);

    // Punch criteria validation: on partial / attendance days, OD can ONLY be applied if
    // there are two punches (both IN and OUT) or null punches (no punches recorded).
    // If there is a single punch of IN (or single punch overall), restrict the employee.
    const { dailyHasShiftLevelIn, dailyHasShiftLevelOut } = require('../../attendance/utils/attendanceHalfPresence');
    const { eachDateStrInRange } = require('../../shared/utils/leaveDayRangeUtils');
    const datesToCheck = eachDateStrInRange(fromStr, toStr);

    for (const dStr of datesToCheck) {
      const dDaily = await AttendanceDaily.findOne({
        employeeNumber: String(employee.emp_no || '').toUpperCase(),
        date: dStr,
      }).select('status shifts inTime outTime');

      if (dDaily) {
        const hasIn = dailyHasShiftLevelIn(dDaily);
        const hasOut = dailyHasShiftLevelOut(dDaily);
        const isNullPunches = !hasIn && !hasOut;
        const isTwoPunches = hasIn && hasOut;
        const isSinglePunchIn = hasIn && !hasOut;
        const isSinglePunch = !isNullPunches && !isTwoPunches;

        // Regular employees cannot apply OD on partial attendance days with single punch.
        // Users with file upload permission in User Management (or super_admin) can apply OD.
        if (!hasFileUploadPermission && (isSinglePunchIn || isSinglePunch)) {
          return res.status(400).json({
            success: false,
            error: `Cannot apply OD on ${dStr}. A single punch (${isSinglePunchIn ? 'IN only' : 'single punch'}) is recorded. On partial attendance days, employees can only apply OD if both IN and OUT punches are present or if there are no punches (null punches).`,
          });
        }
      }
    }

    if (isSingleDayOd && odType_extended !== 'hours') {
      try {
        const daily = await AttendanceDaily.findOne({
          employeeNumber: String(employee.emp_no || '').toUpperCase(),
          date: fromStr,
        }).select('status totalEarlyOutMinutes totalLateInMinutes shifts inTime outTime');
        if (daily) {
          const { attendanceHalfPresenceFlags } = require('../../attendance/utils/attendanceHalfPresence');
          const { getProcessingModeForEmployee } = require('../../attendance/services/processingModeResolutionService');
          const processingMode = (await getProcessingModeForEmployee(employee)).mode;
          const { attFirst, attSecond } = attendanceHalfPresenceFlags(daily, processingMode);
          if (!isHalfDayOd && (attFirst || attSecond)) {
            return res.status(400).json({
              success: false,
              error: 'Attendance already exists on this date. Attendance is preferred over OD.',
            });
          }
          if (isHalfDayOd && halfDayType === 'first_half' && attFirst) {
            return res.status(400).json({
              success: false,
              error: 'First-half attendance already present. Attendance is preferred over OD on same half.',
            });
          }
          if (isHalfDayOd && halfDayType === 'second_half' && attSecond) {
            return res.status(400).json({
              success: false,
              error: 'Second-half attendance already present. Attendance is preferred over OD on same half.',
            });
          }
        }
      } catch (attErr) {
        console.error('OD attendance apply-time guard failed:', attErr);
      }
    }

    // Store warnings to include in success response
    const warnings = validation.warnings || [];

    await assertEmployeeRangeRequestsEditable(
      employee._id,
      from,
      to,
      employee.emp_no
    );

    // Initialize Workflow (Dynamic)
    const approvalSteps = [];
    const reportingManagers = employee.dynamicFields?.reporting_to || employee.dynamicFields?.reporting_to_ || [];
    const hasReportingManager = Array.isArray(reportingManagers) && reportingManagers.length > 0;

    // 1. Prioritize Reporting Manager if configured or available
    if (hasReportingManager) {
      approvalSteps.push({
        stepOrder: 1,
        role: 'reporting_manager',
        label: 'Reporting Manager Approval',
        status: 'pending',
        isCurrent: true
      });
    } else {
      // Fallback to HOD as per requirements
      approvalSteps.push({
        stepOrder: 1,
        role: 'hod',
        label: 'HOD Approval',
        status: 'pending',
        isCurrent: true
      });
    }

    // 2. Add other steps from settings, avoiding duplicate HOD if it's already first
    if (workflowSettings?.workflow?.steps && workflowSettings.workflow.steps.length > 0) {
      workflowSettings.workflow.steps.forEach(step => {
        // Skip if it's HOD (we already added it as first) or if it's disabled
        if (step.approverRole !== 'hod') {
          approvalSteps.push({
            stepOrder: approvalSteps.length + 1,
            role: step.approverRole,
            label: step.stepName || `${step.approverRole.toUpperCase()} Approval`,
            status: 'pending',
            isCurrent: false
          });
        }
      });
    }

    let workflowData = {
      currentStepRole: approvalSteps[0]?.role || 'hod',
      nextApproverRole: approvalSteps[0]?.role || 'hod',
      currentStep: approvalSteps[0]?.role || 'hod', // Legacy
      nextApprover: approvalSteps[0]?.role || 'hod', // Legacy
      approvalChain: approvalSteps,
      finalAuthority: workflowSettings?.workflow?.finalAuthority?.role || 'hr',
      reportingManagerIds: hasReportingManager ? reportingManagers.map(m => (m._id || m).toString()) : [],
      history: [
        {
          step: 'employee',
          action: isAssigned ? 'assigned' : 'submitted',
          actionBy: req.user._id,
          actionByName: req.user.name,
          actionByRole: req.user.role,
          comments: 'OD IN evidence submitted. Request saved as draft until OD OUT is submitted.',
          timestamp: new Date(),
        },
      ],
    };

    // NEW: Check if this OD is on a holiday/week-off for CO eligibility (full or half roster HOL)
    const fromDateStr = extractISTComponents(from).dateStr;
    const { getRosterHalfHolidayForEmployeeDate } = require('../services/odHalfHolidayRosterService');
    const halfHolRosterCtx = await getRosterHalfHolidayForEmployeeDate(employee.emp_no, fromDateStr);
    const isHolWo =
      (await isHolidayOrWeekOff(employee.emp_no, fromDateStr)) || halfHolRosterCtx.hasHalfHoliday;

    const odRemarks = [remarks, halfHolidayOdRemark].filter(Boolean).join('\n').trim() || remarks;

    // Create OD application
    const od = new OD({
      employeeId: employee._id,
      emp_no: employee.emp_no,
      odType,
      fromDate: from,
      toDate: to,
      numberOfDays: resolvedNumberOfDays,
      isHalfDay: resolvedIsHalfDay,
      halfDayType: resolvedIsHalfDay ? resolvedHalfDayType : null,
      purpose,
      placeVisited,
      placesVisited,
      contactNumber,
      expectedOutcome,
      travelDetails,
      division_id: employee.division_id?._id || employee.division_id, // Save division at time of application
      division_name: employee.division_id?.name || '',
      department: employee.department_id?._id || employee.department_id || employee.department, // Support both field names
      department_id: employee.department_id?._id || employee.department_id,
      department_name: employee.department_id?.name || '',
      designation: employee.designation_id || employee.designation, // Support both field names
      appliedBy: req.user._id,
      appliedAt: new Date(),
      status: 'draft',
      remarks: odRemarks,
      isAssigned: isAssigned || (employeeId && employeeId !== req.user.employeeRef?.toString()),
      assignedBy: isAssigned ? req.user._id : null,
      assignedByName: isAssigned ? req.user.name : null,
      // NEW: Hour-based OD fields
      odType_extended: resolvedOdTypeExtended,
      odStartTime: odStartTime || null,
      odEndTime: odEndTime || null,
      durationHours: durationHours,
      workflow: workflowData,
      startEvidence: normalizeEvidencePayload(startEvidencePayload) || {
        photoEvidence: startEvidencePayload.photoEvidence,
        geoLocation: startEvidencePayload.geoLocation,
        submittedAt: startEvidencePayload.submittedAt || new Date(),
      },
      // Backward compatibility fields
      photoEvidence: startEvidencePayload.photoEvidence || null,
      geoLocation: startEvidencePayload.geoLocation || null,
      endEvidence: endEvidence ? normalizeEvidencePayload(endEvidence) : null,
      isCOEligible: isHolWo, // NEW: Flag for frontend display
    });

    // If both evidences present at create (rare), classify regular OD immediately
    if (
      od.startEvidence &&
      od.endEvidence &&
      hasValidPhotoEvidence(od.endEvidence?.photoEvidence) &&
      isDurationClassifiableOd(od)
    ) {
      try {
        const classification = await classifyRegularOdFromEvidence({
          empNo: od.emp_no,
          dateStr: fromDateStr,
          startEvidence: od.startEvidence,
          endEvidence: od.endEvidence,
        });
        applyClassificationToOd(od, classification);
      } catch (e) {
        console.warn('[OD] classify on apply failed:', e.message);
      }
    } else if (od.endEvidence?.submittedAt && od.startEvidence?.submittedAt) {
      od.evidenceDurationMinutes = Math.max(
        0,
        Math.round((new Date(od.endEvidence.submittedAt).getTime() - new Date(od.startEvidence.submittedAt).getTime()) / 60000)
      );
    }

    await od.save();

    // Employee history: OD applied/assigned
    try {
      await EmployeeHistory.create({
        emp_no: employee.emp_no,
        event: 'od_applied',
        performedBy: req.user._id,
        performedByName: req.user.name,
        performedByRole: req.user.role,
        details: {
          odId: od._id,
          fromDate: od.fromDate,
          toDate: od.toDate,
          numberOfDays: od.numberOfDays,
          odType: od.odType,
          odType_extended: od.odType_extended,
        },
        comments: remarks || (isAssigned ? 'OD assigned by manager' : 'OD applied'),
      });
    } catch (err) {
      console.error('Failed to log OD applied history:', err.message);
    }

    // Populate for response
    await od.populate([
      {
        path: 'employeeId',
        select: 'first_name last_name emp_no employee_name designation_id',
        populate: { path: 'designation', select: 'name code' },
      },
      { path: 'department', select: 'name' },
      { path: 'designation', select: 'name' },
    ]);

    res.status(201).json({
      success: true,
      message: 'OD IN evidence submitted. Request saved as draft.',
      data: od,
      warnings: warnings.length > 0 ? warnings : undefined, // Include warnings if any
    });
  } catch (error) {
    console.error('Error applying OD:', error);
    if (error?.code === 'PAYROLL_BATCH_COMPLETED') {
      return res.status(error.statusCode || 409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        error: error.message,
      });
    }
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to apply for OD',
    });
  }
};

// @desc    Update OD application
// @route   PUT /api/od/:id
// @access  Private
exports.updateOD = async (req, res) => {
  try {
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    // Check if can edit - Allow editing for pending, hod_approved, hr_approved (not final approved)
    // Super Admin can edit any status except final approved
    const isSuperAdmin = req.user.role === 'super_admin';
    const isFinalApproved = od.status === 'approved';

    if (isFinalApproved && !['super_admin', 'manager', 'hod'].includes(req.user.role)) {
      return res.status(400).json({
        success: false,
        error: 'Final approved OD cannot be edited',
      });
    }

    // Check ownership or admin permission
    const isOwner = isOdApplicantOwner(od, req.user);
    const isAssigner = od.assignedBy?.toString() === req.user._id.toString();
    const isAdmin = ['hr', 'sub_admin', 'super_admin', 'manager', 'hod'].includes(req.user.role);

    if (!isOwner && !isAssigner && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to update this OD',
      });
    }

    // Idempotency for offline-submitted OD OUT: if an outSubmissionId is provided
    // and was already applied, treat the request as a no-op success.
    const outSubmissionId = req.body.outSubmissionId;
    if (outSubmissionId) {
      if (!od.offlineOutSubmissionIds) od.offlineOutSubmissionIds = [];
      if (od.offlineOutSubmissionIds.includes(outSubmissionId)) {
        return res.status(200).json({ success: true, message: 'Duplicate out submission ignored', data: od });
      }
    }

    const allowedUpdates = [
      'odType', 'fromDate', 'toDate', 'purpose', 'placeVisited', 'placesVisited',
      'contactNumber', 'isHalfDay', 'halfDayType', 'expectedOutcome', 'travelDetails', 'remarks',
      'odType_extended', 'odStartTime', 'odEndTime', 'durationHours', // NEW: Hour-based OD fields
      'photoEvidence', 'geoLocation', 'startEvidence', 'endEvidence', // Evidence fields
      'locationTrail' // Add locationTrail to allowed updates for single-request submission
    ];

    // Super Admin can also change status
    if (isSuperAdmin && req.body.status !== undefined) {
      const oldStatus = od.status;
      const newStatus = req.body.status;

      if (oldStatus !== newStatus) {
        if (String(newStatus).includes('approved')) {
          await assertEmployeeRangeRequestsEditable(
            od.employeeId,
            od.fromDate,
            od.toDate,
            od.emp_no
          );
        }
        allowedUpdates.push('status');

        // Add status change to timeline
        if (!od.workflow.history) {
          od.workflow.history = [];
        }
        od.workflow.history.push({
          step: 'admin',
          action: 'status_changed',
          actionBy: req.user._id,
          actionByName: req.user.name,
          actionByRole: req.user.role,
          comments: `Status changed from ${oldStatus} to ${newStatus}${req.body.statusChangeReason ? ': ' + req.body.statusChangeReason : ''} `,
          timestamp: new Date(),
        });

        // If changing status, also update workflow accordingly
        if (newStatus === 'pending') {
          od.workflow.currentStep = 'hod';
          od.workflow.nextApprover = 'hod';
        } else if (newStatus === 'hod_approved') {
          od.workflow.currentStep = 'hr';
          od.workflow.nextApprover = 'hr';
        } else if (newStatus === 'hr_approved') {
          od.workflow.currentStep = 'final';
          od.workflow.nextApprover = 'final_authority';
        } else if (newStatus === 'approved') {
          od.workflow.currentStep = 'completed';
          od.workflow.nextApprover = null;
        }
      }
    }

    // Clean up enum fields - convert empty strings to null
    if (req.body.halfDayType !== undefined) {
      if (req.body.halfDayType === '' || req.body.halfDayType === null) {
        req.body.halfDayType = null;
      }
    }
    if (req.body.odStartTime !== undefined && req.body.odStartTime === '') {
      req.body.odStartTime = null;
    }
    if (req.body.odEndTime !== undefined && req.body.odEndTime === '') {
      req.body.odEndTime = null;
    }

    const origFromStr = od.fromDate ? extractISTComponents(od.fromDate).dateStr : null;
    const origToStr = od.toDate ? extractISTComponents(od.toDate).dateStr : null;

    // Track changes (max 2-3 changes)
    const changes = [];
    allowedUpdates.forEach((field) => {
      if (req.body[field] !== undefined && od[field] !== req.body[field]) {
        const originalValue = od[field];
        let newValue = req.body[field];

        // Convert empty strings to null for enum fields
        if (field === 'halfDayType' && (newValue === '' || newValue === null)) {
          newValue = null;
        }

        if (field === 'fromDate' || field === 'toDate') {
          const parsed = parseCalendarDateAsIST(newValue);
          if (!parsed) {
            return; // skip invalid date assignment
          }
          newValue = parsed;
          // Compare by calendar day so identical YMD strings don't create noise
          if (
            originalValue &&
            extractISTComponents(originalValue).dateStr === extractISTComponents(parsed).dateStr
          ) {
            return;
          }
        }

        if (field === 'locationTrail') {
          if (Array.isArray(newValue)) {
            newValue = newValue.map((p) => ({
              latitude: Number(p.latitude),
              longitude: Number(p.longitude),
              capturedAt: p.capturedAt ? new Date(p.capturedAt) : new Date(),
              address: p.address ? String(p.address).slice(0, 500) : undefined,
              accuracy: p.accuracy != null && Number.isFinite(Number(p.accuracy)) ? Number(p.accuracy) : undefined,
              heading: p.heading != null && Number.isFinite(Number(p.heading)) ? Number(p.heading) : undefined,
              speed: p.speed != null && Number.isFinite(Number(p.speed)) ? Number(p.speed) : undefined,
              source: p.source || 'unknown',
            }));
          } else {
            return; // skip if invalid
          }
        }

        // Store change
        if (field !== 'locationTrail') {
          changes.push({
            field: field,
            originalValue: originalValue,
            newValue: newValue,
            modifiedBy: req.user._id,
            modifiedByName: req.user.name,
            modifiedByRole: req.user.role,
            modifiedAt: new Date(),
            reason: req.body.changeReason || null,
          });
        }

        od[field] = newValue;
      }
    });

    // Block updating an OD to a date that has a single punch (applies to all users)
    const newFromStr = od.fromDate ? extractISTComponents(od.fromDate).dateStr : null;
    const newToStr = od.toDate ? extractISTComponents(od.toDate).dateStr : null;
    if (newFromStr && newToStr && (newFromStr !== origFromStr || newToStr !== origToStr)) {
      const { dailyHasShiftLevelIn, dailyHasShiftLevelOut } = require('../../attendance/utils/attendanceHalfPresence');
      const { eachDateStrInRange } = require('../../shared/utils/leaveDayRangeUtils');
      const datesToCheck = eachDateStrInRange(newFromStr, newToStr);
      const empNoUpper = String(od.emp_no || '').toUpperCase();

      for (const dStr of datesToCheck) {
        const dDaily = await AttendanceDaily.findOne({
          employeeNumber: empNoUpper,
          date: dStr,
        }).select('status shifts inTime outTime');

        if (dDaily) {
          const hasIn = dailyHasShiftLevelIn(dDaily);
          const hasOut = dailyHasShiftLevelOut(dDaily);
          const isNullPunches = !hasIn && !hasOut;
          const isTwoPunches = hasIn && hasOut;
          const isSinglePunchIn = hasIn && !hasOut;
          const isSinglePunch = !isNullPunches && !isTwoPunches;

          if (isSinglePunchIn || isSinglePunch) {
            return res.status(400).json({
              success: false,
              error: `Cannot update OD to ${dStr}. There is a single punch (${isSinglePunchIn ? 'IN only' : 'single punch'}) recorded on this day, so the system cannot give access to apply or update OD on this date.`,
            });
          }
        }
      }
    }

    // Add changes to history (keep only last 2-3 changes)
    if (changes.length > 0) {
      if (!od.changeHistory) {
        od.changeHistory = [];
      }
      od.changeHistory.push(...changes);
      // Keep only last 3 changes
      if (od.changeHistory.length > 3) {
        od.changeHistory = od.changeHistory.slice(-3);
      }
    }

    // Handle OD duration type & dates updates
    const targetType = req.body.odType_extended || (req.body.isHalfDay ? 'half_day' : (req.body.isHalfDay === false ? 'full_day' : od.odType_extended));

    if (targetType === 'hours' || (req.body.odType_extended === 'hours' && req.body.odStartTime && req.body.odEndTime)) {
      if (req.body.odStartTime && req.body.odEndTime) {
        // Validate time format (HH:MM)
        const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
        if (!timeRegex.test(req.body.odStartTime) || !timeRegex.test(req.body.odEndTime)) {
          return res.status(400).json({
            success: false,
            error: 'Invalid time format. Use HH:MM format (e.g., 10:00, 14:30)',
          });
        }

        // Parse start and end times
        const [startHour, startMin] = req.body.odStartTime.split(':').map(Number);
        const [endHour, endMin] = req.body.odEndTime.split(':').map(Number);
        const startMinutes = startHour * 60 + startMin;
        const endMinutes = endHour * 60 + endMin;

        // Validate: end time must be after start time
        if (endMinutes <= startMinutes) {
          return res.status(400).json({
            success: false,
            error: 'OD end time must be after start time',
          });
        }

        // Calculate duration in hours
        const durationHours = (endMinutes - startMinutes) / 60;
        // Validate: duration should be reasonable (max 8 hours)
        if (durationHours > 8) {
          return res.status(400).json({
            success: false,
            error: 'OD duration cannot exceed 8 hours. Use full day or half day for longer periods',
          });
        }

        od.durationHours = durationHours;
        od.numberOfDays = durationHours / 8; // Convert to fraction of day for display
        od.odType_extended = 'hours';
        od.isHalfDay = false;
        od.halfDayType = null;
        if (req.body.odStartTime) od.odStartTime = req.body.odStartTime;
        if (req.body.odEndTime) od.odEndTime = req.body.odEndTime;
        if (!od.durationClassification) {
          od.durationClassification = {};
        }
        od.durationClassification.status = 'hours';
        od.durationClassification.requiresAuthorityDecision = false;
        od.durationClassification.tentative = false;
        od.durationClassification.systemOdType = 'hours';
        od.markModified('durationClassification');
      }
    } else if (targetType === 'full_day' || req.body.isHalfDay === false) {
      od.odType_extended = 'full_day';
      od.isHalfDay = false;
      od.halfDayType = null;
      od.odStartTime = null;
      od.odEndTime = null;
      od.durationHours = null;
      const diffTime = Math.abs(od.toDate - od.fromDate);
      od.numberOfDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + (diffTime === 0 ? 1 : 0));
      if (!od.durationClassification) {
        od.durationClassification = {};
      }
      od.durationClassification.status = 'full_day';
      od.durationClassification.requiresAuthorityDecision = false;
      od.durationClassification.tentative = false;
      od.durationClassification.systemOdType = 'full_day';
      od.markModified('durationClassification');
    } else if (targetType === 'half_day' || req.body.isHalfDay === true) {
      od.odType_extended = 'half_day';
      od.isHalfDay = true;
      od.halfDayType = req.body.halfDayType || od.halfDayType || 'first_half';
      od.odStartTime = null;
      od.odEndTime = null;
      od.durationHours = null;
      od.numberOfDays = 0.5;
      if (!od.durationClassification) {
        od.durationClassification = {};
      }
      od.durationClassification.status = 'half_day';
      od.durationClassification.requiresAuthorityDecision = false;
      od.durationClassification.tentative = false;
      od.durationClassification.systemOdType = 'half_day';
      od.markModified('durationClassification');
    } else if (req.body.fromDate || req.body.toDate) {
      if (od.isHalfDay) {
        od.numberOfDays = 0.5;
      } else {
        const diffTime = Math.abs(od.toDate - od.fromDate);
        od.numberOfDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + (diffTime === 0 ? 1 : 0));
      }
    }

    // Update or append authority consent entry if an approver/authority edits a shortfall/authority OD
    if (Array.isArray(od.authorityConsent) && od.authorityConsent.length > 0) {
      const userRole = req.user?.role;
      const targetDecision = (targetType === 'full_day' || targetType === 'half_day') ? targetType : null;
      if (targetDecision && ['manager', 'hod', 'hr', 'sub_admin', 'super_admin'].includes(userRole)) {
        let matchingIdx = od.authorityConsent.findIndex(
          (c) => c.stepRole === userRole || (c.actionBy && c.actionBy.toString() === req.user._id?.toString())
        );
        if (matchingIdx === -1) {
          matchingIdx = od.authorityConsent.findIndex((c) => c.actionByRole === userRole);
        }
        if (matchingIdx !== -1) {
          od.authorityConsent[matchingIdx].decision = targetDecision;
          od.authorityConsent[matchingIdx].halfDayType = targetDecision === 'half_day' ? (req.body.halfDayType || od.halfDayType || 'first_half') : null;
          if (req.user.name) od.authorityConsent[matchingIdx].actionByName = req.user.name;
          od.authorityConsent[matchingIdx].at = new Date();
          if (req.body.changeReason) od.authorityConsent[matchingIdx].comments = req.body.changeReason;
        } else {
          od.authorityConsent.push({
            stepRole: userRole,
            stepOrder: od.authorityConsent.length + 1,
            actionBy: req.user._id,
            actionByName: req.user.name,
            actionByRole: userRole,
            decision: targetDecision,
            halfDayType: targetDecision === 'half_day' ? (req.body.halfDayType || od.halfDayType || 'first_half') : null,
            consented: true,
            acknowledgeAttendanceOverlap: true,
            comments: req.body.changeReason || `Edited by ${req.user.name}`,
            warnings: [],
            at: new Date(),
          });
        }
        od.markModified('authorityConsent');
      }
    }

    let promotedToPendingOnOutSubmission = false;
    const incomingEndEvidence = req.body.endEvidence || null;
    const incomingOutPhoto = req.body.endPhotoEvidence || req.body.photoEvidence || null;
    const incomingOutGeo = req.body.endGeoLocation || req.body.geoLocation || null;

    if (!incomingEndEvidence && (incomingOutPhoto || incomingOutGeo)) {
      od.endEvidence = {
        photoEvidence: incomingOutPhoto,
        geoLocation: incomingOutGeo,
        submittedAt: new Date(),
      };
    }

    if (incomingEndEvidence) {
      od.endEvidence = normalizeEvidencePayload(incomingEndEvidence);
    }

    // If this request originated from an offline replay, record the id so
    // future replays are ignored (idempotency).
    if (outSubmissionId) {
      if (!od.offlineOutSubmissionIds) od.offlineOutSubmissionIds = [];
      if (!od.offlineOutSubmissionIds.includes(outSubmissionId)) {
        od.offlineOutSubmissionIds.push(outSubmissionId);
      }
    }

    const hasStartEvidence = hasValidPhotoEvidence(od.startEvidence?.photoEvidence) && hasValidGeoLocation(od.startEvidence?.geoLocation);
    const hasEndEvidence = hasValidPhotoEvidence(od.endEvidence?.photoEvidence) && hasValidGeoLocation(od.endEvidence?.geoLocation);

    if (hasStartEvidence && hasEndEvidence && od.status === 'draft') {
      od.status = 'pending';
      promotedToPendingOnOutSubmission = true;
      if (od.workflow?.approvalChain?.length) {
        const firstPending = od.workflow.approvalChain.find(step => step.status === 'pending');
        const firstRole = firstPending?.role || od.workflow.approvalChain[0]?.role || 'hod';
        od.workflow.currentStepRole = firstRole;
        od.workflow.nextApproverRole = firstRole;
        od.workflow.currentStep = firstRole;
        od.workflow.nextApprover = firstRole;
      }
      if (!od.workflow.history) od.workflow.history = [];
      od.workflow.history.push({
        step: 'employee',
        action: 'submitted',
        actionBy: req.user._id,
        actionByName: req.user.name,
        actionByRole: req.user.role,
        comments: 'OD OUT evidence submitted. Request moved from draft to pending for approval.',
        timestamp: new Date(),
      });
    }

    // Duration + shift classification for regular OD (not hours)
    // Only run auto-classification on fresh OUT evidence submission when type/duration is not explicitly edited
    const isExplicitTypeEdit = req.body.odType_extended !== undefined || req.body.isHalfDay !== undefined;
    const isEvidenceSubmission = !!incomingEndEvidence || !!incomingOutPhoto || !!incomingOutGeo;

    if (hasStartEvidence && hasEndEvidence && isDurationClassifiableOd(od) && isEvidenceSubmission && !isExplicitTypeEdit) {
      try {
        const dateStr = extractISTComponents(od.fromDate).dateStr;
        const classification = await classifyRegularOdFromEvidence({
          empNo: od.emp_no,
          dateStr,
          startEvidence: od.startEvidence,
          endEvidence: od.endEvidence,
        });
        applyClassificationToOd(od, classification);
        if (classification.requiresAuthorityDecision && od.workflow?.history) {
          od.workflow.history.push({
            step: 'system',
            action: 'status_changed',
            actionBy: req.user._id,
            actionByName: 'System',
            actionByRole: 'system',
            comments:
              classification.employeeMessage ||
              'OD duration below half-day minimum / could not auto-classify. Tentative half-day pending authority confirmation.',
            timestamp: new Date(),
          });
        }
      } catch (classifyErr) {
        console.warn('[OD] duration classification failed:', classifyErr.message);
        if (od.startEvidence?.submittedAt && od.endEvidence?.submittedAt) {
          od.evidenceDurationMinutes = Math.max(
            0,
            Math.round(
              (new Date(od.endEvidence.submittedAt).getTime() -
                new Date(od.startEvidence.submittedAt).getTime()) /
                60000
            )
          );
        }
      }
    } else if (od.startEvidence?.submittedAt && od.endEvidence?.submittedAt) {
      od.evidenceDurationMinutes = Math.max(
        0,
        Math.round(
          (new Date(od.endEvidence.submittedAt).getTime() -
            new Date(od.startEvidence.submittedAt).getTime()) /
            60000
        )
      );
    }

    await od.save();

    // When OD is approved (e.g. Super Admin set status via updateOD), update AttendanceDaily for each day in range and recalc monthly summary
    if (od.status === 'approved') {
      try {
        console.log('[OD-FLOW] updateOD: OD is approved', { odId: od._id?.toString(), emp_no: od.emp_no, odType_extended: od.odType_extended });
        const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
        const empNoUpper = (od.emp_no != null ? String(od.emp_no).trim() : '').toUpperCase();
        if (empNoUpper) {
          const dateFrom = extractISTComponents(od.fromDate).dateStr;
          const dateTo = extractISTComponents(od.toDate).dateStr;
          const datesToUpdate = getAllDatesInRange(dateFrom, dateTo);
          const empNoVariants = [...new Set([empNoUpper, String(od.emp_no)].filter(Boolean))];
          // Only touch AttendanceDaily for hour-based OD. Half-day / full-day contribute only at monthly summary.
          for (const attendanceDate of datesToUpdate) {
            if (od.odType_extended === 'hours' && od.durationHours) {
              const attendance = await AttendanceDaily.findOne({
                date: attendanceDate,
                employeeNumber: empNoVariants.length ? { $in: empNoVariants } : empNoUpper,
              });
              if (attendance) {
                attendance.odHours = od.durationHours || 0;
                attendance.odDetails = {
                  odStartTime: od.odStartTime,
                  odEndTime: od.odEndTime,
                  durationHours: od.durationHours,
                  odType: od.odType_extended,
                  odId: od._id,
                  approvedAt: od.approvedAt || new Date(),
                  approvedBy: od.approvedBy || req.user._id,
                };
                await attendance.save();
                console.log(`✅ [updateOD] AttendanceDaily updated (hour-based OD) for ${od.emp_no} on ${attendanceDate}`);
              } else {
                const newDaily = new AttendanceDaily({
                  employeeNumber: empNoUpper,
                  date: attendanceDate,
                  shifts: [],
                  odHours: od.durationHours || 0,
                  odDetails: {
                    odStartTime: od.odStartTime,
                    odEndTime: od.odEndTime,
                    durationHours: od.durationHours,
                    odType: od.odType_extended,
                    odId: od._id,
                    approvedAt: od.approvedAt || new Date(),
                    approvedBy: od.approvedBy || req.user._id,
                  },
                });
                await newDaily.save();
                console.log(`✅ [updateOD] AttendanceDaily created (hour-based OD) for ${od.emp_no} on ${attendanceDate}`);
              }
            }
            // Half-day / full-day: no daily create/update; recalc below adds 0.5/1 to monthly summary for OD-only days
          }
          // Explicit recalc so monthly summary reflects OD immediately (same as processODAction)
          console.log('[OD-FLOW] updateOD: calling recalculateOnAttendanceUpdate for', datesToUpdate.length, 'dates', datesToUpdate);
          const { recalculateOnAttendanceUpdate } = require('../../attendance/services/summaryCalculationService');
          for (const attendanceDate of datesToUpdate) {
            await recalculateOnAttendanceUpdate(empNoUpper, attendanceDate);
          }
          console.log('[OD-FLOW] updateOD: recalc done');
        }
      } catch (error) {
        console.error('Error updating AttendanceDaily / recalc on OD approval (updateOD):', error);
      }
    }

    // Populate for response
    await od.populate([
      {
        path: 'employeeId',
        select: 'employee_name emp_no first_name last_name designation_id',
        populate: { path: 'designation', select: 'name code' },
      },
      { path: 'department', select: 'name' },
      { path: 'designation', select: 'name' },
      { path: 'changeHistory.modifiedBy', select: 'name email role' },
    ]);

    res.status(200).json({
      success: true,
      message: promotedToPendingOnOutSubmission
        ? 'OD OUT evidence submitted. Request moved to pending.'
        : 'OD updated successfully',
      data: od,
      changes: changes,
    });

    if (promotedToPendingOnOutSubmission) {
      notifyWorkflowEvent({
        module: 'od',
        eventType: 'OD_APPLIED',
        record: od,
        actor: req.user,
        title: `OD Submitted: ${od?.employeeId?.employee_name || od.emp_no}`,
        message: `${od?.employeeId?.employee_name || od.emp_no} submitted OD for ${buildODDurationText(od)} on ${buildODDateRangeText(od)}. Location: ${buildODLocationText(od)}. Purpose: ${od?.purpose || 'N/A'}. Current status: ${od?.status}.`,
        nextApproverRole: od?.workflow?.nextApprover || od?.workflow?.nextApproverRole || null,
        priority: 'medium',
      }).catch((err) => console.error('[Notification] OD_APPLIED failed:', err.message));
    }
  } catch (error) {
    console.error('Error updating OD:', error);
    if (error?.code === 'PAYROLL_BATCH_COMPLETED') {
      return res.status(error.statusCode || 409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        error: error.message,
      });
    }
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to update OD',
    });
  }
};

// @desc    Cancel OD application
// @route   PUT /api/od/:id/cancel
// @access  Private
exports.cancelOD = async (req, res) => {
  try {
    const { reason } = req.body;
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    if (!od.canCancel()) {
      return res.status(400).json({
        success: false,
        error: 'OD cannot be cancelled in current status',
      });
    }

    const isOwner = isOdApplicantOwner(od, req.user);
    const isAssigner = od.assignedBy?.toString() === req.user._id.toString();
    const isAdmin = ['hr', 'sub_admin', 'super_admin', 'manager', 'hod'].includes(req.user.role);

    if (!isOwner && !isAssigner && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to cancel this OD',
      });
    }

    od.status = 'cancelled';
    od.cancellation = {
      cancelledBy: req.user._id,
      cancelledAt: new Date(),
      reason: reason || 'Cancelled by user',
    };
    od.workflow.currentStep = 'completed';
    od.workflow.nextApprover = null;
    od.workflow.history.push({
      step: 'cancellation',
      action: 'cancelled',
      actionBy: req.user._id,
      actionByName: req.user.name,
      actionByRole: req.user.role,
      comments: reason || 'OD application cancelled',
      timestamp: new Date(),
    });

    await od.save();

    notifyWorkflowEvent({
      module: 'od',
      eventType: 'OD_CANCELLED',
      record: od,
      actor: req.user,
      title: `OD Cancelled: ${od?.employeeId?.employee_name || od.emp_no}`,
      message: `${od?.employeeId?.employee_name || od.emp_no}'s OD (${buildODDurationText(od)}, ${buildODDateRangeText(od)}) was cancelled by ${req.user.name} (${req.user.role}). Location: ${buildODLocationText(od)}.${reason ? ` Reason: ${reason}` : ''} Current status: ${od.status}.`,
      priority: 'high',
    }).catch((err) => console.error('[Notification] OD_CANCELLED failed:', err.message));

    res.status(200).json({
      success: true,
      message: 'OD cancelled successfully',
      data: od,
    });
  } catch (error) {
    console.error('Error cancelling OD:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to cancel OD',
    });
  }
};

// @desc    Get pending approvals for current user
// @route   GET /api/od/pending-approvals
// @access  Private
// Query: page, limit, search, odType, fromDate, toDate, department, division
exports.getPendingApprovals = async (req, res) => {
  try {
    const userRole = req.user.role;
    const { page = 1, limit = 20, search, odType, fromDate, toDate, department, division, designation } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(1000, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    // Base filter: Active
    // For regular roles, exclude "Applied by Me" (Self-requests go to "My Leaves").
    // For Super Admins, show EVERYTHING pending in the system for global visibility.
    let filter = { isActive: true };
    if (!['super_admin', 'sub_admin'].includes(userRole)) {
      filter.appliedBy = { $ne: req.user._id };
    }

    // 1. Super Admin: View all non-final ODs globally
    if (['super_admin'].includes(userRole)) {
      filter.status = { $nin: ['draft', 'approved', 'rejected', 'cancelled'] };
    }
    // 2, 3, 4, 5: Scoped Roles (Sub Admin, HOD, HR, Manager)
    else if (['sub_admin', 'hod', 'hr', 'manager'].includes(userRole)) {
      filter.status = { $nin: ['draft', 'approved', 'rejected', 'cancelled'] };
      // Current employees in scope OR request stamped to this user's org (previous-org open ODs)
      const orgFilter = await buildLeaveOdPendingOrgFilter(req.user, req.scopeFilter);
      filter.$and = [...(Array.isArray(filter.$and) ? filter.$and : []), orgFilter];
    }
    // Fallback for any other roles
    else {
      filter['$or'] = [
        { 'workflow.approvalChain': { $elemMatch: { role: userRole, status: 'pending' } } },
        { 'workflow.reportingManagerIds': req.user._id.toString() }
      ];
      filter.status = { $nin: ['draft', 'approved', 'rejected', 'cancelled'] };
    }

    if (odType) filter.odType = odType;
    applyLeaveOdDateRangeOverlap(filter, fromDate, toDate);
    if (department && department !== 'all') {
      const ids = String(department).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.department = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (division && division !== 'all') {
      const ids = String(division).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.division_id = ids.length > 1 ? { $in: ids } : ids[0];
    }
    if (designation && designation !== 'all') {
      const ids = String(designation).split(',').filter(id => id && id !== 'all');
      if (ids.length > 0) filter.designation = ids.length > 1 ? { $in: ids } : ids[0];
    }

    if (search && String(search).trim()) {
      const searchStr = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(searchStr, 'i');
      const matchedEmployees = await Employee.find({
        $or: [
          { emp_no: regex },
          { employee_name: regex },
          { first_name: regex },
          { last_name: regex }
        ]
      }).select('_id').lean();
      const ids = matchedEmployees.map(e => e._id);
      // AND with search — do not intersect away previous-org stamped rows
      filter.$and = [
        ...(Array.isArray(filter.$and) ? filter.$and : []),
        { employeeId: { $in: ids.length > 0 ? ids : [] } },
      ];
    }

    const [ods, total] = await Promise.all([
      OD.find(filter)
        .populate({
          path: 'employeeId',
          select: 'employee_name emp_no first_name last_name department_id division_id designation_id department',
          populate: [
            { path: 'department', select: 'name code' },
            { path: 'division', select: 'name code' },
            { path: 'designation', select: 'name code' },
          ]
        })
        .populate('department', 'name')
        .populate('designation', 'name')
        .populate('appliedBy', 'name email')
        .populate('assignedBy', 'name email')
        .sort({ appliedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      OD.countDocuments(filter)
    ]);

    res.status(200).json({
      success: true,
      count: ods.length,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum) || 1,
      data: ods,
    });
  } catch (error) {
    console.error('Error fetching pending approvals:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch pending approvals',
    });
  }
};

// @desc    Process OD action (approve/reject/forward)
// @route   PUT /api/od/:id/action
// @access  Private (HOD, HR, Admin)
exports.processODAction = async (req, res) => {
  try {
    const {
      action,
      comments,
      classificationDecision,
      halfDayType: authorityHalfDayType,
      consent,
      acknowledgeAttendanceOverlap,
    } = req.body;
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    const userRole = req.user.role;

    // Identify the current active step from the approval chain
    let activeStepIndex = -1;
    let activeStep = null;

    if (od.workflow && od.workflow.approvalChain && od.workflow.approvalChain.length > 0) {
      activeStepIndex = od.workflow.approvalChain.findIndex(step => step.status === 'pending');
      if (activeStepIndex !== -1) {
        activeStep = od.workflow.approvalChain[activeStepIndex];
      }
    }

    // Fallback or validation
    if (!activeStep) {
      if (['approved', 'rejected', 'cancelled'].includes(od.status)) {
        return res.status(400).json({ success: false, error: `OD is already ${od.status}` });
      }
      if (od.workflow.nextApprover) {
        activeStep = { role: od.workflow.nextApprover };
      } else {
        return res.status(400).json({ success: false, error: 'No active approval step found.' });
      }
    }

    const currentApprover = activeStep.role;
    const requiredRole = currentApprover;

    // --- Intermediate Rejection Override Check ---
    if (od.status.endsWith('_rejected') && od.status !== 'rejected') {
      const workflowSettings = await resolveLeaveTypeWorkflowSettings('od', od.division_id?._id || od.division_id);
      const allowHigher = workflowSettings?.workflow?.allowHigherAuthorityToApproveLowerLevels === true;
      if (!allowHigher) {
        return res.status(403).json({
          success: false,
          error: `OD application was rejected by ${od.status.replace('_rejected', '').toUpperCase()}. Overrides are disabled in settings.`,
        });
      }
    }

    // --- Authorization Check (Scoped) ---
    // Use req.scopedUser if available (from middleware), otherwise fetch full User record
    const fullUser = req.scopedUser || await User.findById(req.user.userId || req.user._id);

    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User record not found' });
    }

    // Verify user can perform the action on the record's scope using centralized helper
    // 1. Check if the user's role matches the required role (or is a valid bypass)
    let canProcess = false;
    const isRoleMatch = userRole === requiredRole || (requiredRole === 'final_authority' && userRole === 'hr');
    const isGlobalAdmin = ['super_admin', 'sub_admin'].includes(userRole);

    if (isGlobalAdmin) {
      canProcess = true;
    } else if (requiredRole === 'reporting_manager') {
      // Logic for Reporting Manager (Virtual Role)
      const managers = od.workflow?.reportingManagerIds || [];
      if (managers.includes(fullUser._id.toString())) {
        canProcess = true;
      }
      // Fallback to HOD if user is an HOD for the employee
      if (!canProcess && userRole === 'hod') {
        canProcess = checkJurisdiction(fullUser, od);
      }
    } else if (isRoleMatch) {
      // 2. If roles match, enforce Jurisdictional Check
      canProcess = checkJurisdiction(fullUser, od);
    }

    // 3. Setting: Allow higher authority to approve lower levels
    if (!canProcess && od.workflow && od.workflow.approvalChain && od.workflow.approvalChain.length > 0) {
      const workflowSettings = await resolveLeaveTypeWorkflowSettings('od', od.division_id?._id || od.division_id);
      const allowHigher = workflowSettings?.workflow?.allowHigherAuthorityToApproveLowerLevels === true;
      if (allowHigher) {
        const chain = od.workflow.approvalChain.slice().sort((a, b) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
        const roleOrder = chain.map(s => (s.role || s.stepRole || '').toLowerCase()).filter(Boolean);
        const requiredIdx = roleOrder.indexOf(requiredRole.toLowerCase());
        let userIdx = roleOrder.indexOf(userRole.toLowerCase());
        if (userIdx === -1 && (userRole === 'hr' || userRole === 'super_admin')) userIdx = roleOrder.length;
        if (requiredIdx >= 0 && userIdx >= 0 && userIdx >= requiredIdx) {
          canProcess = true;
          if (['manager', 'hr'].includes(userRole)) {
            canProcess = checkJurisdiction(fullUser, od);
          }
        }
      }
    }

    if (!canProcess) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to process this OD application',
      });
    }

    if (
      !['super_admin', 'sub_admin'].includes(userRole) &&
      ['hod', 'manager', 'hr'].includes(userRole) &&
      fullUser &&
      !checkJurisdiction(fullUser, od)
    ) {
      return res.status(403).json({
        success: false,
        error: 'This request belongs to a previous department/division. The previous org approver must act on it.',
      });
    }

    const historyEntry = {
      step: currentApprover,
      actionBy: req.user._id,
      actionByName: req.user.name,
      actionByRole: userRole,
      comments: comments || '',
      timestamp: new Date(),
    };

    switch (action) {
      case 'approve':
        await assertEmployeeRangeRequestsEditable(
          od.employeeId,
          od.fromDate,
          od.toDate,
          od.emp_no
        );

        // Shortfall / no-roster authority path: every stage must decide half/full + consent
        if (
          isDurationClassifiableOd(od) &&
          od.durationClassification?.requiresAuthorityDecision
        ) {
          if (consent !== true && consent !== 'true') {
            return res.status(400).json({
              success: false,
              error:
                'This OD did not meet the half-day duration threshold (or could not be auto-classified). ' +
                'You must confirm consent and choose half day or full day before approving.',
            });
          }
          const decision =
            classificationDecision === 'full_day' || classificationDecision === 'half_day'
              ? classificationDecision
              : null;
          if (!decision) {
            return res.status(400).json({
              success: false,
              error: 'Select half day or full day for this OD before approving.',
            });
          }

          let attendanceFlags = { attFirst: false, attSecond: false };
          try {
            const { attendanceHalfPresenceFlags } = require('../../attendance/utils/attendanceHalfPresence');
            const dateStr = extractISTComponents(od.fromDate).dateStr;
            const empNoUpper = String(od.emp_no || '').trim().toUpperCase();
            const daily = await AttendanceDaily.findOne({
              date: dateStr,
              employeeNumber: empNoUpper,
            }).lean();
            if (daily) {
              const { getProcessingModeForEmployee } = require('../../attendance/services/processingModeResolutionService');
              const Emp = require('../../employees/model/Employee');
              const empDoc = await Emp.findById(od.employeeId).select('division_id department_id').lean();
              const processingMode = (await getProcessingModeForEmployee(empDoc || {})).mode;
              attendanceFlags = attendanceHalfPresenceFlags(daily, processingMode);
            }
          } catch (attErr) {
            console.warn('[OD] attendance flags for authority decision:', attErr.message);
          }

          const resolved = resolveAuthorityOdDecision(
            attendanceFlags,
            decision,
            authorityHalfDayType || od.halfDayType,
            { acknowledgeAttendanceOverlap: acknowledgeAttendanceOverlap === true || acknowledgeAttendanceOverlap === 'true' }
          );
          if (!resolved.ok) {
            return res.status(400).json({
              success: false,
              error: resolved.errors[0] || 'Invalid half/full day decision',
              suggestedHalfDayType: resolved.suggestedHalfDayType || null,
              warnings: resolved.warnings || [],
            });
          }

          od.odType_extended = resolved.odType_extended;
          od.isHalfDay = resolved.isHalfDay;
          od.halfDayType = resolved.halfDayType;
          od.numberOfDays = resolved.isHalfDay ? 0.5 : 1;
          if (!Array.isArray(od.authorityConsent)) od.authorityConsent = [];
          od.authorityConsent.push({
            stepRole: currentApprover,
            stepOrder: activeStep?.stepOrder ?? activeStepIndex,
            actionBy: req.user._id,
            actionByName: req.user.name,
            actionByRole: userRole,
            decision: resolved.odType_extended,
            halfDayType: resolved.halfDayType,
            consented: true,
            acknowledgeAttendanceOverlap:
              acknowledgeAttendanceOverlap === true || acknowledgeAttendanceOverlap === 'true',
            comments: comments || '',
            warnings: resolved.warnings || [],
            at: new Date(),
          });
          if (od.durationClassification) {
            od.durationClassification.tentative = false;
          }
        }

        // Conflict check for final step or HR
        const isFinishingChain = (activeStepIndex === od.workflow.approvalChain.length - 1);
        const isFinalAuth = (userRole === od.workflow.finalAuthority);

        if (isFinishingChain || isFinalAuth || userRole === 'hr') {
          const { validateODRequest, validateHoursOdAttendance } = require('../../shared/services/conflictValidationService');
          const odOpts =
            String(od.odType_extended || '') === 'hours'
              ? { odType_extended: 'hours', odStartTime: od.odStartTime, odEndTime: od.odEndTime }
              : null;
          const validation = await validateODRequest(
            od.employeeId,
            od.emp_no,
            od.fromDate,
            od.toDate,
            od.isHalfDay || false,
            od.halfDayType || null,
            false,
            od._id,
            odOpts
          );
          if (!validation.isValid) {
            return res.status(400).json({ success: false, error: validation.errors[0] || 'Conflict with approved records' });
          }
          if (odOpts && od.odStartTime && od.odEndTime) {
            const dateStr = extractISTComponents(od.fromDate).dateStr;
            const hoursVal = await validateHoursOdAttendance(od.emp_no, dateStr, od.odStartTime, od.odEndTime);
            if (!hoursVal.isValid) {
              return res.status(400).json({
                success: false,
                error: hoursVal.errors[0] || 'Hour-based OD conflicts with attendance',
              });
            }
          }
        }

        // 2. Process Approval in Chain
        if (activeStepIndex !== -1) {
          const currentStep = od.workflow.approvalChain[activeStepIndex];
          currentStep.status = 'approved';
          currentStep.actionBy = req.user._id;
          currentStep.actionByName = req.user.name;
          currentStep.actionByRole = userRole;
          currentStep.comments = comments;
          currentStep.updatedAt = new Date();
          currentStep.isCurrent = false;

          // Legacy approvals object update
          if (['hod', 'manager', 'hr'].includes(currentStep.role)) {
            if (!od.approvals) od.approvals = {};
            od.approvals[currentStep.role] = { status: 'approved', approvedBy: req.user._id, approvedAt: new Date(), comments };
          }
        }

        // 3. Sequential Travel Logic
        if (isFinishingChain || isFinalAuth) {
          // WORKFLOW COMPLETE
          od.status = 'approved';
          od.workflow.isCompleted = true;
          od.workflow.currentStepRole = 'completed';
          od.workflow.nextApprover = null;
          od.workflow.nextApproverRole = null;
          od.workflow.currentStep = 'completed'; // Legacy
          historyEntry.action = 'approved';
        } else {
          // MOVE TO NEXT DESK
          const nextStep = od.workflow.approvalChain[activeStepIndex + 1];
          nextStep.isCurrent = true;

          od.workflow.isCompleted = false;
          od.workflow.currentStepRole = nextStep.role;
          od.workflow.nextApprover = nextStep.role;
          od.workflow.nextApproverRole = nextStep.role;
          od.workflow.currentStep = nextStep.role; // Legacy

          // Set intermediate status
          if (requiredRole === 'hod') od.status = 'hod_approved';
          else if (requiredRole === 'manager') od.status = 'manager_approved';
          else if (requiredRole === 'hr') od.status = 'hr_approved';
          else od.status = 'pending';

          historyEntry.action = 'approved';
        }
        break;

      case 'reject':
        if (activeStepIndex !== -1) {
          const currentStep = od.workflow.approvalChain[activeStepIndex];
          currentStep.status = 'rejected';
          currentStep.actionBy = req.user._id;
          currentStep.actionByName = req.user.name;
          currentStep.actionByRole = userRole;
          currentStep.comments = comments;
          currentStep.updatedAt = new Date();
          currentStep.isCurrent = false;
        }

        // Legacy Updates
        if (['hod', 'manager', 'hr'].includes(requiredRole)) {
          if (!od.approvals) od.approvals = {};
          od.approvals[requiredRole] = { status: 'rejected', approvedBy: req.user._id, approvedAt: new Date(), comments };
        }

        if (requiredRole === 'hod') od.status = 'hod_rejected';
        else if (requiredRole === 'manager') od.status = 'manager_rejected';
        else if (requiredRole === 'hr') od.status = 'hr_rejected';
        else od.status = 'rejected';

        od.workflow.isCompleted = true;
        od.workflow.currentStepRole = 'completed';
        od.workflow.nextApprover = null;
        historyEntry.action = 'rejected';
        break;

      case 'forward':
        return res.status(400).json({
          success: false,
          error: 'Forward action is disabled. Use Approve or Reject only. Each step must be approved or rejected in sequence.',
        });

      default:
        return res.status(400).json({
          success: false,
          error: 'Invalid action',
        });
    }

    od.workflow.history.push(historyEntry);
    await od.save();

    // Employee history: OD final decision
    try {
      if (action === 'approve' && od.status === 'approved') {
        await EmployeeHistory.create({
          emp_no: od.emp_no,
          event: 'od_approved',
          performedBy: req.user._id,
          performedByName: req.user.name,
          performedByRole: userRole,
          details: {
            odId: od._id,
            fromDate: od.fromDate,
            toDate: od.toDate,
            numberOfDays: od.numberOfDays,
            odType: od.odType,
            odType_extended: od.odType_extended,
          },
          comments: comments && comments.trim()
            ? comments
            : 'OD fully approved; employee will be on official duty for these dates',
        });
      } else if (action === 'reject' && od.status === 'rejected') {
        await EmployeeHistory.create({
          emp_no: od.emp_no,
          event: 'od_rejected',
          performedBy: req.user._id,
          performedByName: req.user.name,
          performedByRole: userRole,
          details: {
            odId: od._id,
            fromDate: od.fromDate,
            toDate: od.toDate,
            numberOfDays: od.numberOfDays,
          },
          comments: comments && comments.trim()
            ? comments
            : 'OD rejected',
        });
      }
    } catch (err) {
      console.error('Failed to log OD approval/rejection history:', err.message);
    }

    // When OD is fully approved, update or create AttendanceDaily for each day in OD range so totalWorkingHours/status/payableShifts reflect OD
    if (action === 'approve' && od.status === 'approved') {
      try {
        console.log('[OD-FLOW] processODAction: OD fully approved', { odId: od._id?.toString(), emp_no: od.emp_no, odType_extended: od.odType_extended, fromDate: od.fromDate, toDate: od.toDate });
        const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
        const empNoRaw = od.emp_no != null ? String(od.emp_no).trim() : '';
        const empNoUpper = empNoRaw.toUpperCase();
        if (!empNoUpper) {
          console.warn('[OD-FLOW] processODAction: no emp_no — skip attendance / CO register updates');
        } else {
        const dateFrom = extractISTComponents(od.fromDate).dateStr;
        const dateTo = extractISTComponents(od.toDate).dateStr;
        const datesToUpdate = getAllDatesInRange(dateFrom, dateTo);
        console.log('[OD-FLOW] processODAction: datesToUpdate (IST)', datesToUpdate, 'hourBased=', od.odType_extended === 'hours');

        // Only touch AttendanceDaily for hour-based OD. Half-day and full-day OD contribute only at monthly summary (no daily create/update).
        for (const attendanceDate of datesToUpdate) {
          const empNoVariants = [...new Set([empNoUpper, empNoRaw, String(od.emp_no)].filter(Boolean))];
          const attendance = await AttendanceDaily.findOne({
            date: attendanceDate,
            employeeNumber: empNoVariants.length ? { $in: empNoVariants } : empNoUpper,
          });

          if (od.odType_extended === 'hours') {
            if (attendance) {
              attendance.odHours = od.durationHours || 0;
              attendance.odDetails = {
                odStartTime: od.odStartTime,
                odEndTime: od.odEndTime,
                durationHours: od.durationHours,
                odType: od.odType_extended,
                odId: od._id,
                approvedAt: new Date(),
                approvedBy: req.user._id,
              };
              await attendance.save();
              console.log(`✅ AttendanceDaily updated (hour-based OD) for ${od.emp_no} on ${attendanceDate}`);
            } else {
              const newDaily = new AttendanceDaily({
                employeeNumber: empNoUpper,
                date: attendanceDate,
                shifts: [],
                odHours: od.durationHours || 0,
                odDetails: {
                  odStartTime: od.odStartTime,
                  odEndTime: od.odEndTime,
                  durationHours: od.durationHours,
                  odType: od.odType_extended,
                  odId: od._id,
                  approvedAt: new Date(),
                  approvedBy: req.user._id,
                },
              });
              await newDaily.save();
              console.log(`✅ AttendanceDaily created (hour-based OD) for ${od.emp_no} on ${attendanceDate}`);
            }
          }
          // Half-day / full-day: do not create or update daily; recalc below will add 0.5/1 to monthly summary for OD-only days
        }

        // Compensatory Off credit: roster HOL/WO, AttendanceDaily HOLIDAY/WEEK_OFF, or OD.isCOEligible (apply-time) on that IST day
        try {
          console.log('[OD-FLOW] processODAction: checking for holiday/week-off CO credit', { isCOEligible: od.isCOEligible });
          const emp = await Employee.findById(od.employeeId)
            .populate('department_id', 'name')
            .populate('designation_id', 'name');

          const halfDayOd = !!(od.isHalfDay || od.odType_extended === 'half_day');

          for (const attendanceDate of datesToUpdate) {
            const qualifies = await dayQualifiesForHolidayWeekOffCo(od, attendanceDate);
            if (!qualifies) {
              console.log(`[OD-FLOW] processODAction: skip CO for ${od.emp_no} ${attendanceDate} (not HOL/WO by roster, attendance, or CO flag)`);
              continue;
            }
            const increment = halfDayOd ? 0.5 : 1;
            console.log(`[OD-FLOW] processODAction: crediting ${increment} CCL for ${od.emp_no} on ${attendanceDate}`);

            if (emp) {
              await leaveRegisterService.addTransaction({
                employeeId: od.employeeId,
                empNo: od.emp_no,
                employeeName: emp.employee_name || 'N/A',
                designation: (emp.designation_id && emp.designation_id.name) || 'N/A',
                department: (emp.department_id && emp.department_id.name) || 'N/A',
                divisionId: emp.division_id,
                departmentId: emp.department_id,
                dateOfJoining: emp.doj || new Date(),
                employmentStatus: emp.is_active ? 'active' : 'inactive',
                leaveType: 'CCL',
                transactionType: 'CREDIT',
                startDate: createISTDate(attendanceDate),
                endDate: createISTDate(attendanceDate),
                days: increment,
                reason: `Compensatory Off for approved OD on holiday/week-off (${attendanceDate})`,
                status: 'APPROVED',
                autoGenerated: true,
                autoGeneratedType: 'OD_HOLIDAY_WO_CO_CREDIT',
                applicationId: od._id,
              });
            }
          }
        } catch (coErr) {
          console.error('[OD-FLOW] processODAction: CO credit failed:', coErr);
        }

        // Explicitly recalc monthly summary so it reflects hour-based OD (shift/day -> PRESENT)
        // Post-save on each daily runs async (setImmediate); this ensures summary is updated in this request
        try {
          console.log('[OD-FLOW] processODAction: calling recalculateOnAttendanceUpdate for', datesToUpdate.length, 'dates');
          const { recalculateOnAttendanceUpdate } = require('../../attendance/services/summaryCalculationService');
          for (const attendanceDate of datesToUpdate) {
            await recalculateOnAttendanceUpdate(empNoUpper, attendanceDate);
          }
          console.log('[OD-FLOW] processODAction: recalc done for all dates');
        } catch (recalcErr) {
          console.error('Error recalculating monthly summary after OD approval:', recalcErr);
        }
        }
      } catch (error) {
        console.error('Error updating AttendanceDaily on OD approval:', error);
      }
    }

    await od.populate([
      {
        path: 'employeeId',
        select: 'first_name last_name emp_no employee_name designation_id',
        populate: { path: 'designation', select: 'name code' },
      },
      { path: 'department', select: 'name' },
    ]);

    notifyWorkflowEvent({
      module: 'od',
      eventType: action === 'approve' ? 'OD_ACTION_APPROVED' : action === 'reject' ? 'OD_ACTION_REJECTED' : 'OD_ACTION_UPDATED',
      record: od,
      actor: req.user,
      title: `OD ${action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Updated'}: ${od?.employeeId?.employee_name || od.emp_no}`,
      message: `${od?.employeeId?.employee_name || od.emp_no}'s OD (${buildODDurationText(od)}, ${buildODDateRangeText(od)}) was ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'updated'} by ${req.user.name} (${req.user.role}). Location: ${buildODLocationText(od)}. Current status: ${od.status}.${comments ? ` Remarks: ${comments}` : ''}`,
      nextApproverRole: od?.workflow?.nextApprover || od?.workflow?.nextApproverRole || null,
      priority: action === 'reject' ? 'high' : 'medium',
    }).catch((err) => console.error('[Notification] OD_ACTION failed:', err.message));

    res.status(200).json({
      success: true,
      message: `OD ${action}ed successfully`,
      data: od,
    });
  } catch (error) {
    console.error('Error processing OD action:', error);
    if (error?.code === 'PAYROLL_BATCH_COMPLETED') {
      return res.status(error.statusCode || 409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        error: error.message,
      });
    }
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to process OD action',
    });
  }
};

// @desc    Revoke OD approval (last workflow step reset; no time window)
// @route   PUT /api/leaves/od/:id/revoke
// @access  Private (HOD, HR, Super Admin)
exports.revokeODApproval = async (req, res) => {
  try {
    const { reason } = req.body;
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    const allowedStatuses = [
      'approved', 'rejected',
      'hod_approved', 'manager_approved', 'hr_approved',
      'hod_rejected', 'manager_rejected', 'hr_rejected'
    ];
    if (!allowedStatuses.includes(od.status)) {
      return res.status(400).json({
        success: false,
        error: 'Only approved or rejected ODs can be revoked',
      });
    }

    const chain = od.workflow?.approvalChain || [];
    if (chain.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No approval chain found',
      });
    }

    // Find the last action taken (either approval or rejection)
    const actionSteps = chain
      .map((s, i) => ({ step: s, index: i }))
      .filter(({ step }) => step.status === 'approved' || step.status === 'rejected');

    const lastAction = actionSteps[actionSteps.length - 1];
    if (!lastAction) {
      return res.status(400).json({
        success: false,
        error: 'No action found to revoke',
      });
    }

    const lastStep = lastAction.step;
    const stepIndex = lastAction.index;
    const updatedAt = lastStep.updatedAt || od.approvals?.[lastStep.role]?.approvedAt || od.approvals?.[lastStep.stepRole]?.approvedAt;

    if (!updatedAt) {
      return res.status(400).json({
        success: false,
        error: 'No timestamp found for the last action',
      });
    }

    const approverId = (lastStep.actionBy?._id || lastStep.actionBy)?.toString();
    const userId = (req.user._id || req.user.userId)?.toString();
    const userRole = req.user.role;

    // Authorization: Original actor OR Super Admin OR HR
    const isOriginalActor = approverId === userId;
    const isHigherAuthority = ['super_admin', 'hr'].includes(userRole);

    if (!isOriginalActor && !isHigherAuthority) {
      return res.status(403).json({
        success: false,
        error: 'Only the person who performed the action or a higher authority can revoke it',
      });
    }

    const stepRole = lastStep.role || lastStep.stepRole;
    const originalStatus = lastStep.status;

    // Reset the step to pending
    lastStep.status = 'pending';
    lastStep.actionBy = undefined;
    lastStep.actionByName = undefined;
    lastStep.actionByRole = undefined;
    lastStep.comments = undefined;
    lastStep.updatedAt = undefined;
    lastStep.isCurrent = true;

    // Also reset any subsequent steps (safety)
    for (let i = stepIndex + 1; i < chain.length; i++) {
      chain[i].isCurrent = false;
      chain[i].status = 'pending';
    }

    if (od.approvals && od.approvals[stepRole]) {
      od.approvals[stepRole] = { status: null, approvedBy: null, approvedAt: null, comments: null };
    }

    od.workflow.currentStepRole = stepRole;
    od.workflow.nextApprover = stepRole;
    od.workflow.nextApproverRole = stepRole;
    od.workflow.currentStep = stepRole;
    od.workflow.isCompleted = false;

    // Recalculate status
    if (stepIndex === 0) {
      od.status = 'pending';
    } else {
      const prevRole = chain[stepIndex - 1]?.role || chain[stepIndex - 1]?.stepRole;
      od.status = prevRole ? `${prevRole}_approved` : 'pending';
    }

    od.workflow.history.push({
      step: stepRole,
      action: 'revoked',
      actionBy: req.user._id,
      actionByName: req.user.name,
      actionByRole: userRole,
      comments: reason || `Action (${originalStatus}) revoked by ${req.user.name}`,
      timestamp: new Date(),
    });

    od.markModified('workflow');
    od.markModified('approvals');
    await od.save();

    // Recalculate monthly summary after revocation, then refresh AttendanceDaily so status/payableShifts drop OD (full-day OD never re-saved the daily on approve).
    try {
      const { recalculateOnAttendanceUpdate } = require('../../attendance/services/summaryCalculationService');
      const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
      const dateFrom = extractISTComponents(od.fromDate).dateStr;
      const dateTo = extractISTComponents(od.toDate).dateStr;
      const empNoUpper = od.emp_no ? String(od.emp_no).toUpperCase() : '';

      if (empNoUpper) {
        for (const attendanceDate of getAllDatesInRange(dateFrom, dateTo)) {
          await recalculateOnAttendanceUpdate(empNoUpper, attendanceDate);
          const att = await AttendanceDaily.findOne({
            employeeNumber: empNoUpper,
            date: attendanceDate,
          });
          if (att) {
            try {
              await att.save();
            } catch (dailyErr) {
              console.error('[OD revoke] AttendanceDaily refresh failed:', attendanceDate, dailyErr.message);
            }
          }
        }
      }
    } catch (recalcErr) {
      console.error('Error recalculating monthly summary after OD revocation:', recalcErr);
    }

    res.status(200).json({
      success: true,
      message: `OD ${originalStatus} revoked successfully`,
      data: od,
    });
  } catch (error) {
    console.error('Error revoking OD action:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to revoke OD action',
    });
  }
};

// @desc    Delete OD (soft delete)
// @route   DELETE /api/od/:id
// @access  Private (Admin)
exports.deleteOD = async (req, res) => {
  try {
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    // Authorization: Admin can delete any, employee can delete their own if pending
    const isAdmin = ['sub_admin', 'super_admin'].includes(req.user.role);
    const isOwner = isOdApplicantOwner(od, req.user);

    if (!isAdmin && !isOwner) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to delete this OD application',
      });
    }

    od.isActive = false;
    await od.save();

    res.status(200).json({
      success: true,
      message: 'OD deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting OD:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to delete OD',
    });
  }
};

// @desc    Update OD outcome (after completion)
// @route   PUT /api/od/:id/outcome
// @access  Private
exports.updateODOutcome = async (req, res) => {
  try {
    const { actualOutcome, travelDetails } = req.body;
    const od = await OD.findById(req.params.id);

    if (!od) {
      return res.status(404).json({
        success: false,
        error: 'OD application not found',
      });
    }

    // Only approved ODs can have outcome updated
    if (od.status !== 'approved') {
      return res.status(400).json({
        success: false,
        error: 'Can only update outcome for approved ODs',
      });
    }

    // Check ownership or admin permission
    const isOwner = isOdApplicantOwner(od, req.user);
    const isAdmin = ['hr', 'sub_admin', 'super_admin'].includes(req.user.role);

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to update this OD outcome',
      });
    }

    if (actualOutcome) od.actualOutcome = actualOutcome;
    if (travelDetails?.actualExpense !== undefined) {
      od.travelDetails = { ...od.travelDetails, actualExpense: travelDetails.actualExpense };
    }

    await od.save();

    res.status(200).json({
      success: true,
      message: 'OD outcome updated successfully',
      data: od,
    });
  } catch (error) {
    console.error('Error updating OD outcome:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to update OD outcome',
    });
  }
};

/**
 * @desc  Manual retro-CCL sync: credit CCL for approved ODs on dates that were
 *        later marked as holiday/week-off in the calendar.
 * @route POST /api/leaves/od/admin/retro-ccl-sync
 * @access super_admin, sub_admin, hr
 * @body  { dates: string[], employeeNumbers?: string[], dryRun?: boolean }
 *        dates:           required — ISO date strings YYYY-MM-DD
 *        employeeNumbers: optional — filter to specific employees; if omitted, all employees
 *        dryRun:          optional — if true, simulate without writing (default: false)
 */
exports.retroCclSync = async (req, res) => {
  try {
    const { dates, employeeNumbers = [], dryRun = false } = req.body || {};

    if (!Array.isArray(dates) || dates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'dates[] array is required (e.g. ["2026-08-15"])',
      });
    }

    // Validate date format
    const invalidDates = dates.filter((d) => !/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')));
    if (invalidDates.length > 0) {
      return res.status(400).json({
        success: false,
        error: `Invalid date format (use YYYY-MM-DD): ${invalidDates.join(', ')}`,
      });
    }

    const { retroSyncForDates } = require('../services/odCclRetroSyncService');
    const result = await retroSyncForDates(
      dates,
      Array.isArray(employeeNumbers) ? employeeNumbers : [],
      Boolean(dryRun)
    );

    return res.status(200).json({
      success: true,
      dryRun: Boolean(dryRun),
      credited: result.credited,
      skipped: result.skipped,
      errors: result.errors,
      details: result.details,
    });
  } catch (error) {
    console.error('[retroCclSync] Error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Retro CCL sync failed',
    });
  }
};
