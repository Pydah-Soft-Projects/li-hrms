const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
const PreScheduledShift = require('../../shifts/model/PreScheduledShift');
const Shift = require('../../shifts/model/Shift');
const { getTodayISTDateString } = require('../utils/dateUtils');

/**
 * Normalize YYYY-MM-DD query date, defaulting to today's IST date.
 * @param {string|undefined} rawDate
 * @returns {string}
 */
function normalizePublicDate(rawDate) {
  if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate).trim())) {
    return String(rawDate).trim();
  }
  return getTodayISTDateString();
}

/**
 * Get IST day-of-week (0=Sunday .. 6=Saturday) for a YYYY-MM-DD string.
 * @param {string} dateStr
 * @returns {number}
 */
function getWeekdayForDate(dateStr) {
  return new Date(`${dateStr}T12:00:00+05:30`).getUTCDay();
}

/**
 * Build a map of emp_no -> daily biometric in/out summary for a given date.
 * @param {string[]} empNos
 * @param {string} dateStr
 * @returns {Promise<Map<string, object>>}
 */
async function buildDailyBiometricMap(empNos, dateStr) {
  const map = new Map();
  if (!Array.isArray(empNos) || empNos.length === 0) return map;

  const dailies = await AttendanceDaily.find({
    date: dateStr,
    employeeNumber: { $in: empNos },
  })
    .select('employeeNumber date status shifts totalWorkingHours totalOTHours payableShifts')
    .lean();

  for (const d of dailies) {
    const shiftEntries = Array.isArray(d.shifts) ? d.shifts : [];
    let earliestIn = null;
    let latestOut = null;

    const punches = shiftEntries.map((s) => {
      if (s.inTime && (!earliestIn || new Date(s.inTime) < new Date(earliestIn))) {
        earliestIn = s.inTime;
      }
      if (s.outTime && (!latestOut || new Date(s.outTime) > new Date(latestOut))) {
        latestOut = s.outTime;
      }
      return {
        shiftNumber: s.shiftNumber,
        shiftId: s.shiftId || null,
        shiftName: s.shiftName || null,
        shiftStartTime: s.shiftStartTime || null,
        shiftEndTime: s.shiftEndTime || null,
        inTime: s.inTime || null,
        outTime: s.outTime || null,
        status: s.status || null,
        workingHours: s.workingHours ?? null,
      };
    });

    map.set(String(d.employeeNumber).toUpperCase(), {
      date: d.date,
      attendanceStatus: d.status || null,
      inTime: earliestIn || null,
      outTime: latestOut || null,
      totalWorkingHours: d.totalWorkingHours ?? 0,
      shifts: punches,
    });
  }

  return map;
}

/**
 * Build a map of emp_no -> assigned shift for dateStr + 7-day weekday schedule.
 * @param {object[]} employees
 * @param {string} dateStr
 * @returns {Promise<Map<string, object>>}
 */
async function buildEmployeeShiftMap(employees, dateStr) {
  const map = new Map();
  if (!Array.isArray(employees) || employees.length === 0) return map;

  const empNos = employees.map((e) => String(e.emp_no).toUpperCase());
  const weekday = getWeekdayForDate(dateStr);

  const [preScheduledList, allShifts] = await Promise.all([
    PreScheduledShift.find({
      date: dateStr,
      employeeNumber: { $in: empNos },
    })
      .populate('shiftId', 'name startTime endTime duration payableShifts gracePeriod color')
      .lean(),
    Shift.find({})
      .select('name startTime endTime duration payableShifts gracePeriod color isActive')
      .lean(),
  ]);

  const shiftById = new Map();
  for (const s of allShifts) {
    shiftById.set(String(s._id), {
      _id: s._id,
      name: s.name,
      startTime: s.startTime,
      endTime: s.endTime,
      duration: s.duration,
      payableShifts: s.payableShifts,
      gracePeriod: s.gracePeriod,
      color: s.color || null,
      isActive: s.isActive,
    });
  }

  const preByEmp = new Map();
  for (const ps of preScheduledList) {
    preByEmp.set(String(ps.employeeNumber).toUpperCase(), ps);
  }

  for (const emp of employees) {
    const empNo = String(emp.emp_no).toUpperCase();
    const pre = preByEmp.get(empNo);
    const scheduleEntries = Array.isArray(emp.weekdayShiftSchedule?.schedule)
      ? emp.weekdayShiftSchedule.schedule
      : [];

    const weekdaySchedule = scheduleEntries.map((entry) => ({
      weekday: entry.weekday,
      isWeekOff: Boolean(entry.isWeekOff),
      shift: entry.shiftId ? shiftById.get(String(entry.shiftId)) || null : null,
    }));

    let assignedShift = null;
    if (pre) {
      const populatedShift = pre.shiftId && typeof pre.shiftId === 'object'
        ? {
            _id: pre.shiftId._id,
            name: pre.shiftId.name,
            startTime: pre.shiftId.startTime,
            endTime: pre.shiftId.endTime,
            duration: pre.shiftId.duration,
            payableShifts: pre.shiftId.payableShifts,
            gracePeriod: pre.shiftId.gracePeriod,
            color: pre.shiftId.color || null,
          }
        : null;

      assignedShift = {
        source: 'pre_scheduled',
        date: dateStr,
        status: pre.status || null,
        firstHalfStatus: pre.firstHalfStatus || null,
        secondHalfStatus: pre.secondHalfStatus || null,
        shift: populatedShift,
      };
    } else {
      const dayEntry = weekdaySchedule.find((d) => d.weekday === weekday);
      if (dayEntry) {
        assignedShift = {
          source: 'weekday_schedule',
          date: dateStr,
          status: dayEntry.isWeekOff ? 'WO' : null,
          firstHalfStatus: null,
          secondHalfStatus: null,
          shift: dayEntry.isWeekOff ? null : dayEntry.shift,
        };
      }
    }

    map.set(empNo, {
      date: dateStr,
      assignedShift,
      weekdaySchedule,
    });
  }

  return map;
}

module.exports = {
  normalizePublicDate,
  buildDailyBiometricMap,
  buildEmployeeShiftMap,
};
