const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

const {
  getDemoMongoUri,
  extractDbName,
  assertSafeDemoReset,
} = require('./demo-seed/utils');
const { seedSettingsAndWorkspaces } = require('./demo-seed/seedSettingsAndWorkspaces');
const { seedOrgAndEmployees, DEMO_PASSWORD } = require('./demo-seed/seedOrgAndEmployees');
const { seedAttendanceAndLeaves } = require('./demo-seed/seedAttendanceAndLeaves');
const { seedPayrollAndCompensation } = require('./demo-seed/seedPayrollAndCompensation');
const { seedOperationsAndSelfService } = require('./demo-seed/seedOperationsAndSelfService');

async function main() {
  const args = process.argv.slice(2);
  const shouldReset = args.includes('--reset-demo');
  const stats = {};

  let demoUri;
  try {
    demoUri = getDemoMongoUri();
    if (shouldReset) {
      assertSafeDemoReset(demoUri);
    }
  } catch (err) {
    console.error(`\n❌ Safety Check Failed: ${err.message}\n`);
    process.exit(1);
  }

  const dbName = extractDbName(demoUri);
  console.log('==============================================================');
  console.log('  LI-HRMS Demo Database Seeder');
  console.log(`  Target Database: ${dbName || '(from DEMO_MONGODB_URI)'}`);
  console.log(`  Mode: ${shouldReset ? 'RESET + SEED (--reset-demo)' : 'IDEMPOTENT UPSERT'}`);
  console.log('==============================================================\n');

  try {
    await mongoose.connect(demoUri, {
      maxPoolSize: 20,
      socketTimeoutMS: 45000,
    });
    console.log('✅ Connected to DEMO_MONGODB_URI\n');

    if (shouldReset) {
      console.log(`⚠️  Dropping demo database "${dbName}" before seeding...`);
      await mongoose.connection.dropDatabase();
      console.log('✅ Demo database cleared.\n');
    }

    console.log('1/5 Seeding System Settings, Policies, Roles & Workspaces...');
    const { workspaceMap, moduleMap } = await seedSettingsAndWorkspaces(stats);

    console.log('2/5 Seeding Shifts, Divisions, Departments, Users & Employees...');
    const orgCtx = await seedOrgAndEmployees(stats, { workspaceMap, moduleMap });

    console.log('3/5 Seeding Holidays, Rosters, Attendance, Leaves, OT & Permissions...');
    const attCtx = await seedAttendanceAndLeaves(stats, orgCtx);

    console.log('4/5 Seeding Pay Register, Loans, Arrears, Payroll & Bonus...');
    await seedPayrollAndCompensation(stats, { ...orgCtx, ...attCtx });

    console.log('5/5 Seeding Applications, Assets, Complaints, Comms & Notifications...');
    await seedOperationsAndSelfService(stats, { ...orgCtx, workspaceMap });

    console.log('\n==============================================================');
    console.log('  Demo Seeding Complete! Summary (Created / Skipped):');
    console.log('==============================================================');
    for (const [modelName, counts] of Object.entries(stats)) {
      console.log(`  ${modelName.padEnd(32)} Created: ${String(counts.created).padStart(4)} | Skipped: ${String(counts.skipped).padStart(4)}`);
    }

    console.log('\n==============================================================');
    console.log(`  Demo Login Credentials (Password for all: ${DEMO_PASSWORD})`);
    console.log('==============================================================');
    console.log('  Super Admin : superadmin@pydah-demo.edu.in');
    console.log('  Sub-Admin   : subadmin@pydah-demo.edu.in');
    console.log('  HR Manager  : hr@pydah-demo.edu.in          (PYD1002)');
    console.log('  Principal   : principal@pydah-demo.edu.in   (PYD1001)');
    console.log('  HOD (CSE)   : hod.cse@pydah-demo.edu.in     (PYD1004)');
    console.log('  HOD (Pharm) : hod.pharm@pydah-demo.edu.in   (PYD1005)');
    console.log('  HOD (Mgmt)  : hod.deg@pydah-demo.edu.in     (PYD1006)');
    console.log('  Employee    : suresh.cse@pydah-demo.edu.in  (PYD1007)');
    console.log('  Security    : security.sup@pydah-demo.edu.in(PYD1024)');
    console.log('==============================================================\n');
  } catch (error) {
    console.error('\n❌ Demo seeding failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close().catch(() => {});
  }
}

main();
