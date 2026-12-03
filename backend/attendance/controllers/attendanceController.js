/**
 * Attendance Controller
 * Handles attendance data retrieval and display
 */

const AttendanceRawLog = require('../model/AttendanceRawLog');
const AttendanceDaily = require('../model/AttendanceDaily');
const Employee = require('../../employees/model/Employee');
const Shift = require('../../shifts/model/Shift');
const Leave = require('../../leaves/model/Leave');
const OD = require('../../leaves/model/OD');
const MonthlyAttendanceSummary = require('../model/MonthlyAttendanceSummary');
const { calculateMonthlySummary } = require('../services/summaryCalculationService');
const Settings = require('../../settings/model/Settings');
const { extractISTComponents, getPayrollDateRange } = require('../../shared/utils/dateUtils');
const { buildLeftDuringPeriodOrClause, mergeScopeWithEmployeeClauses } = require('../services/attendanceEmployeeQuery');
const dateCycleService = require('../../leaves/services/dateCycleService');
const {
  getApprovedEsiLeaveForDate,
  sumPunchHours,
  upsertEsiOtForAttendanceDay,
} = require('../../overtime/services/esiLeaveOtService');
const { assertEmployeeNumberDateEditable } = require('../../shared/services/payrollPeriodLockService');
const { reprocessAttendanceForEmployeeDate } = require('../services/attendanceSyncService');
const {
  resolveShiftSegment,
  removeOutLogsForSegment,
  removeInLogsForSegment,
  cleanupCompetingManualOuts,
  buildOutTimeReprocessOptions,
  buildInTimeReprocessOptions,
} = require('../services/attendanceManualEditService');
const { EMP_NO_SORT, EMP_NO_COLLATION } = require('../../shared/utils/employeeSort');

/**
 * Format date to YYYY-MM-DD
 */
const formatDate = (date) => {
  return extractISTComponents(date).dateStr;
};

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isPayrollCompletedLockError = (error) =>
  String(error?.message || '').toLowerCase().includes('payroll batch is completed');
const isAttendanceImmutableError = (error) =>
  String(error?.code || '') === 'ATTENDANCE_DAILY_LOCKED' ||
  String(error?.reason || '') === 'attendance_daily_locked';

function buildAttendanceImmutableError(employeeNumber, date, reason = 'Attendance is locked and cannot be edited') {
  const error = new Error(`${reason} for ${String(employeeNumber).toUpperCase()} on ${date}`);
  error.code = 'ATTENDANCE_DAILY_LOCKED';
  error.reason = 'attendance_daily_locked';
  error.statusCode = 409;
  return error;
}

function assertAttendanceDailyUnlocked(attendanceRecord, employeeNumber, date) {
  if (attendanceRecord?.locked) {
    throw buildAttendanceImmutableError(
      employeeNumber,
      date,
      'Attendance is locked for a completed payroll period'
    );
  }
}

/**
 * @desc    Get attendance records for calendar view
 * @route   GET /api/attendance/calendar
 * @access  Private
 */
exports.getAttendanceCalendar = async (req, res) => {
  try {
    const { employeeNumber, year, month } = req.query;

    if (!employeeNumber) {
      return res.status(400).json({
        success: false,
        message: 'Employee number is required',
      });
    }

    // Default to current month if not provided (IST Aware)
    const { year: curYear, month: curMonth } = extractISTComponents(new Date());
    const targetYear = parseInt(year) || curYear;
    const targetMonth = parseInt(month) || curMonth;

    const pr = await getPayrollDateRange(targetYear, targetMonth);
    const rosterVisibility = buildLeftDuringPeriodOrClause(pr.startDate, pr.endDate);

    // Scope + same roster rule as monthly attendance (incl. left during this payroll month).
    // Do not spread rosterVisibility onto scopeFilter — both use `$or` and would overwrite scope.
    const employee = await Employee.findOne(
      mergeScopeWithEmployeeClauses(req.scopeFilter, [
        { emp_no: employeeNumber.toUpperCase() },
        rosterVisibility,
      ])
    );

    if (!employee) {
      return res.status(403).json({
        success: false,
        message: 'Access denied or employee not found',
      });
    }

    const { getCalendarViewData } = require('../services/attendanceViewService');
    const attendanceMap = await getCalendarViewData(employee, targetYear, targetMonth);

    res.status(200).json({
      success: true,
      data: attendanceMap,
      year: targetYear,
      month: targetMonth,
    });

  } catch (error) {
    console.error('Error fetching attendance calendar:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch attendance calendar',
    });
  }
};

/**
 * @desc    Get attendance records for list view
 * @route   GET /api/attendance/list
 * @access  Private
 */
exports.getAttendanceList = async (req, res) => {
  try {
    const { employeeNumber, startDate, endDate, page = 1, limit = 30 } = req.query;

    if (!employeeNumber) {
      return res.status(400).json({
        success: false,
        message: 'Employee number is required',
      });
    }

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'Start date and end date are required',
      });
    }

    // Scope validation
    const allowedEmployee = await Employee.findOne({
      ...req.scopeFilter,
      emp_no: employeeNumber.toUpperCase()
    });

    if (!allowedEmployee) {
      return res.status(403).json({
        success: false,
        message: 'Access denied or employee not found',
      });
    }

    const query = {
      employeeNumber: employeeNumber.toUpperCase(),
      date: { $gte: startDate, $lte: endDate },
    };

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const records = await AttendanceDaily.find(query)
      .populate('shifts.shiftId', 'name startTime endTime duration')
      .sort({ date: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await AttendanceDaily.countDocuments(query);

    res.status(200).json({
      success: true,
      data: records,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });

  } catch (error) {
    console.error('Error fetching attendance list:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch attendance list',
    });
  }
};

/**
 * @desc    Get available shifts for an employee for a specific date
 * @route   GET /api/attendance/:employeeNumber/:date/available-shifts
 * @access  Private
 */
exports.getAvailableShifts = async (req, res) => {
  try {
    const { employeeNumber, date } = req.params;

    const { getShiftsForEmployee } = require('../../shifts/services/shiftDetectionService');
    const { shifts, source } = await getShiftsForEmployee(employeeNumber, date, { forManualAssignment: true });

    res.status(200).json({
      success: true,
      data: shifts,
      source: source,
    });

  } catch (error) {
    console.error('Error fetching available shifts:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching available shifts',
      error: error.message,
    });
  }
};

/**
 * @desc    Get attendance detail for a specific date
 * @route   GET /api/attendance/detail
 * @access  Private
 */
exports.getAttendanceDetail = async (req, res) => {
  try {
    const { employeeNumber, date } = req.query;

    if (!employeeNumber || !date) {
      return res.status(400).json({
        success: false,
        message: 'Employee number and date are required',
      });
    }

    // Scope validation
    const allowedEmployee = await Employee.findOne({
      ...req.scopeFilter,
      emp_no: employeeNumber.toUpperCase()
    });

    if (!allowedEmployee) {
      return res.status(403).json({
        success: false,
        message: 'Access denied or employee not found',
      });
    }

    const record = await AttendanceDaily.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
    })
      .populate('shifts.shiftId', 'name startTime endTime duration gracePeriod');

    if (!record) {
      return res.status(404).json({
        success: false,
        message: 'Attendance record not found',
      });
    }

    // Also fetch raw logs for that day
    const rawLogs = await AttendanceRawLog.find({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
    }).sort({ timestamp: 1 });

    // Check for OT request (pending or approved) for Convert button logic
    const OT = require('../../overtime/model/OT');
    const Permission = require('../../permissions/model/Permission');
    const otRequest = await OT.findOne({
      employeeId: allowedEmployee._id,
      date: date,
      status: { $in: ['pending', 'approved', 'manager_approved', 'hod_approved'] },
      isActive: true,
    }).select('status otHours source rawOtHours computedOtHours otPolicySnapshot').lean();

    const approvedOt = await OT.findOne({
      employeeId: allowedEmployee._id,
      date: date,
      status: 'approved',
      isActive: true,
    }).select('otHours source rawOtHours computedOtHours otPolicySnapshot').lean();

    const permissionRequests = await Permission.find({
      employeeId: allowedEmployee._id,
      date,
      isActive: true,
      status: { $in: ['pending', 'approved', 'checked_out', 'checked_in'] },
    })
      .select('permissionType permittedEdgeTime permissionStartTime permissionEndTime permissionHours status gateOutTime gateInTime purpose comments')
      .sort({ createdAt: -1 })
      .lean();

    const approvedEsiLeave = await getApprovedEsiLeaveForDate(employeeNumber, date);
    const punchHours = sumPunchHours(record);
    const esiConversion = approvedEsiLeave
      ? {
        leaveId: approvedEsiLeave._id,
        isHalfDay: !!approvedEsiLeave.isHalfDay,
        halfDayType: approvedEsiLeave.halfDayType || null,
        punchHours,
        maxConvertibleHours: punchHours,
        consideredOtHours: Number(otRequest?.otHours) || 0,
        approvedOtHours: Number(approvedOt?.otHours) || 0,
        remainingHoursForAttendance: Math.max(0, (punchHours || 0) - (Number(otRequest?.otHours) || 0)),
      }
      : null;

    const isEsiLeaveDay =
      !!approvedEsiLeave &&
      String(approvedEsiLeave.leaveType || '').trim().toUpperCase() === 'ESI' &&
      !approvedEsiLeave.isHalfDay;

    // Read-only transport pass & bus arrival check for display in Attendance Details card
    let transportValidation = null;
    try {
      const { evaluateTransportLateIn } = require('../../permissions/services/transportLateInValidationService');
      transportValidation = await evaluateTransportLateIn(record);
    } catch (tvErr) {
      console.warn('[AttendanceDetail] Transport validation check skipped:', tvErr.message);
    }
    const maskedRawLogs = isEsiLeaveDay ? [] : rawLogs;
    const maskedShifts = isEsiLeaveDay
      ? (record.shifts || []).map((s) => {
        const shiftObj = typeof s?.toObject === 'function' ? s.toObject() : s;
        return {
          ...shiftObj,
          inTime: null,
          outTime: null,
          punchHours: 0,
        };
      })
      : record.shifts;

    res.status(200).json({
      success: true,
      data: {
        ...record.toObject(),
        status: isEsiLeaveDay ? 'LEAVE' : record.status,
        shifts: maskedShifts,
        totalWorkingHours: isEsiLeaveDay ? 0 : record.totalWorkingHours,
        rawLogs: maskedRawLogs,
        otRequest: otRequest
          ? {
            status: otRequest.status,
            otHours: otRequest.otHours,
            source: otRequest.source || null,
            rawOtHours: Number(otRequest.rawOtHours ?? otRequest.otHours) || 0,
            consideredOtHours: Number(otRequest.computedOtHours ?? otRequest.otHours) || 0,
            otPolicySnapshot: otRequest.otPolicySnapshot || null,
          }
          : null,
        approvedOtHours: Number(approvedOt?.otHours) || 0,
        approvedOtActualHours: Number(approvedOt?.rawOtHours ?? approvedOt?.otHours) || 0,
        approvedOtConsideredHours: Number(approvedOt?.computedOtHours ?? approvedOt?.otHours) || 0,
        approvedEsiLeave: approvedEsiLeave
          ? {
            id: approvedEsiLeave._id,
            leaveType: approvedEsiLeave.leaveType,
            isHalfDay: !!approvedEsiLeave.isHalfDay,
            halfDayType: approvedEsiLeave.halfDayType || null,
          }
          : null,
        esiConversion,
        punchesHiddenDueToEsiLeave: isEsiLeaveDay,
        permissionRequests,
        transportValidation,
        leftDate: allowedEmployee.leftDate || null,
      },
    });

  } catch (error) {
    console.error('Error fetching attendance detail:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch attendance detail',
    });
  }
};

/**
 * @desc    Set ESI half-day OT hours for a date (create/update OT)
 * @route   PUT /api/attendance/:employeeNumber/:date/esi-halfday-ot
 * @access  Private (Manager/HR/Admin/HOD)
 */
exports.setEsiHalfDayOtHours = async (req, res) => {
  try {
    const { employeeNumber, date } = req.params;
    const { otHours } = req.body || {};
    await assertEmployeeNumberDateEditable(employeeNumber, date);

    const allowedEmployee = await Employee.findOne({
      ...req.scopeFilter,
      emp_no: employeeNumber.toUpperCase(),
    });
    if (!allowedEmployee) {
      return res.status(403).json({ success: false, message: 'Access denied or employee not found' });
    }

    const approvedEsiLeave = await getApprovedEsiLeaveForDate(employeeNumber, date);
    if (!approvedEsiLeave) {
      return res.status(400).json({ success: false, message: 'No approved ESI leave found for this date' });
    }
    if (!approvedEsiLeave.isHalfDay) {
      return res.status(400).json({ success: false, message: 'This endpoint is only for half-day ESI leaves' });
    }

    const attendanceRecord = await AttendanceDaily.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date,
    });
    if (!attendanceRecord) {
      return res.status(404).json({ success: false, message: 'Attendance record not found' });
    }

    const punchHours = sumPunchHours(attendanceRecord);
    const parsedOt = Number(otHours);
    if (!Number.isFinite(parsedOt) || parsedOt < 0 || parsedOt > punchHours) {
      return res.status(400).json({
        success: false,
        message: `otHours must be between 0 and ${punchHours}`,
      });
    }

    const result = await upsertEsiOtForAttendanceDay({
      leave: approvedEsiLeave,
      employee: allowedEmployee,
      attendanceRecord,
      date,
      requestedByUserId: req.user?._id || req.user?.userId,
      selectedOtHours: parsedOt,
    });
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: result.message || 'Failed to apply ESI half-day OT conversion',
      });
    }

    return res.status(200).json({
      success: true,
      message: `ESI half-day OT ${result.action} successfully`,
      data: {
        otId: result.data?._id || null,
        otHours: result.otHours,
        punchHours: result.punchHours,
        remainingHoursForAttendance: Math.max(0, (result.punchHours || 0) - (result.otHours || 0)),
      },
    });
  } catch (error) {
    console.error('Error setting ESI half-day OT hours:', error);
    if (isPayrollCompletedLockError(error)) {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to set ESI half-day OT hours',
    });
  }
};

/**
 * @desc    Get all employees with their attendance summary
 * @route   GET /api/attendance/employees
 * @access  Private
 */
exports.getEmployeesWithAttendance = async (req, res) => {
  try {
    const { date, page = 1, limit = 50 } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 50;
    const anchor = date ? new Date(date) : new Date();
    const cycle = await dateCycleService.getPayrollCycleForDate(anchor);
    const ps = extractISTComponents(cycle.startDate).dateStr;
    const pe = extractISTComponents(cycle.endDate).dateStr;
    const rosterVisibility = buildLeftDuringPeriodOrClause(ps, pe);

    const skip = limitNum === -1 ? 0 : (pageNum - 1) * limitNum;

    const employeesFilter = mergeScopeWithEmployeeClauses(req.scopeFilter, [rosterVisibility]);

    let employeeQuery = Employee.find(employeesFilter)
      .select('emp_no employee_name email division_id department_id designation_id doj')
      .populate('division_id', 'name')
      .populate('department_id', 'name')
      .populate('designation_id', 'name')
      .sort(EMP_NO_SORT)
      .collation(EMP_NO_COLLATION);

    if (limitNum !== -1) {
      employeeQuery = employeeQuery.skip(skip).limit(limitNum);
    }

    const employees = await employeeQuery;

    const total = await Employee.countDocuments(employeesFilter);

    // If date provided, get attendance for that date for these SPECIFIC employees
    let attendanceMap = {};
    if (date) {
      const empNos = employees.map(e => e.emp_no);
      const records = await AttendanceDaily.find({
        date,
        employeeNumber: { $in: empNos }
      });
      records.forEach(record => {
        attendanceMap[record.employeeNumber] = record;
      });
    }

    const employeesWithAttendance = employees.map(emp => {
      const no = String(emp.emp_no || '').trim().toUpperCase();
      return {
        ...emp.toObject(),
        attendance: (no && attendanceMap[no]) || null,
      };
    });

    res.status(200).json({
      success: true,
      data: employeesWithAttendance,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: limitNum === -1 ? 1 : Math.ceil(total / limitNum),
      },
    });

  } catch (error) {
    console.error('Error fetching employees with attendance:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch employees with attendance',
    });
  }
};

/**
 * @desc    Get all employees attendance for a month (for table view)
 * @route   GET /api/attendance/monthly
 * @access  Private
 */
exports.getMonthlyAttendance = async (req, res) => {
  try {
    const { year, month } = req.query;

    if (!year || !month) {
      return res.status(400).json({
        success: false,
        message: 'Year and month are required',
      });
    }

    const { fetchMonthlyEmployees } = require('../services/monthlyAttendanceQueryService');
    const ctx = await fetchMonthlyEmployees(req.scopeFilter, req.query);
    const { getMonthlyTableViewData } = require('../services/attendanceViewService');

    const employeesWithAttendance = await getMonthlyTableViewData(
      ctx.employees,
      ctx.targetYear,
      ctx.targetMonth,
      ctx.periodStartStr,
      ctx.periodEndStr,
      { mode: ctx.mode, includeContributingDates: false }
    );

    let evaluationMode = 'combined';
    try {
      const AttendanceDeductionSettings = require('../model/AttendanceDeductionSettings');
      const attDed = await AttendanceDeductionSettings.getActiveSettings();
      if (attDed?.deductionRules?.evaluationMode) {
        evaluationMode = attDed.deductionRules.evaluationMode;
      }
    } catch {
      // default combined
    }

    res.status(200).json({
      success: true,
      data: employeesWithAttendance,
      pagination: {
        total: ctx.totalEmployees,
        page: ctx.pageNum,
        limit: ctx.limitNum,
        totalPages: ctx.limitNum === -1 ? 1 : Math.ceil(ctx.totalEmployees / ctx.limitNum),
      },
      month: ctx.targetMonth,
      year: ctx.targetYear,
      daysInMonth: new Date(ctx.targetYear, ctx.targetMonth, 0).getDate(),
      startDate: ctx.periodStartStr,
      endDate: ctx.periodEndStr,
      mode: ctx.mode,
      evaluationMode,
    });
  } catch (error) {
    console.error('Error fetching monthly attendance:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch monthly attendance',
    });
  }
};

/**
 * @desc    Lazy-load contributingDates for summary column highlights
 * @route   GET /api/attendance/monthly/summary-detail
 * @access  Private
 */
exports.getMonthlySummaryDetail = async (req, res) => {
  try {
    const { employeeId, year, month } = req.query;
    if (!employeeId || !year || !month) {
      return res.status(400).json({
        success: false,
        message: 'employeeId, year, and month are required',
      });
    }

    const allowed = await Employee.findOne({
      ...req.scopeFilter,
      _id: employeeId,
    })
      .select('_id emp_no')
      .lean();

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'Access denied or employee not found',
      });
    }

    const { getMonthlySummaryContributions } = require('../services/attendanceViewService');
    const data = await getMonthlySummaryContributions(employeeId, year, month);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error('Error fetching monthly summary detail:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch summary detail',
    });
  }
};

/**
 * @desc    Export monthly attendance as XLSX (server-side; all matching employees)
 * @route   GET /api/attendance/monthly/export
 * @access  Private
 */
exports.exportMonthlyAttendance = async (req, res) => {
  try {
    const { year, month } = req.query;
    if (!year || !month) {
      return res.status(400).json({
        success: false,
        message: 'Year and month are required',
      });
    }

    const {
      buildEmployeeListQuery,
      buildMonthlyEmployeeFilter,
      resolveMonthlyPeriod,
    } = require('../services/monthlyAttendanceQueryService');
    const { buildMonthlyAttendanceExportBuffer } = require('../services/monthlyAttendanceExportService');

    const targetYear = parseInt(year, 10);
    const targetMonth = parseInt(month, 10);
    const { periodStartStr, periodEndStr, periodStart, periodEnd } = await resolveMonthlyPeriod(
      targetYear,
      targetMonth,
      req.query.startDate,
      req.query.endDate
    );
    const filter = buildMonthlyEmployeeFilter(req.scopeFilter, req.query, periodStart, periodEnd);
    const employees = await buildEmployeeListQuery(filter, { skip: 0, limit: -1 });

    const buffer = await buildMonthlyAttendanceExportBuffer(
      employees,
      targetYear,
      targetMonth,
      periodStartStr,
      periodEndStr
    );

    const monthStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_${monthStr}.xlsx"`
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.send(buffer);
  } catch (error) {
    console.error('Error exporting monthly attendance:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to export monthly attendance',
    });
  }
};

/**
 * @desc    Update outTime for attendance record (for PARTIAL attendance)
 * @route   PUT /api/attendance/:employeeNumber/:date/outtime
 * @access  Private (Super Admin, Sub Admin, HR, HOD)
 */
exports.updateOutTime = async (req, res) => {
  try {
    const { employeeNumber, date } = req.params;
    const { outTime, shiftRecordId } = req.body;
    await assertEmployeeNumberDateEditable(employeeNumber, date);

    const AttendanceSettings = require('../model/AttendanceSettings');
    const attSettings = await AttendanceSettings.getSettings();
    if (attSettings?.featureFlags?.allowOutTimeEditing === false) {
      return res.status(403).json({
        success: false,
        message: 'Out-time editing is disabled by settings.',
      });
    }

    // Restrict to HR/Superadmin/Subadmin
    if (!req.user || (req.user.role !== 'hr' && req.user.role !== 'sub_admin' && req.user.role !== 'super_admin' && req.user.role !== 'superadmin' && req.user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied. Only HR and Admins can edit attendance details.'
      });
    }

    if (!outTime) {
      return res.status(400).json({
        success: false,
        message: 'Out time is required',
      });
    }

    // Get attendance record
    const AttendanceDaily = require('../model/AttendanceDaily');
    const Shift = require('../../shifts/model/Shift');
    const Settings = require('../../settings/model/Settings');

    // Fetch global general settings
    const generalConfig = await Settings.getSettingsByCategory('general');

    const attendanceRecord = await AttendanceDaily.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
    }).populate('shifts.shiftId');

    if (!attendanceRecord) {
      return res.status(404).json({
        success: false,
        message: 'Attendance record not found',
      });
    }
    assertAttendanceDailyUnlocked(attendanceRecord, employeeNumber, date);

    // Ensure we have shifts
    if (!attendanceRecord.shifts || attendanceRecord.shifts.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No shifts found for this attendance record',
      });
    }

    const shiftSegment = resolveShiftSegment(attendanceRecord, shiftRecordId);
    if (!shiftSegment) {
      return res.status(404).json({
        success: false,
        message: shiftRecordId ? 'Shift segment not found' : 'No shift segment available to update',
      });
    }

    // Check if shift has inTime
    if (!shiftSegment.inTime) {
      return res.status(400).json({
        success: false,
        message: 'Shift segment has no in-time',
      });
    }

    // Ensure outTime is a Date object
    let outTimeDate = outTime instanceof Date ? outTime : new Date(outTime);

    if (isNaN(outTimeDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid out time format',
      });
    }

    // Get shift details
    let shiftDetails = shiftSegment.shiftId;
    // If shiftId is just an ID (not populated), fetch it
    if (shiftDetails && !shiftDetails.startTime) {
      shiftDetails = await Shift.findById(shiftSegment.shiftId);
    }

    // Handle overnight logic
    let isOvernightShift = false;
    if (shiftDetails && shiftDetails.startTime && shiftDetails.endTime) {
      const [startH, startM] = shiftDetails.startTime.split(':').map(Number);
      const [endH, endM] = shiftDetails.endTime.split(':').map(Number);
      isOvernightShift = startH > 20 || (endH * 60 + endM) < (startH * 60 + startM);
    }
    // Auto-adjust date if needed (e.g. if outTime is earlier than inTime on same date)
    if (outTimeDate < shiftSegment.inTime && outTimeDate.toDateString() === shiftSegment.inTime.toDateString()) {
      outTimeDate.setDate(outTimeDate.getDate() + 1);
    }
    
    const punchDateStr = attendanceRecord.date;

    // 1. Remove prior OUT raw log(s) for this segment (punch id, exact, or nearby manual)
    await removeOutLogsForSegment(attendanceRecord.employeeNumber, shiftSegment, punchDateStr);

    // 2. Create the new manual OUT log
    await AttendanceRawLog.create({
      employeeNumber: attendanceRecord.employeeNumber,
      timestamp: outTimeDate,
      type: 'OUT',
      source: 'manual',
      date: punchDateStr,
    });

    // 3. Remove stale manual OUT punches that could steal pairing on reprocess
    await cleanupCompetingManualOuts(
      attendanceRecord.employeeNumber,
      shiftSegment.inTime,
      punchDateStr,
      outTimeDate
    );

    attendanceRecord.isEdited = true;

    attendanceRecord.editHistory.push({
      action: 'OUT_TIME_UPDATE',
      modifiedBy: req.user._id,
      modifiedByName: req.user.name,
      modifiedAt: new Date(),
      details: `Out time updated manually to ${outTimeDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}. Triggering full re-processing.`
    });

    await attendanceRecord.save();

    const { manualOverrides } = buildOutTimeReprocessOptions(
      attendanceRecord,
      shiftSegment,
      outTimeDate
    );

    const reprocessResult = await reprocessAttendanceForEmployeeDate(
      attendanceRecord.employeeNumber,
      punchDateStr,
      { manualOverrides }
    );

    if (!reprocessResult.success) {
      return res.status(500).json({
        success: false,
        message: 'Manual log saved but re-processing failed',
        error: reprocessResult.error
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Out time updated and day re-processed successfully',
      data: reprocessResult.dailyRecord
    });
  } catch (error) {
    console.error('Error updating out time:', error);
    if (isPayrollCompletedLockError(error) || isAttendanceImmutableError(error)) {
      return res.status(409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        message: error.message,
      });
    }
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

/**
 * @desc    Manually assign shift to attendance record
 * @route   PUT /api/attendance/:employeeNumber/:date/shift
 * @access  Private (Super Admin, Sub Admin, HR, HOD)
 */
exports.assignShift = async (req, res) => {
  try {
    const { employeeNumber, date } = req.params;
    const { shiftId, shiftRecordId } = req.body;
    await assertEmployeeNumberDateEditable(employeeNumber, date);

    // Restrict to HR/Superadmin/Subadmin
    if (!req.user || (req.user.role !== 'hr' && req.user.role !== 'sub_admin' && req.user.role !== 'super_admin' && req.user.role !== 'superadmin' && req.user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied. Only HR and Admins can assign shifts.'
      });
    }

    if (!shiftId) {
      return res.status(400).json({
        success: false,
        message: 'Shift ID is required',
      });
    }

    // Get attendance record
    const AttendanceDaily = require('../model/AttendanceDaily');
    const Shift = require('../../shifts/model/Shift');

    const attendanceRecord = await AttendanceDaily.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
    });

    if (!attendanceRecord) {
      return res.status(404).json({
        success: false,
        message: 'Attendance record not found',
      });
    }
    assertAttendanceDailyUnlocked(attendanceRecord, employeeNumber, date);

    // Verify shift exists
    const shift = await Shift.findById(shiftId);
    if (!shift) {
      return res.status(404).json({
        success: false,
        message: 'Shift not found',
      });
    }

    // Delete ConfusedShift if it exists for this date
    const ConfusedShift = require('../../shifts/model/ConfusedShift');
    const confusedShift = await ConfusedShift.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
      status: 'pending',
    });

    if (confusedShift) {
      confusedShift.status = 'resolved';
      confusedShift.assignedShiftId = shiftId;
      confusedShift.reviewedBy = req.user?.userId || req.user?._id;
      confusedShift.reviewedAt = new Date();
      await confusedShift.save();
    }

    // Multi-shift primary override: do NOT create/update PreScheduledShift.
    // Instead, force the shift on the selected segment during reprocess.
    // This makes \"Change shift\" act as the primary for that segment/day in multi-shift mode.
    let segmentIndex = 0;
    if (shiftRecordId && attendanceRecord.shifts?.length) {
      const sorted = [...attendanceRecord.shifts].sort((a, b) => {
        const n = (a.shiftNumber || 0) - (b.shiftNumber || 0);
        if (n !== 0) return n;
        return new Date(a.inTime || 0) - new Date(b.inTime || 0);
      });
      segmentIndex = Math.max(0, sorted.findIndex((s) => String(s._id) === String(shiftRecordId)));
    }

    // Mark as manually edited
    if (!attendanceRecord.source) attendanceRecord.source = [];
    if (!attendanceRecord.source.includes('manual')) {
      attendanceRecord.source.push('manual');
    }
    // --- NEW APPROACH: Trigger Full Re-Processing ---
    
    // 1. Set isEdited to true (now used for UI tracking only, not locking)
    attendanceRecord.isEdited = true;

    attendanceRecord.editHistory.push({
      action: 'SHIFT_CHANGE',
      modifiedBy: req.user?._id || req.user?.userId,
      modifiedByName: req.user.name,
      modifiedAt: new Date(),
      details: `Changed shift to ${shift.name}. Triggering full re-processing.`
    });

    // 2. Save flags and history
    await attendanceRecord.save();

    // 3. Trigger full system re-processing with a forced shift override (segment-level)
    const reprocessResult = await reprocessAttendanceForEmployeeDate(
      attendanceRecord.employeeNumber,
      attendanceRecord.date,
      {
        shiftEdit: {
          segmentIndex,
          shiftId,
        },
      }
    );

    if (!reprocessResult.success) {
      return res.status(500).json({
        success: false,
        message: 'Shift override saved but re-processing failed',
        error: reprocessResult.error
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Shift assigned and day re-processed successfully',
      data: reprocessResult.dailyRecord
    });
  } catch (error) {
    console.error('Error assigning shift:', error);
    if (isPayrollCompletedLockError(error) || isAttendanceImmutableError(error)) {
      return res.status(409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        message: error.message,
      });
    }
    res.status(500).json({
      success: false,
      message: 'Error assigning shift',
      error: error.message,
    });
  }
};

/**
 * @desc    Get recent live activity feed for dashboard
 * @route   GET /api/attendance/activity/recent
 * @access  Private
 */
exports.getRecentActivity = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // 1. Determine Scope & Filter
    let logQuery = {};

    // If we have a specific scope filter (Division/HR/HOD/Emp)
    if (req.scopeFilter && Object.keys(req.scopeFilter).length > 0) {
      // Find allowed Employee Numbers
      const allowedEmployees = await Employee.find(req.scopeFilter).select('emp_no').lean();
      const allowedEmpNos = allowedEmployees.map(e => e.emp_no);

      if (allowedEmpNos.length === 0) {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: { page: parseInt(page), limit: parseInt(limit), total: 0, totalPages: 0 }
        });
      }
      logQuery.employeeNumber = { $in: allowedEmpNos };
    }

    // 2. Fetch Recent Logs (Paginated)
    const rawLogs = await AttendanceRawLog.find(logQuery)
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await AttendanceRawLog.countDocuments(logQuery);

    if (rawLogs.length === 0) {
      return res.status(200).json({
        success: true,
        data: [],
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit))
        }
      });
    }

    // 3. Hydrate Data
    const uniqueEmpNos = [...new Set(rawLogs.map(l => l.employeeNumber))];

    const employeesInfo = await Employee.find({ emp_no: { $in: uniqueEmpNos } })
      .select('emp_no employee_name department_id designation_id')
      .populate('department_id', 'name')
      .populate('designation_id', 'name')
      .lean();

    const empMap = {};
    employeesInfo.forEach(e => { empMap[e.emp_no] = e; });

    const dailyMap = {};
    const relevantDates = [...new Set(rawLogs.map(l => ({ emp: l.employeeNumber, date: l.date })))];

    const dailyQuery = {
      $or: relevantDates.map(i => ({ employeeNumber: i.emp, date: i.date }))
    };

    if (relevantDates.length > 0) {
      const dailyRecords = await AttendanceDaily.find(dailyQuery)
        .select('employeeNumber date shiftId status')
        .populate('shiftId', 'name startTime endTime')
        .lean();

      dailyRecords.forEach(d => {
        dailyMap[`${d.employeeNumber}_${d.date}`] = d;
      });
    }

    // 4. Assemble Response
    const activityFeed = rawLogs.map(log => {
      const emp = empMap[log.employeeNumber] || {};
      const daily = dailyMap[`${log.employeeNumber}_${log.date}`] || {};
      const shift = daily.shiftId || {};

      return {
        _id: log._id,
        timestamp: log.timestamp,
        employee: {
          name: emp.employee_name || 'Unknown',
          number: log.employeeNumber,
          department: emp.department_id?.name || '-',
          designation: emp.designation_id?.name || '-'
        },
        punch: {
          type: log.type,
          subType: log.subType,
          deviceId: log.deviceId || log.rawData?.deviceId || null,
          deviceName: log.deviceName || log.rawData?.deviceName || null,
          device: log.deviceName || log.rawData?.deviceName || log.deviceId || log.rawData?.deviceId || '—'
        },
        shift: {
          name: shift.name || 'Detecting...',
          startTime: shift.startTime,
          endTime: shift.endTime
        },
        status: daily.status || 'PROCESSING'
      };
    });

    res.status(200).json({
      success: true,
      data: activityFeed,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit))
      }
    });

  } catch (error) {
    console.error('Error fetching recent activity:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch activity feed'
    });
  }
};

/**
 * @desc    Update inTime for attendance record (manual correction)
 * @route   PUT /api/attendance/:employeeNumber/:date/intime
 * @access  Private (Super Admin, HR)
 */
exports.updateInTime = async (req, res) => {
  try {
    const { employeeNumber, date } = req.params;
    const { inTime, shiftRecordId } = req.body;
    await assertEmployeeNumberDateEditable(employeeNumber, date);

    const AttendanceSettings = require('../model/AttendanceSettings');
    const attSettings = await AttendanceSettings.getSettings();
    if (attSettings?.featureFlags?.allowInTimeEditing === false) {
      return res.status(403).json({
        success: false,
        message: 'In-time editing is disabled by settings.',
      });
    }

    if (!req.user || (req.user.role !== 'hr' && req.user.role !== 'sub_admin' && req.user.role !== 'super_admin' && req.user.role !== 'superadmin' && req.user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied. Only HR and Admins can edit attendance details.',
      });
    }

    if (!inTime) {
      return res.status(400).json({
        success: false,
        message: 'In Time is required',
      });
    }

    const attendanceRecord = await AttendanceDaily.findOne({
      employeeNumber: employeeNumber.toUpperCase(),
      date: date,
    });

    if (!attendanceRecord) {
      return res.status(404).json({
        success: false,
        message: 'Attendance record not found',
      });
    }
    assertAttendanceDailyUnlocked(attendanceRecord, employeeNumber, date);

    if (!attendanceRecord.shifts || attendanceRecord.shifts.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No shifts found for this attendance record',
      });
    }

    const shiftSegment = resolveShiftSegment(attendanceRecord, shiftRecordId);
    if (!shiftSegment) {
      return res.status(404).json({
        success: false,
        message: shiftRecordId ? 'Shift segment not found' : 'No shift segment available to update',
      });
    }

    const newInTime = new Date(inTime);
    if (isNaN(newInTime.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid in time format',
      });
    }

    if (!attendanceRecord.source) attendanceRecord.source = [];
    if (!attendanceRecord.source.includes('manual')) {
      attendanceRecord.source.push('manual');
    }

    const punchDateStr = attendanceRecord.date;

    await removeInLogsForSegment(attendanceRecord.employeeNumber, shiftSegment, punchDateStr);

    await AttendanceRawLog.create({
      employeeNumber: attendanceRecord.employeeNumber,
      timestamp: newInTime,
      type: 'IN',
      source: 'manual',
      date: punchDateStr,
    });

    attendanceRecord.isEdited = true;

    attendanceRecord.editHistory.push({
      action: 'IN_TIME_UPDATE',
      modifiedBy: req.user?._id || req.user?.userId,
      modifiedByName: req.user.name,
      modifiedAt: new Date(),
      details: `In time updated manually to ${newInTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}. Triggering full re-processing.`,
    });

    await attendanceRecord.save();

    const { manualOverrides } = buildInTimeReprocessOptions(
      attendanceRecord,
      shiftSegment,
      newInTime
    );

    const reprocessResult = await reprocessAttendanceForEmployeeDate(
      attendanceRecord.employeeNumber,
      punchDateStr,
      { manualOverrides }
    );

    if (!reprocessResult.success) {
      return res.status(500).json({
        success: false,
        message: 'Manual log saved but re-processing failed',
        error: reprocessResult.error
      });
    }

    return res.status(200).json({
      success: true,
      message: 'In time updated and day re-processed successfully',
      data: reprocessResult.dailyRecord
    });

  } catch (error) {
    console.error('Error updating in-time:', error);
    if (isPayrollCompletedLockError(error) || isAttendanceImmutableError(error)) {
      return res.status(409).json({
        success: false,
        code: error.code,
        reason: error.reason,
        message: error.message,
      });
    }
    res.status(500).json({
      success: false,
      message: 'Error updating in-time',
      error: error.message,
    });
  }
};
