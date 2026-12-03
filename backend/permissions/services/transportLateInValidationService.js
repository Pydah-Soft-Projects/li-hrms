const PermissionDeductionSettings = require('../model/PermissionDeductionSettings');
const { getEmployeeBusArrivalForDate } = require('../../transport/services/transportDbService');
const { createISTDate } = require('../../shared/utils/dateUtils');

/**
 * Normalize bus firstInTime strings (e.g. "08:43", "08:43:15", "08:43 AM") into "HH:mm".
 * Returns null for invalid or placeholder strings like "—".
 */
function normalizeBusTimeToHHMM(rawTime) {
  if (!rawTime || typeof rawTime !== 'string') return null;
  const trimmed = rawTime.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return null;

  const amPmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    const m = parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return null;
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  return null;
}

/**
 * Read-only evaluation of transport pass & bus arrival time for an AttendanceDaily record.
 * Only considers employees whose punch-in time is >= bus arrival time AND <= (bus arrival + graceMinutes).
 * Does NOT mutate dailyRecord.
 *
 * @param {object} dailyRecord - AttendanceDaily document or plain object
 * @param {object} [options]
 * @param {object} [options.settings] - Optional preloaded PermissionDeductionSettings
 * @param {Function} [options.fetchBusArrival] - Optional override for testing
 * @returns {Promise<object>}
 */
async function evaluateTransportLateIn(dailyRecord, options = {}) {
  const defaultResult = {
    isEnabled: false,
    graceMinutes: 0,
    hasPass: false,
    busId: null,
    routeId: null,
    busFirstInTime: null,
    status: 'disabled',
    waived: false,
    lateAfterBusMinutes: 0,
    matchedShiftNumbers: [],
  };

  try {
    if (!dailyRecord || !Array.isArray(dailyRecord.shifts) || dailyRecord.shifts.length === 0) {
      return { ...defaultResult, status: 'not_late' };
    }

    const settings =
      options.settings !== undefined
        ? options.settings
        : await PermissionDeductionSettings.getActiveSettings();

    const transportConfig = settings?.transportValidation;
    if (!transportConfig?.isEnabled) {
      return defaultResult;
    }

    const graceMinutes = Math.max(0, Number(transportConfig.graceMinutesAfterBusArrival) || 0);
    const lateShifts = dailyRecord.shifts.filter(
      (s) => s && (s.isLateIn || (Number(s.lateInMinutes) || 0) > 0) && s.inTime
    );

    const fetchBusArrival = options.fetchBusArrival || getEmployeeBusArrivalForDate;
    const busInfo = await fetchBusArrival(dailyRecord.employeeNumber, dailyRecord.date);
    if (!busInfo?.hasPass) {
      return {
        ...defaultResult,
        isEnabled: true,
        graceMinutes,
        status: 'no_pass',
      };
    }

    const normalizedBusTime = normalizeBusTimeToHHMM(busInfo.firstInTime);
    const baseWithPass = {
      ...defaultResult,
      isEnabled: true,
      graceMinutes,
      hasPass: true,
      busId: busInfo.busId || null,
      routeId: busInfo.routeId || null,
      busFirstInTime: normalizedBusTime,
    };

    if (lateShifts.length === 0) {
      return { ...baseWithPass, status: 'not_late' };
    }

    if (!normalizedBusTime) {
      return { ...baseWithPass, status: 'no_bus_time' };
    }

    const busArrivalMs = createISTDate(dailyRecord.date, normalizedBusTime).getTime();
    const deadlineMs = busArrivalMs + graceMinutes * 60 * 1000;

    const matchedShiftNumbers = [];
    let hasBeforeBus = false;
    let hasLateAfterBus = false;
    let maxLateAfterBusMinutes = 0;

    for (const shift of lateShifts) {
      const punchInMs = new Date(shift.inTime).getTime();
      if (!Number.isFinite(punchInMs)) continue;

      if (punchInMs >= busArrivalMs && punchInMs <= deadlineMs) {
        matchedShiftNumbers.push(shift.shiftNumber || 1);
      } else if (punchInMs < busArrivalMs) {
        hasBeforeBus = true;
      } else {
        hasLateAfterBus = true;
        const mins = Math.max(1, Math.ceil((punchInMs - deadlineMs) / 60000));
        if (mins > maxLateAfterBusMinutes) maxLateAfterBusMinutes = mins;
      }
    }

    if (matchedShiftNumbers.length > 0) {
      return {
        ...baseWithPass,
        status: 'within_grace',
        waived: true,
        matchedShiftNumbers,
      };
    }

    if (hasLateAfterBus) {
      return {
        ...baseWithPass,
        status: 'late_after_bus',
        waived: false,
        lateAfterBusMinutes: maxLateAfterBusMinutes,
      };
    }

    if (hasBeforeBus) {
      return {
        ...baseWithPass,
        status: 'before_bus',
        waived: false,
      };
    }

    return { ...baseWithPass, status: 'not_late' };
  } catch (err) {
    console.warn('[TransportLateInValidation] Non-blocking evaluation error:', err.message);
    return { ...defaultResult, status: 'error' };
  }
}

/**
 * Evaluate and apply transport pass & bus arrival time waiver to an AttendanceDaily record.
 */
async function applyTransportLateInValidation(dailyRecord, options = {}) {
  const evalResult = await evaluateTransportLateIn(dailyRecord, options);
  if (!evalResult.waived || !Array.isArray(dailyRecord?.shifts)) {
    return {
      evaluated: evalResult.isEnabled,
      waived: false,
      reason: evalResult.status,
    };
  }

  const matchedSet = new Set(evalResult.matchedShiftNumbers);
  for (const shift of dailyRecord.shifts) {
    if (shift && matchedSet.has(shift.shiftNumber || 1)) {
      shift.isLateIn = false;
      shift.lateInMinutes = 0;
    }
  }

  dailyRecord.totalLateInMinutes = dailyRecord.shifts.reduce(
    (acc, s) => acc + (Number(s?.lateInMinutes) || 0),
    0
  );
  if (typeof dailyRecord.markModified === 'function') {
    dailyRecord.markModified('shifts');
  }

  return { evaluated: true, waived: true };
}

module.exports = {
  evaluateTransportLateIn,
  applyTransportLateInValidation,
  normalizeBusTimeToHHMM,
};
