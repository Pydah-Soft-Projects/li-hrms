const Shift = require('../model/Shift');
const Employee = require('../../employees/model/Employee');
const EmployeeGroup = require('../../employees/model/EmployeeGroup');
require('../../departments/model/Department');
require('../../departments/model/Designation');
require('../../departments/model/Division');
const {
  normalizePublicDate,
  buildDailyBiometricMap,
  buildEmployeeShiftMap,
} = require('../../shared/services/publicApiDataService');

/**
 * @desc    Get shifts, employee groups, and daily biometric in/out times via API Key
 * @route   GET /api/shifts/public
 * @access  Public (via x-api-key)
 */
exports.getPublicShifts = async (req, res) => {
  try {
    const allowed = Array.isArray(req.apiClient?.allowedFields) && req.apiClient.allowedFields.length > 0
      ? req.apiClient.allowedFields
      : ['emp_no', 'employee_name', 'status'];

    const dateStr = normalizePublicDate(req.query.date);
    const includeInactive = req.query.includeInactive === 'true';

    const empQuery = {};
    if (!includeInactive) {
      const now = new Date();
      empQuery.is_active = { $ne: false };
      empQuery.$or = [{ leftDate: null }, { leftDate: { $gt: now } }];
    }
    if (req.query.emp_no || req.query.empNo) {
      empQuery.emp_no = String(req.query.emp_no || req.query.empNo).trim().toUpperCase();
    }

    const needsDivision = allowed.some((f) => ['division', 'division_name', 'divisionName', 'division_id'].includes(f));
    const needsDepartment = allowed.some((f) => ['department', 'department_name', 'departmentName', 'department_id', 'dept'].includes(f));
    const needsDesignation = allowed.some((f) => ['designation', 'designation_name', 'designationName', 'designation_id'].includes(f));
    const needsGroup = allowed.some((f) => ['employee_group', 'employeeGroup', 'group', 'group_name', 'groupName', 'employee_group_id'].includes(f));
    const needsShifts = allowed.some((f) => ['shifts', 'shift', 'shift_schedule', 'weekdayShiftSchedule'].includes(f));
    const needsInTime = allowed.some((f) => ['in_time', 'inTime', 'biometrics', 'biometric'].includes(f));
    const needsOutTime = allowed.some((f) => ['out_time', 'outTime', 'biometrics', 'biometric'].includes(f));

    const selectFields = ['emp_no', 'employee_name', 'is_active', 'leftDate', 'weekdayShiftSchedule'];
    if (needsDivision) selectFields.push('division_id');
    if (needsDepartment) selectFields.push('department_id');
    if (needsDesignation) selectFields.push('designation_id');
    if (needsGroup) selectFields.push('employee_group_id');

    let empDbQuery = Employee.find(empQuery).select(selectFields.join(' '));
    if (needsDivision) empDbQuery = empDbQuery.populate('division_id', 'name');
    if (needsDepartment) empDbQuery = empDbQuery.populate('department_id', 'name');
    if (needsDesignation) empDbQuery = empDbQuery.populate('designation_id', 'name');
    if (needsGroup) empDbQuery = empDbQuery.populate('employee_group_id', 'name code');

    const shiftQuery = includeInactive ? {} : { isActive: true };
    const groupQuery = includeInactive ? {} : { isActive: true };

    const [shifts, groups, employees] = await Promise.all([
      Shift.find(shiftQuery)
        .select('name startTime endTime duration payableShifts gracePeriod firstHalf break secondHalf color isActive')
        .sort({ name: 1 })
        .lean(),
      EmployeeGroup.find(groupQuery)
        .select('name code description isActive')
        .sort({ name: 1 })
        .lean(),
      empDbQuery.lean(),
    ]);

    const empNos = employees.map((e) => String(e.emp_no).toUpperCase());
    const [biometricMap, shiftMap] = await Promise.all([
      needsInTime || needsOutTime ? buildDailyBiometricMap(empNos, dateStr) : Promise.resolve(new Map()),
      needsShifts ? buildEmployeeShiftMap(employees, dateStr) : Promise.resolve(new Map()),
    ]);

    const now = new Date();
    const data = employees.map((emp) => {
      const empNoUpper = String(emp.emp_no).toUpperCase();
      const isActive = emp.is_active !== false && (!emp.leftDate || new Date(emp.leftDate) > now);
      const item = {
        _id: emp._id,
        empNo: emp.emp_no,
        emp_no: emp.emp_no,
        employee_name: emp.employee_name,
        name: emp.employee_name,
        isActive,
        status: isActive ? 'Active' : 'Inactive',
      };

      if (needsDivision) {
        const divName = emp.division_id?.name || null;
        item.division = divName;
        item.division_name = divName;
      }
      if (needsDepartment) {
        const deptName = emp.department_id?.name || null;
        item.department = deptName;
        item.department_name = deptName;
      }
      if (needsDesignation) {
        const desigName = emp.designation_id?.name || null;
        item.designation = desigName;
        item.designation_name = desigName;
      }
      if (needsGroup) {
        const groupName = emp.employee_group_id?.name || null;
        const groupCode = emp.employee_group_id?.code || null;
        item.employee_group = groupName;
        item.employee_group_name = groupName;
        item.group = groupName;
        item.group_name = groupName;
        item.group_code = groupCode;
      }
      if (needsShifts) {
        const shiftInfo = shiftMap.get(empNoUpper);
        item.assignedShift = shiftInfo?.assignedShift || null;
        item.weekdaySchedule = shiftInfo?.weekdaySchedule || [];
      }
      if (needsInTime || needsOutTime) {
        const bio = biometricMap.get(empNoUpper);
        item.attendanceDate = dateStr;
        if (needsInTime) {
          item.in_time = bio?.inTime || null;
          item.inTime = bio?.inTime || null;
        }
        if (needsOutTime) {
          item.out_time = bio?.outTime || null;
          item.outTime = bio?.outTime || null;
        }
        item.attendanceStatus = bio?.attendanceStatus || null;
        item.biometricShifts = bio?.shifts || [];
      }

      return item;
    });

    res.status(200).json({
      success: true,
      date: dateStr,
      count: data.length,
      allowedFields: allowed,
      shifts: needsShifts ? shifts : [],
      groups: needsGroup ? groups : [],
      data,
    });
  } catch (error) {
    console.error('Error in getPublicShifts:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};
