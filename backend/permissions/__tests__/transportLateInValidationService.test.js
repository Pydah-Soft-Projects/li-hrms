const {
  evaluateTransportLateIn,
  applyTransportLateInValidation,
  normalizeBusTimeToHHMM,
} = require('../services/transportLateInValidationService');

describe('transportLateInValidationService', () => {
  const makeDaily = (punchInIso, lateMinutes = 25) => ({
    employeeNumber: '1254',
    date: '2026-12-03',
    totalLateInMinutes: lateMinutes,
    shifts: [
      {
        shiftNumber: 1,
        inTime: new Date(punchInIso),
        isLateIn: true,
        lateInMinutes: lateMinutes,
      },
    ],
    markModified: jest.fn(),
  });

  test('normalizes bus firstInTime strings properly', () => {
    expect(normalizeBusTimeToHHMM('08:43')).toBe('08:43');
    expect(normalizeBusTimeToHHMM('8:05:30')).toBe('08:05');
    expect(normalizeBusTimeToHHMM('08:43 AM')).toBe('08:43');
    expect(normalizeBusTimeToHHMM('01:15 PM')).toBe('13:15');
    expect(normalizeBusTimeToHHMM('—')).toBeNull();
    expect(normalizeBusTimeToHHMM('')).toBeNull();
  });

  test('does not waive late-in when transport validation is disabled', async () => {
    const daily = makeDaily('2026-12-03T08:55:00+05:30', 25);
    const res = await applyTransportLateInValidation(daily, {
      settings: { transportValidation: { isEnabled: false, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: jest.fn(),
    });

    expect(res).toEqual({ evaluated: false, waived: false, reason: 'disabled' });
    expect(daily.shifts[0].isLateIn).toBe(true);
    expect(daily.shifts[0].lateInMinutes).toBe(25);
  });

  test('does not waive late-in when employee has no approved transport pass', async () => {
    const daily = makeDaily('2026-12-03T08:55:00+05:30', 25);
    const res = await applyTransportLateInValidation(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: false }),
    });

    expect(res).toEqual({ evaluated: true, waived: false, reason: 'no_pass' });
    expect(daily.shifts[0].isLateIn).toBe(true);
  });

  test('does not waive late-in when bus arrival time is missing', async () => {
    const daily = makeDaily('2026-12-03T08:55:00+05:30', 25);
    const res = await applyTransportLateInValidation(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: true, busId: 'AP-39-VA-1852', firstInTime: '—' }),
    });

    expect(res).toEqual({ evaluated: true, waived: false, reason: 'no_bus_time' });
    expect(daily.shifts[0].isLateIn).toBe(true);
  });

  test('waives late-in when punchIn is before bus arrival time (within bus grace deadline)', async () => {
    const daily = makeDaily('2026-12-03T08:40:00+05:30', 10);
    const res = await evaluateTransportLateIn(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: true, busId: 'AP-39-VA-1852', firstInTime: '08:45' }),
    });

    expect(res.status).toBe('within_grace');
    expect(res.waived).toBe(true);
    expect(daily.shifts[0].isLateIn).toBe(true);
    expect(daily.shifts[0].lateInMinutes).toBe(10);
  });

  test('waives late-in when punchIn equals bus arrival time', async () => {
    const daily = makeDaily('2026-12-03T08:45:00+05:30', 15);
    const res = await evaluateTransportLateIn(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: true, busId: 'AP-39-VA-1852', firstInTime: '08:45' }),
    });

    expect(res.status).toBe('within_grace');
    expect(res.waived).toBe(true);
    // Read-only evaluateTransportLateIn does not mutate dailyRecord
    expect(daily.shifts[0].isLateIn).toBe(true);
  });

  test('waives late-in when punchIn is after bus arrival and within grace minutes', async () => {
    const daily = makeDaily('2026-12-03T08:58:00+05:30', 28);
    const res = await applyTransportLateInValidation(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: true, busId: 'AP-39-VA-1852', firstInTime: '08:45' }),
    });

    expect(res).toEqual({ evaluated: true, waived: true });
    expect(daily.shifts[0].isLateIn).toBe(false);
    expect(daily.shifts[0].lateInMinutes).toBe(0);
    expect(daily.totalLateInMinutes).toBe(0);
    expect(daily.markModified).toHaveBeenCalledWith('shifts');
  });

  test('keeps late-in when punchIn is after bus arrival + grace minutes', async () => {
    const daily = makeDaily('2026-12-03T09:05:00+05:30', 35);
    const res = await evaluateTransportLateIn(daily, {
      settings: { transportValidation: { isEnabled: true, graceMinutesAfterBusArrival: 15 } },
      fetchBusArrival: async () => ({ hasPass: true, busId: 'AP-39-VA-1852', firstInTime: '08:45' }),
    });

    expect(res.status).toBe('late_after_bus');
    expect(res.waived).toBe(false);
    expect(res.lateAfterBusMinutes).toBe(5);
    expect(daily.shifts[0].isLateIn).toBe(true);
    expect(daily.shifts[0].lateInMinutes).toBe(35);
  });
});
