const HolidayGroup = require('../../holidays/model/HolidayGroup');
const Holiday = require('../../holidays/model/Holiday');
const RosterMeta = require('../../shifts/model/RosterMeta');
const PreScheduledShift = require('../../shifts/model/PreScheduledShift');
const ConfusedShift = require('../../shifts/model/ConfusedShift');
const AttendanceRawLog = require('../../attendance/model/AttendanceRawLog');
const AttendanceDaily = require('../../attendance/model/AttendanceDaily');
const MonthlyAttendanceSummary = require('../../attendance/model/MonthlyAttendanceSummary');
const Leave = require('../../leaves/model/Leave');
const LeaveSplit = require('../../leaves/model/LeaveSplit');
const OD = require('../../leaves/model/OD');
const CCLRequest = require('../../leaves/model/CCLRequest');
const LeaveRegister = require('../../leaves/model/LeaveRegister');
const LeaveRegisterYear = require('../../leaves/model/LeaveRegisterYear');
const LeaveRegisterMonthlySnapshot = require('../../leaves/model/LeaveRegisterMonthlySnapshot');
const MonthlyLeaveRecord = require('../../leaves/model/MonthlyLeaveRecord');
const ELHistory = require('../../leaves/model/ELHistory');
const OT = require('../../overtime/model/OT');
const Permission = require('../../permissions/model/Permission');
const SecurityLog = require('../../security/model/SecurityLog');
const {
  ensureDoc,
  bulkUpsert,
  getMonthDates,
  makeIstDate,
  DEMO_MONTHS,
  FINANCIAL_YEAR,
  FY_START,
  FY_END,
} = require('./utils');

async function seedAttendanceAndLeaves(stats, ctx) {
  const {
    superAdminUser,
    hrUser,
    hodUsersByDept,
    shiftMap,
    divisionMap,
    deptMap,
    groupMap,
    employees,
    employeeByNo,
    userByEmpNo,
  } = ctx;

  const generalShift = shiftMap['General Campus Shift'];
  const morningShift = shiftMap['Morning Academic Shift'];
  const nightShift = shiftMap['Night Security Shift'];

  // 1. Holiday Group & Holidays
  const { doc: campusHolidayGroup } = await ensureDoc(
    HolidayGroup,
    { name: 'All Campus Staff Holidays' },
    {
      name: 'All Campus Staff Holidays',
      description: 'Standard holiday calendar across all Pydah campuses',
      divisionMapping: [
        { division: divisionMap.ENG._id, departments: [deptMap.CSE._id, deptMap.ECE._id, deptMap.ADMIN._id, deptMap.CAMPUS._id] },
        { division: divisionMap.PHARM._id, departments: [deptMap.PHARM._id] },
        { division: divisionMap.DEG._id, departments: [deptMap.MGMT._id] },
      ],
      createdBy: superAdminUser._id,
    },
    stats,
    'HolidayGroup'
  );

  const holidaySpecs = [
    { name: 'Gandhi Jayanti', date: new Date('2026-10-02T00:00:00.000Z'), type: 'National', scope: 'GLOBAL', applicableTo: 'ALL' },
    { name: 'Diwali (Deepavali)', date: new Date('2026-11-08T00:00:00.000Z'), type: 'Regional', scope: 'GLOBAL', applicableTo: 'ALL' },
    { name: 'Engineering Campus Foundation Day', date: new Date('2026-11-18T00:00:00.000Z'), type: 'Academic', scope: 'MAPPING', applicableTo: 'SPECIFIC_GROUPS', divisionMapping: [{ division: divisionMap.ENG._id, employeeGroups: [groupMap.TEACH._id] }] },
    { name: 'Christmas', date: new Date('2026-12-25T00:00:00.000Z'), type: 'National', scope: 'GROUP', groupId: campusHolidayGroup._id, targetGroupIds: [campusHolidayGroup._id], applicableTo: 'SPECIFIC_GROUPS' },
  ];

  const holidayDateSet = new Set(['2026-10-02', '2026-11-08', '2026-12-25']);
  for (const h of holidaySpecs) {
    await ensureDoc(Holiday, { name: h.name, date: h.date }, { ...h, isActive: true, createdBy: superAdminUser._id }, stats, 'Holiday');
  }

  // 2. RosterMeta & PreScheduledShift + AttendanceRawLog + AttendanceDaily + MonthlyAttendanceSummary
  const TODAY_STR = '2026-12-07';

  // Track per-employee monthly attendance counters for PayRegister & Payroll
  const monthlyStatsByEmp = {}; // key: `${emp.emp_no}_${month}`

  for (const m of DEMO_MONTHS) {
    console.log(`   -> Seeding roster & attendance for ${m.month}...`);
    await ensureDoc(
      RosterMeta,
      { month: m.month },
      { month: m.month, updatedBy: hrUser._id },
      stats,
      'RosterMeta'
    );

    const monthDates = getMonthDates(m.year, m.monthNumber);
    const rosterOps = [];
    const rawLogOps = [];
    const dailyOps = [];
    const summaryOps = [];

    for (let empIdx = 0; empIdx < employees.length; empIdx++) {
      const emp = employees[empIdx];
      const dojStr = emp.doj.toISOString().slice(0, 10);
      const leftStr = emp.leftDate ? emp.leftDate.toISOString().slice(0, 10) : null;
      const assignedShift =
        emp.emp_no === 'PYD1025' ? nightShift : empIdx % 5 === 0 ? morningShift : generalShift;

      let presentDays = 0;
      let halfDays = 0;
      let absentDays = 0;
      let leaveDays = 0;
      let odDays = 0;
      let holidayDays = 0;
      let weekOffDays = 0;
      let totalLateMins = 0;
      let lateCount = 0;

      for (const { dateStr, day, isSunday } of monthDates) {
        if (dateStr < dojStr) continue;
        if (leftStr && dateStr > leftStr) continue;

        const isHoliday = holidayDateSet.has(dateStr);
        const rosterStatus = isHoliday ? 'HOL' : isSunday ? 'WO' : null;

        rosterOps.push({
          filter: { employeeNumber: emp.emp_no, date: dateStr },
          doc: {
            employeeNumber: emp.emp_no,
            date: dateStr,
            shiftId: rosterStatus ? null : assignedShift._id,
            status: rosterStatus,
            scheduledBy: hrUser._id,
          },
        });

        // Only generate attendance logs/dailies up to TODAY_STR (2026-12-07)
        if (dateStr > TODAY_STR) continue;

        let dailyStatus = 'PRESENT';
        let inTimeStr = assignedShift.startTime;
        let outTimeStr = assignedShift.endTime;
        let lateInMinutes = 0;
        let earlyOutMinutes = 0;
        let totalHours = 8;
        let payableShifts = 1;

        if (isHoliday) {
          dailyStatus = 'HOLIDAY';
          holidayDays += 1;
          totalHours = 0;
        } else if (isSunday) {
          dailyStatus = 'WEEK_OFF';
          weekOffDays += 1;
          totalHours = 0;
        } else {
          // Deterministic realistic variation per employee & day
          const selector = (empIdx * 7 + day) % 29;
          if (dateStr === TODAY_STR && empIdx % 9 === 0) {
            dailyStatus = 'LEAVE';
            leaveDays += 1;
            totalHours = 0;
            payableShifts = 0;
          } else if (dateStr === TODAY_STR && empIdx === 6) {
            dailyStatus = 'OD';
            odDays += 1;
            payableShifts = 1;
          } else if (selector === 3) {
            dailyStatus = 'ABSENT';
            absentDays += 1;
            totalHours = 0;
            payableShifts = 0;
          } else if (selector === 11) {
            dailyStatus = 'HALF_DAY';
            halfDays += 1;
            inTimeStr = '09:05';
            outTimeStr = '13:10';
            totalHours = 4.08;
            payableShifts = 0.5;
          } else if (selector === 17) {
            dailyStatus = 'LEAVE';
            leaveDays += 1;
            totalHours = 0;
            payableShifts = 0;
          } else if (selector === 23) {
            dailyStatus = 'OD';
            odDays += 1;
            payableShifts = 1;
          } else {
            dailyStatus = 'PRESENT';
            presentDays += 1;
            if (selector % 6 === 0 && assignedShift.startTime === '09:00') {
              inTimeStr = '09:28';
              lateInMinutes = 28;
              lateCount += 1;
              totalLateMins += 28;
            }
          }
        }

        const hasPunches = ['PRESENT', 'HALF_DAY', 'PARTIAL'].includes(dailyStatus);
        const inDate = hasPunches ? makeIstDate(dateStr, inTimeStr) : null;
        const outDate = hasPunches ? makeIstDate(dateStr, outTimeStr) : null;

        if (hasPunches && inDate && outDate) {
          rawLogOps.push(
            {
              filter: { employeeNumber: emp.emp_no, timestamp: inDate, source: 'biometric-realtime' },
              doc: { employeeNumber: emp.emp_no, timestamp: inDate, type: 'IN', source: 'biometric-realtime', date: dateStr },
            },
            {
              filter: { employeeNumber: emp.emp_no, timestamp: outDate, source: 'biometric-realtime' },
              doc: { employeeNumber: emp.emp_no, timestamp: outDate, type: 'OUT', source: 'biometric-realtime', date: dateStr },
            }
          );
        }

        dailyOps.push({
          filter: { employeeNumber: emp.emp_no, date: dateStr },
          doc: {
            employeeNumber: emp.emp_no,
            date: dateStr,
            status: dailyStatus,
            inTime: inDate,
            outTime: outDate,
            totalHours,
            payableShifts,
            lateInMinutes,
            earlyOutMinutes,
            source: ['biometric-realtime'],
            shifts: hasPunches
              ? [
                  {
                    shiftNumber: 1,
                    shiftId: assignedShift._id,
                    shiftName: assignedShift.name,
                    inTime: inDate,
                    outTime: outDate,
                    duration: totalHours,
                    status: dailyStatus === 'HALF_DAY' ? 'HALF_DAY' : 'PRESENT',
                    payableShifts,
                    lateInMinutes,
                    earlyOutMinutes,
                  },
                ]
              : [],
          },
        });
      }

      const paidDays = Math.min(
        m.totalDaysInMonth,
        presentDays + halfDays * 0.5 + odDays + leaveDays + holidayDays + weekOffDays
      );

      monthlyStatsByEmp[`${emp.emp_no}_${m.month}`] = {
        presentDays,
        halfDays,
        absentDays,
        leaveDays,
        odDays,
        holidayDays,
        weekOffDays,
        paidDays,
        lateCount,
        totalLateMins,
      };

      summaryOps.push({
        filter: { employeeId: emp._id, month: m.month },
        doc: {
          employeeId: emp._id,
          emp_no: emp.emp_no,
          month: m.month,
          monthName: m.monthName,
          year: m.year,
          monthNumber: m.monthNumber,
          totalDaysInMonth: m.totalDaysInMonth,
          totalPresentDays: presentDays + halfDays * 0.5,
          totalAbsentDays: absentDays,
          totalLeaves: leaveDays,
          totalODs: odDays,
          totalHolidays: holidayDays,
          totalWeekOffs: weekOffDays,
          totalPayableShifts: paidDays,
          lateInCount: lateCount,
          totalLateInMinutes: totalLateMins,
        },
      });
    }

    await bulkUpsert(PreScheduledShift, rosterOps, stats, 'PreScheduledShift');
    await bulkUpsert(AttendanceRawLog, rawLogOps, stats, 'AttendanceRawLog');
    await bulkUpsert(AttendanceDaily, dailyOps, stats, 'AttendanceDaily');
    await bulkUpsert(MonthlyAttendanceSummary, summaryOps, stats, 'MonthlyAttendanceSummary');
  }

  // 3. ConfusedShift (2 pending, 2 resolved)
  const confusedCases = [
    { empNo: 'PYD1008', date: '2026-12-04', inTime: '08:35', status: 'pending' },
    { empNo: 'PYD1013', date: '2026-12-05', inTime: '08:42', status: 'pending' },
    { empNo: 'PYD1017', date: '2026-11-20', inTime: '08:30', status: 'resolved', assignedShiftId: generalShift._id, reviewedBy: hrUser._id },
    { empNo: 'PYD1021', date: '2026-11-24', inTime: '08:40', status: 'resolved', assignedShiftId: morningShift._id, reviewedBy: hrUser._id },
  ];
  for (const c of confusedCases) {
    await ensureDoc(
      ConfusedShift,
      { employeeNumber: c.empNo, date: c.date },
      {
        employeeNumber: c.empNo,
        date: c.date,
        inTime: makeIstDate(c.date, c.inTime),
        status: c.status,
        possibleShifts: [
          { shiftId: morningShift._id, shiftName: morningShift.name, startTime: morningShift.startTime, endTime: morningShift.endTime },
          { shiftId: generalShift._id, shiftName: generalShift.name, startTime: generalShift.startTime, endTime: generalShift.endTime },
        ],
        assignedShiftId: c.assignedShiftId || null,
        reviewedBy: c.reviewedBy || null,
      },
      stats,
      'ConfusedShift'
    );
  }

  // 4. Leaves, LeaveSplits, ODs, CCLRequests
  const leaveSpecs = [
    { empNo: 'PYD1007', leaveType: 'CL', fromDate: '2026-10-12', toDate: '2026-10-13', days: 2, status: 'approved', purpose: 'Family function at Rajahmundry' },
    { empNo: 'PYD1008', leaveType: 'EL', fromDate: '2026-11-02', toDate: '2026-11-04', days: 3, status: 'approved', purpose: 'Outstation personal travel' },
    { empNo: 'PYD1010', leaveType: 'SL', fromDate: '2026-11-16', toDate: '2026-11-16', days: 1, status: 'approved', purpose: 'Viral fever and rest' },
    { empNo: 'PYD1012', leaveType: 'CL', fromDate: '2026-12-07', toDate: '2026-12-08', days: 2, status: 'approved', purpose: 'Attending sister wedding' },
    { empNo: 'PYD1014', leaveType: 'CL', fromDate: '2026-12-10', toDate: '2026-12-11', days: 2, status: 'hod_approved', purpose: 'Home renovation work' },
    { empNo: 'PYD1016', leaveType: 'EL', fromDate: '2026-12-14', toDate: '2026-12-16', days: 3, status: 'pending', purpose: 'Tirupati pilgrimage with family' },
    { empNo: 'PYD1019', leaveType: 'CL', fromDate: '2026-12-09', toDate: '2026-12-09', days: 1, status: 'pending', purpose: 'Personal bank & passport work' },
    { empNo: 'PYD1021', leaveType: 'LOP', fromDate: '2026-11-26', toDate: '2026-11-27', days: 2, status: 'rejected', purpose: 'Extended weekend trip', nature: 'lop' },
    { empNo: 'PYD1022', leaveType: 'CL', fromDate: '2026-10-22', toDate: '2026-10-22', days: 1, status: 'cancelled', purpose: 'Cancelled travel plan' },
  ];

  const leaveOps = [];
  for (const l of leaveSpecs) {
    const emp = employeeByNo[l.empNo];
    const usr = userByEmpNo[l.empNo];
    const fromD = new Date(`${l.fromDate}T00:00:00.000Z`);
    const toD = new Date(`${l.toDate}T00:00:00.000Z`);
    leaveOps.push({
      filter: { employeeId: emp._id, fromDate: fromD, toDate: toD, leaveType: l.leaveType },
      doc: {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        leaveType: l.leaveType,
        leaveNature: l.nature || 'paid',
        fromDate: fromD,
        toDate: toD,
        numberOfDays: l.days,
        purpose: l.purpose,
        contactNumber: emp.phone_number,
        division_id: emp.division_id,
        department_id: emp.department_id,
        department: emp.department_id,
        designation: emp.designation_id,
        appliedBy: usr._id,
        status: l.status,
        approvals: {
          hod: { status: l.status === 'pending' ? 'pending' : 'approved', approvedBy: hrUser._id },
          hr: { status: l.status === 'approved' ? 'approved' : l.status === 'rejected' ? 'rejected' : 'pending', approvedBy: l.status === 'approved' ? hrUser._id : null },
        },
        isActive: true,
      },
    });
  }
  await bulkUpsert(Leave, leaveOps, stats, 'Leave');

  // LeaveSplit for the first approved leave
  const firstLeave = await Leave.findOne({ emp_no: 'PYD1007', fromDate: new Date('2026-10-12T00:00:00.000Z') });
  if (firstLeave) {
    const l0 = firstLeave;
    await ensureDoc(
      LeaveSplit,
      { leaveId: l0._id, date: new Date('2026-10-12T00:00:00.000Z'), isHalfDay: false, halfDayType: null },
      {
        leaveId: l0._id,
        employeeId: l0.employeeId,
        emp_no: l0.emp_no,
        date: new Date('2026-10-12T00:00:00.000Z'),
        leaveType: 'CL',
        leaveNature: 'paid',
        status: 'approved',
        originalLeaveType: 'CL',
        numberOfDays: 1,
        splitBy: hrUser._id,
        financialYear: FINANCIAL_YEAR,
        month: '2026-10',
      },
      stats,
      'LeaveSplit'
    );
  }

  // ODs
  const odSpecs = [
    { empNo: 'PYD1007', odType: 'OFFICIAL', fromDate: '2026-12-07', toDate: '2026-12-07', days: 1, status: 'approved', place: 'JNTUK Kakinada', purpose: 'Board of Studies & Exam Inspection' },
    { empNo: 'PYD1009', odType: 'CONFERENCE', fromDate: '2026-11-12', toDate: '2026-11-13', days: 2, status: 'approved', place: 'IIT Hyderabad', purpose: 'AI & ML National Faculty Development Program' },
    { empNo: 'PYD1017', odType: 'INSPECTION', fromDate: '2026-12-11', toDate: '2026-12-11', days: 1, status: 'hod_approved', place: 'PCI Regional Office, Vijayawada', purpose: 'Pharmacy Council Accreditation Submission' },
    { empNo: 'PYD1020', odType: 'OFFICIAL', fromDate: '2026-12-15', toDate: '2026-12-15', days: 1, status: 'pending', place: 'Adikavi Nannaya University', purpose: 'MBA Syllabus Committee Meeting' },
  ];

  const odOps = [];
  for (const o of odSpecs) {
    const emp = employeeByNo[o.empNo];
    const usr = userByEmpNo[o.empNo];
    const fromD = new Date(`${o.fromDate}T00:00:00.000Z`);
    const toD = new Date(`${o.toDate}T00:00:00.000Z`);
    odOps.push({
      filter: { employeeId: emp._id, fromDate: fromD, toDate: toD },
      doc: {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        odType: o.odType,
        fromDate: fromD,
        toDate: toD,
        numberOfDays: o.days,
        purpose: o.purpose,
        placeVisited: o.place,
        contactNumber: emp.phone_number,
        division_id: emp.division_id,
        department_id: emp.department_id,
        department: emp.department_id,
        designation: emp.designation_id,
        appliedBy: usr._id,
        status: o.status,
        isActive: true,
      },
    });
  }
  await bulkUpsert(OD, odOps, stats, 'OD');

  // CCL Requests
  const cclSpecs = [
    { empNo: 'PYD1011', date: '2026-11-08', status: 'approved', purpose: 'Diwali day server room & lab UPS monitoring' },
    { empNo: 'PYD1024', date: '2026-10-02', status: 'approved', purpose: 'Gandhi Jayanti campus security duty' },
    { empNo: 'PYD1015', date: '2026-12-06', status: 'pending', purpose: 'Sunday lab equipment calibration' },
  ];
  for (const c of cclSpecs) {
    const emp = employeeByNo[c.empNo];
    const usr = userByEmpNo[c.empNo];
    await ensureDoc(
      CCLRequest,
      { employeeId: emp._id, date: new Date(`${c.date}T00:00:00.000Z`) },
      {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        date: new Date(`${c.date}T00:00:00.000Z`),
        isHalfDay: false,
        assignedBy: hrUser._id,
        appliedBy: usr._id,
        purpose: c.purpose,
        division_id: emp.division_id,
        department_id: emp.department_id,
        status: c.status,
      },
      stats,
      'CCLRequest'
    );
  }

  // 5. LeaveRegisterYear, LeaveRegister, LeaveRegisterMonthlySnapshot, MonthlyLeaveRecord, ELHistory
  const lryOps = [];
  const lrOps = [];
  const lrsOps = [];
  const mlrOps = [];
  const elhOps = [];

  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    lryOps.push({
      filter: { employeeId: emp._id, financialYear: FINANCIAL_YEAR },
      doc: {
        employeeId: emp._id,
        empNo: emp.emp_no,
        financialYear: FINANCIAL_YEAR,
        financialYearStart: FY_START,
        financialYearEnd: FY_END,
        source: 'INITIAL_POLICY_SYNC',
        yearlyTransactions: [
          {
            transactionKind: 'CREDIT',
            leaveType: 'CL',
            days: 12,
            description: 'Annual Casual Leave Credit FY 2026-27',
          },
          {
            transactionKind: 'CREDIT',
            leaveType: 'EL',
            days: emp.earnedLeaves || 8,
            description: 'Earned Leave Opening Balance',
          },
        ],
        months: [
          {
            payrollMonthIndex: 7,
            payPeriodStart: new Date('2026-10-01T00:00:00.000Z'),
            payPeriodEnd: new Date('2026-10-31T23:59:59.999Z'),
            transactions: [
              {
                leaveType: 'EL',
                transactionType: 'CREDIT',
                days: 1.5,
                startDate: new Date('2026-10-01T00:00:00.000Z'),
                endDate: new Date('2026-10-31T00:00:00.000Z'),
                reason: 'Monthly EL accrual for October 2026',
              },
            ],
          },
        ],
      },
    });

    lrOps.push({
      filter: { employeeId: emp._id, financialYear: FINANCIAL_YEAR, month: 10, year: 2026, leaveType: 'CL' },
      doc: {
        employeeId: emp._id,
        empNo: emp.emp_no,
        employeeName: emp.employee_name,
        designation: 'Staff',
        department: 'Department',
        divisionId: emp.division_id,
        departmentId: emp.department_id,
        dateOfJoining: emp.doj,
        employmentStatus: emp.is_active ? 'active' : 'resigned',
        leaveType: 'CL',
        transactionType: 'CREDIT',
        days: 12,
        startDate: FY_START,
        endDate: FY_END,
        month: 10,
        year: 2026,
        financialYear: FINANCIAL_YEAR,
        payrollCycleStart: new Date('2026-10-01T00:00:00.000Z'),
        payrollCycleEnd: new Date('2026-10-31T23:59:59.999Z'),
        financialYearStart: FY_START,
        financialYearEnd: FY_END,
        status: 'APPROVED',
        autoGeneratedType: 'INITIAL_BALANCE',
      },
    });

    lrsOps.push({
      filter: { employeeId: emp._id, financialYear: FINANCIAL_YEAR, month: 11, year: 2026 },
      doc: {
        employeeId: emp._id,
        empNo: emp.emp_no,
        financialYear: FINANCIAL_YEAR,
        month: 11,
        year: 2026,
        openingBalance: { cl: 11, el: 8, ccl: emp.compensatoryOffs || 0 },
        closingBalance: { cl: 10, el: 9.5, ccl: emp.compensatoryOffs || 0 },
      },
    });

    mlrOps.push({
      filter: { employeeId: emp._id, month: '2026-11' },
      doc: {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        month: '2026-11',
        year: 2026,
        monthNumber: 11,
        financialYear: FINANCIAL_YEAR,
        summary: {
          totalLeaveDays: i % 4 === 0 ? 1 : 0,
          leaveTypesBreakdown: i % 4 === 0 ? [{ leaveType: 'CL', days: 1, nature: 'paid', leaveIds: [] }] : [],
          leaveNaturesBreakdown: i % 4 === 0 ? [{ nature: 'paid', days: 1, leaveIds: [] }] : [],
        },
      },
    });

    elhOps.push({
      filter: { employeeId: emp._id, month: 11, year: 2026, type: 'CREDIT' },
      doc: {
        employeeId: emp._id,
        empNo: emp.emp_no,
        month: 11,
        year: 2026,
        days: 1.5,
        type: 'CREDIT',
        source: 'AUTO_ACCRUAL',
        remarks: 'November 2026 attendance-based EL credit',
      },
    });
  }

  await bulkUpsert(LeaveRegisterYear, lryOps, stats, 'LeaveRegisterYear');
  await bulkUpsert(LeaveRegister, lrOps, stats, 'LeaveRegister');
  await bulkUpsert(LeaveRegisterMonthlySnapshot, lrsOps, stats, 'LeaveRegisterMonthlySnapshot');
  await bulkUpsert(MonthlyLeaveRecord, mlrOps, stats, 'MonthlyLeaveRecord');
  await bulkUpsert(ELHistory, elhOps, stats, 'ELHistory');

  // 6. Overtime (OT)
  const otSpecs = [
    { empNo: 'PYD1011', date: '2026-11-14', otIn: '17:00', otOut: '19:30', hours: 2.5, status: 'approved', reason: 'NAAC Lab Audit server setup' },
    { empNo: 'PYD1015', date: '2026-11-22', otIn: '17:00', otOut: '19:00', hours: 2, status: 'approved', reason: 'ECE Microprocessor Lab maintenance' },
    { empNo: 'PYD1024', date: '2026-12-03', otIn: '17:00', otOut: '20:00', hours: 3, status: 'hod_approved', reason: 'Campus convocation evening security' },
    { empNo: 'PYD1025', date: '2026-12-06', otIn: '06:00', otOut: '08:00', hours: 2, status: 'pending', reason: 'Morning gate shift handover extension' },
  ];
  const otOps = [];
  for (const ot of otSpecs) {
    const emp = employeeByNo[ot.empNo];
    const usr = userByEmpNo[ot.empNo];
    otOps.push({
      filter: { employeeId: emp._id, date: ot.date },
      doc: {
        employeeId: emp._id,
        employeeNumber: emp.emp_no,
        date: ot.date,
        shiftId: generalShift._id,
        employeeInTime: makeIstDate(ot.date, '09:00'),
        shiftEndTime: '17:00',
        otInTime: makeIstDate(ot.date, ot.otIn),
        otOutTime: makeIstDate(ot.date, ot.otOut),
        otHours: ot.hours,
        comments: ot.reason,
        status: ot.status,
        source: 'manual_request',
        division_id: emp.division_id,
        department_id: emp.department_id,
        requestedBy: usr._id,
        approvedBy: ot.status === 'approved' ? hrUser._id : null,
      },
    });
  }
  await bulkUpsert(OT, otOps, stats, 'OT');

  // 7. Permissions & SecurityLogs (including today 2026-12-07 gate passes!)
  const permSpecs = [
    { empNo: 'PYD1008', date: TODAY_STR, start: '11:00', end: '12:30', hours: 1.5, type: 'mid_shift', status: 'approved', qrCode: 'DEMO-QR-PYD1008-DEC07', purpose: 'Bank loan documentation at SBI Kakinada' },
    { empNo: 'PYD1013', date: TODAY_STR, start: '14:00', end: '15:30', hours: 1.5, type: 'mid_shift', status: 'checked_out', qrCode: 'DEMO-QR-PYD1013-DEC07', purpose: 'Child school parent-teacher meeting' },
    { empNo: 'PYD1017', date: '2026-12-05', start: '09:00', end: '09:45', hours: 0.75, type: 'late_in', status: 'checked_in', qrCode: 'DEMO-QR-PYD1017-DEC05', purpose: 'Medical checkup at Apollo Clinic' },
    { empNo: 'PYD1020', date: TODAY_STR, start: '16:00', end: '17:00', hours: 1, type: 'early_out', status: 'pending', qrCode: 'DEMO-QR-PYD1020-DEC07', purpose: 'Family railway station pickup' },
  ];

  const securityVerifier = userByEmpNo['PYD1024'] || hrUser;
  for (const p of permSpecs) {
    const emp = employeeByNo[p.empNo];
    const usr = userByEmpNo[p.empNo];
    const { doc: permDoc } = await ensureDoc(
      Permission,
      { qrCode: p.qrCode },
      {
        employeeId: emp._id,
        employeeNumber: emp.emp_no,
        date: p.date,
        permissionStartTime: makeIstDate(p.date, p.start),
        permissionEndTime: makeIstDate(p.date, p.end),
        permissionHours: p.hours,
        permissionType: p.type,
        purpose: p.purpose,
        status: p.status,
        qrCode: p.qrCode,
        creationSource: 'manual',
        division_id: emp.division_id,
        department_id: emp.department_id,
        requestedBy: usr._id,
        approvedBy: p.status !== 'pending' ? hrUser._id : null,
      },
      stats,
      'Permission'
    );

    if (p.status === 'checked_out' || p.status === 'checked_in') {
      await ensureDoc(
        SecurityLog,
        { permissionId: permDoc._id, actionType: 'GATE_OUT' },
        {
          permissionId: permDoc._id,
          employeeId: emp._id,
          actionType: 'GATE_OUT',
          status: 'SUCCESS',
          verifiedBy: securityVerifier._id,
          details: `Demo gate out verified for ${emp.emp_no}`,
          timestamp: makeIstDate(p.date, p.start),
        },
        stats,
        'SecurityLog'
      );
    }
    if (p.status === 'checked_in') {
      await ensureDoc(
        SecurityLog,
        { permissionId: permDoc._id, actionType: 'GATE_IN' },
        {
          permissionId: permDoc._id,
          employeeId: emp._id,
          actionType: 'GATE_IN',
          status: 'SUCCESS',
          verifiedBy: securityVerifier._id,
          details: `Demo gate in verified for ${emp.emp_no}`,
          timestamp: makeIstDate(p.date, p.end),
        },
        stats,
        'SecurityLog'
      );
    }
  }

  return { monthlyStatsByEmp };
}

module.exports = { seedAttendanceAndLeaves };
