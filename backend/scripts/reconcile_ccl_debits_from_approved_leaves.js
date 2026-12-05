/**
 * Post missing LeaveRegisterYear DEBIT transactions for approved CCL Leave applications.
 *
 * Usage:
 *   cd backend
 *   node scripts/reconcile_ccl_debits_from_approved_leaves.js --empNo 1922
 *   node scripts/reconcile_ccl_debits_from_approved_leaves.js --empNo 1922 --apply
 */

const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Employee = require('../employees/model/Employee');
const Leave = require('../leaves/model/Leave');
const LeaveRegisterYear = require('../leaves/model/LeaveRegisterYear');
const leaveRegisterService = require('../leaves/services/leaveRegisterService');
const leaveRegisterYearLedgerService = require('../leaves/services/leaveRegisterYearLedgerService');

const args = process.argv.slice(2);
const applyMode = args.includes('--apply');
const empNoIdx = args.indexOf('--empNo');
const empNoArg = empNoIdx !== -1 ? String(args[empNoIdx + 1] || '').trim().toUpperCase() : null;

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not set in backend/.env');
  }
  await mongoose.connect(process.env.MONGODB_URI);

  const empFilter = empNoArg ? { emp_no: empNoArg } : { is_active: { $ne: false } };
  const employees = await Employee.find(empFilter).select('_id emp_no employee_name compensatoryOffs').lean();
  console.log(`Checking ${employees.length} employee(s) [apply=${applyMode}]...`);

  let missingCount = 0;
  let postedCount = 0;

  for (const emp of employees) {
    const approvedCcls = await Leave.find({
      employeeId: emp._id,
      leaveType: /^CCL$/i,
      status: 'approved',
      isActive: { $ne: false },
    }).lean();

    if (!approvedCcls.length) continue;

    const yearDocs = await LeaveRegisterYear.find({ employeeId: emp._id }).lean();
    const debitedLeaveIds = new Set();
    for (const yd of yearDocs) {
      for (const slot of yd.months || []) {
        for (const tx of slot.transactions || []) {
          if (
            String(tx.leaveType || '').toUpperCase() === 'CCL' &&
            String(tx.transactionType || '').toUpperCase() === 'DEBIT' &&
            tx.leaveId
          ) {
            debitedLeaveIds.add(String(tx.leaveId));
          }
        }
      }
    }

    const missing = approvedCcls.filter((lv) => !debitedLeaveIds.has(String(lv._id)));
    if (!missing.length) continue;

    for (const lv of missing) {
      missingCount += 1;
      console.log(
        `[MISSING CCL DEBIT] ${emp.emp_no} (${emp.employee_name}) | leaveId=${lv._id} | ${new Date(lv.fromDate).toISOString().slice(0, 10)}..${new Date(lv.toDate).toISOString().slice(0, 10)} | days=${lv.numberOfDays}`
      );
      if (applyMode) {
        await leaveRegisterService.addLeaveDebit(lv, null);
        postedCount += 1;
      }
    }

    if (applyMode && missing.length > 0) {
      const earliestFrom = missing.reduce(
        (min, lv) => (new Date(lv.fromDate) < min ? new Date(lv.fromDate) : min),
        new Date(missing[0].fromDate)
      );
      await leaveRegisterYearLedgerService.recalculateRegisterBalances(emp._id, 'CCL', earliestFrom);
      const updatedEmp = await Employee.findById(emp._id).select('compensatoryOffs').lean();
      console.log(`  -> Recalculated CCL balance for ${emp.emp_no}: compensatoryOffs=${updatedEmp?.compensatoryOffs}`);
    }
  }

  console.log(`Done. missing=${missingCount}, posted=${postedCount}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
