const EmployeeUpdateApplication = require('../model/EmployeeUpdateApplication');
const Employee = require('../../employees/model/Employee');
const EmployeeHistory = require('../../employees/model/EmployeeHistory');
const Settings = require('../../settings/model/Settings');
const mongoose = require('mongoose');
const {
    promotePermanentFieldsFromDynamic,
    splitUpdatesIntoPermanentAndDynamic,
} = require('../../shared/utils/promotePermanentFieldsFromDynamic');

const PROFILE_FIELD_ALIASES = {
    phone: ['phone_number', 'contact_number'],
    phone_number: ['phone', 'contact_number'],
    contact_number: ['phone', 'phone_number'],
    personal_email: ['email'],
    email: ['personal_email'],
    profilePhoto: ['profile_photo'],
    profile_photo: ['profilePhoto'],
    proposedSalary: ['gross_salary'],
    gross_salary: ['proposedSalary'],
    address: ['present_address'],
    present_address: ['address'],
    employee_group_id: ['employee_group', 'employeeGroupId', 'employeeGroup'],
    employee_group: ['employee_group_id'],
    dob: ['date_of_birth'],
    date_of_birth: ['dob'],
    doj: ['joining_date'],
    joining_date: ['doj'],
    bank_account_no: ['bankAccountNo'],
    bankAccountNo: ['bank_account_no'],
    bank_name: ['bankName'],
    bankName: ['bank_name'],
    bank_place: ['bankPlace'],
    bankPlace: ['bank_place'],
    ifsc_code: ['ifscCode'],
    ifscCode: ['ifsc_code'],
    salary_mode: ['salaryMode'],
    salaryMode: ['salary_mode'],
    second_salary: ['secondSalary'],
    secondSalary: ['second_salary'],
    division_id: ['divisionId', 'division'],
    department_id: ['departmentId', 'department'],
    designation_id: ['designationId', 'designation'],
};

function expandAllowedFields(allowedFields) {
    const set = new Set(allowedFields || []);
    (allowedFields || []).forEach(f => {
        const aliases = PROFILE_FIELD_ALIASES[f];
        if (aliases) {
            aliases.forEach(a => set.add(a));
        }
    });
    return set;
}

/** Frontend / form aliases → Employee root schema keys */
const PROFILE_FIELD_MAPPING = {
    personal_email: 'email',
    phone: 'phone_number',
    date_of_birth: 'dob',
    joining_date: 'doj',
    profile_photo: 'profilePhoto',
    employee_group: 'employee_group_id',
    employeeGroupId: 'employee_group_id',
    employeeGroup: 'employee_group_id',
    bankAccountNo: 'bank_account_no',
    bankName: 'bank_name',
    bankPlace: 'bank_place',
    ifscCode: 'ifsc_code',
    salaryMode: 'salary_mode',
    secondSalary: 'second_salary',
    divisionId: 'division_id',
    departmentId: 'department_id',
    designationId: 'designation_id',
};

/**
 * Apply requestedChanges onto an Employee document with correct permanent vs dynamic routing.
 * Also lifts any permanent fields that were previously stuck only in dynamicFields.
 */
async function applyChangesToEmployee(employee, changes) {
    const lifted = promotePermanentFieldsFromDynamic(employee.toObject({ virtuals: false }));
    const { getPermanentFieldNames } = require('../../employee-applications/services/fieldMappingService');
    const permanentNames = getPermanentFieldNames();

    for (const name of permanentNames) {
        if (
            (employee[name] === undefined || employee[name] === null || employee[name] === '') &&
            lifted[name] !== undefined &&
            lifted[name] !== null &&
            lifted[name] !== ''
        ) {
            employee[name] = lifted[name];
        }
    }

    const { permanentUpdates, dynamicUpdates } = splitUpdatesIntoPermanentAndDynamic(
        changes,
        employee.dynamicFields || {},
        PROFILE_FIELD_MAPPING
    );

    if (Object.keys(permanentUpdates).length > 0) {
        Object.assign(employee, permanentUpdates);
    }

    employee.dynamicFields = dynamicUpdates;
    employee.markModified('dynamicFields');

    if (permanentUpdates.qualifications) {
        employee.markModified('qualifications');
    }

    await employee.save();

    // Sync User model when name/email change on root
    if (permanentUpdates.employee_name || permanentUpdates.email) {
        const User = require('../../users/model/User');
        const userUpdate = {};
        if (permanentUpdates.employee_name) userUpdate.name = permanentUpdates.employee_name;
        if (permanentUpdates.email) userUpdate.email = permanentUpdates.email;

        await User.findOneAndUpdate(
            { employeeRef: employee._id },
            { $set: userUpdate }
        ).catch((err) => console.error('Failed to sync User model:', err));
    }

    return { permanentUpdates, dynamicUpdates };
}

/**
 * @desc    Create an update request (Employee)
 * @route   POST /api/employee-updates
 * @access  Private (Employee)
 */
exports.createRequest = async (req, res) => {
    try {
        const { requestedChanges, comments, type = 'profile' } = req.body;

        // 1. Get the profile update configuration
        const configSetting = await Settings.findOne({ key: 'profile_update_request_config' });
        const config = configSetting?.value || { enabled: false, requestableFields: [], allowQualifications: false };

        if (!config.enabled) {
            return res.status(403).json({
                success: false,
                message: 'Profile update requests are currently disabled by administrator'
            });
        }

        // 2. Validate and filter requested changes
        const filteredChanges = {};
        let hasChanges = false;

        // System fields mapping (for reference, these are some common fields)
        const allowedSystemFields = ['employee_name', 'personal_email', 'phone', 'address', 'blood_group'];

        for (const key in requestedChanges) {
            // Check if the field is allowed either in system fields or dynamic fields
            if (type === 'bank') {
                const bankFields = ['bank_account_no', 'bank_name', 'bank_place', 'ifsc_code', 'salary_mode'];
                if (bankFields.includes(key)) {
                    filteredChanges[key] = requestedChanges[key];
                    hasChanges = true;
                }
            } else if (config.requestableFields.includes(key)) {
                filteredChanges[key] = requestedChanges[key];
                hasChanges = true;
            }
        }

        // Handle qualifications separately if enabled
        if (requestedChanges.qualifications && config.allowQualifications) {
            filteredChanges.qualifications = requestedChanges.qualifications;
            hasChanges = true;
        }

        if (!hasChanges) {
            return res.status(400).json({
                success: false,
                message: 'No valid or allowed fields requested for update'
            });
        }

        // 3. Find the employee record (from body if admin, or from session)
        const query = { $or: [] };
        
        if (req.body.employeeId) {
            // Target specific employee (likely Admin/Manager initiated)
            if (mongoose.Types.ObjectId.isValid(req.body.employeeId)) {
                query.$or.push({ _id: req.body.employeeId });
            } else {
                query.$or.push({ emp_no: req.body.employeeId });
            }
        } else {
            // Self-service (Employee initiated, use session)
            if (req.user?.employeeRef && mongoose.Types.ObjectId.isValid(req.user.employeeRef)) {
                query.$or.push({ _id: req.user.employeeRef });
            }

            // employeeId may contain either ObjectId or emp_no based on auth source
            if (req.user?.employeeId) {
                if (mongoose.Types.ObjectId.isValid(req.user.employeeId)) {
                    query.$or.push({ _id: req.user.employeeId });
                } else {
                    query.$or.push({ emp_no: req.user.employeeId });
                }
            }

            // Backward compatibility with any older middleware payload
            if (req.user?.emp_no) {
                query.$or.push({ emp_no: req.user.emp_no });
            }
        }

        if (query.$or.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No valid employee identification found in request or session'
            });
        }

        const employee = await Employee.findOne(query);
        if (!employee) {
            return res.status(404).json({
                success: false,
                message: 'Employee record not found for the current user'
            });
        }

        // 4. Create the request
        const previousValues = {};
        for (const key in filteredChanges) {
            const actualKey = PROFILE_FIELD_MAPPING[key] || key;
            if (employee[actualKey] !== undefined && employee[actualKey] !== null) {
                previousValues[key] = employee[actualKey];
            } else if (employee.dynamicFields && employee.dynamicFields[actualKey] !== undefined) {
                previousValues[key] = employee.dynamicFields[actualKey];
            } else {
                previousValues[key] = null;
            }
        }

        const request = await EmployeeUpdateApplication.create({
            employeeId: employee._id,
            emp_no: employee.emp_no,
            requestedChanges: filteredChanges,
            previousValues,
            status: 'pending',
            type,
            createdBy: req.user._id,
            comments: comments || ''
        });

        // AUTO-APPROVE: super_admin always bypasses review; others need explicit EMPLOYEES:edit permission
        const requestingUser = await require('../../users/model/User').findById(req.user._id).select('featureControl role');
        const hasEditPermission = requestingUser?.featureControl?.includes('EMPLOYEES:edit');
        const isSuperAdmin = (requestingUser?.role || req.user?.role) === 'super_admin';

        if (hasEditPermission || isSuperAdmin) {
            await applyChangesToEmployee(employee, filteredChanges);

            request.status = 'approved';
            request.approvedBy = req.user._id;
            await request.save();

            return res.status(201).json({
                success: true,
                data: request,
                autoApproved: true,
                message: 'Update applied automatically (Edit permission granted)'
            });
        }

        res.status(201).json({
            success: true,
            data: request,
            message: 'Update request submitted successfully for approval'
        });
    } catch (error) {
        console.error('Error creating update request:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Server error while creating update request'
        });
    }
};

/**
 * @desc    Get all update requests (Superadmin)
 * @route   GET /api/employee-updates
 * @access  Private (Superadmin, Sub Admin)
 */
exports.getRequests = async (req, res) => {
    try {
        const { status } = req.query;
        const query = {};
        if (status) query.status = status;

        if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
            const scopedEmployeeIds = await Employee.find(req.scopeFilter).distinct('_id');
            query.employeeId = { $in: scopedEmployeeIds };
        }

        let requests = await EmployeeUpdateApplication.find(query)
            .populate({
                path: 'employeeId',
                select: 'employee_name profilePhoto emp_no division_id department_id designation_id dynamicFields salaries email phone_number address blood_group qualifications dob doj gender marital_status gross_salary bank_account_no bank_name bank_place ifsc_code pf_number esi_number salary_mode ctcSalary calculatedSalary paidLeaves allottedLeaves casualLeaves sickLeaves maternityLeaves onDutyLeaves compensatoryOffs second_salary is_active leftDate leftReason applyProfessionTax applyESI applyPF applyAttendanceDeduction deductLateIn deductEarlyOut deductPermission deductAbsent',
                populate: [
                    { path: 'division', select: 'name' },
                    { path: 'department', select: 'name' },
                    { path: 'designation', select: 'name' }
                ]
            })
            .populate('createdBy', 'name')
            .sort({ createdAt: -1 })
            .lean();

        const User = require('../../users/model/User');
        const approverUser = await User.findById(req.user._id).select('role profileApprovalConfig').lean();
        const isSuperAdmin = (approverUser?.role || req.user?.role) === 'super_admin';

        if (!isSuperAdmin && approverUser?.profileApprovalConfig && approverUser.profileApprovalConfig.allFields === false) {
            const allowedSet = expandAllowedFields(approverUser.profileApprovalConfig.allowedFields || []);
            requests = requests
                .map((reqDoc) => {
                    const filteredChanges = {};
                    const filteredPrev = {};
                    const changes = reqDoc.requestedChanges || {};
                    const prev = reqDoc.previousValues || {};
                    Object.keys(changes).forEach((k) => {
                        if (allowedSet.has(k)) {
                            filteredChanges[k] = changes[k];
                            if (Object.prototype.hasOwnProperty.call(prev, k)) {
                                filteredPrev[k] = prev[k];
                            }
                        }
                    });
                    return {
                        ...reqDoc,
                        requestedChanges: filteredChanges,
                        previousValues: filteredPrev,
                    };
                })
                .filter((reqDoc) => Object.keys(reqDoc.requestedChanges || {}).length > 0);
        }

        res.json({
            success: true,
            data: requests
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * @desc    Get current user's update requests
 * @route   GET /api/employee-updates/my
 * @access  Private
 */
exports.getMyRequests = async (req, res) => {
    try {
        const { status } = req.query;
        const ownershipFilters = [];

        if (req.user?._id && mongoose.Types.ObjectId.isValid(req.user._id)) {
            ownershipFilters.push({ createdBy: req.user._id });
        }

        if (req.user?.employeeRef && mongoose.Types.ObjectId.isValid(req.user.employeeRef)) {
            ownershipFilters.push({ employeeId: req.user.employeeRef });
        }

        if (req.user?.employeeId) {
            if (mongoose.Types.ObjectId.isValid(req.user.employeeId)) {
                ownershipFilters.push({ employeeId: req.user.employeeId });
            } else {
                ownershipFilters.push({ emp_no: req.user.employeeId });
            }
        }

        if (req.user?.emp_no) {
            ownershipFilters.push({ emp_no: req.user.emp_no });
        }

        if (!ownershipFilters.length) {
            return res.json({
                success: true,
                data: []
            });
        }

        const query = { $or: ownershipFilters };
        if (status) query.status = status;

        const requests = await EmployeeUpdateApplication.find(query)
            .populate({
                path: 'employeeId',
                // IMPORTANT: division/department/designation are virtuals; must include *_id refs for populate.
                // Include fields needed for "meaningful change" detection, same as superadmin modal.
                select: 'employee_name profilePhoto emp_no division_id department_id designation_id dynamicFields salaries email phone_number address blood_group qualifications dob doj gender marital_status gross_salary bank_account_no bank_name bank_place ifsc_code pf_number esi_number salary_mode ctcSalary calculatedSalary paidLeaves allottedLeaves casualLeaves sickLeaves maternityLeaves onDutyLeaves compensatoryOffs second_salary is_active leftDate leftReason applyProfessionTax applyESI applyPF applyAttendanceDeduction deductLateIn deductEarlyOut deductPermission deductAbsent',
                populate: [
                    { path: 'division', select: 'name' },
                    { path: 'department', select: 'name' },
                    { path: 'designation', select: 'name' }
                ]
            })
            .populate('createdBy', 'name email')
            .sort({ updatedAt: -1, createdAt: -1 });

        res.json({
            success: true,
            data: requests
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * @desc    Approve an update request (Superadmin)
 * @route   PUT /api/employee-updates/:id/approve
 * @access  Private (Superadmin)
 */
exports.approveRequest = async (req, res) => {
    try {
        const request = await EmployeeUpdateApplication.findById(req.params.id);
        if (!request) {
            return res.status(404).json({ success: false, message: 'Request not found' });
        }

        if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
            const inScope = await Employee.exists({ $and: [{ _id: request.employeeId }, req.scopeFilter] });
            if (!inScope) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to reject requests outside your data scope'
                });
            }
        }

        if (request.status !== 'pending') {
            return res.status(400).json({ success: false, message: 'Request is already processed' });
        }

        if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
            const inScope = await Employee.exists({ $and: [{ _id: request.employeeId }, req.scopeFilter] });
            if (!inScope) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to approve requests outside your data scope'
                });
            }
        }

        const employee = await Employee.findById(request.employeeId);
        if (!employee) {
            return res.status(404).json({ success: false, message: 'Employee not found' });
        }

        const { selectedFields } = req.body;
        let updates = { ...request.requestedChanges };
        let rejectedUpdates = {};

        // Profile approval field restriction check
        const User = require('../../users/model/User');
        const approverUser = await User.findById(req.user._id).select('role profileApprovalConfig featureControl');
        const isSuperAdmin = (approverUser?.role || req.user?.role) === 'super_admin';

        // If granular approval is requested, filter the changes
        if (selectedFields && Array.isArray(selectedFields)) {
            const filteredUpdates = {};
            const rejectedSubset = {};
            selectedFields.forEach(field => {
                if (updates.hasOwnProperty(field)) {
                    filteredUpdates[field] = updates[field];
                }
            });
            Object.keys(updates).forEach(field => {
                if (!selectedFields.includes(field)) {
                    rejectedSubset[field] = updates[field];
                }
            });
            updates = filteredUpdates;
            rejectedUpdates = rejectedSubset;
        }

        // Validate approver has permission to approve the requested updates
        let unauthorizedUpdates = {};
        if (!isSuperAdmin && approverUser?.profileApprovalConfig && approverUser.profileApprovalConfig.allFields === false) {
            const allowedSet = expandAllowedFields(approverUser.profileApprovalConfig.allowedFields || []);
            const disallowed = Object.keys(updates).filter(f => !allowedSet.has(f));
            if (disallowed.length > 0) {
                return res.status(403).json({
                    success: false,
                    message: `You are not permitted to approve the following field(s): ${disallowed.join(', ')}`
                });
            }

            // Separate fields that were outside scope from intentionally rejected ones
            const unauth = {};
            const rej = {};
            Object.keys(rejectedUpdates).forEach(field => {
                if (!allowedSet.has(field)) {
                    unauth[field] = rejectedUpdates[field];
                } else {
                    rej[field] = rejectedUpdates[field];
                }
            });
            unauthorizedUpdates = unauth;
            rejectedUpdates = rej;
        }

        if (!Object.keys(updates).length) {
            return res.status(400).json({
                success: false,
                message: 'No fields selected for approval'
            });
        }

        // Route permanent schema fields to root; only true custom fields go to dynamicFields
        await applyChangesToEmployee(employee, updates);

        // 3. Log to History with detailed changes
        const historyChanges = Object.keys(updates).map(key => ({
            field: key,
            previous: request.previousValues ? request.previousValues[key] : null,
            current: updates[key]
        }));

        await EmployeeHistory.create({
            emp_no: employee.emp_no,
            event: 'employee_updated',
            performedBy: req.user._id,
            performedByName: req.user.name || null,
            performedByRole: req.user.role || null,
            details: {
                updateRequestId: request._id,
                changes: historyChanges,
                type: 'profile_update_request'
            }
        }).catch(err => console.error('Failed to log history:', err));

        // 4. Update request status and persist approved subset
        const originalPreviousValues = request.previousValues && typeof request.previousValues === 'object'
            ? { ...request.previousValues }
            : null;
        request.requestedChanges = updates;
        if (originalPreviousValues) {
            const approvedPreviousValues = {};
            Object.keys(updates).forEach((key) => {
                approvedPreviousValues[key] = originalPreviousValues[key];
            });
            request.previousValues = approvedPreviousValues;
        }
        request.status = 'approved';
        request.approvedBy = req.user._id;
        await request.save();

        // 5. Persist rejected remainder as a separate request for audit/UI visibility
        if (Object.keys(rejectedUpdates).length > 0) {
            const rejectedPreviousValues = {};
            Object.keys(rejectedUpdates).forEach((key) => {
                rejectedPreviousValues[key] = originalPreviousValues ? originalPreviousValues[key] : null;
            });

            await EmployeeUpdateApplication.create({
                employeeId: request.employeeId,
                emp_no: request.emp_no,
                requestedChanges: rejectedUpdates,
                previousValues: rejectedPreviousValues,
                status: 'rejected',
                type: request.type || 'profile',
                createdBy: request.createdBy,
                approvedBy: req.user._id,
                parentRequestId: request._id,
                comments: request.comments || 'Rejected during partial approval'
            });
        }

        // 6. If any fields were outside approver scope, persist remainder as pending for higher-level review
        if (Object.keys(unauthorizedUpdates).length > 0) {
            const pendingPreviousValues = {};
            Object.keys(unauthorizedUpdates).forEach((key) => {
                pendingPreviousValues[key] = originalPreviousValues ? originalPreviousValues[key] : null;
            });

            await EmployeeUpdateApplication.create({
                employeeId: request.employeeId,
                emp_no: request.emp_no,
                requestedChanges: unauthorizedUpdates,
                previousValues: pendingPreviousValues,
                status: 'pending',
                type: request.type || 'profile',
                createdBy: request.createdBy,
                parentRequestId: request._id,
                comments: (request.comments ? request.comments + ' | ' : '') + 'Pending approval for fields outside previous reviewer scope'
            });
        }

        res.json({
            success: true,
            message: 'Request approved and employee updated'
        });
    } catch (error) {
        console.error('Error approving request:', error);
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * @desc    Reject an update request (Superadmin)
 * @route   PUT /api/employee-updates/:id/reject
 * @access  Private (Superadmin)
 */
exports.rejectRequest = async (req, res) => {
    try {
        const { comments } = req.body;
        const request = await EmployeeUpdateApplication.findById(req.params.id);

        if (!request) {
            return res.status(404).json({ success: false, message: 'Request not found' });
        }

        if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
            const inScope = await Employee.exists({ $and: [{ _id: request.employeeId }, req.scopeFilter] });
            if (!inScope) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to reject requests outside your data scope'
                });
            }
        }

        if (request.status !== 'pending') {
            return res.status(400).json({ success: false, message: 'Request is already processed' });
        }

        if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
            const inScope = await Employee.exists({ $and: [{ _id: request.employeeId }, req.scopeFilter] });
            if (!inScope) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to approve requests outside your data scope'
                });
            }
        }

        request.status = 'rejected';
        request.approvedBy = req.user._id;
        if (comments) request.comments = comments;

        await request.save();

        res.json({
            success: true,
            message: 'Request rejected'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};
