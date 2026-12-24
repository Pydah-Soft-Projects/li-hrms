jest.mock('../../model/Shift', () => ({ find: jest.fn() }));
jest.mock('../../../employees/model/Employee', () => ({ find: jest.fn() }));
jest.mock('../../../employees/model/EmployeeGroup', () => ({ find: jest.fn() }));
jest.mock('../../../attendance/model/AttendanceDaily', () => ({ find: jest.fn() }));
jest.mock('../../model/PreScheduledShift', () => ({ find: jest.fn() }));

const Shift = require('../../model/Shift');
const Employee = require('../../../employees/model/Employee');
const EmployeeGroup = require('../../../employees/model/EmployeeGroup');
const AttendanceDaily = require('../../../attendance/model/AttendanceDaily');
const PreScheduledShift = require('../../model/PreScheduledShift');
const { getPublicShifts } = require('../shiftPublicController');
const { getAvailableFields } = require('../../../settings/controllers/apiKeySettingsController');

function mockChain(result) {
  const chain = {
    select: jest.fn(() => chain),
    populate: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    lean: jest.fn().mockResolvedValue(result),
  };
  return chain;
}

describe('Public Shifts & API Key Fields', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('getAvailableFields includes employee_group, shifts, in_time, out_time', async () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await getAvailableFields({}, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const ids = res.json.mock.calls[0][0].data.map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining(['employee_group', 'shifts', 'in_time', 'out_time'])
    );
  });

  test('getPublicShifts returns shifts, groups, and employee in/out times when allowed', async () => {
    const shiftDoc = {
      _id: 's1',
      name: 'General',
      startTime: '09:00',
      endTime: '18:00',
      duration: 9,
      payableShifts: 1,
      gracePeriod: 15,
      isActive: true,
    };
    const groupDoc = { _id: 'g1', name: 'Teaching Staff', code: 'TS', isActive: true };
    const empDoc = {
      _id: 'e1',
      emp_no: 'EMP001',
      employee_name: 'Alice',
      is_active: true,
      employee_group_id: { name: 'Teaching Staff', code: 'TS' },
      weekdayShiftSchedule: {
        schedule: [{ weekday: 4, isWeekOff: false, shiftId: 's1' }],
      },
    };

    Shift.find.mockImplementation(() => mockChain([shiftDoc]));
    EmployeeGroup.find.mockImplementation(() => mockChain([groupDoc]));
    Employee.find.mockImplementation(() => mockChain([empDoc]));
    PreScheduledShift.find.mockImplementation(() => mockChain([]));
    AttendanceDaily.find.mockImplementation(() =>
      mockChain([
        {
          employeeNumber: 'EMP001',
          date: '2026-12-24',
          status: 'PRESENT',
          totalWorkingHours: 8.5,
          shifts: [
            {
              shiftNumber: 1,
              shiftId: 's1',
              shiftName: 'General',
              shiftStartTime: '09:00',
              shiftEndTime: '18:00',
              inTime: new Date('2026-12-24T03:35:00.000Z'),
              outTime: new Date('2026-12-24T12:30:00.000Z'),
              status: 'complete',
              workingHours: 8.5,
            },
          ],
        },
      ])
    );

    const req = {
      query: { date: '2026-12-24' },
      apiClient: {
        allowedFields: ['emp_no', 'employee_name', 'status', 'employee_group', 'shifts', 'in_time', 'out_time'],
      },
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await getPublicShifts(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.date).toBe('2026-12-24');
    expect(payload.shifts).toHaveLength(1);
    expect(payload.groups).toHaveLength(1);
    expect(payload.data[0].employee_group).toBe('Teaching Staff');
    expect(payload.data[0].assignedShift.shift.name).toBe('General');
    expect(payload.data[0].in_time).toEqual(new Date('2026-12-24T03:35:00.000Z'));
    expect(payload.data[0].out_time).toEqual(new Date('2026-12-24T12:30:00.000Z'));
  });
});
