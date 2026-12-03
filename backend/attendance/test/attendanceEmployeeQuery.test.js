const assert = require('assert').strict;
const { buildLeftDuringPeriodOrClause } = require('../services/attendanceEmployeeQuery');

function testAttendanceRosterVisibilityClause() {
  const clause = buildLeftDuringPeriodOrClause('2026-04-26', '2026-05-25');
  const firstBranch = clause?.$or?.[0];
  const secondBranch = clause?.$or?.[1];

  assert.ok(firstBranch, 'expected a first branch for active employees during the period');
  assert.ok(secondBranch, 'expected a second branch for employees who left during the period');

  const firstPayload = JSON.stringify(firstBranch);
  const secondPayload = JSON.stringify(secondBranch);
  const leftConditionPayload = JSON.stringify(secondBranch?.$and?.[1]);

  assert.match(firstPayload, /2026-05-25/, 'active branch should include join date up to period end');
  assert.match(firstPayload, /2026-04-26/, 'active branch should exclude employees who left before the period start');
  assert.match(secondPayload, /2026-05-25/, 'left branch should still require join date up to period end');
  assert.match(leftConditionPayload, /2026-04-26/, 'left branch should include employees whose leftDate is on or after period start (even for prior months)');
  assert.doesNotMatch(leftConditionPayload, /2026-05-25/, 'left condition should not cap leftDate at period end so previous months remain visible');
  assert.match(leftConditionPayload, /"\$ne":null/, 'left branch should require a non-null leftDate');

  console.log('✅ Attendance roster visibility clause respects join and leave boundaries.');
}

if (require.main === module) {
  try {
    testAttendanceRosterVisibilityClause();
    process.exit(0);
  } catch (error) {
    console.error('❌ Attendance roster visibility test failed:', error.message);
    process.exit(1);
  }
}
