/**
 * Post missing LeaveRegisterYear DEBIT transactions for approved CCL Leave requests
 * that do not yet have a matching DEBIT row (e.g. legacy / self-approved records).
 *
 * Usage:
 *   cd backend
 *   node scripts/sync_approved_ccl_debits.js --empNo 1922
 *   node scripts/sync_approved_ccl_debits.js --empNo 1922 --apply
 *   node scripts/sync_approved_ccl_debits.js --all --apply
 */

const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

require('../departments/model/Designation');
require('../departments/model/Department');
require('../departments/model/Division');

const Employee = require('../employees/model/Employee');
const Leave = require('../leaves/model/Leave');
const LeaveRegisterYear = require('../leaves/model/LeaveRegisterYear');
const leaveRegisterService = require('../leaves/services/leaveRegisterService');

function parseArgs(argv) {
  const args = { empNo: null, all: false, apply: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--all') args.all = true;
    else if (a === '--empNo' && argv[i + 1]) {
      args.empNo = String(argv[++i]).trim().toUpperCase();
    }
  }
  return args;
}

function hasDebitForLeave(yearDocs, leaveIdStr) {
  for (const doc of yearDocs) {
    for (const m of doc.months || []) {
      for (const tx of m.transactions || []) {
        if (
          String(tx.transactionType || '').toUpperCase() === 'DEBIT' &&
          String(tx.leaveType || '').toUpperCase() === 'CCL' &&
          tx.applicationId &&
          String(tx.applicationId) === leaveIdStr
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.empNo && !args.all) {
    console.error('Provide --empNo <EMP_NO> or --all (add --apply to write changes).');
    process.exit(1);
  }

  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGO_URI / MONGODB_URI not set in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(uri);

  try {
    const empFilter = args.empNo ? { emp_no: args.empNo } : {};
    const employees = await Employee.find(empFilter).select('_id emp_no employee_name').lean();
    if (employees.length === 0) {
      console.log('No matching employees found.');
      return;
    }

    const empIds = employees.map((e) => e._id);
    const empById = new Map(employees.map((e) => [String(e._id), e]));

    const approvedCcls = await Leave.find({
      employeeId: { $in: empIds },
      leaveType: /^CCL$/i,
      status: 'approved',
      isActive: { $ne: false },
      splitStatus: { $ne: 'split_approved' },
    })
      .sort({ fromDate: 1 })
      .lean();

    const yearDocs = await LeaveRegisterYear.find({ employeeId: { $in: empIds } })
      .select('employeeId months.transactions')
      .lean();
    const docsByEmp = new Map();
    for (const doc of yearDocs) {
      const k = String(doc.employeeId);
      const arr = docsByEmp.get(k) || [];
      arr.push(doc);
      docsByEmp.set(k, arr);
    }

    let missingCount = 0;
    let appliedCount = 0;

    for (const leave of approvedCcls) {
      const empIdStr = String(leave.employeeId);
      const emp = empById.get(empIdStr);
      const empDocs = docsByEmp.get(empIdStr) || [];
      if (hasDebitForLeave(empDocs, String(leave._id))) continue;

      missingCount++;
      const fromStr = leave.fromDate ? new Date(leave.fromDate).toISOString().slice(0, 10) : '';
      const toStr = leave.toDate ? new Date(leave.toDate).toISOString().slice(0, 10) : '';
      console.log(
        `${args.apply ? '[APPLY]' : '[DRY-RUN]'} Missing CCL DEBIT: ${emp?.emp_no} (${emp?.employee_name}) | ${fromStr}..${toStr} | ${leave.numberOfDays}d | leaveId=${leave._id}`
      );

      if (args.apply) {
        await leaveRegisterService.addLeaveDebit(leave, null);
        appliedCount++;
      }
    }

    console.log(
      `Done. Approved CCLs checked: ${approvedCcls.length}, missing debits: ${missingCount}, applied: ${appliedCount}.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('Failed:', err);
  process.exit(1);
});
