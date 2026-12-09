/**
 * Sync Nov-26 (or specified --month) Paysheet loan display columns
 * (`loanAdvance.remainingBalance`, snapshot `Loan Amount` & `Loan Remaining`)
 * without unlocking/recalculating completed batches or modifying Loan balances.
 *
 * Usage:
 *   node backend/scripts/sync_nov26_paysheet_loan_display.js --dry-run
 *   node backend/scripts/sync_nov26_paysheet_loan_display.js --apply
 *   node backend/scripts/sync_nov26_paysheet_loan_display.js --month 2026-11 --uri "<MONGO_URI>" --apply
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');

function parseArgs(argv) {
  const args = {
    apply: false,
    month: '2026-11',
    uri: process.env.MONGO_URI || process.env.MONGODB_URI || '',
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--month' && argv[i + 1]) args.month = argv[++i];
    else if (a === '--uri' && argv[i + 1]) args.uri = argv[++i];
  }
  return args;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function wasMonthSettledOnLoan(loan, month) {
  const txns = Array.isArray(loan?.transactions) ? loan.transactions : [];
  return txns.some(
    (t) =>
      t &&
      t.transactionType === 'emi_payment' &&
      (String(t.payrollCycle || '').trim() === month ||
        String(t.payrollSettlementKey || '').includes(`:${month}:`))
  );
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.uri) {
    console.error('Missing MongoDB URI. Set MONGO_URI/MONGODB_URI in backend/.env or pass --uri.');
    process.exit(1);
  }

  console.log(`Mode: ${args.apply ? 'APPLY (WRITING TO DB)' : 'DRY-RUN (NO CHANGES)'} | Month: ${args.month}`);
  await mongoose.connect(args.uri, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;

  const payrollCol = db.collection('payrollrecords');
  const snapCol = db.collection('payrollpayslipsnapshots');
  const loanCol = db.collection('loans');

  const records = await payrollCol
    .find({
      month: args.month,
      'loanAdvance.totalEMI': { $gt: 0 },
    })
    .project({
      _id: 1,
      employeeId: 1,
      emp_no: 1,
      loanAdvance: 1,
    })
    .toArray();

  console.log(`PayrollRecords with loan EMI > 0 in ${args.month}: ${records.length}`);

  let prUpdated = 0;
  let snapUpdated = 0;
  const changes = [];

  for (const pr of records) {
    const novEMI = round2(pr.loanAdvance?.totalEMI);
    const breakdown = Array.isArray(pr.loanAdvance?.emiBreakdown) ? pr.loanAdvance.emiBreakdown : [];
    if (breakdown.length === 0) continue;

    const loanIds = breakdown
      .map((b) => b.loanId)
      .filter(Boolean)
      .map((id) => (typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id));

    const loans = await loanCol
      .find({
        emp_no: pr.emp_no,
        requestType: 'loan',
        $or: [
          { status: { $in: ['active', 'disbursed'] } },
          { _id: { $in: loanIds } },
        ],
      })
      .project({ _id: 1, status: 1, 'repayment.remainingBalance': 1, 'disbursement.disbursedAt': 1, appliedAt: 1, transactions: 1 })
      .toArray();

    const monthEnd = new Date(`${args.month}-28T23:59:59.999Z`);
    let expectedBefore = 0;
    for (const loan of loans) {
      const refDate = loan.disbursement?.disbursedAt || loan.appliedAt;
      if (refDate && new Date(refDate) > monthEnd && !loanIds.some((id) => String(id) === String(loan._id))) {
        continue;
      }
      const curRem = round2(loan.repayment?.remainingBalance);
      const settledTxn = (Array.isArray(loan.transactions) ? loan.transactions : []).find(
        (t) =>
          t &&
          t.transactionType === 'emi_payment' &&
          (String(t.payrollCycle || '').trim() === args.month ||
            String(t.payrollSettlementKey || '').includes(`:${args.month}:`))
      );
      const emiBack = settledTxn ? round2(settledTxn.amount) : 0;
      const beforeForLoan = Math.max(0, round2(curRem + emiBack));
      expectedBefore = round2(expectedBefore + beforeForLoan);
    }

    const expectedAfter = Math.max(0, round2(expectedBefore - novEMI));
    const oldPrBefore = round2(pr.loanAdvance?.remainingBalance);

    const snap = await snapCol.findOne({
      employeeId: pr.employeeId,
      month: args.month,
      kind: 'regular',
    });

    const beforeKey =
      snap?.row && Object.prototype.hasOwnProperty.call(snap.row, 'Loan Amount')
        ? 'Loan Amount'
        : snap?.row && Object.prototype.hasOwnProperty.call(snap.row, 'Loan Outstanding Before')
        ? 'Loan Outstanding Before'
        : null;
    const afterKey =
      snap?.row && Object.prototype.hasOwnProperty.call(snap.row, 'Loan Remaining')
        ? 'Loan Remaining'
        : snap?.row && Object.prototype.hasOwnProperty.call(snap.row, 'Loan Outstanding After')
        ? 'Loan Outstanding After'
        : null;

    const oldSnapBefore = beforeKey ? round2(snap.row[beforeKey]) : null;
    const oldSnapAfter = afterKey ? round2(snap.row[afterKey]) : null;

    const needPr = Math.abs(oldPrBefore - expectedBefore) >= 0.01;
    const needSnap =
      snap &&
      ((beforeKey && Math.abs(oldSnapBefore - expectedBefore) >= 0.01) ||
        (afterKey && Math.abs(oldSnapAfter - expectedAfter) >= 0.01));

    if (!needPr && !needSnap) continue;

    changes.push({
      emp_no: pr.emp_no,
      novEMI,
      oldPrBefore,
      oldSnapBefore,
      newBefore: expectedBefore,
      oldSnapAfter,
      newAfter: expectedAfter,
    });

    if (args.apply) {
      if (needPr) {
        await payrollCol.updateOne(
          { _id: pr._id },
          { $set: { 'loanAdvance.remainingBalance': expectedBefore } }
        );
        prUpdated++;
      }
      if (needSnap) {
        const setObj = {};
        if (beforeKey) setObj[`row.${beforeKey}`] = expectedBefore;
        if (afterKey) setObj[`row.${afterKey}`] = expectedAfter;
        await snapCol.updateOne({ _id: snap._id }, { $set: setObj });
        snapUpdated++;
      }
    } else {
      if (needPr) prUpdated++;
      if (needSnap) snapUpdated++;
    }
  }

  console.log('Summary:', JSON.stringify({
    totalChecked: records.length,
    employeesChanged: changes.length,
    payrollRecordsToUpdate: prUpdated,
    snapshotsToUpdate: snapUpdated,
    sampleChanges: changes.slice(0, 15),
  }, null, 2));

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
