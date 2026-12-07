const Settings = require('../../settings/model/Settings');
const LeavePolicySettings = require('../../settings/model/LeavePolicySettings');
const LeaveSettings = require('../../leaves/model/LeaveSettings');
const AttendanceSettings = require('../../attendance/model/AttendanceSettings');
const AttendanceDeductionSettings = require('../../attendance/model/AttendanceDeductionSettings');
const EarlyOutSettings = require('../../attendance/model/EarlyOutSettings');
const OvertimeSettings = require('../../overtime/model/OvertimeSettings');
const PermissionDeductionSettings = require('../../permissions/model/PermissionDeductionSettings');
const AutoEdgePermissionSettings = require('../../permissions/model/AutoEdgePermissionSettings');
const LoanSettings = require('../../loans/model/LoanSettings');
const PromotionTransferSettings = require('../../promotions-transfers/model/PromotionTransferSettings');
const ResignationSettings = require('../../resignations/model/ResignationSettings');
const PayrollConfiguration = require('../../payroll/model/PayrollConfiguration');
const StatutoryDeductionConfig = require('../../payroll/model/StatutoryDeductionConfig');
const EmployeeApplicationFormSettings = require('../../employee-applications/model/EmployeeApplicationFormSettings');
const Role = require('../../users/model/Role');
const Module = require('../../workspaces/model/Module');
const Workspace = require('../../workspaces/model/Workspace');
const ApiKey = require('../../security/model/ApiKey');
const { ensureDoc } = require('./utils');

async function seedSettingsAndWorkspaces(stats) {
  // 1. General Settings (key-value)
  const settingsEntries = [
    { key: 'company_name', value: 'Pydah Group of Educational Institutions (Demo)', category: 'company', description: 'Institution display name' },
    { key: 'company_short_name', value: 'PYDAH', category: 'company', description: 'Short institution code' },
    { key: 'company_address', value: 'Kakinada - Yanam Road, Patavala, Andhra Pradesh 533461', category: 'company', description: 'Campus address' },
    { key: 'payroll_cycle_start_day', value: 1, category: 'payroll', description: 'Payroll cycle start day' },
    { key: 'payroll_cycle_end_day', value: 31, category: 'payroll', description: 'Payroll cycle end day' },
    { key: 'attendance_grace_minutes', value: 15, category: 'attendance', description: 'Default grace minutes for late-in' },
    { key: 'general_complaints_enabled', value: false, category: 'feature_control', description: 'Keep external MySQL maintenance DB disabled in demo' },
    { key: 'mobile_login_geofence', value: { enabled: false }, category: 'geofence', description: 'Disable strict geofence for remote client demos' },
    { key: 'sms_gateway_enabled', value: false, category: 'communications', description: 'Demo mode SMS gateway flag' },
  ];

  for (const s of settingsEntries) {
    await ensureDoc(Settings, { key: s.key }, s, stats, 'Settings');
  }

  // 2. Leave Policy Settings
  await ensureDoc(
    LeavePolicySettings,
    {},
    {
      financialYear: { startMonth: 4, startDay: 1, useCalendarYear: false },
      earnedLeave: {
        enabled: true,
        earningType: 'attendance_based',
        useAsDefaultInPayroll: true,
        attendanceRules: {
          minDaysForFirstEL: 15,
          daysPerEL: 20,
          maxELPerMonth: 2,
          maxELPerYear: 18,
          attendanceRanges: [
            { minDays: 15, maxDays: 21, elEarned: 1, description: '15 to 21 working days' },
            { minDays: 22, maxDays: 31, elEarned: 1.5, description: '22+ working days' },
          ],
        },
        fixedRules: { elPerMonth: 1.5, maxELPerYear: 18 },
      },
      carryForward: { enabled: true, maxCarryForward: 30, carryForwardMonths: 12 },
      annualCLReset: {
        enabled: true,
        resetMonth: 4,
        resetDay: 1,
        defaultCasualLeave: 12,
        casualLeaveByExperience: [
          { minYears: 0, maxYears: 2, casualLeave: 12, description: '0-2 years service' },
          { minYears: 2, maxYears: 5, casualLeave: 14, description: '2-5 years service' },
          { minYears: 5, maxYears: 50, casualLeave: 15, description: '5+ years service' },
        ],
      },
      compliance: { applicableAct: 'shops_act' },
      autoUpdate: { enabled: true, updateFrequency: 'monthly' },
    },
    stats,
    'LeavePolicySettings'
  );

  // 3. LeaveSettings (leave, od, ccl, complaint)
  const commonWorkflow = {
    isEnabled: true,
    steps: [
      { stepOrder: 1, stepName: 'HOD Approval', approverRole: 'hod', availableActions: ['approve', 'reject'], canEdit: true },
      { stepOrder: 2, stepName: 'HR Approval', approverRole: 'hr', availableActions: ['approve', 'reject'], canEdit: true },
    ],
    finalAuthority: { role: 'hr', anyHRCanApprove: true },
  };

  await ensureDoc(
    LeaveSettings,
    { type: 'leave' },
    {
      type: 'leave',
      isActive: true,
      types: [
        { code: 'CL', name: 'Casual Leave', leaveNature: 'paid', maxDaysPerYear: 12, isActive: true, color: '#3b82f6' },
        { code: 'EL', name: 'Earned Leave', leaveNature: 'paid', maxDaysPerYear: 18, isActive: true, color: '#10b981' },
        { code: 'SL', name: 'Sick Leave', leaveNature: 'paid', maxDaysPerYear: 6, isActive: true, color: '#f59e0b' },
        { code: 'CCL', name: 'Compensatory Casual Leave', leaveNature: 'paid', maxDaysPerYear: 12, isActive: true, color: '#8b5cf6' },
        { code: 'LOP', name: 'Loss of Pay', leaveNature: 'lop', maxDaysPerYear: 365, isActive: true, color: '#ef4444' },
      ],
      statuses: [
        { code: 'pending', name: 'Pending', color: '#f59e0b' },
        { code: 'hod_approved', name: 'HOD Approved', color: '#3b82f6' },
        { code: 'approved', name: 'Approved', color: '#10b981' },
        { code: 'rejected', name: 'Rejected', color: '#ef4444' },
        { code: 'cancelled', name: 'Cancelled', color: '#6b7280' },
      ],
      workflow: commonWorkflow,
    },
    stats,
    'LeaveSettings'
  );

  await ensureDoc(
    LeaveSettings,
    { type: 'od' },
    {
      type: 'od',
      isActive: true,
      types: [
        { code: 'OFFICIAL', name: 'Official Duty', leaveNature: 'paid', isActive: true, color: '#0ea5e9' },
        { code: 'CONFERENCE', name: 'Academic Conference / FDP', leaveNature: 'paid', isActive: true, color: '#6366f1' },
        { code: 'INSPECTION', name: 'University / AICTE Inspection', leaveNature: 'paid', isActive: true, color: '#14b8a6' },
      ],
      statuses: [
        { code: 'pending', name: 'Pending', color: '#f59e0b' },
        { code: 'hod_approved', name: 'HOD Approved', color: '#3b82f6' },
        { code: 'approved', name: 'Approved', color: '#10b981' },
        { code: 'rejected', name: 'Rejected', color: '#ef4444' },
      ],
      workflow: commonWorkflow,
    },
    stats,
    'LeaveSettings'
  );

  await ensureDoc(
    LeaveSettings,
    { type: 'ccl' },
    {
      type: 'ccl',
      isActive: true,
      types: [{ code: 'CCL', name: 'Compensatory Casual Leave', leaveNature: 'paid', isActive: true, color: '#8b5cf6' }],
      statuses: [
        { code: 'pending', name: 'Pending', color: '#f59e0b' },
        { code: 'hod_approved', name: 'HOD Approved', color: '#3b82f6' },
        { code: 'approved', name: 'Approved', color: '#10b981' },
        { code: 'rejected', name: 'Rejected', color: '#ef4444' },
      ],
      workflow: commonWorkflow,
    },
    stats,
    'LeaveSettings'
  );

  await ensureDoc(
    LeaveSettings,
    { type: 'complaint' },
    {
      type: 'complaint',
      isActive: true,
      types: [
        { code: 'PAYROLL', name: 'Payroll / Salary Discrepancy', leaveNature: 'paid', isActive: true },
        { code: 'ATTENDANCE', name: 'Biometric / Attendance Issue', leaveNature: 'paid', isActive: true },
        { code: 'FACILITY', name: 'Campus / Workplace Issue', leaveNature: 'paid', isActive: true },
      ],
      statuses: [
        { code: 'pending', name: 'Pending', color: '#f59e0b' },
        { code: 'hod_approved', name: 'HOD Reviewed', color: '#3b82f6' },
        { code: 'approved', name: 'Resolved', color: '#10b981' },
        { code: 'rejected', name: 'Closed / Rejected', color: '#ef4444' },
      ],
      workflow: commonWorkflow,
    },
    stats,
    'LeaveSettings'
  );

  // 4. Attendance, Deduction, EarlyOut, OT, Permission Settings
  await ensureDoc(
    AttendanceSettings,
    {},
    {
      dataSource: 'mongodb',
      processingMode: { mode: 'multi_shift', strictCheckInOutOnly: false },
    },
    stats,
    'AttendanceSettings'
  );

  await ensureDoc(
    AttendanceDeductionSettings,
    {},
    {
      isActive: true,
      deductionRules: {
        freeAllowedPerMonth: 3,
        effectiveFromCount: 4,
        evaluationMode: 'combined',
        deductionType: 'half_day',
        calculationMode: 'proportional',
      },
    },
    stats,
    'AttendanceDeductionSettings'
  );

  await ensureDoc(
    EarlyOutSettings,
    {},
    {
      isEnabled: true,
      allowedDurationMinutes: 15,
      minimumDuration: 15,
      deductionRanges: [
        { minMinutes: 16, maxMinutes: 60, deductionType: 'quarter_day', description: '16-60 mins early out' },
        { minMinutes: 61, maxMinutes: 180, deductionType: 'half_day', description: '1-3 hrs early out' },
      ],
    },
    stats,
    'EarlyOutSettings'
  );

  await ensureDoc(
    OvertimeSettings,
    {},
    {
      isActive: true,
      recognitionMode: 'threshold_full',
      otHourRanges: [
        { minMinutes: 60, maxMinutes: 119, creditedMinutes: 60, gender: 'All' },
        { minMinutes: 120, maxMinutes: 239, creditedMinutes: 120, gender: 'All' },
        { minMinutes: 240, maxMinutes: 480, creditedMinutes: 240, gender: 'All' },
      ],
      workflow: {
        isEnabled: true,
        steps: [{ stepOrder: 1, stepName: 'HOD Approval', approverRole: 'hod' }],
        finalAuthority: { role: 'hr' },
      },
    },
    stats,
    'OvertimeSettings'
  );

  await ensureDoc(
    PermissionDeductionSettings,
    {},
    {
      isActive: true,
      deductionRules: {
        freeAllowedPerMonth: 2,
        deductionType: 'half_day',
        calculationMode: 'proportional',
      },
      workflow: {
        isEnabled: true,
        steps: [{ stepOrder: 1, stepName: 'HOD Approval', approverRole: 'hod' }],
        finalAuthority: { role: 'hr' },
      },
    },
    stats,
    'PermissionDeductionSettings'
  );

  await ensureDoc(
    AutoEdgePermissionSettings,
    {},
    {
      isEnabled: true,
      applyFor: 'both',
      useSameRulesForBoth: true,
      shiftDurationRanges: [
        { minShiftHours: 4, maxShiftHours: 12, allowedMinutes: 60, gender: 'All' },
      ],
    },
    stats,
    'AutoEdgePermissionSettings'
  );

  // 5. Loan, Promotion/Transfer, Resignation Settings
  for (const loanType of ['loan', 'salary_advance']) {
    await ensureDoc(
      LoanSettings,
      { type: loanType },
      {
        type: loanType,
        isActive: true,
        settings: {
          maxAmount: loanType === 'loan' ? 200000 : 30000,
          maxDurationMonths: loanType === 'loan' ? 24 : 3,
          interestRate: loanType === 'loan' ? 6 : 0,
          multiEmiCollectionMode: 'collect_all',
          multiEmiPriority: 'oldest_first',
        },
        workflow: {
          isEnabled: true,
          steps: [
            { stepOrder: 1, stepName: 'HOD Review', approverRole: 'hod', availableActions: ['approve', 'reject', 'forward'] },
            { stepOrder: 2, stepName: 'HR Approval', approverRole: 'hr', availableActions: ['approve', 'reject'] },
          ],
          finalAuthority: { role: 'hr', anyHRCanApprove: true },
        },
        statuses: [
          { code: 'pending', name: 'Pending' },
          { code: 'hod_approved', name: 'HOD Approved' },
          { code: 'approved', name: 'Approved' },
          { code: 'disbursed', name: 'Disbursed' },
          { code: 'active', name: 'Active' },
          { code: 'completed', name: 'Completed' },
          { code: 'rejected', name: 'Rejected' },
        ],
      },
      stats,
      'LoanSettings'
    );
  }

  await ensureDoc(
    PromotionTransferSettings,
    {},
    {
      isActive: true,
      workflow: {
        isEnabled: true,
        steps: [
          { stepOrder: 1, stepName: 'HOD Recommendation', approverRole: 'hod' },
          { stepOrder: 2, stepName: 'HR Verification', approverRole: 'hr' },
        ],
        finalAuthority: { role: 'super_admin' },
      },
    },
    stats,
    'PromotionTransferSettings'
  );

  await ensureDoc(
    ResignationSettings,
    {},
    {
      isActive: true,
      noticePeriodDays: 30,
      workflow: {
        isEnabled: true,
        steps: [
          { stepOrder: 1, stepName: 'HOD Clearance', approverRole: 'hod' },
          { stepOrder: 2, stepName: 'HR Exit Formalities', approverRole: 'hr' },
        ],
        finalAuthority: { role: 'hr' },
      },
    },
    stats,
    'ResignationSettings'
  );

  // 6. PayrollConfiguration & StatutoryDeductionConfig
  await ensureDoc(
    PayrollConfiguration,
    {},
    {
      enabled: true,
      allowPaysheetModification: true,
      steps: [
        { id: 'basic_pay', type: 'basic', label: 'Basic Pay', order: 1, enabled: true },
        { id: 'allowances', type: 'allowances', label: 'Allowances', order: 2, enabled: true, components: [] },
        { id: 'deductions', type: 'deductions', label: 'Deductions', order: 3, enabled: true, components: [] },
      ],
      outputColumns: [
        { header: 'Basic Pay', source: 'field', field: 'earnings.basicPay', order: 1, payslipSection: 'earnings', includeInExport: true },
        { header: 'Total Allowances', source: 'field', field: 'earnings.totalAllowances', order: 2, payslipSection: 'earnings', includeInExport: true },
        { header: 'Gross Salary', source: 'field', field: 'earnings.grossSalary', order: 3, payslipSection: 'earnings', includeInExport: true },
        { header: 'Total Deductions', source: 'field', field: 'deductions.totalDeductions', order: 4, payslipSection: 'deductions', includeInExport: true },
        { header: 'Net Salary', source: 'field', field: 'netSalary', order: 5, payslipSection: 'none', includeInExport: true },
      ],
    },
    stats,
    'PayrollConfiguration'
  );

  await ensureDoc(
    StatutoryDeductionConfig,
    {},
    {
      esi: { enabled: true, employeePercent: 0.75, employerPercent: 3.25, wageBasePercentOfBasic: 100, wageCeiling: 21000 },
      pf: { enabled: true, employeePercent: 12, employerPercent: 12, wageCeiling: 15000, base: 'basic' },
      professionTax: {
        enabled: true,
        state: 'Andhra Pradesh',
        slabs: [
          { min: 0, max: 15000, amount: 0 },
          { min: 15001, max: 20000, amount: 150 },
          { min: 20001, max: null, amount: 200 },
        ],
      },
    },
    stats,
    'StatutoryDeductionConfig'
  );

  // 7. EmployeeApplicationFormSettings
  await ensureDoc(
    EmployeeApplicationFormSettings,
    { isActive: true },
    {
      isActive: true,
      groups: [
        {
          id: 'personal',
          label: 'Personal Information',
          order: 1,
          fields: [
            { id: 'father_name', label: 'Father Name', type: 'text', dataType: 'string', required: false },
            { id: 'mother_name', label: 'Mother Name', type: 'text', dataType: 'string', required: false },
            { id: 'pan_number', label: 'PAN Number', type: 'text', dataType: 'string', required: false },
            { id: 'aadhar_number', label: 'Aadhaar Number', type: 'text', dataType: 'string', required: false },
          ],
        },
        {
          id: 'bank',
          label: 'Bank Details',
          order: 2,
          fields: [
            { id: 'bank_name', label: 'Bank Name', type: 'text', dataType: 'string', required: false },
            { id: 'bank_account_no', label: 'Account Number', type: 'text', dataType: 'string', required: false },
            { id: 'ifsc_code', label: 'IFSC Code', type: 'text', dataType: 'string', required: false },
          ],
        },
      ],
      qualifications: {
        fields: [
          { id: 'degree', label: 'Degree / Qualification', type: 'text' },
          { id: 'specialization', label: 'Specialization', type: 'text' },
          { id: 'university', label: 'University / Board', type: 'text' },
          { id: 'year', label: 'Year of Passing', type: 'number' },
        ],
      },
    },
    stats,
    'EmployeeApplicationFormSettings'
  );

  // 8. Security ApiKey
  await ensureDoc(
    ApiKey,
    { clientName: 'Demo Gate Biometric Terminal' },
    {
      key: 'demo-gate-api-key-pydah-2026',
      clientName: 'Demo Gate Biometric Terminal',
      isActive: true,
      allowedFields: ['emp_no', 'employee_name', 'status'],
      description: 'Demo API key for security gate verification',
    },
    stats,
    'ApiKey'
  );

  // 9. Roles
  const rolesList = [
    { name: 'Campus HR Executive', activeModules: ['DASHBOARD:read', 'EMPLOYEES:write', 'ATTENDANCE:write', 'LEAVES:write', 'PAYROLL:read'] },
    { name: 'Department HOD', activeModules: ['DASHBOARD:read', 'EMPLOYEES:read', 'ATTENDANCE:read', 'LEAVES:write', 'OT_PERMISSIONS:write'] },
    { name: 'Security Gate Officer', activeModules: ['SECURITY_GATE:write', 'ATTENDANCE:read'] },
  ];
  for (const r of rolesList) {
    await ensureDoc(Role, { name: r.name }, { ...r, isSystemRole: true, isActive: true }, stats, 'Role');
  }

  // 10. Modules & Workspaces (EMP, HOD, HR, SUBADMIN)
  const moduleSpecs = [
    { name: 'Dashboard', code: 'DASHBOARD', route: '/dashboard', category: 'core', sortOrder: 1 },
    { name: 'Employees', code: 'EMPLOYEES', route: '/employees', category: 'hr', sortOrder: 2 },
    { name: 'Attendance', code: 'ATTENDANCE', route: '/attendance', category: 'hr', sortOrder: 3 },
    { name: 'Leaves & OD', code: 'LEAVES', route: '/leaves', category: 'hr', sortOrder: 4 },
    { name: 'OT & Permissions', code: 'OT_PERMISSIONS', route: '/ot-permissions', category: 'hr', sortOrder: 5 },
    { name: 'Shift Roster', code: 'SHIFT_ROSTER', route: '/shift-roster', category: 'hr', sortOrder: 6 },
    { name: 'Holidays', code: 'HOLIDAYS', route: '/holidays', category: 'hr', sortOrder: 7 },
    { name: 'Pay Register', code: 'PAY_REGISTER', route: '/pay-register', category: 'hr', sortOrder: 8 },
    { name: 'Payroll & Payslips', code: 'PAYROLL', route: '/payslips', category: 'hr', sortOrder: 9 },
    { name: 'Loans & Advances', code: 'LOANS', route: '/loans', category: 'hr', sortOrder: 10 },
    { name: 'Assets Management', code: 'ASSETS', route: '/assets-management', category: 'hr', sortOrder: 11 },
    { name: 'Complaints', code: 'COMPLAINTS', route: '/complaints', category: 'hr', sortOrder: 12 },
    { name: 'Resignations', code: 'RESIGNATIONS', route: '/resignations', category: 'hr', sortOrder: 13 },
    { name: 'Reports', code: 'REPORTS', route: '/reports', category: 'reports', sortOrder: 14 },
    { name: 'Settings', code: 'SETTINGS', route: '/settings', category: 'settings', sortOrder: 15 },
  ];

  const moduleMap = {};
  for (const m of moduleSpecs) {
    const { doc } = await ensureDoc(
      Module,
      { code: m.code },
      {
        ...m,
        isActive: true,
        availablePermissions: [
          { key: 'canView', label: 'View' },
          { key: 'canCreate', label: 'Create' },
          { key: 'canEdit', label: 'Edit' },
          { key: 'canApprove', label: 'Approve' },
          { key: 'canExport', label: 'Export' },
        ],
        availableScopes: [
          { key: 'own', label: 'Own' },
          { key: 'department', label: 'Department' },
          { key: 'all', label: 'All' },
        ],
      },
      stats,
      'Module'
    );
    moduleMap[m.code] = doc;
  }

  const buildWorkspaceModules = (scope, canApprove, canEdit) =>
    moduleSpecs.map((m, idx) => ({
      moduleId: moduleMap[m.code]._id,
      moduleCode: m.code,
      permissions: {
        canView: true,
        canCreate: true,
        canEdit,
        canDelete: false,
        canApprove,
        canForward: canApprove,
        canExport: scope !== 'own',
      },
      dataScope: scope,
      isEnabled: true,
      sortOrder: idx + 1,
    }));

  const workspaces = [
    { name: 'Employee Portal', code: 'EMP', type: 'employee', description: 'Employee self-service portal', modules: buildWorkspaceModules('own', false, false) },
    { name: 'HOD Workspace', code: 'HOD', type: 'department', description: 'Department head approvals and team tracking', modules: buildWorkspaceModules('department', true, true) },
    { name: 'HR Workspace', code: 'HR', type: 'hr', description: 'HR operations, payroll, and employee lifecycle', modules: buildWorkspaceModules('all', true, true) },
    { name: 'Sub-Admin Workspace', code: 'SUBADMIN', type: 'subadmin', description: 'Campus administration workspace', modules: buildWorkspaceModules('all', true, true) },
  ];

  const workspaceMap = {};
  for (const ws of workspaces) {
    const { doc } = await ensureDoc(Workspace, { code: ws.code }, { ...ws, isActive: true }, stats, 'Workspace');
    workspaceMap[ws.code] = doc;
  }

  return { workspaceMap, moduleMap };
}

module.exports = { seedSettingsAndWorkspaces };
