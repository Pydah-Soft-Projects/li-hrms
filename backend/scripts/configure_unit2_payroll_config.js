/**
 * Configure PayrollConfiguration (Output Columns + Payslip Sections) for Unit-II payslip format.
 *
 * Usage (from backend/):
 *   node scripts/configure_unit2_payroll_config.js --dry-run   # Preview only
 *   node scripts/configure_unit2_payroll_config.js             # Apply to MONGODB_URI from .env
 *
 * Or pass a specific MongoDB URI:
 *   MONGODB_URI="mongodb+srv://..." node scripts/configure_unit2_payroll_config.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const PayrollConfiguration = require('../payroll/model/PayrollConfiguration');

const isDryRun = process.argv.includes('--dry-run');

const UNIT2_PAYROLL_CONFIG = {
  enabled: true,
  statutoryProratePaidDaysColumnHeader: 'Total Days to Pay',
  statutoryProrateTotalDaysColumnHeader: '',
  outputColumns: [
    // Identity & base info (paysheet/export only; payslip already shows these in its header)
    { header: 'Emp No', source: 'field', field: 'employee.emp_no', payslipSection: 'none', includeInExport: true },
    { header: 'Employee Name', source: 'field', field: 'employee.name', payslipSection: 'none', includeInExport: true },
    { header: 'Department', source: 'field', field: 'employee.department', payslipSection: 'none', includeInExport: true },
    { header: 'Designation', source: 'field', field: 'employee.designation', payslipSection: 'none', includeInExport: true },
    { header: 'Gross Salary', source: 'field', field: 'employee.gross_salary', payslipSection: 'none', includeInExport: true },

    // Attendance section on Payslip
    { header: 'No.Of Days Working', source: 'field', field: 'attendance.presentDays', payslipSection: 'attendance', includeInExport: true },
    { header: 'Add Leaves', source: 'field', field: 'attendance.paidLeaveDays', payslipSection: 'attendance', includeInExport: true },
    { header: 'Total Days to Pay', source: 'field', field: 'attendance.payableShifts', payslipSection: 'attendance', includeInExport: true },

    // Earnings section on Payslip
    { header: 'Earned Salary', source: 'field', field: 'earnings.basicPay', payslipSection: 'earnings', includeInExport: true },
    { header: 'HRA', source: 'field', field: 'earnings.allowancesCumulative', payslipSection: 'earnings', includeInExport: true },
    { header: 'Others', source: 'field', field: 'earnings.incentive', payslipSection: 'earnings', includeInExport: true },

    // Deductions section on Payslip
    { header: 'Recovery', source: 'field', field: 'deductions.attendanceDeduction', payslipSection: 'deductions', includeInExport: true },
    {
      header: 'Loan Recovery',
      source: 'field',
      field: 'loanAdvance.totalEMI',
      paysheetEditable: true,
      paysheetEditableFieldPath: 'loanAdvance.totalEMI',
      payslipSection: 'deductions',
      includeInExport: true,
    },
    {
      header: 'Salary Advance',
      source: 'field',
      field: 'loanAdvance.advanceDeduction',
      paysheetEditable: true,
      paysheetEditableFieldPath: 'loanAdvance.advanceDeduction',
      payslipSection: 'deductions',
      includeInExport: true,
    },
    { header: 'PF&ESI Recovery', source: 'field', field: 'deductions.statutoryCumulative', payslipSection: 'deductions', includeInExport: true },

    // Paysheet summary columns (payslip auto-calculates Gross Earned & NET SALARY from sections)
    {
      header: 'Gross Earned',
      source: 'formula',
      formula: 'Earned Salary + HRA + Others',
      payslipSection: 'none',
      includeInExport: true,
    },
    {
      header: 'NET SALARY',
      source: 'formula',
      formula: 'Gross Earned - Recovery - Loan Recovery - Salary Advance - PF&ESI Recovery',
      payslipSection: 'none',
      includeInExport: true,
    },
  ].map((col, idx) => ({ ...col, order: idx })),
};

async function main() {
  if (isDryRun) {
    console.log('[DRY RUN] Payload to apply to PayrollConfiguration:');
    console.log(JSON.stringify(UNIT2_PAYROLL_CONFIG, null, 2));
    process.exit(0);
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Error: MONGODB_URI is not set in environment or backend/.env');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const updated = await PayrollConfiguration.updateConfig(UNIT2_PAYROLL_CONFIG);
  console.log(`PayrollConfiguration updated (enabled=${updated.enabled}, outputColumns=${updated.outputColumns.length})`);

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed to configure PayrollConfiguration:', err);
  process.exit(1);
});
