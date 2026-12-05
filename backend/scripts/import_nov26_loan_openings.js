/**
 * Sync / Import Nov-26 Loan Opening Balances from Excel.
 *
 * - Updates existing primary open `loan` record for employees who already have loans in DB
 * - Closes duplicate extra open `loan` records if an employee has 2+ open loans
 * - Creates a new `disbursed` loan record for employees who have 0 open loans in DB
 * - Leaves `salary_advance` records untouched
 * - Leaves non-Excel open loans untouched unless `--close-non-excel` is passed
 *
 * Usage:
 *   node backend/scripts/import_nov26_loan_openings.js --uri "<MONGO_URI>" [--apply] [--close-non-excel]
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const path = require('path');
const xlsx = require('xlsx');
const mongoose = require('mongoose');

const Loan = require('../loans/model/Loan');
const Employee = require('../employees/model/Employee');
const User = require('../users/model/User');

function parseArgs(argv) {
  const args = {
    apply: false,
    closeNonExcel: false,
    uri: process.env.MONGO_URI || process.env.MONGODB_URI || '',
    excel: path.resolve(__dirname, '../../Loan Balances for Nov-26 Deduction (1).xlsx'),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--close-non-excel') args.closeNonExcel = true;
    else if (a === '--uri' && argv[i + 1]) args.uri = argv[++i];
    else if (a === '--excel' && argv[i + 1]) args.excel = path.resolve(argv[++i]);
  }
  return args;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function buildScheduleFromOpening(opb, emi) {
  const total = round2(opb);
  const regularEmi = round2(emi);
  const schedule = [];
  if (total <= 0 || regularEmi <= 0) return { schedule, regularCount: 0, finalEmi: 0 };

  const fullCount = Math.floor(total / regularEmi);
  let allocated = 0;
  let num = 1;

  for (let i = 0; i < fullCount; i++) {
    schedule.push({ installmentNumber: num++, amount: regularEmi, type: 'regular' });
    allocated = round2(allocated + regularEmi);
  }

  const tail = round2(total - allocated);
  if (tail > 0.001) {
    schedule.push({
      installmentNumber: num++,
      amount: tail,
      type: tail < regularEmi - 0.001 ? 'final_adjustment' : 'regular',
    });
  }

  return {
    schedule,
    regularCount: fullCount,
    finalEmi: schedule.length ? schedule[schedule.length - 1].amount : 0,
  };
}

function pickPrimaryLoan(loans) {
  const priority = { active: 4, disbursed: 3, approved: 2, pending: 1 };
  return [...loans].sort((a, b) => {
    const pa = priority[a.status] || 0;
    const pb = priority[b.status] || 0;
    if (pb !== pa) return pb - pa;
    return (Number(b.repayment?.remainingBalance) || 0) - (Number(a.repayment?.remainingBalance) || 0);
  })[0];
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.uri) {
    console.error('Missing MongoDB URI. Pass --uri "<MONGO_URI>" or set MONGO_URI in backend/.env');
    process.exit(1);
  }

  const wb = xlsx.readFile(args.excel);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = xlsx.utils.sheet_to_json(sheet, { header: 1 }).slice(1);
  const excelRows = rawRows
    .filter((r) => r && r[1] != null && String(r[1]).trim() !== '')
    .map((r) => ({
      sno: r[0],
      empNo: String(r[1]).trim(),
      name: String(r[2] || '').trim(),
      opb: round2(r[5]),
      rec: round2(r[6]),
      net: round2(r[7]),
    }));

  console.log(`Mode: ${args.apply ? 'APPLY (WRITING TO DB)' : 'DRY-RUN (NO CHANGES)'}`);
  console.log(`Excel rows loaded: ${excelRows.length}`);

  await mongoose.connect(args.uri, { serverSelectionTimeoutMS: 10000 });

  const adminUser =
    (await User.findOne({ role: 'super_admin' }).select('_id name role').lean()) ||
    (await User.findOne({ role: { $in: ['admin', 'hr'] } }).select('_id name role').lean());
  if (!adminUser) {
    throw new Error('No admin/super_admin user found to assign appliedBy');
  }

  const empNos = excelRows.map((r) => r.empNo);
  const employees = await Employee.find({ emp_no: { $in: empNos } })
    .select('_id emp_no employee_name department_id designation_id division_id')
    .lean();
  const empMap = new Map(employees.map((e) => [String(e.emp_no).trim(), e]));

  const closedStatuses = ['rejected', 'hod_rejected', 'cancelled', 'completed'];
  const allOpenLoans = await Loan.find({
    requestType: 'loan',
    status: { $nin: closedStatuses },
  });

  const openLoansByEmp = new Map();
  const nonExcelLoans = [];
  const excelSet = new Set(empNos);

  for (const l of allOpenLoans) {
    const k = String(l.emp_no).trim();
    if (excelSet.has(k)) {
      if (!openLoansByEmp.has(k)) openLoansByEmp.set(k, []);
      openLoansByEmp.get(k).push(l);
    } else {
      nonExcelLoans.push(l);
    }
  }

  const stats = {
    updatedExisting: 0,
    createdNew: 0,
    closedDuplicates: 0,
    closedNonExcel: 0,
    skippedMissingEmp: 0,
    errors: [],
  };

  const novOpeningDate = new Date('2026-11-01T00:00:00.000Z');
  const novEndLimit = new Date('2026-11-30T23:59:59.999Z');

  for (const row of excelRows) {
    const emp = empMap.get(row.empNo);
    if (!emp) {
      stats.skippedMissingEmp++;
      stats.errors.push(`Employee not found: ${row.empNo} (${row.name})`);
      continue;
    }

    const { schedule, regularCount, finalEmi } = buildScheduleFromOpening(row.opb, row.rec);
    const existing = openLoansByEmp.get(row.empNo) || [];
    const syncKey = `nov26_opening_sync:${row.empNo}`;

    if (existing.length > 0) {
      const primary = pickPrimaryLoan(existing);
      const extras = existing.filter((l) => String(l._id) !== String(primary._id));

      for (const extra of extras) {
        stats.closedDuplicates++;
        if (args.apply) {
          extra.status = 'cancelled';
          extra.isActive = false;
          extra.cancellation = {
            cancelledBy: adminUser._id,
            cancelledAt: new Date(),
            reason: `Consolidated into primary loan ${primary._id} for Nov-26 opening balance`,
          };
          await extra.save();
        }
      }

      stats.updatedExisting++;
      if (args.apply) {
        primary.status = 'disbursed';
        primary.isActive = true;
        if (!primary.workflow) primary.workflow = {};
        primary.workflow.currentStep = 'completed';
        primary.workflow.isCompleted = true;
        primary.workflow.nextApprover = null;
        primary.workflow.nextApproverRole = null;

        if (!primary.approvals) primary.approvals = {};
        if (!primary.approvals.final) primary.approvals.final = {};
        primary.approvals.final.status = 'approved';
        primary.approvals.final.firstDeductionPayrollMonth = '2026-11';
        if (!primary.approvals.final.approvedAt) primary.approvals.final.approvedAt = novOpeningDate;
        if (!primary.approvals.final.approvedBy) primary.approvals.final.approvedBy = adminUser._id;

        if (!primary.disbursement) primary.disbursement = {};
        if (!primary.disbursement.disbursedAt || primary.disbursement.disbursedAt > novEndLimit) {
          primary.disbursement.disbursedAt = novOpeningDate;
        }
        if (!primary.disbursement.disbursedBy) primary.disbursement.disbursedBy = adminUser._id;
        if (!primary.disbursement.disbursementMethod) primary.disbursement.disbursementMethod = 'bank_transfer';

        if (!primary.loanConfig) primary.loanConfig = {};
        const prevTotal = Number(primary.loanConfig.totalAmount) || Number(primary.amount) || row.opb;
        const effectiveTotal = Math.max(prevTotal, row.opb);
        primary.loanConfig.totalAmount = effectiveTotal;
        primary.loanConfig.emiAmount = row.rec;
        primary.loanConfig.finalEmiAmount = finalEmi;
        primary.loanConfig.installmentSchedule = schedule;
        primary.loanConfig.regularInstallmentCount = regularCount;
        primary.loanConfig.requestedDuration = schedule.length;
        primary.loanConfig.emiCommencePayrollMonth = '2026-11';
        primary.loanConfig.scheduleSkipOffset = 0;

        if (!primary.repayment) primary.repayment = {};
        primary.repayment.remainingBalance = row.opb;
        primary.repayment.totalPaid = round2(Math.max(0, effectiveTotal - row.opb));
        primary.repayment.installmentsPaid = 0;
        primary.repayment.totalInstallments = schedule.length;

        if (!Array.isArray(primary.transactions)) primary.transactions = [];
        const alreadyLogged = primary.transactions.some((t) => t.payrollSettlementKey === syncKey);
        if (!alreadyLogged) {
          primary.transactions.push({
            transactionType: 'adjustment',
            amount: row.opb,
            transactionDate: novOpeningDate,
            payrollCycle: '2026-11',
            processedBy: adminUser._id,
            remarks: `Nov-26 opening balance synced from client Excel (OPB=${row.opb}, Nov EMI=${row.rec})`,
            payrollSettlementKey: syncKey,
          });
        }

        await primary.save();
      }
    } else {
      stats.createdNew++;
      if (args.apply) {
        const newLoan = new Loan({
          employeeId: emp._id,
          emp_no: row.empNo,
          requestType: 'loan',
          amount: row.opb,
          originalAmount: row.opb,
          reason: 'Nov-26 Opening Balance (Client Sheet)',
          duration: Math.max(1, schedule.length),
          interestAmount: 0,
          status: 'disbursed',
          isActive: true,
          department: emp.department_id,
          designation: emp.designation_id,
          division_id: emp.division_id,
          appliedBy: adminUser._id,
          appliedAt: novOpeningDate,
          workflow: {
            currentStep: 'completed',
            nextApprover: null,
            nextApproverRole: null,
            isCompleted: true,
          },
          approvals: {
            final: {
              status: 'approved',
              approvedBy: adminUser._id,
              approvedAt: novOpeningDate,
              firstDeductionPayrollMonth: '2026-11',
              comments: 'Imported Nov-26 opening balance',
            },
          },
          disbursement: {
            disbursedBy: adminUser._id,
            disbursedAt: novOpeningDate,
            disbursementMethod: 'bank_transfer',
            remarks: 'Nov-26 opening balance import',
          },
          loanConfig: {
            emiAmount: row.rec,
            finalEmiAmount: finalEmi,
            interestRate: 0,
            totalInterest: 0,
            totalAmount: row.opb,
            emiCommencePayrollMonth: '2026-11',
            requestedDuration: schedule.length,
            regularInstallmentCount: regularCount,
            installmentSchedule: schedule,
            scheduleSkipOffset: 0,
          },
          repayment: {
            totalPaid: 0,
            remainingBalance: row.opb,
            installmentsPaid: 0,
            totalInstallments: schedule.length,
          },
          transactions: [
            {
              transactionType: 'disbursement',
              amount: row.opb,
              transactionDate: novOpeningDate,
              payrollCycle: '2026-11',
              processedBy: adminUser._id,
              remarks: `Nov-26 opening balance imported from client Excel (OPB=${row.opb}, Nov EMI=${row.rec})`,
              payrollSettlementKey: syncKey,
            },
          ],
        });
        await newLoan.save();
      }
    }
  }

  if (args.closeNonExcel) {
    for (const l of nonExcelLoans) {
      stats.closedNonExcel++;
      if (args.apply) {
        l.status = 'cancelled';
        l.isActive = false;
        l.cancellation = {
          cancelledBy: adminUser._id,
          cancelledAt: new Date(),
          reason: 'Not present in Nov-26 client opening balance Excel',
        };
        await l.save();
      }
    }
  }

  console.log('Summary:', JSON.stringify({
    ...stats,
    nonExcelOpenLoansFound: nonExcelLoans.length,
    nonExcelClosed: args.closeNonExcel ? stats.closedNonExcel : 0,
  }, null, 2));

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
