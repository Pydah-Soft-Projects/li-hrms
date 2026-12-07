const PayRegisterSummary = require('../../pay-register/model/PayRegisterSummary');
const Loan = require('../../loans/model/Loan');
const ArrearsRequest = require('../../arrears/model/ArrearsRequest');
const DeductionRequest = require('../../manual-deductions/model/DeductionRequest');
const PayrollBatch = require('../../payroll/model/PayrollBatch');
const PayrollRecord = require('../../payroll/model/PayrollRecord');
const PayrollPayslipSnapshot = require('../../payroll/model/PayrollPayslipSnapshot');
const PayrollTransaction = require('../../payroll/model/PayrollTransaction');
const PayrollSalaryHoldHistory = require('../../payroll/model/PayrollSalaryHoldHistory');
const PaysheetAdjustmentRequest = require('../../payroll/model/PaysheetAdjustmentRequest');
const SecondSalaryBatch = require('../../payroll/model/SecondSalaryBatch');
const SecondSalaryRecord = require('../../payroll/model/SecondSalaryRecord');
const BonusPolicy = require('../../bonus/model/BonusPolicy');
const BonusBatch = require('../../bonus/model/BonusBatch');
const BonusRecord = require('../../bonus/model/BonusRecord');
const { ensureDoc, DEMO_MONTHS } = require('./utils');

async function seedPayrollAndCompensation(stats, ctx) {
  const {
    superAdminUser,
    hrUser,
    divisionMap,
    deptMap,
    employees,
    employeeByNo,
    userByEmpNo,
    monthlyStatsByEmp,
  } = ctx;

  // 1. Loans & Salary Advances
  const loanSpecs = [
    {
      formNo: 2026001,
      empNo: 'PYD1007',
      requestType: 'loan',
      amount: 120000,
      duration: 12,
      emi: 10000,
      status: 'active',
      reason: 'Home renovation and solar inverter installation',
    },
    {
      formNo: 2026002,
      empNo: 'PYD1011',
      requestType: 'loan',
      amount: 60000,
      duration: 12,
      emi: 5000,
      status: 'completed',
      reason: 'Family medical emergency expenses',
    },
    {
      formNo: 2026003,
      empNo: 'PYD1015',
      requestType: 'salary_advance',
      amount: 15000,
      duration: 3,
      emi: 5000,
      status: 'active',
      reason: 'Festival & children school fee advance',
    },
    {
      formNo: 2026004,
      empNo: 'PYD1018',
      requestType: 'loan',
      amount: 80000,
      duration: 10,
      emi: 8000,
      status: 'hod_approved',
      reason: 'Two-wheeler purchase for campus commute',
    },
    {
      formNo: 2026005,
      empNo: 'PYD1025',
      requestType: 'salary_advance',
      amount: 10000,
      duration: 2,
      emi: 5000,
      status: 'pending',
      reason: 'Urgent household repair advance',
    },
  ];

  const activeLoanByEmpNo = {};
  for (const l of loanSpecs) {
    const emp = employeeByNo[l.empNo];
    const usr = userByEmpNo[l.empNo];
    const { doc: loanDoc } = await ensureDoc(
      Loan,
      { applicationFormNumber: l.formNo },
      {
        applicationFormNumber: l.formNo,
        employeeId: emp._id,
        emp_no: emp.emp_no,
        requestType: l.requestType,
        amount: l.amount,
        originalAmount: l.amount,
        reason: l.reason,
        duration: l.duration,
        status: l.status,
        department: emp.department_id,
        designation: emp.designation_id,
        division_id: emp.division_id,
        appliedBy: usr._id,
        loanConfig: {
          emiAmount: l.emi,
          totalInstallments: l.duration,
          remainingBalance: l.status === 'completed' ? 0 : l.amount - l.emi * 2,
        },
        disbursement:
          l.status === 'active' || l.status === 'completed'
            ? {
                disbursedAmount: l.amount,
                disbursedAt: new Date('2026-09-05T10:00:00.000Z'),
                disbursedBy: hrUser._id,
                disbursementMethod: 'bank_transfer',
              }
            : undefined,
      },
      stats,
      'Loan'
    );
    if (l.status === 'active') {
      activeLoanByEmpNo[l.empNo] = { loanDoc, emi: l.emi, requestType: l.requestType };
    }
  }

  // 2. ArrearsRequest & DeductionRequest
  const arrearsSpecs = [
    { empNo: 'PYD1008', amount: 6000, remaining: 0, status: 'settled', reason: 'Annual increment arrear (Aug-Sep 2026)' },
    { empNo: 'PYD1013', amount: 4500, remaining: 2250, status: 'partially_settled', reason: 'AICTE Pay Revision arrear installment' },
    { empNo: 'PYD1016', amount: 5000, remaining: 5000, status: 'pending_hr', reason: 'Additional lab workload honorarium arrear' },
  ];
  const arrearByEmpNo = {};
  for (const a of arrearsSpecs) {
    const emp = employeeByNo[a.empNo];
    const { doc } = await ensureDoc(
      ArrearsRequest,
      { employee: emp._id, reason: a.reason },
      {
        employee: emp._id,
        type: 'direct',
        totalAmount: a.amount,
        remainingAmount: a.remaining,
        reason: a.reason,
        status: a.status,
        createdBy: hrUser._id,
      },
      stats,
      'ArrearsRequest'
    );
    arrearByEmpNo[a.empNo] = doc;
  }

  const deductionSpecs = [
    { empNo: 'PYD1014', amount: 1500, remaining: 0, status: 'settled', reason: 'Campus quarters electricity bill recovery' },
    { empNo: 'PYD1022', amount: 2000, remaining: 1000, status: 'partially_settled', reason: 'Library book replacement recovery' },
    { empNo: 'PYD1019', amount: 800, remaining: 800, status: 'pending_hod', reason: 'Lab glassware breakage recovery' },
  ];
  const deductionByEmpNo = {};
  for (const d of deductionSpecs) {
    const emp = employeeByNo[d.empNo];
    const { doc } = await ensureDoc(
      DeductionRequest,
      { employee: emp._id, reason: d.reason },
      {
        employee: emp._id,
        type: 'direct',
        totalAmount: d.amount,
        remainingAmount: d.remaining,
        reason: d.reason,
        status: d.status,
        createdBy: hrUser._id,
      },
      stats,
      'DeductionRequest'
    );
    deductionByEmpNo[d.empNo] = doc;
  }

  // 3. PayRegisterSummary + PayrollBatch + PayrollRecord + PayrollPayslipSnapshot + PayrollTransaction
  const batchStatusByMonth = {
    '2026-10': 'complete',
    '2026-11': 'approved',
    '2026-12': 'pending',
  };
  const recordStatusByMonth = {
    '2026-10': 'processed',
    '2026-11': 'approved',
    '2026-12': 'calculated',
  };

  // Group active/relevant employees by division + department for batches
  const deptDivPairs = [
    { div: divisionMap.ENG, dept: deptMap.CSE, code: 'ENG-CSE' },
    { div: divisionMap.ENG, dept: deptMap.ECE, code: 'ENG-ECE' },
    { div: divisionMap.ENG, dept: deptMap.ADMIN, code: 'ENG-ADMIN' },
    { div: divisionMap.ENG, dept: deptMap.CAMPUS, code: 'ENG-CAMPUS' },
    { div: divisionMap.PHARM, dept: deptMap.PHARM, code: 'PHARM-PHARM' },
    { div: divisionMap.DEG, dept: deptMap.MGMT, code: 'DEG-MGMT' },
  ];

  let novSampleRecord = null;

  for (const m of DEMO_MONTHS) {
    for (const pair of deptDivPairs) {
      const pairEmps = employees.filter(
        (e) =>
          String(e.division_id) === String(pair.div._id) &&
          String(e.department_id) === String(pair.dept._id) &&
          e.doj.toISOString().slice(0, 7) <= m.month &&
          (!e.leftDate || e.leftDate.toISOString().slice(0, 7) >= m.month)
      );
      if (pairEmps.length === 0) continue;

      const batchNumber = `DEMO-PB-${m.month}-${pair.code}`;
      const batchStatus = batchStatusByMonth[m.month];

      const { doc: batchDoc } = await ensureDoc(
        PayrollBatch,
        { division: pair.div._id, department: pair.dept._id, month: m.month, year: m.year },
        {
          batchNumber,
          scope: 'department',
          division: pair.div._id,
          department: pair.dept._id,
          month: m.month,
          year: m.year,
          monthNumber: m.monthNumber,
          status: batchStatus,
          totalEmployees: pairEmps.length,
          createdBy: hrUser._id,
          approvedBy: batchStatus !== 'pending' ? superAdminUser._id : null,
          completedBy: batchStatus === 'complete' ? superAdminUser._id : null,
          statusHistory: [{ status: batchStatus, changedBy: hrUser._id }],
        },
        stats,
        'PayrollBatch'
      );

      let batchTotalGross = 0;
      let batchTotalDeductions = 0;
      let batchTotalNet = 0;
      const batchRecordIds = [];

      for (const emp of pairEmps) {
        const stat = monthlyStatsByEmp[`${emp.emp_no}_${m.month}`] || {
          presentDays: 22,
          halfDays: 0,
          absentDays: 1,
          leaveDays: 1,
          odDays: 0,
          holidayDays: 1,
          weekOffDays: 4,
          paidDays: m.totalDaysInMonth - 1,
        };

        await ensureDoc(
          PayRegisterSummary,
          { employeeId: emp._id, month: m.month },
          {
            employeeId: emp._id,
            emp_no: emp.emp_no,
            department_id: emp.department_id,
            month: m.month,
            monthName: m.monthName,
            year: m.year,
            monthNumber: m.monthNumber,
            totalDaysInMonth: m.totalDaysInMonth,
            status: m.month === '2026-12' ? 'draft' : 'finalized',
            totals: {
              presentDays: stat.presentDays,
              halfDays: stat.halfDays,
              absentDays: stat.absentDays,
              paidLeaveDays: stat.leaveDays,
              odDays: stat.odDays,
              holidayDays: stat.holidayDays,
              weekOffDays: stat.weekOffDays,
              totalPaidDays: stat.paidDays,
            },
          },
          stats,
          'PayRegisterSummary'
        );

        const baseSalary = emp.gross_salary || 40000;
        const proration = stat.paidDays / m.totalDaysInMonth;
        const basicPay = Math.round(baseSalary * 0.6 * proration);
        const hra = Math.round(baseSalary * 0.2 * proration);
        const da = Math.round(baseSalary * 0.1 * proration);
        const transport = Math.round(1800 * proration);
        const totalAllowances = hra + da + transport;
        const arrearAmount = m.month === '2026-11' && emp.emp_no === 'PYD1013' ? 2250 : 0;
        const grossSalary = basicPay + totalAllowances + arrearAmount;

        const pfEmp = Math.round(Math.min(basicPay, 15000) * 0.12);
        const esiEmp = baseSalary <= 21000 ? Math.round(grossSalary * 0.0075) : 0;
        const pt = grossSalary > 20000 ? 200 : grossSalary > 15000 ? 150 : 0;
        const activeLoan = activeLoanByEmpNo[emp.emp_no];
        const emiDeduction = activeLoan && m.month !== '2026-12' ? activeLoan.emi : 0;
        const manualDed = m.month === '2026-11' && emp.emp_no === 'PYD1022' ? 1000 : 0;
        const totalDeductions = pfEmp + esiEmp + pt + emiDeduction + manualDed;
        const netSalary = Math.max(0, grossSalary - totalDeductions);

        const isHeld = m.month === '2026-11' && emp.emp_no === 'PYD1028';

        const { doc: prDoc } = await ensureDoc(
          PayrollRecord,
          { employeeId: emp._id, month: m.month, segmentIndex: 0 },
          {
            employeeId: emp._id,
            emp_no: emp.emp_no,
            division_id: emp.division_id,
            department_id: emp.department_id,
            payrollBatchId: batchDoc._id,
            month: m.month,
            monthName: m.monthName,
            year: m.year,
            monthNumber: m.monthNumber,
            totalDaysInMonth: m.totalDaysInMonth,
            status: recordStatusByMonth[m.month],
            salaryHeld: isHeld,
            salaryHeldBy: isHeld ? hrUser._id : null,
            attendance: {
              totalDaysInMonth: m.totalDaysInMonth,
              presentDays: stat.presentDays,
              paidDays: stat.paidDays,
              absentDays: stat.absentDays,
              leaveDays: stat.leaveDays,
              odDays: stat.odDays,
            },
            earnings: {
              basicPay,
              totalAllowances,
              grossSalary,
              allowances: [
                { name: 'House Rent Allowance (HRA)', amount: hra, type: 'percentage', base: 'basic' },
                { name: 'Dearness Allowance (DA)', amount: da, type: 'percentage', base: 'basic' },
                { name: 'Transport Allowance', amount: transport, type: 'fixed', base: 'basic' },
              ],
            },
            deductions: {
              pf: pfEmp,
              esi: esiEmp,
              professionTax: pt,
              totalDeductions,
              otherDeductions: manualDed > 0 ? [{ name: 'Library Recovery', amount: manualDed, type: 'fixed', base: 'fixed' }] : [],
            },
            loanAdvance: {
              totalEMI: activeLoan?.requestType === 'loan' ? emiDeduction : 0,
              advanceDeduction: activeLoan?.requestType === 'salary_advance' ? emiDeduction : 0,
              emiBreakdown:
                activeLoan && activeLoan.requestType === 'loan' && emiDeduction > 0
                  ? [{ loanId: activeLoan.loanDoc._id, amount: emiDeduction }]
                  : [],
              advanceBreakdown:
                activeLoan && activeLoan.requestType === 'salary_advance' && emiDeduction > 0
                  ? [{ advanceId: activeLoan.loanDoc._id, amount: emiDeduction }]
                  : [],
            },
            netSalary,
            approvedBy: batchStatus !== 'pending' ? superAdminUser._id : null,
            processedBy: batchStatus === 'complete' ? hrUser._id : null,
          },
          stats,
          'PayrollRecord'
        );

        batchRecordIds.push(prDoc._id);
        batchTotalGross += grossSalary;
        batchTotalDeductions += totalDeductions;
        batchTotalNet += netSalary;

        if (m.month === '2026-11' && emp.emp_no === 'PYD1007') {
          novSampleRecord = prDoc;
        }

        // Payslip snapshot for Oct & Nov
        if (m.month !== '2026-12') {
          await ensureDoc(
            PayrollPayslipSnapshot,
            { employeeId: emp._id, month: m.month, kind: 'regular' },
            {
              employeeId: emp._id,
              month: m.month,
              kind: 'regular',
              payrollRecordId: prDoc._id,
              generatedBy: hrUser._id,
              salaryHeld: isHeld,
            },
            stats,
            'PayrollPayslipSnapshot'
          );

          await ensureDoc(
            PayrollTransaction,
            { payrollRecordId: prDoc._id, transactionType: 'net_salary' },
            {
              payrollRecordId: prDoc._id,
              employeeId: emp._id,
              emp_no: emp.emp_no,
              transactionType: 'net_salary',
              category: 'earning',
              description: `Net salary for ${m.monthName} ${m.year}`,
              amount: netSalary,
              month: m.month,
              createdBy: hrUser._id,
            },
            stats,
            'PayrollTransaction'
          );
        }

        if (isHeld) {
          await ensureDoc(
            PayrollSalaryHoldHistory,
            { payrollRecordId: prDoc._id, action: 'hold' },
            {
              payrollRecordId: prDoc._id,
              employeeId: emp._id,
              action: 'hold',
              reason: 'Pending exit clearance & asset handover',
              performedBy: hrUser._id,
            },
            stats,
            'PayrollSalaryHoldHistory'
          );
        }
      }

      await PayrollBatch.updateOne(
        { _id: batchDoc._id },
        {
          $set: {
            employeePayrolls: batchRecordIds,
            totalGrossSalary: batchTotalGross,
            totalDeductions: batchTotalDeductions,
            totalNetSalary: batchTotalNet,
          },
        }
      );
    }
  }

  // Paysheet Adjustment Request on Nov 2026 sample record
  if (novSampleRecord) {
    await ensureDoc(
      PaysheetAdjustmentRequest,
      { payrollRecordId: novSampleRecord._id, fieldPath: 'earnings.totalAllowances' },
      {
        employeeId: novSampleRecord.employeeId,
        payrollRecordId: novSampleRecord._id,
        payrollBatchId: novSampleRecord.payrollBatchId,
        month: '2026-11',
        columnHeader: 'Total Allowances',
        fieldPath: 'earnings.totalAllowances',
        originalValue: novSampleRecord.earnings.totalAllowances,
        proposedValue: novSampleRecord.earnings.totalAllowances + 1500,
        reason: 'Exam invigilation allowance adjustment',
        status: 'pending',
        requestedBy: hrUser._id,
      },
      stats,
      'PaysheetAdjustmentRequest'
    );
  }

  // 4. Second Salary Batch & Records (Nov 2026 for CSE)
  const { doc: secondBatch } = await ensureDoc(
    SecondSalaryBatch,
    { division: divisionMap.ENG._id, department: deptMap.CSE._id, month: '2026-11', year: 2026 },
    {
      batchNumber: 'DEMO-SSB-2026-11-ENG-CSE',
      division: divisionMap.ENG._id,
      department: deptMap.CSE._id,
      month: '2026-11',
      year: 2026,
      monthNumber: 11,
      status: 'approved',
      createdBy: hrUser._id,
      approvedBy: superAdminUser._id,
      statusHistory: [{ status: 'approved', changedBy: superAdminUser._id }],
    },
    stats,
    'SecondSalaryBatch'
  );

  for (const empNo of ['PYD1004', 'PYD1007', 'PYD1008']) {
    const emp = employeeByNo[empNo];
    await ensureDoc(
      SecondSalaryRecord,
      { employeeId: emp._id, month: '2026-11' },
      {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        division_id: emp.division_id,
        secondSalaryBatchId: secondBatch._id,
        month: '2026-11',
        monthName: 'November',
        year: 2026,
        monthNumber: 11,
        totalDaysInMonth: 30,
        attendance: { totalDaysInMonth: 30, presentDays: 25, paidDays: 29 },
        status: 'approved',
        earnings: { basicPay: 5000, totalAllowances: 0, grossSalary: 5000 },
        deductions: { totalDeductions: 0 },
        netSalary: 5000,
        createdBy: hrUser._id,
      },
      stats,
      'SecondSalaryRecord'
    );
  }

  // 5. BonusPolicy, BonusBatch & BonusRecord
  const { doc: bonusPolicy } = await ensureDoc(
    BonusPolicy,
    { name: 'Annual Festival & Attendance Bonus 2026' },
    {
      name: 'Annual Festival & Attendance Bonus 2026',
      policyType: 'attendance_regular',
      salaryComponent: 'gross_salary',
      tiers: [
        { minPercentage: 90, maxPercentage: 100, bonusPercentage: 10 },
        { minPercentage: 75, maxPercentage: 89.99, bonusPercentage: 6 },
      ],
      isActive: true,
      createdBy: superAdminUser._id,
    },
    stats,
    'BonusPolicy'
  );

  const { doc: bonusBatch } = await ensureDoc(
    BonusBatch,
    { batchName: 'Diwali Bonus Batch Nov 2026' },
    {
      batchName: 'Diwali Bonus Batch Nov 2026',
      startMonth: '2026-10',
      endMonth: '2026-11',
      year: 2026,
      policy: bonusPolicy._id,
      division: divisionMap.ENG._id,
      status: 'approved',
      createdBy: hrUser._id,
      approvedBy: superAdminUser._id,
    },
    stats,
    'BonusBatch'
  );

  for (const emp of employees.slice(0, 10)) {
    const bonusAmt = Math.round((emp.gross_salary || 40000) * 0.1);
    await ensureDoc(
      BonusRecord,
      { batchId: bonusBatch._id, employeeId: emp._id },
      {
        batchId: bonusBatch._id,
        employeeId: emp._id,
        emp_no: emp.emp_no,
        month: '2026-11',
        calculatedBonus: bonusAmt,
        finalBonus: bonusAmt,
      },
      stats,
      'BonusRecord'
    );
  }
}

module.exports = { seedPayrollAndCompensation };
