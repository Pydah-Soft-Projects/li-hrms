/**
 * One-off / manual monthly accrual runner (EL credit + CCL expiry, optional pool carry-forward).
 *
 * Usage:
 *   node scripts/run_monthly_accrual.js --month 11 --year 2026 --uri "<MONGODB_URI>" --dry-run
 *   node scripts/run_monthly_accrual.js --month 11 --year 2026 --uri "<MONGODB_URI>"
 *   node scripts/run_monthly_accrual.js --month 11 --year 2026 --department 6995b80682760f3b23887481 --uri "<MONGODB_URI>"
 *
 * Options:
 *   --month <1-12>          Payroll cycle month number (required)
 *   --year <YYYY>           Payroll cycle year (required)
 *   --department <id>       Optional Department ObjectId to scope accrual to one department
 *   --uri <mongodb_uri>     MongoDB connection string (or set MONGODB_URI env var)
 *   --with-carry-forward    Also run monthlyPoolCarryForwardService (full org only)
 *   --dry-run               Preview eligible EL credits without writing to the database
 */

const path = require('path');
const mongoose = require(path.resolve(__dirname, '../backend/node_modules/mongoose'));

const Employee = require('../backend/employees/model/Employee');
const accrualEngine = require('../backend/leaves/services/accrualEngine');
const earnedLeaveService = require('../backend/leaves/services/earnedLeaveService');
const leaveRegisterYearLedgerService = require('../backend/leaves/services/leaveRegisterYearLedgerService');
const dateCycleService = require('../backend/leaves/services/dateCycleService');
const monthlyPoolCarryForwardService = require('../backend/leaves/services/monthlyPoolCarryForwardService');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = true;
    }
  }
  return args;
}

async function runDryRun(monthNum, year, departmentId) {
  const cycleTargetDate = new Date(year, monthNum - 1, 15);
  const cycleInfo = await dateCycleService.getPayrollCycleForDate(cycleTargetDate);
  const fy = await dateCycleService.getFinancialYearForDate(cycleTargetDate);
  const cycleStart = cycleInfo.startDate;
  const cycleEnd = cycleInfo.endDate;

  const empQuery = { is_active: true };
  if (departmentId) empQuery.department_id = departmentId;

  const employees = await Employee.find(empQuery)
    .select('_id emp_no employee_name department_id division_id')
    .lean();

  let wouldCredit = 0;
  let alreadyCredited = 0;
  let ineligible = 0;

  for (const emp of employees) {
    const elCalc = await earnedLeaveService.calculateEarnedLeave(
      emp._id,
      monthNum,
      year,
      cycleStart,
      cycleEnd
    );
    const hasElCredit = await leaveRegisterYearLedgerService.hasEarnedLeaveCreditInMonth(
      emp._id,
      fy.name,
      cycleInfo.month,
      cycleInfo.year
    );
    const ledgerEL = await leaveRegisterYearLedgerService.getCurrentBalanceLedgerOnly(
      emp._id,
      'EL',
      new Date()
    );

    if (hasElCredit) {
      alreadyCredited++;
      console.log(
        `[DRY-RUN] ALREADY CREDITED: ${emp.emp_no} (${emp.employee_name}) | ledgerEL=${ledgerEL} | calcEligible=${elCalc.eligible} calcEL=${elCalc.elEarned}`
      );
    } else if (elCalc.eligible && elCalc.elEarned > 0) {
      wouldCredit++;
      console.log(
        `[DRY-RUN] WOULD CREDIT: ${emp.emp_no} (${emp.employee_name}) -> +${elCalc.elEarned} EL | currentLedgerEL=${ledgerEL}`
      );
    } else {
      ineligible++;
      console.log(
        `[DRY-RUN] INELIGIBLE: ${emp.emp_no} (${emp.employee_name}) | ledgerEL=${ledgerEL} | eligible=${elCalc.eligible} elEarned=${elCalc.elEarned} reason="${elCalc.reason || ''}"`
      );
    }
  }

  console.log('\n=== Dry-Run Summary ===');
  console.log({
    month: monthNum,
    year,
    departmentId: departmentId || 'ALL',
    totalActiveEmployees: employees.length,
    wouldCredit,
    alreadyCredited,
    ineligible,
  });
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const monthNum = Number(args.month);
  const year = Number(args.year);
  const uri = args.uri || process.env.MONGODB_URI;
  const departmentId = args.department && args.department !== true ? String(args.department) : undefined;
  const dryRun = Boolean(args['dry-run']);
  const withCarryForward = Boolean(args['with-carry-forward']);

  if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12 || !Number.isInteger(year)) {
    console.error('Usage: node scripts/run_monthly_accrual.js --month <1-12> --year <YYYY> --uri "<MONGODB_URI>" [--department <id>] [--dry-run] [--with-carry-forward]');
    process.exit(1);
  }

  if (!uri) {
    console.error('Error: Provide --uri "<MONGODB_URI>" or set MONGODB_URI environment variable.');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log(`Connected to MongoDB (${mongoose.connection.name})`);

  try {
    if (dryRun) {
      await runDryRun(monthNum, year, departmentId);
      return;
    }

    const results = await accrualEngine.postMonthlyAccruals(monthNum, year, {
      ...(departmentId ? { departmentId } : {}),
    });
    console.log('\n=== Accrual Results ===');
    console.log(JSON.stringify(results, null, 2));

    if (withCarryForward && !departmentId) {
      const pool = await monthlyPoolCarryForwardService.processPayrollCycleCarryForward(monthNum, year);
      console.log('\n=== Pool Carry-Forward Results ===');
      console.log(JSON.stringify(pool, null, 2));
    }
  } finally {
    await mongoose.disconnect();
  }
  process.exit(0);
})().catch((err) => {
  console.error('Accrual script failed:', err);
  process.exit(1);
});
