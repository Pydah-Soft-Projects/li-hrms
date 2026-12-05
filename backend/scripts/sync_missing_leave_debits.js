/**
 * Post missing DEBIT transactions in LeaveRegisterYear for approved Leave records
 * (e.g., approved CCL leaves whose ledger DEBIT was never recorded), then recalculate balances.
 *
 * Usage:
 *   cd backend
 *   node scripts/sync_missing_leave_debits.js --empNo 1922
 *   node scripts/sync_missing_leave_debits.js --empNo 1922 --apply
 *   node scripts/sync_missing_leave_debits.js --all --leaveType CCL --apply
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
const leaveRegisterYearLedgerService = require('../leaves/services/leaveRegisterYearLedgerService');

function parseArgs(argv) {
  const args = { empNo: null, all: false, leaveType: 'CCL', apply: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--empNo' && argv[i + 1]) args.empNo = String(argv[++i]).trim();
    else if (a === '--all') args.all = true;
    else if (a === '--leaveType' && argv[i + 1]) args.leaveType = String(argv[++i]).trim().toUpperCase();
    else if (a === '--apply') args.apply = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.empNo && !args.all) {
    console.error('Provide --empNo <emp_no> or --all');
    process.exit(1);
  }
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const empFilter = args.empNo
      ? { emp_no: new RegExp(`^${args.empNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
      : { is_active: { $ne: false } };
    const employees = await Employee.find(empFilter).select('_id emp_no employee_name compensatoryOffs').lean();
    if (!employees.length) {
      console.log('No matching employees found.');
      return;
    }

    const ltRegex = new RegExp(`^${args.leaveType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    let missingCount = 0;
    let postedCount = 0;

    for (const emp of employees) {
      const approvedLeaves = await Leave.find({
        employeeId: emp._id,
        status: 'approved',
        isActive: { $ne: false },
        leaveType: ltRegex,
        splitStatus: { $ne: 'split_approved' },
      }).lean();

      if (!approvedLeaves.length) continue;

      const yearDocs = await LeaveRegisterYear.find({ employeeId: emp._id }).lean();
      const debitedLeaveIds = new Set();
      for (const ydoc of yearDocs) {
        for (const m of ydoc.months || []) {
          for (const tx of m.transactions || []) {
            if (
              String(tx.transactionType || '').toUpperCase() === 'DEBIT' &&
              String(tx.leaveType || '').toUpperCase() === args.leaveType &&
              tx.leaveId
            ) {
              debitedLeaveIds.add(String(tx.leaveId));
            }
          }
        }
      }

      const missing = approvedLeaves.filter((lv) => !debitedLeaveIds.has(String(lv._id)));
      if (!missing.length) continue;

      missingCount += missing.length;
      for (const lv of missing) {
        const fromStr = lv.fromDate ? new Date(lv.fromDate).toISOString().slice(0, 10) : '';
        const toStr = lv.toDate ? new Date(lv.toDate).toISOString().slice(0, 10) : '';
        console.log(
          `${args.apply ? '[APPLY]' : '[DRY-RUN]'} Missing ${args.leaveType} DEBIT: emp=${emp.emp_no} (${emp.employee_name}), leaveId=${lv._id}, ${fromStr}..${toStr}, days=${lv.numberOfDays}`
        );
        if (args.apply) {
          await leaveRegisterService.addLeaveDebit(lv, null);
          postedCount++;
        }
      }

      if (args.apply && missing.length > 0) {
        await leaveRegisterYearLedgerService.recalculateRegisterBalances(emp._id, args.leaveType);
        const updatedEmp = await Employee.findById(emp._id).select('compensatoryOffs').lean();
        console.log(
          `Recalculated ${args.leaveType} balances for ${emp.emp_no}; Employee.compensatoryOffs=${updatedEmp?.compensatoryOffs}`
        );
      }
    }

    console.log(
      `Done. missing=${missingCount}, posted=${postedCount}, mode=${args.apply ? 'APPLY' : 'DRY-RUN'}`
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});

