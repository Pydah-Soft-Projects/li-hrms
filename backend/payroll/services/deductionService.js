const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
const Permission = require('../../permissions/model/Permission');
const DepartmentSettings = require('../../departments/model/DepartmentSettings');
const PermissionDeductionSettings = require('../../permissions/model/PermissionDeductionSettings');
const AttendanceDeductionSettings = require('../../attendance/model/AttendanceDeductionSettings');
const AllowanceDeductionMaster = require('../../allowances-deductions/model/AllowanceDeductionMaster');
const cacheService = require('../../shared/services/cacheService');
const dateCycleService = require('../../leaves/services/dateCycleService');
const { extractISTComponents, getAllDatesInRange } = require('../../shared/utils/dateUtils');
const { resolveDayLateEarlyWaiver } = require('../../shared/utils/hoursOdOverlapUtils');

/**
 * Deduction Calculation Service
 * Handles all types of deductions: attendance, permission, leave, and other deductions
 */

/**
 * Get resolved permission deduction rules
 * @param {String} departmentId - Department ID
 * @returns {Object} Resolved rules
 */
async function getResolvedPermissionDeductionRules(departmentId, divisionId = null) {
  try {
    const cacheKey = `settings:deduction:permission:dept:${departmentId}:div:${divisionId || 'none'}`;
    let resolved = await cacheService.get(cacheKey);
    console.log('resolved', resolved);
    if (resolved) return resolved;

    const deptSettings = await DepartmentSettings.getByDeptAndDiv(departmentId, divisionId);
    const globalSettings = await PermissionDeductionSettings.getActiveSettings();

    resolved = {
      freeAllowedPerMonth: deptSettings?.permissions?.deductionRules?.freeAllowedPerMonth ?? globalSettings?.deductionRules?.freeAllowedPerMonth ?? null,
      countThreshold: deptSettings?.permissions?.deductionRules?.countThreshold ?? globalSettings?.deductionRules?.countThreshold ?? null,
      deductionType: deptSettings?.permissions?.deductionRules?.deductionType ?? globalSettings?.deductionRules?.deductionType ?? null,
      deductionDays: deptSettings?.permissions?.deductionRules?.deductionDays ?? globalSettings?.deductionRules?.deductionDays ?? null,
      deductionAmount: deptSettings?.permissions?.deductionRules?.deductionAmount ?? globalSettings?.deductionRules?.deductionAmount ?? null,
      minimumDuration: deptSettings?.permissions?.deductionRules?.minimumDuration ?? globalSettings?.deductionRules?.minimumDuration ?? null,
      calculationMode: deptSettings?.permissions?.deductionRules?.calculationMode ?? globalSettings?.deductionRules?.calculationMode ?? null,
    };

    await cacheService.set(cacheKey, resolved, 300);
    console.log(' after cache resolved', resolved);
    return resolved;
  } catch (error) {
    console.error('Error getting resolved permission deduction rules:', error);
    return {
      freeAllowedPerMonth: null,
      countThreshold: null,
      deductionType: null,
      deductionDays: null,
      deductionAmount: null,
      minimumDuration: null,
      calculationMode: null,
    };
  }
}

/**
 * Get resolved attendance deduction rules
 * @param {String} departmentId - Department ID
 * @returns {Object} Resolved rules
 */
async function getResolvedAttendanceDeductionRules(departmentId, divisionId = null) {
  try {
    const cacheKey = `settings:deduction:attendance:dept:${departmentId}:div:${divisionId || 'none'}`;
    let resolved = await cacheService.get(cacheKey);
    console.log('resolved', resolved);
    if (resolved) return resolved;

    const deptSettings = await DepartmentSettings.getByDeptAndDiv(departmentId, divisionId);
    const globalSettings = await AttendanceDeductionSettings.getActiveSettings();

    resolved = {
      evaluationMode: deptSettings?.attendance?.deductionRules?.evaluationMode ?? globalSettings?.deductionRules?.evaluationMode ?? 'combined',
      freeAllowedPerMonth: deptSettings?.attendance?.deductionRules?.freeAllowedPerMonth ?? globalSettings?.deductionRules?.freeAllowedPerMonth ?? null,
      combinedCountThreshold: deptSettings?.attendance?.deductionRules?.combinedCountThreshold ?? globalSettings?.deductionRules?.combinedCountThreshold ?? null,
      freeLateInsPerMonth: deptSettings?.attendance?.deductionRules?.freeLateInsPerMonth ?? globalSettings?.deductionRules?.freeLateInsPerMonth ?? null,
      lateCountThreshold: deptSettings?.attendance?.deductionRules?.lateCountThreshold ?? globalSettings?.deductionRules?.lateCountThreshold ?? null,
      freeEarlyOutsPerMonth: deptSettings?.attendance?.deductionRules?.freeEarlyOutsPerMonth ?? globalSettings?.deductionRules?.freeEarlyOutsPerMonth ?? null,
      earlyCountThreshold: deptSettings?.attendance?.deductionRules?.earlyCountThreshold ?? globalSettings?.deductionRules?.earlyCountThreshold ?? null,
      deductionType: deptSettings?.attendance?.deductionRules?.deductionType ?? globalSettings?.deductionRules?.deductionType ?? null,
      deductionDays: deptSettings?.attendance?.deductionRules?.deductionDays ?? globalSettings?.deductionRules?.deductionDays ?? null,
      deductionAmount: deptSettings?.attendance?.deductionRules?.deductionAmount ?? globalSettings?.deductionRules?.deductionAmount ?? null,
      minimumDuration: deptSettings?.attendance?.deductionRules?.minimumDuration ?? globalSettings?.deductionRules?.minimumDuration ?? null,
      calculationMode: deptSettings?.attendance?.deductionRules?.calculationMode ?? globalSettings?.deductionRules?.calculationMode ?? null,
    };

    await cacheService.set(cacheKey, resolved, 300);
    console.log(' after cache resolved', resolved);
    return resolved;
  } catch (error) {
    console.error('Error getting resolved attendance deduction rules:', error);
    return {
      evaluationMode: 'combined',
      freeAllowedPerMonth: null,
      combinedCountThreshold: null,
      freeLateInsPerMonth: null,
      lateCountThreshold: null,
      freeEarlyOutsPerMonth: null,
      earlyCountThreshold: null,
      deductionType: null,
      deductionDays: null,
      deductionAmount: null,
      minimumDuration: null,
      calculationMode: null,
    };
  }
}

/**
 * Calculate days to deduct based on deduction type
 * @param {Number} multiplier - Multiplier from calculation
 * @param {Number} remainder - Remainder from calculation
 * @param {Number} threshold - Count threshold
 * @param {String} deductionType - 'half_day', 'full_day', 'custom_days', or 'custom_amount'
 * @param {Number} deductionDays - Custom days per unit if type is 'custom_days'
 * @param {Number} customAmount - Custom amount if type is 'custom_amount'
 * @param {Number} perDayBasicPay - Per day basic pay for custom amount conversion
 * @param {String} calculationMode - 'proportional' or 'floor'
 * @returns {Number} Days to deduct
 */
function calculateDaysToDeduct(multiplier, remainder, threshold, deductionType, deductionDays, customAmount, perDayBasicPay, calculationMode) {
  let days = 0;

  if (deductionType === 'half_day') {
    days = multiplier * 0.5;
    if (calculationMode === 'proportional' && remainder > 0 && threshold > 0) {
      days += (remainder / threshold) * 0.5;
    }
  } else if (deductionType === 'full_day') {
    days = multiplier * 1;
    if (calculationMode === 'proportional' && remainder > 0 && threshold > 0) {
      days += (remainder / threshold) * 1;
    }
  } else if (deductionType === 'custom_days' && deductionDays != null && deductionDays > 0) {
    days = multiplier * deductionDays;
    if (calculationMode === 'proportional' && remainder > 0 && threshold > 0) {
      days += (remainder / threshold) * deductionDays;
    }
  } else if (deductionType === 'custom_amount' && customAmount && perDayBasicPay > 0) {
    const amountPerThreshold = customAmount;
    days = (multiplier * amountPerThreshold) / perDayBasicPay;
    if (calculationMode === 'proportional' && remainder > 0 && threshold > 0) {
      days += ((remainder / threshold) * amountPerThreshold) / perDayBasicPay;
    }
  }

  return Math.round(days * 100) / 100; // Round to 2 decimals
}

/**
 * Calculate attendance deduction (late-ins + early-outs + absent extra).
 * Respects employee flags: applyAttendanceDeduction (master), deductLateIn, deductEarlyOut, deductAbsent (default true = apply).
 * @param {String} employeeId - Employee ID
 * @param {String} month - Payroll month label YYYY-MM (same as PayRegisterSummary / summary; for custom cycles this is the cycle end month)
 * @param {String} departmentId - Department ID
 * @param {Number} perDayBasicPay - Per day basic pay
 * @param {String|null} divisionId - Division ID for rules
 * @param {Object} [options] - Optional: { absentDays, enableAbsentDeduction, lopDaysPerAbsent, employee, ignorePayRegisterSummary, ignoreMonthlySummary, forceRecalculate, periodStartDateStr, periodEndDateStr }.
 *   employee: { applyAttendanceDeduction, deductLateIn, deductEarlyOut, deductAbsent }.
 *   ignorePayRegisterSummary: when true, never read stored PayRegisterSummary policy snapshot (used while recalculating that register).
 *   usePayRegisterLateEarlyCounts + payRegisterLateInsCount / payRegisterEarlyOutsCount: when true, late/early instance counts come from the pay register grid (totals), not AttendanceDaily — required so edits on the pay register affect policy deduction.
 *   ignoreMonthlySummary: when true, never read MonthlyAttendanceSummary (used while recalculating that summary).
 *   forceRecalculate: when true, skip stored pay register + monthly summary snapshots.
 * @param {Object} [options] - Optional: { absentDays, enableAbsentDeduction, lopDaysPerAbsent, employee, periodStartDateStr, periodEndDateStr, forceRecalculate }.
 *   When periodStartDateStr + periodEndDateStr (YYYY-MM-DD IST) are set, late/early counts use AttendanceDaily in that inclusive range. Otherwise the range is resolved from `month` using payroll cycle settings (not calendar month).
 *   employee: { applyAttendanceDeduction, deductLateIn, deductEarlyOut, deductAbsent }.
 * @returns {Object} Attendance deduction result
 */
async function calculateAttendanceDeduction(employeeId, month, departmentId, perDayBasicPay, divisionId = null, options = {}) {
  try {
    const employee = options && options.employee != null ? options.employee : null;
    const applyAttendanceDeduction = employee == null || (employee && employee.applyAttendanceDeduction !== false);
    if (!applyAttendanceDeduction) {
      return {
        attendanceDeduction: 0,
        breakdown: {
          evaluationMode: 'combined',
          lateInsCount: 0,
          earlyOutsCount: 0,
          combinedCount: 0,
          freeAllowedPerMonth: 0,
          freeLateInsPerMonth: null,
          freeEarlyOutsPerMonth: null,
          effectiveCount: 0,
          effectiveLateCount: 0,
          effectiveEarlyCount: 0,
          lateDaysDeducted: 0,
          earlyDaysDeducted: 0,
          daysDeducted: 0,
          lateEarlyDaysDeducted: 0,
          absentExtraDays: 0,
          absentDays: 0,
          lopDaysPerAbsent: null,
          deductionType: null,
          calculationMode: null,
        },
      };
    }

    const skipStoredPayRegister =
      options.ignorePayRegisterSummary === true || options.forceRecalculate === true;
    if (!skipStoredPayRegister) {
      try {
        const PayRegisterSummary = require('../../pay-register/model/PayRegisterSummary');
        const prDoc = await PayRegisterSummary.findOne({ employeeId, month })
          .select('attendanceDeductionBreakdown totalAttendanceDeductionDays attendanceDeductionCalculatedAt')
          .lean();
        const hasPrDed =
          prDoc &&
          prDoc.attendanceDeductionCalculatedAt != null &&
          prDoc.attendanceDeductionBreakdown != null &&
          typeof prDoc.attendanceDeductionBreakdown === 'object';
        if (hasPrDed) {
          const br = prDoc.attendanceDeductionBreakdown;
          const rawDays =
            br.daysDeducted != null && br.daysDeducted !== ''
              ? Number(br.daysDeducted)
              : Number(prDoc.totalAttendanceDeductionDays) || 0;
          const safeDays = Number.isFinite(rawDays) ? Math.max(0, rawDays) : 0;
          const attendanceDeduction = Math.round(safeDays * perDayBasicPay * 100) / 100;
          return {
            attendanceDeduction,
            breakdown: {
              evaluationMode: br.evaluationMode != null ? String(br.evaluationMode) : 'combined',
              lateInsCount: Number(br.lateInsCount) || 0,
              earlyOutsCount: Number(br.earlyOutsCount) || 0,
              combinedCount: Number(br.combinedCount) || 0,
              freeAllowedPerMonth: Number(br.freeAllowedPerMonth) || 0,
              freeLateInsPerMonth: br.freeLateInsPerMonth != null ? Number(br.freeLateInsPerMonth) : null,
              freeEarlyOutsPerMonth: br.freeEarlyOutsPerMonth != null ? Number(br.freeEarlyOutsPerMonth) : null,
              effectiveCount: Number(br.effectiveCount) || 0,
              effectiveLateCount: Number(br.effectiveLateCount) || 0,
              effectiveEarlyCount: Number(br.effectiveEarlyCount) || 0,
              lateDaysDeducted: Number(br.lateDaysDeducted) || 0,
              earlyDaysDeducted: Number(br.earlyDaysDeducted) || 0,
              daysDeducted: safeDays,
              lateEarlyDaysDeducted: Number(br.lateEarlyDaysDeducted) || 0,
              absentExtraDays: Number(br.absentExtraDays) || 0,
              absentDays: Number(br.absentDays) || 0,
              lopDaysPerAbsent: br.lopDaysPerAbsent != null ? Number(br.lopDaysPerAbsent) : null,
              deductionType: br.deductionType != null ? String(br.deductionType) : null,
              calculationMode: br.calculationMode != null ? String(br.calculationMode) : null,
            },
          };
        }
      } catch (e) {
        console.warn('[Deduction] PayRegisterSummary policy snapshot read failed, falling back:', e.message);
      }
    }

    const skipStoredMonthlySummary =
      options.ignoreMonthlySummary === true || options.forceRecalculate === true;
    if (!skipStoredMonthlySummary) {
      try {
        const MonthlyAttendanceSummary = require('../../attendance/model/MonthlyAttendanceSummary');
        const mas = await MonthlyAttendanceSummary.findOne({ employeeId, month }).lean();
        const hasFullSummary =
          mas &&
          mas.contributingDates != null &&
          typeof mas.contributingDates === 'object' &&
          mas.attendanceDeductionBreakdown != null &&
          typeof mas.attendanceDeductionBreakdown === 'object';
        if (hasFullSummary) {
          const br = mas.attendanceDeductionBreakdown;
          const rawDays =
            br.daysDeducted != null && br.daysDeducted !== ''
              ? Number(br.daysDeducted)
              : Number(mas.totalAttendanceDeductionDays) || 0;
          const safeDays = Number.isFinite(rawDays) ? Math.max(0, rawDays) : 0;
          const attendanceDeduction = Math.round(safeDays * perDayBasicPay * 100) / 100;
          return {
            attendanceDeduction,
            breakdown: {
              evaluationMode: br.evaluationMode != null ? String(br.evaluationMode) : 'combined',
              lateInsCount: Number(br.lateInsCount) || 0,
              earlyOutsCount: Number(br.earlyOutsCount) || 0,
              combinedCount: Number(br.combinedCount) || 0,
              freeAllowedPerMonth: Number(br.freeAllowedPerMonth) || 0,
              freeLateInsPerMonth: br.freeLateInsPerMonth != null ? Number(br.freeLateInsPerMonth) : null,
              freeEarlyOutsPerMonth: br.freeEarlyOutsPerMonth != null ? Number(br.freeEarlyOutsPerMonth) : null,
              effectiveCount: Number(br.effectiveCount) || 0,
              effectiveLateCount: Number(br.effectiveLateCount) || 0,
              effectiveEarlyCount: Number(br.effectiveEarlyCount) || 0,
              lateDaysDeducted: Number(br.lateDaysDeducted) || 0,
              earlyDaysDeducted: Number(br.earlyDaysDeducted) || 0,
              daysDeducted: safeDays,
              lateEarlyDaysDeducted: Number(br.lateEarlyDaysDeducted) || 0,
              absentExtraDays: Number(br.absentExtraDays) || 0,
              absentDays: Number(br.absentDays) || 0,
              lopDaysPerAbsent: br.lopDaysPerAbsent != null ? Number(br.lopDaysPerAbsent) : null,
              deductionType: br.deductionType != null ? String(br.deductionType) : null,
              calculationMode: br.calculationMode != null ? String(br.calculationMode) : null,
            },
          };
        }
      } catch (e) {
        console.warn('[Deduction] MonthlyAttendanceSummary read failed, using live calc:', e.message);
      }
    }

    // 1. Fetch counts FIRST (so we can return them even if no deduction rules apply)
    let lateInsCount = 0;
    let earlyOutsCount = 0;
    let source = 'attendance_logs';

    const [y, mNum] = month.split('-').map(Number);
    let startStr;
    let endStr;
    if (options.periodStartDateStr && options.periodEndDateStr) {
      startStr = options.periodStartDateStr;
      endStr = options.periodEndDateStr;
    } else {
      const cycle = await dateCycleService.getPayrollCycleForMonth(y, mNum);
      startStr = extractISTComponents(cycle.startDate).dateStr;
      endStr = extractISTComponents(cycle.endDate).dateStr;
    }

    if (options.usePayRegisterLateEarlyCounts === true) {
      lateInsCount = Number(options.payRegisterLateInsCount) || 0;
      earlyOutsCount = Number(options.payRegisterEarlyOutsCount) || 0;
      source = 'pay_register_grid_totals';
    } else {
      const PayRegisterSummary = require('../../pay-register/model/PayRegisterSummary');
      let payRegister = await PayRegisterSummary.findOne({ employeeId, month }).lean();

      const Employee = require('../../employees/model/Employee');
      const empDoc = await Employee.findById(employeeId).select('emp_no').lean();
      let logsFound = false;

      if (empDoc?.emp_no) {
        const empNo = String(empDoc.emp_no).toUpperCase();
        const attendanceRecords = await AttendanceDaily.find({
          employeeNumber: empNo,
          date: { $gte: startStr, $lte: endStr },
        })
          .select('status shifts totalLateInMinutes totalEarlyOutMinutes lateInWaved earlyOutWaved')
          .lean();

        if (attendanceRecords.length > 0) {
          logsFound = true;
          const rulesTemp = await getResolvedAttendanceDeductionRules(departmentId, divisionId);
          const minimumDuration = rulesTemp.minimumDuration || 0;

          const OD = require('../../leaves/model/OD');
          const Leave = require('../../leaves/model/Leave');
          const LeaveSplit = require('../../leaves/model/LeaveSplit');
          const { buildAttendanceLeaveInfoForDate } = require('../../shared/utils/leaveDayRangeUtils');
          const startDate = new Date(`${startStr}T00:00:00+05:30`);
          const endDate = new Date(`${endStr}T23:59:59+05:30`);
          const [approvedODs, approvedLeaves, approvedLeaveSplits] = await Promise.all([
            OD.find({
              employeeId,
              status: 'approved',
              isActive: true,
              fromDate: { $lte: endDate },
              toDate: { $gte: startDate },
            })
              .select('fromDate toDate odType_extended isHalfDay halfDayType odStartTime odEndTime numberOfDays')
              .lean(),
            Leave.find({
              employeeId,
              status: 'approved',
              isActive: true,
              fromDate: { $lte: endDate },
              toDate: { $gte: startDate },
            })
              .select('fromDate toDate isHalfDay halfDayType fromIsHalfDay fromHalfDayType toIsHalfDay toHalfDayType leaveType leaveNature numberOfDays')
              .lean(),
            LeaveSplit.find({
              employeeId,
              status: 'approved',
              date: { $gte: startDate, $lte: endDate },
            })
              .select('leaveId date isHalfDay halfDayType numberOfDays leaveType leaveNature')
              .lean(),
          ]);

          const odsByDate = new Map();
          for (const od of approvedODs) {
            const odStart = extractISTComponents(od.fromDate).dateStr;
            const odEnd = extractISTComponents(od.toDate).dateStr;
            for (const dStr of getAllDatesInRange(odStart, odEnd)) {
              if (!odsByDate.has(dStr)) odsByDate.set(dStr, []);
              odsByDate.get(dStr).push(od);
            }
          }

          const leaveSplitKeys = new Set();
          const leavesByDate = new Map();
          for (const split of approvedLeaveSplits) {
            const dStr = extractISTComponents(split.date).dateStr;
            if (split?.leaveId) leaveSplitKeys.add(`${String(split.leaveId)}_${dStr}`);
            if (!leavesByDate.has(dStr)) leavesByDate.set(dStr, []);
            leavesByDate.get(dStr).push({
              isHalfDay: Boolean(split.isHalfDay),
              halfDayType: split.halfDayType || null,
              numberOfDays: Number(split.numberOfDays) || (split.isHalfDay ? 0.5 : 1),
              segmentDaysOnDate: Number(split.numberOfDays) || (split.isHalfDay ? 0.5 : 1),
            });
          }
          for (const lv of approvedLeaves) {
            const lvStart = extractISTComponents(lv.fromDate).dateStr;
            const lvEnd = extractISTComponents(lv.toDate).dateStr;
            const lvId = lv?._id != null ? String(lv._id) : '';
            for (const dStr of getAllDatesInRange(lvStart, lvEnd)) {
              if (lvId && leaveSplitKeys.has(`${lvId}_${dStr}`)) continue;
              const info = buildAttendanceLeaveInfoForDate(lv, dStr);
              if (!info) continue;
              if (!leavesByDate.has(dStr)) leavesByDate.set(dStr, []);
              leavesByDate.get(dStr).push(info);
            }
          }

          for (const record of attendanceRecords) {
            if (record.status !== 'PRESENT') continue;

            const shifts = Array.isArray(record.shifts) ? record.shifts : [];
            let dayLate = 0;
            let dayEarly = 0;
            if (shifts.length > 0) {
              for (const s of shifts) {
                dayLate += Number(s.lateInMinutes) || 0;
                dayEarly += Number(s.earlyOutMinutes) || 0;
              }
            } else {
              dayLate = Number(record.totalLateInMinutes) || 0;
              dayEarly = Number(record.totalEarlyOutMinutes) || 0;
            }

            const waiver = resolveDayLateEarlyWaiver({
              ods: odsByDate.get(record.date) || [],
              leaves: leavesByDate.get(record.date) || [],
              attendance: record,
            });
            if (dayLate > 0 && dayLate >= minimumDuration && !waiver.lateInWaved) lateInsCount++;
            if (dayEarly > 0 && dayEarly >= minimumDuration && !waiver.earlyOutWaved) earlyOutsCount++;
          }
        }
      }

      if (!logsFound && payRegister && payRegister.totals && !options.forceRecalculate) {
        lateInsCount = payRegister.totals.lateCount || 0;
        earlyOutsCount = payRegister.totals.earlyOutCount || 0;
        source = 'pay_register_summary';
      }
    }

    const deductLateIn = employee == null || employee.deductLateIn !== false;
    const deductEarlyOut = employee == null || employee.deductEarlyOut !== false;
    const deductAbsent = employee == null || employee.deductAbsent !== false;
    if (!deductLateIn) lateInsCount = 0;
    if (!deductEarlyOut) earlyOutsCount = 0;

    console.log(`[Deduction] Employee ${employeeId} - Lates: ${lateInsCount}, Early: ${earlyOutsCount} (Source: ${source})`);

    let latePermsCount = 0;
    let earlyPermsCount = 0;
    try {
      const Permission = require('../../permissions/model/Permission');
      const approvedPerms = await Permission.find({
        employeeId,
        status: { $in: ['approved', 'checked_out', 'checked_in'] },
        date: { $gte: startStr, $lte: endStr },
        isActive: true,
      }).select('permissionType').lean();
      latePermsCount = approvedPerms.filter(p => p.permissionType === 'late_in').length;
      earlyPermsCount = approvedPerms.filter(p => p.permissionType === 'early_out').length;
    } catch (permErr) {
      // ignore
    }

    const totalLateOccurrences = lateInsCount + latePermsCount;
    const totalEarlyOccurrences = earlyOutsCount + earlyPermsCount;
    const totalCombinedOccurrences = totalLateOccurrences + totalEarlyOccurrences;

    // 2. Fetch Rules and Calculate Deduction
    const rules = await getResolvedAttendanceDeductionRules(departmentId, divisionId);
    const evaluationMode = rules.evaluationMode === 'separate' ? 'separate' : 'combined';

    const hasValidRules =
      evaluationMode === 'separate'
        ? !!rules.deductionType &&
          (!!rules.lateCountThreshold || !!rules.earlyCountThreshold || !!rules.combinedCountThreshold)
        : !!rules.combinedCountThreshold && !!rules.deductionType;

    const combined = totalCombinedOccurrences;
    const freeAllowed = rules.freeAllowedPerMonth != null ? Number(rules.freeAllowedPerMonth) : 0;
    const freeLateIns = rules.freeLateInsPerMonth != null ? Number(rules.freeLateInsPerMonth) : 0;
    const freeEarlyOuts = rules.freeEarlyOutsPerMonth != null ? Number(rules.freeEarlyOutsPerMonth) : 0;

    // If no rules configured, still apply absent extra if enabled (and employee.deductAbsent)
    if (!hasValidRules) {
      const absentDaysNoRules = Number(options.absentDays) || 0;
      const enableAbsentNoRules = deductAbsent && options.enableAbsentDeduction === true;
      const lopPerAbsentNoRules = Math.max(0, Number(options.lopDaysPerAbsent) || 1);
      let absentExtraNoRules = 0;
      if (enableAbsentNoRules && absentDaysNoRules > 0 && lopPerAbsentNoRules > 1) {
        absentExtraNoRules = absentDaysNoRules * (lopPerAbsentNoRules - 1);
      }
      const totalDeductedNoRules = absentExtraNoRules;
      const amountNoRules = totalDeductedNoRules * perDayBasicPay;
      console.log('[Deduction] No valid late/early rules. Absent extra days:', absentExtraNoRules);
      return {
        attendanceDeduction: Math.round(amountNoRules * 100) / 100,
        breakdown: {
          evaluationMode,
          lateInsCount: totalLateOccurrences,
          earlyOutsCount: totalEarlyOccurrences,
          combinedCount: combined,
          freeAllowedPerMonth: freeAllowed,
          freeLateInsPerMonth: rules.freeLateInsPerMonth != null ? freeLateIns : null,
          freeEarlyOutsPerMonth: rules.freeEarlyOutsPerMonth != null ? freeEarlyOuts : null,
          effectiveCount: Math.max(0, combined - freeAllowed),
          effectiveLateCount: Math.max(0, totalLateOccurrences - freeLateIns),
          effectiveEarlyCount: Math.max(0, totalEarlyOccurrences - freeEarlyOuts),
          lateDaysDeducted: 0,
          earlyDaysDeducted: 0,
          daysDeducted: totalDeductedNoRules,
          lateEarlyDaysDeducted: 0,
          absentExtraDays: absentExtraNoRules,
          absentDays: absentDaysNoRules,
          lopDaysPerAbsent: enableAbsentNoRules ? lopPerAbsentNoRules : null,
          deductionType: null,
          calculationMode: null,
        },
      };
    }

    let daysDeducted = 0;
    let lateDaysDeducted = 0;
    let earlyDaysDeducted = 0;
    let effectiveLateCount = 0;
    let effectiveEarlyCount = 0;
    let effectiveCount = 0;

    if (evaluationMode === 'separate') {
      const lateThreshold = Number(rules.lateCountThreshold) || Number(rules.combinedCountThreshold) || 1;
      const earlyThreshold = Number(rules.earlyCountThreshold) || Number(rules.combinedCountThreshold) || 1;

      effectiveLateCount = Math.max(0, totalLateOccurrences - freeLateIns);
      effectiveEarlyCount = Math.max(0, totalEarlyOccurrences - freeEarlyOuts);
      effectiveCount = effectiveLateCount + effectiveEarlyCount;

      if (effectiveLateCount >= lateThreshold) {
        const multiplier = Math.floor(effectiveLateCount / lateThreshold);
        const remainder = effectiveLateCount % lateThreshold;
        lateDaysDeducted = calculateDaysToDeduct(
          multiplier,
          remainder,
          lateThreshold,
          rules.deductionType,
          rules.deductionDays,
          rules.deductionAmount,
          perDayBasicPay,
          rules.calculationMode || 'floor'
        );
      }

      if (effectiveEarlyCount >= earlyThreshold) {
        const multiplier = Math.floor(effectiveEarlyCount / earlyThreshold);
        const remainder = effectiveEarlyCount % earlyThreshold;
        earlyDaysDeducted = calculateDaysToDeduct(
          multiplier,
          remainder,
          earlyThreshold,
          rules.deductionType,
          rules.deductionDays,
          rules.deductionAmount,
          perDayBasicPay,
          rules.calculationMode || 'floor'
        );
      }

      daysDeducted = Math.round((lateDaysDeducted + earlyDaysDeducted) * 100) / 100;
      console.log(`[Deduction] Separate mode: Late (${totalLateOccurrences} - free ${freeLateIns} = ${effectiveLateCount}, ded: ${lateDaysDeducted}d), Early (${totalEarlyOccurrences} - free ${freeEarlyOuts} = ${effectiveEarlyCount}, ded: ${earlyDaysDeducted}d). Total: ${daysDeducted}d.`);
    } else {
      // Legacy Combined mode
      effectiveCount = Math.max(0, combined - freeAllowed);
      const combinedStep = Number(rules.combinedCountThreshold) || 1;
      if (effectiveCount >= combinedStep) {
        const multiplier = Math.floor(effectiveCount / combinedStep);
        const remainder = effectiveCount % combinedStep;

        daysDeducted = calculateDaysToDeduct(
          multiplier,
          remainder,
          combinedStep,
          rules.deductionType,
          rules.deductionDays,
          rules.deductionAmount,
          perDayBasicPay,
          rules.calculationMode || 'floor'
        );
        console.log(`[Deduction] Combined mode: Calculated deduction: ${daysDeducted} days (combined: ${combined}, free: ${freeAllowed}, effective: ${effectiveCount}).`);
      } else {
        console.log(`[Deduction] Combined mode: Effective count ${effectiveCount} is below threshold ${rules.combinedCountThreshold}`);
      }
    }

    // Absent extra: when enable_absent_deduction && employee.deductAbsent, deduct (absentDays * (lopDaysPerAbsent - 1)) days.
    let absentExtraDays = 0;
    const absentDays = Number(options.absentDays) || 0;
    const enableAbsentDeduction = deductAbsent && options.enableAbsentDeduction === true;
    const lopDaysPerAbsent = Math.max(0, Number(options.lopDaysPerAbsent) || 1);
    if (enableAbsentDeduction && absentDays > 0 && lopDaysPerAbsent > 1) {
      absentExtraDays = absentDays * (lopDaysPerAbsent - 1);
      console.log(`[Deduction] Absent extra: ${absentDays} absent × (${lopDaysPerAbsent} - 1) = ${absentExtraDays} days`);
    }

    const totalDaysDeducted = daysDeducted + absentExtraDays;
    const attendanceDeduction = totalDaysDeducted * perDayBasicPay;

    return {
      attendanceDeduction: Math.round(attendanceDeduction * 100) / 100,
      breakdown: {
        evaluationMode,
        lateInsCount: totalLateOccurrences,
        earlyOutsCount: totalEarlyOccurrences,
        combinedCount: combined,
        freeAllowedPerMonth: freeAllowed,
        freeLateInsPerMonth: rules.freeLateInsPerMonth != null ? freeLateIns : null,
        freeEarlyOutsPerMonth: rules.freeEarlyOutsPerMonth != null ? freeEarlyOuts : null,
        effectiveCount,
        effectiveLateCount,
        effectiveEarlyCount,
        lateDaysDeducted,
        earlyDaysDeducted,
        daysDeducted: totalDaysDeducted,
        lateEarlyDaysDeducted: daysDeducted,
        absentExtraDays,
        absentDays,
        lopDaysPerAbsent: enableAbsentDeduction ? lopDaysPerAbsent : null,
        deductionType: rules.deductionType,
        calculationMode: rules.calculationMode,
      },
    };
  } catch (error) {
    console.error('Error calculating attendance deduction:', error);
    return {
      attendanceDeduction: 0,
      breakdown: {
        evaluationMode: 'combined',
        lateInsCount: 0,
        earlyOutsCount: 0,
        combinedCount: 0,
        freeAllowedPerMonth: 0,
        freeLateInsPerMonth: null,
        freeEarlyOutsPerMonth: null,
        effectiveCount: 0,
        effectiveLateCount: 0,
        effectiveEarlyCount: 0,
        lateDaysDeducted: 0,
        earlyDaysDeducted: 0,
        daysDeducted: 0,
        lateEarlyDaysDeducted: 0,
        absentExtraDays: 0,
        absentDays: 0,
        lopDaysPerAbsent: null,
        deductionType: null,
        calculationMode: null,
      },
    };
  }
}

/**
 * Calculate permission deduction.
 * Respects employee.deductPermission (default true = apply). When false, returns 0.
 * @param {String} employeeId - Employee ID
 * @param {String} month - Month in YYYY-MM format
 * @param {String} departmentId - Department ID
 * @param {Number} perDayBasicPay - Per day basic pay
 * @param {String|null} divisionId - Division ID
 * @param {Object} [options] - Optional: { employee }. If employee.deductPermission === false, return 0.
 * @returns {Object} Permission deduction result
 */
async function calculatePermissionDeduction(employeeId, month, departmentId, perDayBasicPay, divisionId = null, options = {}) {
  try {
    const employee = options && options.employee != null ? options.employee : null;
    const deductPermission = employee == null || (employee && employee.deductPermission !== false);
    if (!deductPermission) {
      return {
        permissionDeduction: 0,
        breakdown: {
          permissionCount: 0,
          eligiblePermissionCount: 0,
          daysDeducted: 0,
          deductionType: null,
          calculationMode: null,
        },
      };
    }

    const rules = await getResolvedPermissionDeductionRules(departmentId, divisionId);

    // If no rules configured, return zero
    if (!rules.countThreshold || !rules.deductionType || !rules.calculationMode) {
      return {
        permissionDeduction: 0,
        breakdown: {
          permissionCount: 0,
          eligiblePermissionCount: 0,
          daysDeducted: 0,
          deductionType: null,
          calculationMode: null,
        },
      };
    }

    // Fetch permissions for the payroll cycle month (not calendar month).
    const [year, monthNum] = month.split('-').map(Number);
    const cycle = await dateCycleService.getPayrollCycleForMonth(year, monthNum);
    const startDateStr = extractISTComponents(cycle.startDate).dateStr;
    const endDateStr = extractISTComponents(cycle.endDate).dateStr;

    const permissions = await Permission.find({
      employeeId,
      date: {
        $gte: startDateStr,
        $lte: endDateStr,
      },
      status: { $in: ['approved', 'checked_out', 'checked_in'] },
      isActive: true,
    }).select('permissionHours');

    const minimumDuration = rules.minimumDuration || 0;

    // minimumDuration is configured in minutes; permissionHours is stored in hours.
    const eligiblePermissions = permissions.filter(
      (perm) => {
        if (perm.permissionHours === null || perm.permissionHours === undefined) return false;
        const durationMinutes = (Number(perm.permissionHours) || 0) * 60;
        return durationMinutes >= minimumDuration;
      }
    );

    const eligiblePermissionCount = eligiblePermissions.length;
    const totalPermissionCount = permissions.length;
    const freeAllowed = rules.freeAllowedPerMonth != null ? Number(rules.freeAllowedPerMonth) : 0;
    const effectiveCount = Math.max(0, eligiblePermissionCount - freeAllowed);

    let daysDeducted = 0;

    if (effectiveCount >= rules.countThreshold) {
      const multiplier = Math.floor(effectiveCount / rules.countThreshold);
      const remainder = effectiveCount % rules.countThreshold;

      daysDeducted = calculateDaysToDeduct(
        multiplier,
        remainder,
        rules.countThreshold,
        rules.deductionType,
        rules.deductionDays,
        rules.deductionAmount,
        perDayBasicPay,
        rules.calculationMode
      );
    }

    const permissionDeduction = daysDeducted * perDayBasicPay;

    return {
      permissionDeduction: Math.round(permissionDeduction * 100) / 100,
      breakdown: {
        permissionCount: totalPermissionCount,
        eligiblePermissionCount,
        freeAllowedPerMonth: freeAllowed,
        effectiveCount,
        daysDeducted,
        deductionType: rules.deductionType,
        calculationMode: rules.calculationMode,
      },
    };
  } catch (error) {
    console.error('Error calculating permission deduction:', error);
    return {
      permissionDeduction: 0,
      breakdown: {
        permissionCount: 0,
        eligiblePermissionCount: 0,
        freeAllowedPerMonth: 0,
        effectiveCount: 0,
        daysDeducted: 0,
        deductionType: null,
        calculationMode: null,
      },
    };
  }
}

/**
 * Calculate leave deduction (legacy: quota-based unpaid = totalLeaves - paidLeaves quota)
 * @deprecated Prefer calculateLeaveDeductionFromUnpaidDays when pay register marks paid vs LOP by nature.
 */
function calculateLeaveDeduction(totalLeaves, paidLeaves, totalDaysInMonth, basicPay) {
  const unpaidLeaves = Math.max(0, totalLeaves - (paidLeaves || 0));
  const daysDeducted = unpaidLeaves;
  const leaveDeduction = totalDaysInMonth > 0 ? (daysDeducted / totalDaysInMonth) * basicPay : 0;

  return {
    leaveDeduction: Math.round(leaveDeduction * 100) / 100,
    breakdown: {
      totalLeaves: totalLeaves || 0,
      paidLeaves: paidLeaves || 0,
      unpaidLeaves,
      daysDeducted,
    },
  };
}

/**
 * Calculate leave deduction from unpaid days only (LOP + absent).
 * Paid leave days (CL, EL, CCL by nature) are already counted as paid in totalPayableShifts;
 * only LOP and absent days are deducted from salary.
 * @param {Number} lopDays - LOP (loss of pay) leave days from attendance summary
 * @param {Number} absentDays - Absent days from attendance summary
 * @param {Number} totalDaysInMonth - Total days in month
 * @param {Number} basicPay - Basic pay
 * @returns {Object} Leave deduction result
 */
function calculateLeaveDeductionFromUnpaidDays(lopDays, absentDays, totalDaysInMonth, basicPay) {
  const daysDeducted = (Number(lopDays) || 0) + (Number(absentDays) || 0);
  const leaveDeduction = totalDaysInMonth > 0 ? (daysDeducted / totalDaysInMonth) * basicPay : 0;

  return {
    leaveDeduction: Math.round(leaveDeduction * 100) / 100,
    breakdown: {
      lopDays: Number(lopDays) || 0,
      absentDays: Number(absentDays) || 0,
      daysDeducted,
      totalLeaves: daysDeducted,
      paidLeaves: 0,
      unpaidLeaves: daysDeducted,
    },
  };
}

/**
 * Get all active deductions for a department
 * @param {String} departmentId - Department ID
 * @returns {Array} Array of deduction master objects with resolved rules
 */
async function getAllActiveDeductions(departmentId, divisionId = null) {
  try {
    const cacheKey = `settings:deduction:masters:all`;
    let deductionMasters = await cacheService.get(cacheKey);

    if (!deductionMasters) {
      deductionMasters = await AllowanceDeductionMaster.find({
        category: 'deduction',
        isActive: true,
      }).lean();
      await cacheService.set(cacheKey, deductionMasters, 600); // Master data can be cached longer
    }

    const deductions = [];

    for (const master of deductionMasters) {
      const rule = getResolvedDeductionRule(master, departmentId, divisionId);

      if (!rule) {
        continue;
      }

      deductions.push({
        masterId: master._id,
        name: master.name,
        rule: {
          type: rule.type,
          amount: rule.amount,
          percentage: rule.percentage,
          percentageBase: rule.percentageBase,
          minAmount: rule.minAmount,
          maxAmount: rule.maxAmount,
        },
      });
    }

    return deductions;
  } catch (error) {
    console.error('Error getting all active deductions:', error);
    return [];
  }
}

/**
 * Calculate other deductions (from AllowanceDeductionMaster)
 * NEW APPROACH: Get all deductions, separate by type, apply fixed first, then percentage
 * @param {String} departmentId - Department ID
 * @param {Number} basicPay - Basic pay
 * @param {Number} grossSalary - Gross salary (for percentage base = 'gross')
 * @returns {Array} Array of deduction objects
 */
async function calculateOtherDeductions(departmentId, basicPay, grossSalary = null, attendanceData = null, divisionId = null) {
  try {
    // Get all active deductions
    const allDeductions = await getAllActiveDeductions(departmentId, divisionId);

    if (allDeductions.length === 0) {
      return [];
    }

    // Separate deductions by type
    const fixedDeductions = [];
    const percentageBasicDeductions = [];
    const percentageGrossDeductions = [];

    for (const deduction of allDeductions) {
      const { rule } = deduction;

      if (rule.type === 'fixed') {
        // Fixed deductions don't need a base - apply them directly
        const amount = calculateDeductionAmount(rule, basicPay, grossSalary, attendanceData);
        if (amount >= 0) {
          fixedDeductions.push({
            masterId: deduction.masterId,
            name: deduction.name,
            amount,
            type: 'fixed',
            base: null,
            percentage: rule.percentage,
            percentageBase: rule.percentageBase,
            minAmount: rule.minAmount,
            maxAmount: rule.maxAmount,
            basedOnPresentDays: rule.basedOnPresentDays || false,
          });
        }
      } else if (rule.type === 'percentage') {
        // Percentage deductions need to be separated by base
        if (rule.percentageBase === 'basic') {
          percentageBasicDeductions.push(deduction);
        } else if (rule.percentageBase === 'gross') {
          percentageGrossDeductions.push(deduction);
        }
      }
    }

    // Calculate fixed deductions (no base needed)
    const fixedResults = fixedDeductions;

    // Calculate percentage deductions based on 'basic'
    const percentageBasicResults = [];
    for (const deduction of percentageBasicDeductions) {
      const amount = calculateDeductionAmount(deduction.rule, basicPay, null, attendanceData);
      if (amount >= 0) {
        percentageBasicResults.push({
          masterId: deduction.masterId,
          name: deduction.name,
          amount,
          type: 'percentage',
          base: 'basic',
          percentage: deduction.rule.percentage,
          percentageBase: deduction.rule.percentageBase,
          minAmount: deduction.rule.minAmount,
          maxAmount: deduction.rule.maxAmount,
          basedOnPresentDays: deduction.rule.basedOnPresentDays || false,
        });
      }
    }

    // Calculate percentage deductions based on 'gross' (only if grossSalary is provided)
    const percentageGrossResults = [];
    if (grossSalary !== null && grossSalary !== undefined) {
      for (const deduction of percentageGrossDeductions) {
        const amount = calculateDeductionAmount(deduction.rule, basicPay, grossSalary, attendanceData);
        if (amount >= 0) {
          percentageGrossResults.push({
            masterId: deduction.masterId,
            name: deduction.name,
            amount,
            type: 'percentage',
            base: 'gross',
            percentage: deduction.rule.percentage,
            percentageBase: deduction.rule.percentageBase,
            minAmount: deduction.rule.minAmount,
            maxAmount: deduction.rule.maxAmount,
            basedOnPresentDays: deduction.rule.basedOnPresentDays || false,
          });
        }
      }
    }

    // Combine all deductions: fixed first, then percentage basic, then percentage gross
    const allResults = [...fixedResults, ...percentageBasicResults, ...percentageGrossResults];

    return allResults;
  } catch (error) {
    console.error('Error calculating other deductions:', error);
    return [];
  }
}

/**
 * Get resolved deduction rule for a department (with optional division support)
 * @param {Object} deductionMaster - AllowanceDeductionMaster document
 * @param {String} departmentId - Department ID
 * @param {String} divisionId - Optional Division ID
 * @returns {Object} Resolved rule
 */
function getResolvedDeductionRule(deductionMaster, departmentId, divisionId = null) {
  if (!deductionMaster || !deductionMaster.isActive) {
    return null;
  }

  // Priority 1: Check for division-department specific rule
  if (divisionId && departmentId && deductionMaster.departmentRules && deductionMaster.departmentRules.length > 0) {
    const divDeptRule = deductionMaster.departmentRules.find(
      (rule) =>
        rule.divisionId &&
        rule.divisionId.toString() === divisionId.toString() &&
        rule.departmentId.toString() === departmentId.toString()
    );

    if (divDeptRule) {
      return {
        type: divDeptRule.type,
        amount: divDeptRule.amount,
        percentage: divDeptRule.percentage,
        percentageBase: divDeptRule.percentageBase,
        minAmount: divDeptRule.minAmount,
        maxAmount: divDeptRule.maxAmount,
        basedOnPresentDays: divDeptRule.basedOnPresentDays || false,
      };
    }
  }

  // Priority 2: Check for department-only rule (backward compatible)
  if (departmentId && deductionMaster.departmentRules && deductionMaster.departmentRules.length > 0) {
    const deptOnlyRule = deductionMaster.departmentRules.find(
      (rule) =>
        !rule.divisionId && // No division specified
        rule.departmentId.toString() === departmentId.toString()
    );

    if (deptOnlyRule) {
      return {
        type: deptOnlyRule.type,
        amount: deptOnlyRule.amount,
        percentage: deptOnlyRule.percentage,
        percentageBase: deptOnlyRule.percentageBase,
        minAmount: deptOnlyRule.minAmount,
        maxAmount: deptOnlyRule.maxAmount,
        basedOnPresentDays: deptOnlyRule.basedOnPresentDays || false,
      };
    }
  }

  // Priority 3: Return global rule
  if (deductionMaster.globalRule) {
    return {
      type: deductionMaster.globalRule.type,
      amount: deductionMaster.globalRule.amount,
      percentage: deductionMaster.globalRule.percentage,
      percentageBase: deductionMaster.globalRule.percentageBase,
      minAmount: deductionMaster.globalRule.minAmount,
      maxAmount: deductionMaster.globalRule.maxAmount,
      basedOnPresentDays: deductionMaster.globalRule.basedOnPresentDays || false,
    };
  }

  return null;
}

/**
 * Calculate deduction amount from rule
 * @param {Object} rule - Resolved rule
 * @param {Number} basicPay - Basic pay
 * @param {Number} grossSalary - Gross salary (for percentage base = 'gross')
 * @param {Object} attendanceData - Attendance data for proration { presentDays, paidLeaveDays, odDays, monthDays } or from dynamic payroll { totalPaidDays, totalDaysInMonth } (from output column)
 * @returns {Number} Deduction amount
 */
function calculateDeductionAmount(rule, basicPay, grossSalary = null, attendanceData = null) {
  if (!rule) {
    return 0;
  }

  let amount = 0;

  if (rule.type === 'fixed') {
    amount = rule.amount || 0;

    // Prorate: use totalPaidDays/totalDaysInMonth from dynamic payroll output column when provided; else present + paid leave + OD.
    if (rule.basedOnPresentDays && attendanceData) {
      const { presentDays = 0, paidLeaveDays = 0, odDays = 0, monthDays = 30, totalPaidDays: fromColumn, totalDaysInMonth: totalDaysFromColumn } = attendanceData;
      const totalPaidDays = typeof fromColumn === 'number' && fromColumn >= 0 ? fromColumn : (presentDays + paidLeaveDays + odDays);
      const totalDays = (typeof totalDaysFromColumn === 'number' && totalDaysFromColumn > 0) ? totalDaysFromColumn : monthDays;

      if (totalDays > 0) {
        const perDayAmount = amount / totalDays;
        amount = perDayAmount * totalPaidDays;
        console.log(`[Deduction] Prorated ${rule.name || 'deduction'}: ${rule.amount} / ${totalDays} * ${totalPaidDays} = ${amount}`);
      }
    }
  } else if (rule.type === 'percentage') {
    const base = rule.percentageBase === 'gross' && grossSalary ? grossSalary : basicPay;
    amount = (base * (rule.percentage || 0)) / 100;
  }

  // Apply min/max constraints
  if (rule.minAmount !== null && rule.minAmount !== undefined && amount < rule.minAmount) {
    amount = rule.minAmount;
  }
  if (rule.maxAmount !== null && rule.maxAmount !== undefined && amount > rule.maxAmount) {
    amount = rule.maxAmount;
  }

  return Math.round(amount * 100) / 100; // Round to 2 decimals
}

/**
 * Calculate total other deductions
 * @param {Array} deductions - Array of deduction objects
 * @returns {Number} Total deductions
 */
function calculateTotalOtherDeductions(deductions) {
  return deductions.reduce((sum, deduction) => sum + (deduction.amount || 0), 0);
}

module.exports = {
  getResolvedPermissionDeductionRules,
  getResolvedAttendanceDeductionRules,
  calculateDaysToDeduct,
  calculateAttendanceDeduction,
  calculatePermissionDeduction,
  calculateLeaveDeduction,
  calculateLeaveDeductionFromUnpaidDays,
  calculateOtherDeductions,
  getResolvedDeductionRule,
  calculateDeductionAmount,
  calculateTotalOtherDeductions,
};

