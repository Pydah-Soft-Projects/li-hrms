import { auth } from './auth';
import { getApiBaseUrl } from './runtimeUrls';

const API_BASE_URL = getApiBaseUrl();

// Workspace types - defined first as they're used in ApiResponse
export interface WorkspaceModule {
  moduleId: {
    _id: string;
    name: string;
    code: string;
    icon: string;
    route: string;
  };
  moduleCode: string;
  permissions: {
    canView?: boolean;
    canCreate?: boolean;
    canEdit?: boolean;
    canDelete?: boolean;
    canApprove?: boolean;
    canForward?: boolean;
    canExport?: boolean;
  };
  dataScope: 'own' | 'department' | 'assigned' | 'all';
  settings?: any;
  isEnabled: boolean;
  sortOrder: number;
}



export interface Workspace {
  _id: string;
  name: string;
  code: string;
  type: 'employee' | 'department' | 'hr' | 'subadmin' | 'superadmin' | 'custom';
  description?: string;
  theme?: {
    primaryColor?: string;
    icon?: string;
    layout?: string;
  };
  modules: WorkspaceModule[];
  defaultModuleCode?: string;
  role?: string;
  isPrimary?: boolean;
  scopeConfig?: {
    departments?: string[];
    allDepartments?: boolean;
    divisions?: string[];
    divisionMapping?: {
      division: string;
      departments: string[];
    }[];
  };
}

export type PayrollBatchStatus = 'pending' | 'approved' | 'freeze' | 'complete';

export interface BonusPolicy {
  _id: string;
  name: string;
  description?: string;
  policyType: 'attendance_regular' | 'payroll_based';
  salaryComponent: 'gross_salary' | 'fixed_amount';
  fixedBonusAmount?: number;
  grossSalaryMultiplier?: number;
  tiers: {
    minPercentage: number;
    maxPercentage: number;
    bonusPercentage: number;
  }[];
  isActive: boolean;
  createdAt: string;
}

export interface BonusBatch {
  _id: string;
  batchName: string;
  startMonth: string;
  endMonth: string;
  year: number;
  division?: { _id: string; name: string };
  department?: { _id: string; name: string };
  policy: { _id: string; name: string } | string;
  status: 'pending' | 'approved' | 'frozen';
  totalEmployees: number;
  totalBonusAmount: number;
  recalculationRequest?: {
    isRequested: boolean;
    reason: string;
    status: string;
    requestedBy: any;
    requestedAt: string;
  };
  createdBy?: any;
  approvedBy?: any;
  frozenBy?: any;
  createdAt: string;
}

export interface BonusRecord {
  _id: string;
  batchId: string;
  employeeId: { _id: string; employee_name: string; emp_no: string };
  emp_no: string;
  month: string;
  salaryComponentValue: number;
  attendancePercentage: number;
  attendanceDays: number;
  totalMonthDays: number;
  appliedTier?: {
    minPercentage: number;
    maxPercentage: number;
    bonusMultiplier: number;
  };
  calculatedBonus: number;
  finalBonus: number;
  isManualOverride: boolean;
  remarks?: string;
}

export interface RecalculationHistory {
  _id: string;
  recalculatedAt: string;
  recalculatedBy: {
    _id: string;
    name: string;
    email: string;
  };
  reason: string;
  previousSnapshot: any;
  changes: any[];
}

export interface PayrollBatch {
  id: string;
  _id: string;
  batchNumber: string;
  department: {
    _id: string;
    name: string;
    code: string;
  };
  month: string;
  year: number;
  monthNumber: number;
  division?: {
    _id: string;
    name: string;
    code: string;
  } | string;

  employeePayrolls: any[]; // Can be IDs or populated objects
  totalEmployees: number;

  totalGrossSalary: number;
  totalDeductions: number;
  totalNetSalary: number;
  totalArrears: number;

  status: PayrollBatchStatus;
  statusHistory: {
    status: PayrollBatchStatus;
    changedBy: any;
    changedAt: string;
    reason: string;
  }[];

  recalculationPermission?: {
    granted: boolean;
    grantedBy?: any;
    grantedAt?: string;
    expiresAt?: string;
    reason?: string;
    requestedBy?: any;
    requestedAt?: string;
  };

  recalculationHistory: RecalculationHistory[];

  validationStatus?: {
    allEmployeesCalculated: boolean;
    missingEmployees: string[];
    missingEmployeeDetails?: {
      employeeId?: string;
      emp_no?: string;
      employee_name?: string;
      department_name?: string;
      designation_name?: string;
      doj?: string;
    }[];
    salaryPendingEmployees?: string[];
    salaryPendingEmployeeDetails?: {
      employeeId?: string;
      emp_no?: string;
      employee_name?: string;
      department_name?: string;
      designation_name?: string;
      doj?: string;
    }[];
    salaryHeldEmployees?: string[];
    salaryHeldEmployeeDetails?: {
      employeeId?: string;
      emp_no?: string;
      employee_name?: string;
      department_name?: string;
      designation_name?: string;
      doj?: string;
      salaryHoldReason?: string | null;
    }[];
    continuousAbsentEmployees?: {
      emp_no?: string;
      employee_name?: string;
      employeeId?: string;
      fromDate?: string;
      toDate?: string;
      days?: number;
    }[];
    approvedWithExclusions?: boolean;
    excludedEmployeeCount?: number;
    excludedEmployeeDetails?: {
      employeeId?: string;
      emp_no?: string;
      employee_name?: string;
      department_name?: string;
      designation_name?: string;
      doj?: string;
    }[];
    lastValidatedAt: string;
  };

  createdBy: any;
  approvedBy?: any;
  createdAt: string;
  updatedAt: string;

  // Virtuals
  monthName?: string;
}

/** Attendance deduction breakdown (late-in/early-out) */
export interface AttendanceDeductionBreakdown {
  evaluationMode?: string;
  lateInsCount?: number;
  earlyOutsCount?: number;
  combinedCount?: number;
  freeAllowedPerMonth?: number;
  freeLateInsPerMonth?: number | null;
  freeEarlyOutsPerMonth?: number | null;
  effectiveCount?: number;
  effectiveLateCount?: number;
  effectiveEarlyCount?: number;
  lateDaysDeducted?: number;
  earlyDaysDeducted?: number;
  daysDeducted?: number;
  lateEarlyDaysDeducted?: number;
  absentExtraDays?: number;
  absentDays?: number;
  lopDaysPerAbsent?: number | null;
  deductionType?: string | null;
  calculationMode?: string | null;
}

/** Payroll record / payslip attendance with late deduction clarity */
export interface PayrollAttendance {
  totalDaysInMonth?: number;
  presentDays?: number;
  paidLeaveDays?: number;
  odDays?: number;
  weeklyOffs?: number;
  holidays?: number;
  absentDays?: number;
  payableShifts?: number;
  extraDays?: number;
  totalPaidDays?: number;
  paidDays?: number;
  /** Days deducted due to late-in/early-out (attendance deduction) */
  attendanceDeductionDays?: number;
  /** Final paid days = total paid days minus attendance deduction days */
  finalPaidDays?: number;
  otHours?: number;
  otDays?: number;
  earnedSalary?: number;
}

/** Payroll record (from GET /payroll/record/:id) or payslip response */
export interface PayrollRecordResponse {
  _id: string;
  employeeId?: any;
  emp_no?: string;
  month?: string;
  monthName?: string;
  year?: number;
  monthNumber?: number;
  attendance?: PayrollAttendance;
  earnings?: any;
  deductions?: {
    attendanceDeduction?: number;
    attendanceDeductionBreakdown?: AttendanceDeductionBreakdown;
    permissionDeduction?: number;
    leaveDeduction?: number;
    totalOtherDeductions?: number;
    otherDeductions?: any[];
    totalDeductions?: number;
  };
  loanAdvance?: { totalEMI?: number; advanceDeduction?: number };
  netSalary?: number;
  status?: string;
  arrearsAmount?: number;
  roundOff?: number;
  /** Top-level: days deducted for late (from breakdown) */
  attendanceDeductionDays?: number;
  /** Top-level: final paid days after late deduction */
  finalPaidDays?: number;
}

/** Per-step component (allowance or deduction: fixed, percentage, or formula) */
export interface PayrollStepComponent {
  id: string;
  /** Reference to dynamic allowance/deduction master (AllowanceDeductionMaster) */
  masterId?: string | null;
  name?: string;
  type: 'fixed' | 'percentage' | 'formula';
  amount?: number;
  percentage?: number;
  base?: 'basic' | 'gross';
  /** Optional formula override for this component */
  formula?: string;
  order?: number;
}

/** Payroll configuration: calculation steps order + output/paysheet columns */
export interface PayrollConfigStep {
  id: string;
  type: string;
  label?: string;
  order: number;
  enabled: boolean;
  /** Optional formula for this step */
  formula?: string;
  /** Components (e.g. allowances in allowances step, deductions in other_deductions step) */
  components?: PayrollStepComponent[];
  config?: Record<string, unknown>;
}

export type PayslipSectionType = 'none' | 'attendance' | 'earnings' | 'deductions';

export interface PayrollOutputColumn {
  header: string;
  source: 'field' | 'formula';
  field?: string;
  formula?: string;
  order?: number;
  /** Paysheet: allow modification requests for this column when global toggle is on. */
  paysheetEditable?: boolean;
  paysheetEditableFieldPath?: string;
  /** Payslip layout section: attendance, earnings, or deductions. */
  payslipSection?: PayslipSectionType;
  /**
   * When true, include this column in paysheet Excel / PDF exports.
   * If no column is marked, exports include all columns (default).
   */
  includeInExport?: boolean;
}

export interface PayslipSectionItem {
  header: string;
  value: string | number;
  order?: number;
}

export interface PayslipSections {
  attendance: PayslipSectionItem[];
  earnings: PayslipSectionItem[];
  deductions: PayslipSectionItem[];
  hasConfiguredSections: boolean;
  totalEarnings?: number;
  totalDeductions?: number;
  netPayable?: number;
}

export interface PayslipLoanItem {
  loanId?: string;
  label: string;
  balanceBefore: number;
  emiDeducted: number;
  balanceAfter: number;
}

export interface PayslipLoanDetail {
  loanId?: string;
  /** Loan reason (display label) */
  label: string;
  principalAmount?: number;
  emiAmount: number;
  takenDate?: string | null;
}

export interface PayslipLoans {
  items: PayslipLoanItem[];
  loanDetails?: PayslipLoanDetail[];
  totalEmiDeducted: number;
  totalBalanceAfter: number;
  hasLoans: boolean;
}

export interface PaysheetEditableColumn {
  header: string;
  fieldPath: string;
  order?: number;
}

export interface PaysheetCellAdjustmentMeta {
  requestId: string;
  status: 'pending' | 'approved';
  originalValue: number;
  proposedValue: number;
  fieldPath: string;
  reason?: string;
}

export interface PaysheetModificationSettings {
  allowPaysheetModification: boolean;
  editableColumns: PaysheetEditableColumn[];
}

export interface PaysheetAdjustmentRequest {
  _id: string;
  employeeId: { _id: string; emp_no?: string; employee_name?: string; first_name?: string; last_name?: string };
  payrollRecordId: string;
  payrollBatchId?: string;
  month: string;
  columnHeader: string;
  fieldPath: string;
  originalValue: number;
  proposedValue: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  requestedBy?: { name?: string; email?: string };
  reviewedBy?: { name?: string; email?: string };
  reviewedAt?: string;
  reviewComments?: string;
  createdAt?: string;
}

export interface PayrollConfig {
  _id?: string;
  enabled: boolean;
  steps: PayrollConfigStep[];
  outputColumns: PayrollOutputColumn[];
  /** Header of the output column whose value is used as paid days for statutory proration (e.g. "Paid Days", "Present days"). */
  statutoryProratePaidDaysColumnHeader?: string;
  /** Header of the output column whose value is used as total days in month for statutory proration. */
  statutoryProrateTotalDaysColumnHeader?: string;
  /** Dynamic payroll: output column header whose value selects the Profession Tax slab (if empty, prorated basic is used). */
  professionTaxSlabEarningsColumnHeader?: string;
  /** Dynamic payroll: when set, column value caps recovery (advance first, EMI from remainder). Empty = uncapped scheduled values. */
  loanAdvancePayableColumnHeader?: string;
  allowPaysheetModification?: boolean;
  updatedAt?: string;
  /** From Employee Application Form "Salaries" group — use as paysheet field paths employee.salaries.<fieldId> */
  employeeSalaryFieldOptions?: { value: string; label: string }[];
}

export interface StatutoryESI {
  enabled: boolean;
  employeePercent: number;
  employerPercent: number;
  wageBasePercentOfBasic: number;
  wageCeiling: number;
  wageBaseField?: string | null;
}
export interface StatutoryPF {
  enabled: boolean;
  employeePercent: number;
  employerPercent: number;
  wageCeiling: number;
  base: 'basic' | 'basic_da';
  wageBaseField?: string | null;
}
export interface ProfessionTaxSlab {
  min: number;
  max: number | null;
  amount: number;
}
export interface StatutoryProfessionTax {
  enabled: boolean;
  state: string;
  slabs: ProfessionTaxSlab[];
}
export interface StatutoryDeductionConfig {
  esi?: StatutoryESI;
  pf?: StatutoryPF;
  professionTax?: StatutoryProfessionTax;
  updatedAt?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
  code?: string;
  reason?: string;
  statusCode?: number;
  dataSource?: string;
  source?: string;
  jobId?: string;
  status?: string;
  pagination?: {
    total: number;
    totalPages: number;
    page: number;
    limit: number;
  };
  // Flat pagination fields for consistency
  total?: number;
  page?: number;
  totalPages?: number;
  hasMore?: boolean;
  modifiedCount?: number;
  count?: number;
  stats?: any;
  employees?: any[];
  rows?: any[];
  qualFieldLabels?: string[];
  overallStatusOptions?: { value: string; label: string }[];
  periodStats?: any;
  personalStats?: any;
  payPeriod?: any;
  // For backward compatibility with various response formats
  durations?: any[];
  warnings?: string[];
  // For workspace responses
  workspaces?: Workspace[];
  activeWorkspace?: Workspace;
  workspace?: Workspace;
  qrSecret?: string;
  waitTime?: number;
  newPassword?: string;
  identifier?: string;
  generatedPassword?: string;
  summaries?: any[];
  isHolidayOrWeekOff?: boolean;
  /** GET /leaves/od/check-holiday (flat) when spread on success */
  hasPunches?: boolean;
  suggestedOdTypeExtended?: 'half_day' | 'full_day' | null;
  totalWorkingHours?: number | null;
  punchContextDetail?: string | null;
  odStartTime?: string | null;
  odEndTime?: string | null;
  durationHours?: number | null;
  unreadCount?: number;
  updated?: number;
  /** Flat JSON from some endpoints (e.g. push helpers), not only nested under `data`. */
  subscribed?: boolean;
  configured?: boolean;
  publicKey?: string | null;
  /** GET /promotions-transfers/payroll-months (spread on success alongside `data` array) */
  promotionPayroll?: {
    ongoingLabel: string;
    incompleteOngoingLabel?: string;
    arrearProrationEndLabel: string;
    currentCycleLabel: string;
    containingKey: string;
    containingRangeDisplay: string;
    containingRangeStart: string;
    containingRangeEnd: string;
    settingsStartDay: number;
    settingsEndDay: number;
  };
  /** GET /loans and GET /loans/:id may include current pay period (IST) alongside `data`. */
  presentPayPeriod?: {
    payrollMonthKey: string;
    startDate: string;
    endDate: string;
    lastDate: string;
    totalDays?: number;
  };
  /** GET /loans/:id includes PDF context for loan application form alongside `data`. */
  applicationPdfContext?: {
    previousAdvance?: {
      amount: number;
      drawnOnDate?: string;
      requestType?: string;
    } | null;
    grossSalary?: number | null;
    /** @deprecated use divisionName */
    sectionName?: string | null;
    divisionName?: string | null;
    attendanceSummary?: any;
    employeeExposure?: any;
  };
  /** GET /loans/:id attendance summary (last 6 months) alongside `data`. */
  attendanceSummary?: any;
  /** GET /loans/:id workflow stage / guarantor meta alongside `data`. */
  workflowMeta?: any;
  /** GET /loans/:id employee loan exposure alongside `data`. */
  employeeExposure?: any;
  /** Payroll batch approve failure (400, code MISSING_PAYROLL) */
  missingEmployees?: {
    employeeId?: string;
    emp_no?: string;
    employee_name?: string;
    department_name?: string;
    designation_name?: string;
    doj?: string;
  }[];
}

export interface InAppNotification {
  _id: string;
  title: string;
  message: string;
  module: string;
  eventType: string;
  createdAt: string;
  isRead: boolean;
  type?: string;
  content?: string;
}

export interface NotificationUnreadCountResponse {
  unreadCount: number;
}

/** GET /leaves/od/check-holiday (flat body on success) */
export interface ODHolidayCheckResponse {
  success: boolean;
  isHolidayOrWeekOff: boolean;
  message?: string;
  date?: string;
  hasPunches?: boolean;
  suggestedOdTypeExtended?: 'half_day' | 'full_day' | null;
  totalWorkingHours?: number | null;
  punchContextDetail?: string | null;
  odStartTime?: string | null;
  odEndTime?: string | null;
  durationHours?: number | null;
}

/** Row in GET /dashboard/stats `leaveBalancesByType` (employee register view). */
export interface WorkspaceDashboardLeaveBalanceRow {
  code: string;
  name: string;
  balanceDays: number;
  paid: boolean;
  leaveNature: string;
}

/** Pre-scheduled shift / roster row from GET /dashboard/stats. */
export interface WorkspaceDashboardRosterDay {
  date: string;
  shiftName: string | null;
  shiftTime?: string | null;
  rosterStatus: string | null;
  notes?: string | null;
}

/** Upcoming holiday slot merged from calendar + attendance. */
export interface WorkspaceDashboardHolidayRow {
  date: string;
  name: string;
  type?: string | null;
}

/**
 * GET /dashboard/stats payload (`data`). Fields depend on role; all optional for a single shared type.
 */
export interface WorkspaceDashboardStats {
  totalEmployees?: number;
  pendingLeaves?: number;
  approvedLeaves?: number;
  rejectedLeaves?: number;
  todayPresent?: number;
  todayAbsent?: number;
  upcomingHolidays?: number;
  upcomingHolidaysList?: WorkspaceDashboardHolidayRow[];
  nextHolidayName?: string | null;
  nextHolidayDate?: string | null;
  teamPendingApprovals?: number;
  efficiencyScore?: number;
  departmentFeed?: unknown[];
  myPendingLeaves?: number;
  myPendingODs?: number;
  myPendingRequestsTotal?: number;
  myApprovedLeaves?: number;
  leaveBalance?: number;
  totalPaidLeaveDaysAvailable?: number;
  leaveBalancesByType?: WorkspaceDashboardLeaveBalanceRow[];
  rosterNextDays?: WorkspaceDashboardRosterDay[];
  todayDayType?: 'HOLIDAY' | 'WEEK_OFF' | null;
  todayHolidayName?: string | null;
  isTodayHoliday?: boolean;
  isTodayWeekOff?: boolean;
  compensatoryOffBalance?: number | null;
  yearlyClCreditDaysPosted?: number | null;
  yearlyCclCreditDaysPosted?: number | null;
  financialYearRegister?: string | null;
}

export interface LoginResponse {
  token: string;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    roles: string[];
    department?: string;
    scope?: 'global' | 'restricted';
    departments?: { _id: string; name: string; code?: string }[];
    dataScope?: 'all' | 'division' | 'department' | 'own';
    allowedDivisions?: string[];
    divisionMapping?: {
      division: string;
      departments: string[];
    }[];
  };
  workspaces?: Workspace[];
  activeWorkspace?: Workspace;
}

const AUTH_SKIP_REFRESH_PATHS = ['/auth/login', '/auth/sso-login', '/auth/refresh', '/auth/logout'];

let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const refreshToken = auth.getRefreshToken();
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      const data = await response.json();
      if (!response.ok || !data?.success || !data?.data?.accessToken) {
        return false;
      }

      auth.setAuthSession(data.data.accessToken || data.data.token, data.data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function shouldAttemptTokenRefresh(endpoint: string, code?: string): boolean {
  if (!AUTH_SKIP_REFRESH_PATHS.some((path) => endpoint.includes(path))) {
    if (
      code === 'SESSION_REPLACED' ||
      code === 'TOKEN_VERSION_MISMATCH' ||
      code === 'INVALID_REFRESH_TOKEN'
    ) {
      return false;
    }
    return Boolean(auth.getRefreshToken());
  }
  return false;
}

function handleAuthFailure(endpoint: string, code?: string) {
  if (AUTH_SKIP_REFRESH_PATHS.some((path) => endpoint.includes(path))) {
    return;
  }

  const reason =
    code === 'SESSION_REPLACED'
      ? 'SESSION_REPLACED'
      : code === 'TOKEN_VERSION_MISMATCH'
        ? 'TOKEN_VERSION_MISMATCH'
        : 'SESSION_EXPIRED';

  auth.clearLocalSession(reason);
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  retryOnRefresh = true
): Promise<ApiResponse<T>> {
  auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (typeof window !== 'undefined') {
    headers['X-Device-Id'] = auth.getDeviceId();
  }

  // Merge existing headers if any
  if (options.headers) {
    const existingHeaders = options.headers as Record<string, string>;
    Object.assign(headers, existingHeaders);
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (options.body instanceof FormData) {
    delete headers['Content-Type'];
  }

  try {
    const url = `${API_BASE_URL}${endpoint}`;

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const data = await response.json();
    console.log(`[API Response] ${response.status} ${url}`, data);

    if (!response.ok) {
      const errorCode = typeof data === 'object' && data !== null ? (data as { code?: string }).code : undefined;

      if (
        response.status === 401 &&
        retryOnRefresh &&
        shouldAttemptTokenRefresh(endpoint, errorCode)
      ) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
          return apiRequest<T>(endpoint, options, false);
        }
      }

      if (response.status === 401 && !endpoint.includes('/auth/login')) {
        console.warn(`[API 401] Unauthorized access to ${endpoint}.`, errorCode);
        handleAuthFailure(endpoint, errorCode);
      }

      return {
        ...(typeof data === 'object' && data !== null ? data : {}),
        success: false,
        statusCode: response.status,
        message: (typeof data === 'object' && data !== null && data.message) || 'An error occurred',
        error: (typeof data === 'object' && data !== null && (data.error || data.message)) || `HTTP ${response.status}`,
        code: errorCode,
        reason: typeof data === 'object' && data !== null ? (data as any).reason : undefined,
        data: typeof data === 'object' && data !== null ? (data as any).data : undefined,
      };
    }

    return {
      success: true,
      ...data,
    };
  } catch (error) {
    console.error(`[API Error] ${options.method || 'GET'} ${API_BASE_URL}${endpoint}`, error);
    const errorMessage = error instanceof Error ? error.message : 'Network error occurred';
    const isNetworkError = errorMessage.includes('Failed to fetch') || errorMessage.includes('NetworkError');

    return {
      success: false,
      message: isNetworkError
        ? 'Unable to connect to server. Please check your network connection and ensure the backend is running.'
        : errorMessage,
      error: errorMessage,
    };
  }
}

// Timeout wrapper for long-running operations
async function apiRequestWithTimeout<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs: number = 60000 // 60 seconds default
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await apiRequest<T>(endpoint, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return response;
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      return {
        success: false,
        message: 'Request timed out. The operation is taking longer than expected. Please check the server logs.',
        error: 'Request timeout',
      };
    }
    throw error;
  }
}


export interface ShiftHalf {
  startTime?: string;
  endTime?: string;
  duration?: number;
  minDuration?: number;
  gracePeriod?: number;
  payableShifts?: number;
}

export interface ShiftBreak {
  startTime?: string;
  endTime?: string;
}

export interface Shift {
  _id: string;
  name: string;
  startTime: string;
  endTime: string;
  duration: number;
  code?: string;
  payableShifts?: number;
  gracePeriod?: number;
  firstHalf?: ShiftHalf | null;
  break?: ShiftBreak | null;
  secondHalf?: ShiftHalf | null;
  segmentOverrides?: {
    division: string;
    firstHalf?: ShiftHalf | null;
    break?: ShiftBreak | null;
    secondHalf?: ShiftHalf | null;
  }[];
  isActive?: boolean;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Setting {
  _id: string;
  key: string;
  value: any;
  description?: string;
  category: string;
  updatedBy?: string | null;
  updatedByName?: string | null;
  updatedByEmail?: string | null;
  updatedByRole?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SettingsAudit {
  _id: string;
  settingKey: string;
  category: string;
  action: 'create' | 'update' | 'delete' | 'reset';
  previousValue: any;
  newValue: any;
  performedBy?: {
    _id: string;
    name: string;
    email: string;
    role: string;
  } | null;
  performedByName: string;
  performedByEmail?: string;
  performedByRole?: string;
  description?: string;
  details?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SettingsAuditListResponse {
  success: boolean;
  data: SettingsAudit[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export type AutoEdgePermissionApplyFor = 'late_in' | 'early_out' | 'both';

export interface AutoEdgePermissionRange {
  _id?: string;
  minShiftHours: number;
  maxShiftHours: number;
  minimumMinutes?: number;
  allowedMinutes: number;
  description?: string;
}

export interface AutoEdgePermissionRuleSet {
  shiftDurationRanges: AutoEdgePermissionRange[];
}

export interface AutoEdgePermissionSettings {
  _id?: string;
  isEnabled: boolean;
  applyFor: AutoEdgePermissionApplyFor;
  useSameRulesForBoth: boolean;
  lateInRules: AutoEdgePermissionRuleSet;
  earlyOutRules: AutoEdgePermissionRuleSet;
  isDefault?: boolean;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Designation {
  _id: string;
  name: string;
  code: string;
  description?: string;
  department?: string | Department;
  shifts?: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[];
  divisionDefaults?: { division: string | Division; shifts: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[] }[];
  departmentShifts?: Array<{
    division?: string | Division;
    department: string | Department | { _id: string; name: string; code?: string };
    shifts: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[];
    _id?: string;
  }>;
  paidLeaves?: number;
  deductionRules?: any[];
  isActive?: boolean;
}

export interface Department {
  _id: string;
  name: string;
  code?: string;
  description?: string;
  hod?: any;
  divisionHODs?: {
    division: Division | string;
    hod: any; // User object
  }[];
  hr?: any;
  attendanceConfig: {
    lateInLimit: number;
    earlyOutLimit: number;
    lateInGraceTime: number;
    earlyOutGraceTime: number;
  };
  permissionPolicy: {
    dailyLimit: number;
    monthlyLimit: number;
    deductFromSalary: boolean;
    deductionAmount: number;
  };
  autoDeductionRules: Array<{
    trigger: 'late_in' | 'early_out' | 'permission';
    count: number;
    action: 'half_day' | 'full_day' | 'deduct_amount';
    amount?: number;
  }>;
  shifts?: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[];
  paidLeaves?: number;
  leaveLimits?: {
    casual: number;
    sick: number;
    earned: number;
  };
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
  divisions?: (string | Division)[];
  designations?: (string | Designation)[];
  divisionDefaults?: { division: string | Division; shifts: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[] }[];
  applyPF?: boolean;
  applyESI?: boolean;
  applyProfessionTax?: boolean;
  applyAttendanceDeduction?: boolean;
  deductLateIn?: boolean;
  deductEarlyOut?: boolean;
  deductPermission?: boolean;
  deductAbsent?: boolean;
}

export interface DivisionProcessingMode {
  useOrgDefault?: boolean;
  mode?: 'multi_shift' | 'single_shift';
  strictCheckInOutOnly?: boolean;
  continuousSplitThresholdHours?: number;
  splitMinGapHours?: number;
  maxShiftsPerDay?: number;
  rosterStrictWhenPresent?: boolean;
  postShiftOutMarginHours?: number;
}

export interface ResolvedProcessingMode {
  mode: 'multi_shift' | 'single_shift';
  strictCheckInOutOnly?: boolean;
  continuousSplitThresholdHours?: number;
  splitMinGapHours?: number;
  maxShiftsPerDay?: number;
  rosterStrictWhenPresent?: boolean;
  postShiftOutMarginHours?: number;
}

export interface Division {
  _id: string;
  name: string;
  code: string;
  description?: string;
  manager?: { _id: string; name: string; email: string };
  departments?: (string | Department)[];
  shifts?: (string | { shiftId: string | Shift; gender?: string; employee_group_id?: string | EmployeeGroup | null })[];
  processingMode?: DivisionProcessingMode;
  resolvedProcessingMode?: ResolvedProcessingMode;
  isActive?: boolean;
}

/** Per-division approval workflow overrides (inherit global when key omitted). */
export type DivisionWorkflowModuleKey =
  | 'leave'
  | 'od'
  | 'ccl'
  | 'loan'
  | 'salary_advance'
  | 'permission'
  | 'ot'
  | 'promotions_transfers';

export interface DivisionWorkflowSettings {
  _id?: string;
  division: string | Division;
  workflows: Partial<Record<DivisionWorkflowModuleKey, Record<string, unknown> | null | undefined>>;
  createdBy?: { name?: string; email?: string };
  updatedBy?: { name?: string; email?: string };
  updatedAt?: string;
}

export type DataScope = 'own' | 'department' | 'departments' | 'division' | 'divisions' | 'all';

export interface User {
  _id: string;
  email: string;
  name: string;
  role: string;
  roles: string[];
  department?: any;
  departmentType?: 'single' | 'multiple';
  departments?: any[];
  employeeId?: string;
  employeeRef?: any;
  dataScope?: DataScope;
  allowedDivisions?: any[];
  divisionMapping?: any[];
  isActive: boolean;
  featureControl?: string[];
  /** Holiday groups this user can manage (scoped holiday admin). */
  managedHolidayGroupIds?: (string | HolidayGroup)[];
  /** Direct employee scope for holiday management (division/dept/employee group). */
  holidayDivisionMapping?: Holiday['divisionMapping'];
  /** Configuration for profile approval fields (when EMPLOYEES:profile_approval is enabled). */
  profileApprovalConfig?: {
    allFields: boolean;
    allowedFields: string[];
  };
  phone_number?: string | null;
  lastLogin?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserHistoryRow {
  _id: string;
  userId: string | User;
  event: string;
  performedBy?: string | User | null;
  performedByName?: string | null;
  performedByRole?: string | null;
  targetUserName?: string | null;
  targetUserEmail?: string | null;
  targetUserRole?: string | null;
  targetEmployeeId?: string | null;
  targetAccessProfile?: {
    dataScope: string;
    divisionMapping: { divisionName: string; departments: string[] }[];
    featureControl: string[];
    role?: string;
    isActive?: boolean;
  } | null;
  details?: any;
  comments?: string | null;
  timestamp: string;
  created_at?: string;
  updated_at?: string;
}

export interface UserAuditsResponse {
  data: UserHistoryRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats?: {
    totalAudits: number;
    totalAccessChanges: number;
    eventsToday: number;
  };
}
export interface Role {
  _id: string;
  name: string;
  description?: string;
  activeModules: string[];
  isSystemRole: boolean;
  isActive: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeGroup {
  _id: string;
  name: string;
  code?: string;
  description?: string;
  isActive?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Employee {
  _id: string;
  emp_no: string;
  employee_name: string;
  division_id?: any;
  department_id?: any;
  designation_id?: any;
  employee_group_id?: any;
  doj?: string;
  dob?: string;
  gross_salary?: number;
  /** Salary components (Salaries form group), canonical — not dynamicFields.salaries */
  salaries?: Record<string, unknown>;
  gender?: string;
  marital_status?: string;
  blood_group?: string;
  qualifications?: any;
  experience?: number;
  address?: string;
  location?: string;
  aadhar_number?: string;
  phone_number?: string;
  alt_phone_number?: string;
  email?: string;
  pf_number?: string;
  esi_number?: string;
  bank_account_no?: string;
  bank_name?: string;
  bank_place?: string;
  ifsc_code?: string;
  salary_mode?: 'Bank' | 'Cash';
  second_salary?: number;
  paidLeaves?: number;
  casualLeaves?: number;
  allottedLeaves?: number;
  employeeAllowances?: any[];
  employeeDeductions?: any[];
  ctcSalary?: number;
  calculatedSalary?: number;
  weekdayShiftSchedule?: {
    schedule: Array<{
      weekday: number;
      shiftId?: string | null;
      isWeekOff?: boolean;
    }>;
  } | null;
  dynamicFields?: any;
  is_active: boolean;
  leftDate?: string;
  leftReason?: string;
  employmentTenures?: Array<{
    joinDate?: string;
    leaveDate?: string | null;
    leaveReason?: string | null;
    closedBy?: string | null;
    remarks?: string | null;
  }>;
  created_at?: string;
  updated_at?: string;
  salaryStatus?: 'pending_approval' | 'approved';
  salaryOnHold?: boolean;
  salaryHoldReason?: string | null;
  salaryHeldAt?: string | null;
  continuousAbsent?: {
    active?: boolean;
    fromDate?: string;
    toDate?: string;
    days?: number;
  } | null;
  qualificationStatus?: string;
  // Populated fields (from virtuals or population)
  department?: any;
  division?: any;
  designation?: any;
  employee_group?: any;
  profilePhoto?: string;
}

export interface Allowance {
  _id?: string;
  name: string;
  amount: number;
  type: string;
  masterId?: string;
  code?: string;
  category?: 'allowance';
  basedOnPresentDays?: boolean;
}

export interface Deduction {
  _id?: string;
  name: string;
  amount: number;
  type: string;
  masterId?: string;
  code?: string;
  category?: 'deduction';
  basedOnPresentDays?: boolean;
}

export interface EmployeeApplication extends Partial<Employee> {
  _id: string;
  proposedSalary: number;
  approvedSalary?: number;
  applicationType?: 'new' | 'rejoin';
  rejoinRemarks?: string;
  previousDoj?: string;
  previousLeftDate?: string;
  previousLeftReason?: string;
  status: 'pending' | 'verified' | 'approved' | 'rejected';
  createdBy?: { _id: string; name: string; email: string };
  verifiedBy?: { _id: string; name: string; email: string };
  approvedBy?: { _id: string; name: string; email: string };
  rejectedBy?: { _id: string; name: string; email: string };
  approvalComments?: string;
  rejectionComments?: string;
  created_at?: string;
  verifiedAt?: string;
  approvedAt?: string;
  rejectedAt?: string;
  employeeAllowances?: (Allowance & { overrideAmount?: number })[];
  employeeDeductions?: (Deduction & { overrideAmount?: number })[];
  applyPF?: boolean;
  applyESI?: boolean;
  applyProfessionTax?: boolean;
  applyAttendanceDeduction?: boolean;
  deductLateIn?: boolean;
  deductEarlyOut?: boolean;
  deductPermission?: boolean;
  deductAbsent?: boolean;
}

export interface LiveAttendanceEmployee {
  id: string;
  empNo: string;
  name: string;
  department: string;
  designation: string;
  division: string;
  shift: string;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  inTime: string;
  outTime: string | null;
  status: string;
  date: string;
  hoursWorked: number;
  isLate: boolean;
  lateMinutes: number;
  isEarlyOut: boolean;
  earlyOutMinutes: number;
  otHours: number;
  extraHours: number;
}

export interface ShiftStat {
  name: string;
  working: number;
  completed: number;
}

export interface DepartmentStat {
  id: string;
  name: string;
  divisionId: string;
  divisionName: string;
  totalEmployees: number;
  working: number;
  completed: number;
  present: number;
  absent: number;
}

export interface LiveAttendanceReportData {
  date: string;
  summary: {
    currentlyWorking: number;
    completedShift: number;
    totalPresent: number;
    totalActiveEmployees: number;
    absentEmployees: number;
    shiftBreakdown: ShiftStat[];
    departmentBreakdown: DepartmentStat[];
  };
  currentlyWorking: LiveAttendanceEmployee[];
  completedShift: LiveAttendanceEmployee[];
}

export interface LiveAttendanceFilterOption {
  id: string;
  name: string;
}

export interface HolidayGroup {
  _id: string;
  name: string;
  description?: string;
  divisionMapping: {
    division: string | Division; // ID or Populated
    departments: (string | Department)[]; // IDs or Populated
    employeeGroups?: (string | EmployeeGroup)[]; // IDs or Populated
  }[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
}

export interface Holiday {
  _id: string;
  name: string;
  date: string; // ISO Date string
  endDate?: string; // Optional end date
  type: 'National' | 'Regional' | 'Optional' | 'Company' | 'Academic' | 'Observance' | 'Seasonal';
  isMaster: boolean;
  scope: 'GLOBAL' | 'GROUP' | 'MAPPING';
  divisionMapping?: {
    division: string | { _id: string; name?: string; code?: string };
    departments?: (string | { _id: string; name?: string })[];
    employeeGroups?: (string | { _id: string; name?: string; code?: string })[];
  }[];
  applicableTo?: 'ALL' | 'SPECIFIC_GROUPS';
  targetGroupIds?: (string | HolidayGroup)[];
  groupId?: string | HolidayGroup;
  overridesMasterId?: string | Holiday;
  description?: string;
  sourceHolidayId?: string | Holiday; // For propagated copies
  isSynced?: boolean; // True if synced with global, false if edited
  isActive?: boolean;
  deactivatedAt?: string | null;
  deactivatedBy?: string | User | null;
  createdBy?: string | { name?: string; email?: string; employee_name?: string };
  createdAt?: string;
  updatedAt?: string;
  rosterFillMode?: 'HOL' | 'WEEK_OFF';
  rosterApplyMode?: 'FULL_DAY' | 'HALF_DAY' | 'HOURS';
  halfDayType?: 'first_half' | 'second_half' | null;
  multiShiftScope?: 'FULL_DAY' | 'FIRST_SEGMENT' | 'ALL_SEGMENTS';
  onDeleteAction?: 'RESTORE_PATTERN' | 'WEEK_OFF';
}

export interface HolidayHistoryRow {
  _id: string;
  holidayId: string | Holiday;
  event: string;
  performedBy?: string | User | null;
  performedByName?: string | null;
  performedByRole?: string | null;
  details?: any;
  comments?: string | null;
  timestamp: string;
}

export type PayRegisterBulkSyncProgressCallback = (event: {
  phase: 'prepare' | 'sync' | 'done' | 'error';
  completed?: number;
  total?: number;
  synced?: number;
  skippedLocked?: number;
  skippedPayrollCompleted?: number;
  failedCount?: number;
  success?: boolean;
  message?: string;
  data?: {
    month: string;
    total: number;
    synced: number;
    skippedLocked: number;
    skippedPayrollCompleted: number;
    failed: Array<{ employeeId: string; error: string }>;
    perEmployeeMs: number;
    durationMs: number;
    avgMsPerEmployee: number;
  };
}) => void;

export type HolidaySaveProgressCallback = (event: {
  phase: 'saved' | 'cleanup' | 'apply' | 'done' | 'error';
  completed?: number;
  total?: number;
  success?: boolean;
  message?: string;
  affectedEmployees?: number;
  data?: Holiday;
  conflicts?: Array<{
    scope: string;
    groupId: string | null;
    groupName: string;
    date: string;
    existingHolidayName: string;
    existingHolidayId: string;
    existingKind: string;
  }>;
  statusCode?: number;
}) => void;

export interface GeneralComplaint {
  id: number;
  complaint_number: string;
  requester_name?: string | null;
  category_id: number;
  sub_category_id?: number | null;
  category_name?: string | null;
  sub_category_name?: string | null;
  college_name?: string | null;
  block_no?: string | null;
  floor_no?: string | null;
  room_no?: string | null;
  title: string;
  description?: string | null;
  photo_url?: string | null;
  status: string;
  priority: string;
  resolved_at?: string | null;
  closed_at?: string | null;
  assignments?: Array<Record<string, unknown>>;
  comments?: Array<{ id: number; user_name: string; comment: string; created_at: string }>;
  status_history?: Array<{ id: number; notes?: string; new_status: string; old_status?: string | null; created_at: string }>;
  feedback?: { rating?: number; comment?: string | null; is_satisfied?: boolean; submitted_at?: string } | null;
  created_at: string;
  updated_at: string;
}

export const api = {
  login: async (identifier: string, password: string) => {
    return apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier,
        email: identifier,
        password,
        deviceId: auth.getDeviceId(),
        deviceName: auth.getDeviceName(),
      }),
    });
  },

  refreshToken: async () => {
    const refreshToken = auth.getRefreshToken();
    if (!refreshToken) {
      return { success: false, message: 'No refresh token available' };
    }
    return apiRequest<{
      token: string;
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },

  logout: async () => {
    return apiRequest<{ message: string }>('/auth/logout', { method: 'POST' });
  },

  forgotPassword: async (identifier: string) => {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ identifier }),
    });
  },

  verifyIdentifier: async (identifier: string) => {
    return apiRequest<{ 
      name: string; 
      department: string; 
      email?: string; 
      phone?: string;
      hasEmail: boolean;
      hasPhone: boolean;
    }>('/auth/verify-identifier', {
      method: 'POST',
      body: JSON.stringify({ identifier }),
    });
  },

  /** SSO login: exchange external token for HRMS session (same response shape as login). */
  ssoLogin: async (encryptedToken: string) => {
    return apiRequest<LoginResponse>('/auth/sso-login', {
      method: 'POST',
      body: JSON.stringify({
        encryptedToken,
        deviceId: auth.getDeviceId(),
        deviceName: auth.getDeviceName(),
      }),
    });
  },

  // Payroll include-missing setting (global)
  getIncludeMissingSetting: async () => {
    return apiRequest<Setting>('/settings/include_missing_employee_components', { method: 'GET' });
  },
  saveIncludeMissingSetting: async (value: boolean) => {
    return apiRequest<Setting>('/settings', {
      method: 'POST',
      body: JSON.stringify({
        key: 'include_missing_employee_components',
        value,
        category: 'payroll',
        description: 'Include Missing Allowances & Deductions for Employees',
      }),
    });
  },

  getAbsentDeductionSettings: async () => {
    const [enableRes, lopRes] = await Promise.all([
      apiRequest<Setting>('/settings/enable_absent_deduction', { method: 'GET' }),
      apiRequest<Setting>('/settings/lop_days_per_absent', { method: 'GET' })
    ]);
    return {
      enable: enableRes.success ? !!enableRes.data?.value : false,
      lopDays: lopRes.success ? Number(lopRes.data?.value) : 1
    };
  },

  saveAbsentDeductionSettings: async (enable: boolean, lopDays: number) => {
    return Promise.all([
      apiRequest<Setting>('/settings', {
        method: 'POST',
        body: JSON.stringify({
          key: 'enable_absent_deduction',
          value: enable,
          category: 'payroll'
        }),
      }),
      apiRequest<Setting>('/settings', {
        method: 'POST',
        body: JSON.stringify({
          key: 'lop_days_per_absent',
          value: lopDays,
          category: 'payroll'
        }),
      })
    ]);
  },

  // Employee allowance/deduction defaults (resolved with includeMissing)
  getEmployeeComponentDefaults: async (params: { departmentId: string; grossSalary: number; empNo?: string }) => {
    const searchParams = new URLSearchParams();
    searchParams.set('departmentId', params.departmentId);
    searchParams.set('grossSalary', String(params.grossSalary));
    if (params.empNo) searchParams.set('empNo', params.empNo);
    return apiRequest<any>(`/employees/components/defaults?${searchParams.toString()}`, { method: 'GET' });
  },

  // Get current user profile
  getCurrentUser: async () => {
    return apiRequest<{
      user: {
        _id: string;
        name: string;
        email: string;
        role: string;
        roles: string[];
        department?: { _id: string; name: string };
        employeeId?: string;
        employeeRef?: string;
        phone?: string;
        isActive: boolean;
        createdAt: string;
        lastLogin?: string;
      };
      workspaces: any[];
      activeWorkspace: any;
    }>('/auth/me', { method: 'GET' });
  },

  // Change password
  changePassword: async (currentPassword: string, newPassword: string) => {
    return apiRequest<{ message: string }>('/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  // Update user profile
  updateProfile: async (data: { name?: string; phone?: string; profilePhoto?: string; email?: string }) => {
    return apiRequest<any>('/users/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Holidays
  getAllHolidaysAdmin: async (year?: number, options?: { includeInactive?: boolean }) => {
    const params = new URLSearchParams();
    if (year) params.set('year', String(year));
    if (options?.includeInactive) params.set('includeInactive', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<{
      holidays: Holiday[];
      groups: HolidayGroup[];
      access?: {
        canManageGlobal: boolean;
        managedHolidayGroupIds: string[];
        holidayDivisionMapping?: Holiday['divisionMapping'];
        hasEmployeeScope?: boolean;
        attendanceProcessingMode?: 'single_shift' | 'multi_shift';
      };
    }>(`/holidays/admin${query}`, { method: 'GET' });
  },

  getHolidayGroupsAdmin: async () => {
    return apiRequest<HolidayGroup[]>('/holidays/groups', { method: 'GET' });
  },

  getMyHolidays: async (year?: number) => {
    const query = year ? `?year=${year}` : '';
    return apiRequest<Holiday[]>(`/holidays/my${query}`, { method: 'GET' });
  },

  saveHolidayGroup: async (data: Partial<HolidayGroup>) => {
    return apiRequest<HolidayGroup>('/holidays/groups', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  deleteHolidayGroup: async (id: string) => {
    return apiRequest<void>(`/holidays/groups/${id}`, { method: 'DELETE' });
  },

  saveHoliday: async (data: Partial<Holiday>) => {
    return apiRequest<Holiday>('/holidays', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  createHoliday: async (
    data: Partial<Holiday> & { rosterFillMode?: 'HOL' | 'WEEK_OFF' },
    onProgress?: HolidaySaveProgressCallback
  ) => {
    return api.saveHolidayWithProgress(data, onProgress);
  },

  updateHoliday: async (
    data: Partial<Holiday> & { rosterFillMode?: 'HOL' | 'WEEK_OFF' },
    onProgress?: HolidaySaveProgressCallback
  ) => {
    return api.saveHolidayWithProgress(data, onProgress);
  },

  saveHolidayWithProgress: async (
    data: Partial<Holiday> & { rosterFillMode?: 'HOL' | 'WEEK_OFF'; streamProgress?: boolean },
    onProgress?: HolidaySaveProgressCallback
  ) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson, application/json',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API_BASE_URL}/holidays`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...data, streamProgress: true }),
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('ndjson')) {
      const json = await response.json();
      if (!response.ok) {
        return {
          ...(typeof json === 'object' && json !== null ? json : {}),
          success: false,
          statusCode: response.status,
          message: json?.message || 'An error occurred',
        };
      }
      return { success: true, ...json };
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return { success: false, message: 'Streaming not supported by browser' };
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: ApiResponse<Holiday> & { affectedEmployees?: number } = { success: false, message: 'No response' };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          onProgress?.(event);
          if (event.phase === 'done' && event.success) {
            finalResult = {
              success: true,
              data: event.data,
              affectedEmployees: event.affectedEmployees,
              message: event.message,
            };
          }
          if (event.phase === 'error' || event.success === false) {
            finalResult = {
              success: false,
              message: event.message || 'Error saving holiday',
              statusCode: event.statusCode,
              ...(event.conflicts ? { conflicts: event.conflicts } : {}),
            };
          }
        } catch {
          // ignore malformed line
        }
      }
    }

    return finalResult;
  },

  deleteHoliday: async (id: string, options?: { onDeleteAction?: 'RESTORE_PATTERN' | 'WEEK_OFF' }) => {
    return apiRequest<void>(`/holidays/${id}`, {
      method: 'DELETE',
      body: JSON.stringify(options || {})
    });
  },

  previewHolidayImpact: async (data: {
    scope: string;
    groupId?: string;
    applicableTo?: string;
    targetGroupIds?: string[];
    divisionMapping?: Holiday['divisionMapping'];
  }) => {
    return apiRequest<{ employeeCount: number; dayCount: number; scope: string }>('/holidays/preview-impact', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getHolidayActivity: async (id: string, limit = 120) => {
    const q = new URLSearchParams();
    if (limit) q.append('limit', String(limit));
    return apiRequest<HolidayHistoryRow[]>(`/holidays/${id}/activity?${q.toString()}`, { method: 'GET' });
  },

  // Shifts
  getShifts: async (isActive?: boolean) => {
    const query = isActive !== undefined ? `?isActive=${String(isActive)}` : '';
    return apiRequest<Shift[]>(`/shifts${query}`, { method: 'GET' });
  },

  getShift: async (id: string) => {
    return apiRequest<Shift>(`/shifts/${id}`, { method: 'GET' });
  },

  createShift: async (data: {
    name: string;
    startTime?: string;
    endTime?: string;
    duration?: number;
    gracePeriod?: number;
    payableShifts?: number;
    color?: string;
    firstHalf?: ShiftHalf;
    break?: ShiftBreak;
    secondHalf?: ShiftHalf;
    segmentOverrides?: {
      division: string;
      firstHalf?: ShiftHalf | null;
      break?: ShiftBreak | null;
      secondHalf?: ShiftHalf | null;
    }[];
  }) => {
    return apiRequest<Shift>('/shifts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateShift: async (id: string, data: Partial<Shift>) => {
    return apiRequest<Shift>(`/shifts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteShift: async (id: string) => {
    return apiRequest<void>(`/shifts/${id}`, { method: 'DELETE' });
  },

  getAllowedDurations: async () => {
    return apiRequest<{ data: number[]; durations: any[] }>('/shifts/durations', { method: 'GET' });
  },

  // Shift Durations
  getShiftDurations: async () => {
    return apiRequest<{ success: boolean; count: number; data: number[]; durations: any[] }>('/shifts/durations/all', { method: 'GET' });
  },

  createShiftDuration: async (data: { duration: number; label?: string }) => {
    return apiRequest<any>('/shifts/durations', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateShiftDuration: async (id: string, data: { duration?: number; label?: string; isActive?: boolean }) => {
    return apiRequest<any>(`/shifts/durations/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteShiftDuration: async (id: string) => {
    return apiRequest<void>(`/shifts/durations/${id}`, { method: 'DELETE' });
  },

  // Users
  getUsers: async (filters?: { role?: string; department?: string; isActive?: boolean; search?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.role) params.append('role', filters.role);
    if (filters?.department) params.append('department', filters.department);
    if (filters?.isActive !== undefined) params.append('isActive', String(filters.isActive));
    if (filters?.search) params.append('search', filters.search);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/users${query}`, { method: 'GET' });
  },

  getUser: async (id: string) => {
    return apiRequest<any>(`/users/${id}`, { method: 'GET' });
  },

  getUserStats: async () => {
    return apiRequest<any>('/users/stats', { method: 'GET' });
  },

  getDashboardStats: async () => {
    return apiRequest<WorkspaceDashboardStats>('/dashboard/stats', { method: 'GET' });
  },

  getDashboardAnalytics: async (trackerPeriod?: 'week' | 'month' | 'lastMonth') => {
    const q =
      trackerPeriod && ['week', 'month', 'lastMonth'].includes(trackerPeriod)
        ? `?trackerPeriod=${encodeURIComponent(trackerPeriod)}`
        : '';
    return apiRequest<any>(`/dashboard/analytics${q}`, { method: 'GET' });
  },

  getEmployeesWithoutAccount: async () => {
    return apiRequest<any>('/users/employees-without-account', { method: 'GET' });
  },

  createUser: async (data: {
    email: string;
    password?: string;
    name: string;
    role: string;
    roles?: string[];
    department?: string;
    departments?: string[];
    employeeId?: string;
    autoGeneratePassword?: boolean;
    assignWorkspace?: boolean;
    scope?: 'global' | 'restricted';
  }) => {
    return apiRequest<any>('/users/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  createUserFromEmployee: async (data: {
    employeeId: string;
    email?: string;
    password?: string;
    role: string;
    roles?: string[];
    departments?: string[];
    autoGeneratePassword?: boolean;
    scope?: 'global' | 'restricted';
  }) => {
    return apiRequest<any>('/users/from-employee', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateUser: async (id: string, data: any) => {
    return apiRequest<any>(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getUserActivity: async (id: string, limit = 80) => {
    const q = new URLSearchParams();
    if (limit) q.append('limit', String(limit));
    return apiRequest<UserHistoryRow[]>(`/users/${id}/activity?${q.toString()}`, { method: 'GET' });
  },

  getUserAudits: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    event?: string;
    userId?: string;
    performedBy?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.page) q.append('page', String(params.page));
    if (params?.limit) q.append('limit', String(params.limit));
    if (params?.search) q.append('search', params.search);
    if (params?.event) q.append('event', params.event);
    if (params?.userId) q.append('userId', params.userId);
    if (params?.performedBy) q.append('performedBy', params.performedBy);
    if (params?.startDate) q.append('startDate', params.startDate);
    if (params?.endDate) q.append('endDate', params.endDate);
    const queryStr = q.toString() ? `?${q.toString()}` : '';
    return apiRequest<UserHistoryRow[]>(`/users/audits${queryStr}`, { method: 'GET' });
  },

  resetUserPassword: async (id: string, data: { newPassword?: string; autoGenerate?: boolean }) => {
    return apiRequest<any>(`/users/${id}/reset-password`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  toggleUserStatus: async (
    id: string,
    options?: { deactivateEmployee?: boolean }
  ): Promise<ApiResponse<User & { employeeDeactivated?: boolean }>> => {
    return apiRequest<User & { employeeDeactivated?: boolean }>(`/users/${id}/toggle-status`, {
      method: 'PUT',
      ...(options ? { body: JSON.stringify(options) } : {}),
    });
  },

  // ==========================================
  // ROLE MANAGEMENT API
  // ==========================================

  async getRoles(): Promise<ApiResponse<Role[]>> {
    return apiRequest<Role[]>('/users/roles');
  },

  async getRole(id: string): Promise<ApiResponse<Role>> {
    return apiRequest<Role>(`/users/roles/${id}`);
  },

  async createRole(data: Partial<Role>): Promise<ApiResponse<Role>> {
    return apiRequest<Role>('/users/roles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRole(id: string, data: Partial<Role>): Promise<ApiResponse<Role>> {
    return apiRequest<Role>(`/users/roles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteRole(id: string): Promise<ApiResponse<void>> {
    return apiRequest<void>(`/users/roles/${id}`, {
      method: 'DELETE',
    });
  },

  async getRoleAssignedUsers(id: string): Promise<ApiResponse<User[]>> {
    return apiRequest<User[]>(`/users/roles/${id}/users`);
  },

  deleteUser: async (id: string) => {
    return apiRequest<any>(`/users/${id}`, { method: 'DELETE' });
  },

  // Departments
  getDepartments: async (isActive?: boolean, divisionId?: string, includeAll?: boolean) => {
    const params = new URLSearchParams();
    if (isActive !== undefined) params.append('isActive', String(isActive));
    if (divisionId) params.append('division', divisionId);
    if (includeAll) params.append('includeAll', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<Department[]>(`/departments${query}`, { method: 'GET' });
  },

  getDepartment: async (id: string) => {
    return apiRequest<Department>(`/departments/${id}`, { method: 'GET' });
  },

  getDepartmentEmployees: async (id: string) => {
    return apiRequest<any[]>(`/departments/${id}/employees`, { method: 'GET' });
  },

  createDepartment: async (data: Partial<Department>) => {
    return apiRequest<Department>('/departments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Divisions


  // Divisions
  getDivisions: async (isActive?: boolean, divisionId?: string, includeAll?: boolean) => {
    const params = new URLSearchParams();
    if (isActive !== undefined) params.append('isActive', String(isActive));
    if (divisionId) params.append('division', divisionId);
    if (includeAll) params.append('includeAll', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<Division[]>(`/divisions${query}`, { method: 'GET' });
  },

  getDivision: async (id: string) => {
    return apiRequest<Division>(`/divisions/${id}`, { method: 'GET' });
  },

  createDivision: async (data: Partial<Division>) => {
    return apiRequest<Division>('/divisions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateDivision: async (id: string, data: Partial<Division>) => {
    return apiRequest<Division>(`/divisions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteDivision: async (id: string) => {
    return apiRequest<void>(`/divisions/${id}`, { method: 'DELETE' });
  },

  getDivisionWorkflowSettings: async (divisionId: string) => {
    return apiRequest<DivisionWorkflowSettings>(`/divisions/${divisionId}/workflow-settings`, { method: 'GET' });
  },

  updateDivisionWorkflowSettings: async (
    divisionId: string,
    data: { workflows: Partial<Record<DivisionWorkflowModuleKey, Record<string, unknown> | null>> }
  ) => {
    return apiRequest<DivisionWorkflowSettings>(`/divisions/${divisionId}/workflow-settings`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getEmployeeGroups: async (isActive?: boolean) => {
    const params = new URLSearchParams();
    if (isActive !== undefined) params.append('isActive', String(isActive));
    const q = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<EmployeeGroup[]>(`/employee-groups${q}`, { method: 'GET' });
  },

  /** Distinct employee groups for employees matching roster division/dept/designation filters */
  getEmployeeGroupsForRosterFilters: (params?: {
    division_id?: string;
    department_id?: string;
    designation_id?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.division_id) qs.append('division_id', params.division_id);
    if (params?.department_id) qs.append('department_id', params.department_id);
    if (params?.designation_id) qs.append('designation_id', params.designation_id);
    if (params?.startDate) qs.append('startDate', params.startDate);
    if (params?.endDate) qs.append('endDate', params.endDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<EmployeeGroup[]>(`/employee-groups/for-roster-filters${q}`, { method: 'GET' });
  },

  getEmployeeGroup: async (id: string) => {
    return apiRequest<EmployeeGroup>(`/employee-groups/${id}`, { method: 'GET' });
  },

  getEmployeeGroupEmployees: async (id: string) => {
    return apiRequest<any[]>(`/employee-groups/${id}/employees`, { method: 'GET' });
  },

  createEmployeeGroup: async (data: Partial<EmployeeGroup>) => {
    return apiRequest<EmployeeGroup>('/employee-groups', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateEmployeeGroup: async (id: string, data: Partial<EmployeeGroup>) => {
    return apiRequest<EmployeeGroup>(`/employee-groups/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteEmployeeGroup: async (id: string) => {
    return apiRequest<void>(`/employee-groups/${id}`, { method: 'DELETE' });
  },

  linkDepartmentsToDivision: async (id: string, data: { departmentIds: string[]; action: 'link' | 'unlink' | 'set'; force?: boolean }) => {
    return apiRequest<any>(`/divisions/${id}/departments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  assignShiftsToDivision: async (id: string, data: { shifts: (string | { shiftId: string; gender: string; employee_group_id?: string | null; employee_group_ids?: string[]; firstHalf?: any; break?: any; secondHalf?: any })[]; targetType: string; targetId?: string | { designationId: string; departmentId: string } }) => {
    return apiRequest<any>(`/divisions/${id}/shifts`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateDepartment: async (id: string, data: Partial<Department>) => {
    return apiRequest<Department>(`/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteDepartment: async (id: string) => {
    return apiRequest<void>(`/departments/${id}`, { method: 'DELETE' });
  },

  // Department Settings
  getDepartmentSettings: async (deptId: string, divisionId?: string) => {
    let url = `/departments/${deptId}/settings`;
    if (divisionId) url += `?divisionId=${divisionId}`;
    return apiRequest<any>(url, { method: 'GET' });
  },

  /** Division-wide defaults (no department): applies to all departments in the division until a department row overrides. */
  getDivisionWideDepartmentSettings: async (divisionId: string) => {
    return apiRequest<any>(`/departments/settings/division/${divisionId}`, { method: 'GET' });
  },

  updateDivisionWideDepartmentSettings: async (divisionId: string, data: Record<string, unknown>) => {
    return apiRequest<any>(`/departments/settings/division/${divisionId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getResolvedDivisionWideDepartmentSettings: async (
    divisionId: string,
    type?: 'leaves' | 'loans' | 'salary_advance' | 'permissions' | 'ot' | 'overtime' | 'all' | 'attendance'
  ) => {
    const query = type ? `?type=${type}` : '';
    return apiRequest<any>(`/departments/settings/division/${divisionId}/resolved${query}`, { method: 'GET' });
  },

  // Bulk Allowance & Deduction
  downloadAllowanceDeductionTemplate: async () => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE_URL}/allowances-deductions/template`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || 'Download failed');
    }

    return response.blob();
  },

  bulkUpdateAllowancesDeductions: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<any>('/allowances-deductions/bulk-update', {
      method: 'POST',
      body: formData,
    });
  },

  updateDepartmentSettings: async (deptId: string, data: {
    leaves?: {
      leavesPerDay?: number | null;
      paidLeavesCount?: number | null;
      dailyLimit?: number | null;
      monthlyLimit?: number | null;
      elEarningType?: 'attendance_based' | 'fixed' | null;
      elMaxCarryForward?: number | null;
      cclExpiryMonths?: number | null;
      earnedLeave?: null | {
        enabled?: boolean | null;
        earningType?: 'attendance_based' | 'fixed';
        useAsPaidInPayroll?: boolean | null;
        attendanceRules?: {
          minDaysForFirstEL?: number | null;
          daysPerEL?: number | null;
          maxELPerMonth?: number | null;
          maxELPerYear?: number | null;
          attendanceRanges?: Array<{
            minDays: number;
            maxDays: number;
            elEarned: number;
            description?: string;
          }>;
        };
        fixedRules?: {
          elPerMonth?: number | null;
          maxELPerYear?: number | null;
        };
      };
    };
    loans?: {
      interestRate?: number | null;
      isInterestApplicable?: boolean | null;
      minTenure?: number | null;
      maxTenure?: number | null;
      minAmount?: number | null;
      maxAmount?: number | null;
      maxPerEmployee?: number | null;
      maxActivePerEmployee?: number | null;
      minServicePeriod?: number | null;
    };
    salaryAdvance?: {
      interestRate?: number | null;
      isInterestApplicable?: boolean | null;
      minTenure?: number | null;
      maxTenure?: number | null;
      minAmount?: number | null;
      maxAmount?: number | null;
      maxPerEmployee?: number | null;
      maxActivePerEmployee?: number | null;
      minServicePeriod?: number | null;
    };
    permissions?: {
      perDayLimit?: number | null;
      monthlyLimit?: number | null;
      deductFromSalary?: boolean | null;
      deductionAmount?: number | null;
      deductionRules?: Record<string, unknown>;
      autoEdge?: {
        isEnabled?: boolean | null;
        applyFor?: 'late_in' | 'early_out' | 'both' | null;
        useSameRulesForBoth?: boolean | null;
        lateInRules?: {
          shiftDurationRanges?: Array<{
            minShiftHours: number;
            maxShiftHours: number;
            allowedMinutes: number;
            minimumMinutes?: number;
            description?: string;
          }>;
        };
        earlyOutRules?: {
          shiftDurationRanges?: Array<{
            minShiftHours: number;
            maxShiftHours: number;
            allowedMinutes: number;
            minimumMinutes?: number;
            description?: string;
          }>;
        };
      } | null;
    };
    ot?: Record<string, unknown>;
    attendance?: Record<string, unknown>;
    payroll?: Record<string, unknown>;
  }, divisionId?: string) => {
    let url = `/departments/${deptId}/settings`;
    if (divisionId) url += `?divisionId=${divisionId}`;
    return apiRequest<any>(url, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getResolvedDepartmentSettings: async (deptId: string, type?: 'leaves' | 'loans' | 'salary_advance' | 'permissions' | 'ot' | 'overtime' | 'all', divisionId?: string) => {
    let query = type ? `?type=${type}` : '';
    if (divisionId) query += `${query ? '&' : '?'}divisionId=${divisionId}`;
    return apiRequest<any>(`/departments/${deptId}/settings/resolved${query}`, { method: 'GET' });
  },

  assignHOD: async (id: string, hodId: string, divisionId: string) => {
    return apiRequest<Department>(`/departments/${id}/assign-hod`, {
      method: 'PUT',
      body: JSON.stringify({ hodId, divisionId }),
    });
  },

  assignHR: async (id: string, hrId: string) => {
    return apiRequest<Department>(`/departments/${id}/assign-hr`, {
      method: 'PUT',
      body: JSON.stringify({ hrId }),
    });
  },

  assignShifts: async (id: string, shiftIds: (string | { shiftId: string; gender: string })[]) => {
    return apiRequest<Department>(`/departments/${id}/shifts`, {
      method: 'PUT',
      body: JSON.stringify({ shiftIds }),
    });
  },

  // Designations
  // Global designation endpoints (independent of department)
  getAllDesignations: async (isActive?: boolean) => {
    const query = isActive !== undefined ? `?isActive=${isActive}` : '';
    return apiRequest<any[]>(`/departments/designations${query}`, { method: 'GET' });
  },

  createGlobalDesignation: async (data: any) => {
    return apiRequest<any>('/departments/designations', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Department-specific designation endpoints
  getDesignations: async (departmentId?: string) => {
    const url = departmentId ? `/departments/${departmentId}/designations` : '/departments/designations';
    return apiRequest<any[]>(url, { method: 'GET' });
  },

  getDesignation: async (id: string) => {
    return apiRequest<any>(`/departments/designations/${id}`, { method: 'GET' });
  },

  createDesignation: async (departmentId: string, data: any) => {
    return apiRequest<any>(`/departments/${departmentId}/designations`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateDesignation: async (id: string, data: any) => {
    return apiRequest<any>(`/departments/designations/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteDesignation: async (id: string) => {
    return apiRequest<any>(`/departments/designations/${id}`, { method: 'DELETE' });
  },

  getDesignationEmployees: async (id: string) => {
    return apiRequest<any[]>(`/departments/designations/${id}/employees`, { method: 'GET' });
  },

  assignShiftsToDesignation: async (id: string, shiftIds: (string | { shiftId: string; gender: string })[], departmentId?: string) => {
    return apiRequest<any>(`/departments/designations/${id}/shifts`, {
      method: 'PUT',
      body: JSON.stringify({ shiftIds, departmentId }),
    });
  },

  linkDesignationToDepartment: async (departmentId: string, designationId: string) => {
    return apiRequest<any>(`/departments/${departmentId}/designations/link`, {
      method: 'POST',
      body: JSON.stringify({ designationId }),
    });
  },

  // Settings
  getSettings: async (category?: string) => {
    const query = category ? `?category=${category}` : '';
    return apiRequest<Setting[]>(`/settings${query}`, { method: 'GET' });
  },

  getSetting: async (key: string) => {
    return apiRequest<Setting>(`/settings/${key}`, { method: 'GET' });
  },

  upsertSetting: async (data: { key: string; value: any; description?: string; category?: string }) => {
    return apiRequest<Setting>('/settings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getSettingsAudits: async (params?: {
    settingKey?: string;
    category?: string;
    action?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.settingKey) searchParams.append('settingKey', params.settingKey);
    if (params?.category) searchParams.append('category', params.category);
    if (params?.action) searchParams.append('action', params.action);
    if (params?.search) searchParams.append('search', params.search);
    if (params?.startDate) searchParams.append('startDate', params.startDate);
    if (params?.endDate) searchParams.append('endDate', params.endDate);
    if (params?.page) searchParams.append('page', String(params.page));
    if (params?.limit) searchParams.append('limit', String(params.limit));
    const qs = searchParams.toString();
    return apiRequest<SettingsAudit[]>(`/settings/audits${qs ? `?${qs}` : ''}`, { method: 'GET' });
  },

  getSettingAuditsByKey: async (key: string, limit = 50) => {
    return apiRequest<SettingsAudit[]>(
      `/settings/${key}/audits?limit=${limit}`,
      { method: 'GET' }
    );
  },

  // Public API Keys Management
  getPublicApiKeys: async () => {
    return apiRequest<any>('/settings/api-keys', { method: 'GET' });
  },

  getPublicApiKeyFields: async () => {
    return apiRequest<any>('/settings/api-keys/fields', { method: 'GET' });
  },

  createPublicApiKey: async (data: { clientName: string; allowedFields?: string[]; description?: string }) => {
    return apiRequest<any>('/settings/api-keys', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updatePublicApiKey: async (id: string, data: { clientName?: string; allowedFields?: string[]; isActive?: boolean; description?: string }) => {
    return apiRequest<any>(`/settings/api-keys/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deletePublicApiKey: async (id: string) => {
    return apiRequest<any>(`/settings/api-keys/${id}`, {
      method: 'DELETE',
    });
  },


  getLoginMetrics: async () => {
    return apiRequest('/auth/login-metrics', { method: 'GET' });
  },

  searchGeofenceLocation: async (query: string) => {
    return apiRequest<{ placeId: string | number; name: string; displayName: string; latitude: number; longitude: number }[]>(
      `/settings/geofence/search-location?q=${encodeURIComponent(query)}`,
      { method: 'GET' }
    );
  },

  testFileStorage: async (config?: Record<string, unknown>) => {
    return apiRequest<{ ok?: boolean; basePath?: string; bucket?: string }>('/settings/file-storage/test', {
      method: 'POST',
      body: JSON.stringify(config ? { config } : {}),
    });
  },

  // Permission Deduction Settings
  getPermissionDeductionSettings: async () => {
    return apiRequest<any>('/permissions/settings/deduction', { method: 'GET' });
  },

  savePermissionDeductionSettings: async (data: any) => {
    return apiRequest<any>('/permissions/settings/deduction', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getAutoEdgePermissionSettings: async () => {
    return apiRequest<AutoEdgePermissionSettings>('/permissions/settings/auto-edge', { method: 'GET' });
  },

  saveAutoEdgePermissionSettings: async (data: AutoEdgePermissionSettings) => {
    return apiRequest<AutoEdgePermissionSettings>('/permissions/settings/auto-edge', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  generateAutoEdgePermissions: async (payload: {
    startDate: string;
    endDate: string;
    divisionId?: string;
    departmentId?: string;
    designationId?: string;
    search?: string;
  }) => {
    return apiRequest<any>('/permissions/generate-auto-edge-permissions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** Backfill / refresh first-half second-half segment metadata from current Shift definitions */
  refreshAttendanceShiftSegments: async (payload: {
    startDate: string;
    endDate: string;
    divisionId?: string;
    departmentId?: string;
    designationId?: string;
    search?: string;
  }) => {
    return apiRequest<any>('/attendance/refresh-shift-segments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Attendance Deduction Settings
  getAttendanceDeductionSettings: async () => {
    return apiRequest<any>('/attendance/settings/deduction', { method: 'GET' });
  },

  saveAttendanceDeductionSettings: async (data: { deductionRules: any }) => {
    return apiRequest<any>('/attendance/settings/deduction', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Early-Out Settings
  getEarlyOutSettings: async () => {
    return apiRequest<any>('/attendance/settings/early-out', { method: 'GET' });
  },

  saveEarlyOutSettings: async (data: { isEnabled?: boolean; allowedDurationMinutes?: number; minimumDuration?: number; deductionRanges?: any[] }) => {
    return apiRequest<any>('/attendance/settings/early-out', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  addEarlyOutRange: async (data: { minMinutes: number; maxMinutes: number; deductionType: string; deductionAmount?: number; description?: string }) => {
    return apiRequest<any>('/attendance/settings/early-out/ranges', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateEarlyOutRange: async (rangeId: string, data: { minMinutes?: number; maxMinutes?: number; deductionType?: string; deductionAmount?: number; description?: string }) => {
    return apiRequest<any>(`/attendance/settings/early-out/ranges/${rangeId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteEarlyOutRange: async (rangeId: string) => {
    return apiRequest<any>(`/attendance/settings/early-out/ranges/${rangeId}`, {
      method: 'DELETE',
    });
  },

  updateSetting: async (key: string, data: { value: any; description?: string; category?: string }) => {
    return apiRequest<Setting>(`/settings/${key}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Employees
  getEmployeeFormSettings: async () => {
    return apiRequest<any>('/employee-applications/form-settings', { method: 'GET' });
  },

  exportEmployees: async (fields: string[], filters?: any, empNo?: string, format: 'csv' | 'xlsx' = 'csv') => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/employees/export`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ fields, filters, empNo, format }),
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = 'Failed to export employees';
      try {
        const json = JSON.parse(text);
        errorMsg = json.message || errorMsg;
      } catch (e) { }
      throw new Error(errorMsg);
    }
    return await response.blob();
  },

  getEmployees: async (
    filters?: {
      is_active?: boolean;
      department_id?: string;
      department_ids?: string;
      division_id?: string;
      designation_id?: string;
      employee_group_id?: string;
      qualificationStatus?: string;
      includeLeft?: boolean;
      search?: string;
      startDate?: string;
      endDate?: string;
      doj_start?: string;
      doj_end?: string;
      page?: number;
      limit?: number;
      view?: 'full' | 'summary' | 'list';
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
    fetchInit?: RequestInit
  ) => {
    const params = new URLSearchParams();
    if (filters?.is_active !== undefined) params.append('is_active', String(filters.is_active));
    if (filters?.department_id) params.append('department_id', filters.department_id);
    if (filters?.department_ids) params.append('department_ids', filters.department_ids);
    if (filters?.division_id) params.append('division_id', filters.division_id);
    if (filters?.designation_id) params.append('designation_id', filters.designation_id);
    if (filters?.employee_group_id) params.append('employee_group_id', filters.employee_group_id);
    if (filters?.qualificationStatus) params.append('qualificationStatus', filters.qualificationStatus);
    if (filters?.includeLeft !== undefined) params.append('includeLeft', String(filters.includeLeft));
    if (filters?.search) params.append('search', filters.search);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.doj_start) params.append('doj_start', filters.doj_start);
    if (filters?.doj_end) params.append('doj_end', filters.doj_end);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit !== undefined) params.append('limit', String(filters.limit));
    if (filters?.view) params.append('view', filters.view);
    if (filters?.sortBy) params.append('sortBy', filters.sortBy);
    if (filters?.sortOrder) params.append('sortOrder', filters.sortOrder);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/employees${query}`, { method: 'GET', ...fetchInit });
  },

  /** Lean employee list for the employees grid (table columns only, fast). */
  getEmployeesList: async (
    filters?: {
      is_active?: boolean;
      department_id?: string;
      department_ids?: string;
      division_id?: string;
      designation_id?: string;
      employee_group_id?: string;
      qualificationStatus?: string;
      includeLeft?: boolean;
      search?: string;
      startDate?: string;
      endDate?: string;
      doj_start?: string;
      doj_end?: string;
      page?: number;
      limit?: number;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
    fetchInit?: RequestInit
  ) => {
    return api.getEmployees({ ...filters, view: 'list' }, fetchInit);
  },

  /** Lean employee list for dropdowns and reports (minimal fields, fast). */
  getEmployeesSummary: async (
    filters?: {
      is_active?: boolean;
      department_id?: string;
      department_ids?: string;
      division_id?: string;
      designation_id?: string;
      employee_group_id?: string;
      includeLeft?: boolean;
      search?: string;
      startDate?: string;
      endDate?: string;
      doj_start?: string;
      doj_end?: string;
      page?: number;
      limit?: number;
    },
    fetchInit?: RequestInit
  ) => {
    const params = new URLSearchParams();
    params.append('view', 'summary');
    if (filters?.is_active !== undefined) params.append('is_active', String(filters.is_active));
    if (filters?.department_id) params.append('department_id', filters.department_id);
    if (filters?.department_ids) params.append('department_ids', filters.department_ids);
    if (filters?.division_id) params.append('division_id', filters.division_id);
    if (filters?.designation_id) params.append('designation_id', filters.designation_id);
    if (filters?.employee_group_id) params.append('employee_group_id', filters.employee_group_id);
    if (filters?.includeLeft !== undefined) params.append('includeLeft', String(filters.includeLeft));
    if (filters?.search) params.append('search', filters.search);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit !== undefined) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/employees${query}`, { method: 'GET', ...fetchInit });
  },

  getCertificationReport: async (filters?: Record<string, string | number | boolean | undefined>) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/employees/reports/certifications${query}`, { method: 'GET' });
  },

  exportCertificationReport: async (filters?: Record<string, string | number | boolean | undefined>) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/employees/reports/certifications/export${query}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  exportCertificationReportPDF: async (filters?: Record<string, string | number | boolean | undefined>) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/employees/reports/certifications/export-pdf${query}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  /** Scoped lean payload for birthday calendar (DOB + org refs only). */
  getBirthdaysSummary: async (options?: { today?: boolean; includeLeft?: boolean }, fetchInit?: RequestInit) => {
    const params = new URLSearchParams();
    if (options?.today) params.append('today', 'true');
    if (options?.includeLeft !== undefined) params.append('includeLeft', String(options.includeLeft));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/employees/birthdays-summary${query}`, { method: 'GET', ...fetchInit });
  },

  getEmployee: async (empNo: string) => {
    return apiRequest<any>(`/employees/${empNo}`, { method: 'GET' });
  },

  getEmployeeHistory: async (empNo: string) => {
    return apiRequest<any>(`/employees/${empNo}/history`, { method: 'GET' });
  },

  createEmployee: async (data: any) => {
    return apiRequest<any>('/employees', {
      method: 'POST',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  },

  updateEmployee: async (empNo: string, data: any) => {
    return apiRequest<any>(`/employees/${empNo}`, {
      method: 'PUT',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  },

  // Set employee left date (deactivate)
  setEmployeeLeftDate: async (empNo: string, leftDate: string, leftReason?: string) => {
    return apiRequest<any>(`/employees/${empNo}/left-date`, {
      method: 'PUT',
      body: JSON.stringify({ leftDate, leftReason }),
    });
  },

  holdEmployeeSalary: async (empNo: string, reason: string) => {
    return apiRequest<any>(`/employees/${encodeURIComponent(empNo)}/salary-hold`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  releaseEmployeeSalaryHold: async (empNo: string) => {
    return apiRequest<any>(`/employees/${encodeURIComponent(empNo)}/salary-hold`, {
      method: 'DELETE',
    });
  },

  // Remove employee left date (reactivate)
  removeEmployeeLeftDate: async (empNo: string) => {
    return apiRequest<any>(`/employees/${empNo}/left-date`, {
      method: 'DELETE',
    });
  },

  // Resend credentials
  resendEmployeeCredentials: async (empNo: string, data: { notificationChannels?: any }) => {
    return apiRequest<any>(`/employees/${empNo}/resend-credentials`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Reset credentials
  resetEmployeeCredentials: async (empNo: string, data?: { passwordMode?: string; customPassword?: string }) => {
    return apiRequest<any>(`/employees/${empNo}/reset-credentials`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  // Bulk resend credentials
  bulkResendCredentials: async (filters: { search?: string; divisionId?: string; departmentId?: string; designationId?: string; includeLeft?: string }) => {
    return apiRequest<any>('/employees/bulk-resend-credentials', {
      method: 'POST',
      body: JSON.stringify(filters),
    });
  },

  // Bulk export passwords
  bulkExportEmployeePasswords: async (data: { empNos?: string[]; passwordMode: string }) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE_URL}/employees/bulk-export-passwords`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  // Employee Applications
  createEmployeeApplication: async (data: any) => {
    return apiRequest<any>('/employee-applications', {
      method: 'POST',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  },

  createRejoinApplication: async (data: Record<string, unknown>) => {
    return apiRequest<any>('/employee-applications/rejoin', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  bulkCreateEmployeeApplications: async (data: any[]) => {
    return apiRequest<any>('/employee-applications/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateEmployeeApplication: async (id: string, data: any) => {
    return apiRequest<any>(`/employee-applications/${id}`, {
      method: 'PUT',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  },

  getEmployeeApplications: async (params?: {
    status?: string;
    division_id?: string;
    department_id?: string;
    designation_id?: string;
    employee_group_id?: string;
    search?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.division_id) searchParams.set('division_id', params.division_id);
    if (params?.department_id) searchParams.set('department_id', params.department_id);
    if (params?.designation_id) searchParams.set('designation_id', params.designation_id);
    if (params?.employee_group_id) searchParams.set('employee_group_id', params.employee_group_id);
    if (params?.search?.trim()) searchParams.set('search', params.search.trim());
    const query = searchParams.toString() ? `?${searchParams.toString()}` : '';
    return apiRequest<any[]>(`/employee-applications${query}`, { method: 'GET' });
  },

  getEmployeeApplication: async (id: string) => {
    return apiRequest<any>(`/employee-applications/${id}`, { method: 'GET' });
  },

  approveEmployeeApplication: async (id: string, data: { approvedSalary?: number; doj?: string; comments?: string; qualificationStatus?: string; paidLeaves?: number; casualLeaves?: number; employeeAllowances?: any[]; employeeDeductions?: any[]; ctcSalary?: number; calculatedSalary?: number }) => {
    return apiRequest<any>(`/employee-applications/${id}/approve`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  verifyEmployeeApplication: async (id: string) => {
    return apiRequest<any>(`/employee-applications/${id}/verify`, {
      method: 'PUT',
    });
  },

  approveEmployeeSalary: async (id: string, data: { approvedSalary?: number; doj?: string; comments?: string; second_salary?: number; qualificationStatus?: string; paidLeaves?: number; casualLeaves?: number; employeeAllowances?: any[]; employeeDeductions?: any[]; ctcSalary?: number; calculatedSalary?: number; applyPF?: boolean; applyESI?: boolean; applyProfessionTax?: boolean; applyAttendanceDeduction?: boolean; deductLateIn?: boolean; deductEarlyOut?: boolean; deductPermission?: boolean; deductAbsent?: boolean; }) => {
    return apiRequest<any>(`/employee-applications/${id}/approve-salary`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  rejectEmployeeApplication: async (id: string, data: { comments?: string }) => {
    return apiRequest<any>(`/employee-applications/${id}/reject`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  bulkApproveEmployeeApplications: async (applicationIds: string[], bulkSettings: any) => {
    // Use timeout for bulk operations - allow up to 2 minutes for large batches
    const timeoutMs = Math.max(60000, applicationIds.length * 500); // At least 60s, or 500ms per application
    return apiRequestWithTimeout<any>('/employee-applications/bulk-approve', {
      method: 'PUT',
      body: JSON.stringify({ applicationIds, bulkSettings }),
    }, timeoutMs);
  },

  bulkRejectEmployeeApplications: async (applicationIds: string[], comments?: string) => {
    return apiRequest<any>('/employee-applications/bulk-reject', {
      method: 'PUT',
      body: JSON.stringify({ applicationIds, comments }),
    });
  },

  // Employee Application Form Settings
  getFormSettings: async () => {
    return apiRequest<any>('/employee-applications/form-settings', { method: 'GET' });
  },
  initializeFormSettings: async () => {
    return apiRequest<any>('/employee-applications/form-settings/initialize', {
      method: 'POST',
    });
  },
  updateFormSettings: async (data: any) => {
    return apiRequest<any>('/employee-applications/form-settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  addFormGroup: async (data: any) => {
    return apiRequest<any>('/employee-applications/form-settings/groups', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  updateFormGroup: async (groupId: string, data: any) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  deleteFormGroup: async (groupId: string) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}`, {
      method: 'DELETE',
    });
  },
  addFormField: async (groupId: string, data: any) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}/fields`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  updateFormField: async (groupId: string, fieldId: string, data: any) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}/fields/${fieldId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  deleteFormField: async (groupId: string, fieldId: string) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}/fields/${fieldId}`, {
      method: 'DELETE',
    });
  },
  reorderFormGroups: async (groupIds: string[]) => {
    return apiRequest<any>('/employee-applications/form-settings/reorder-groups', {
      method: 'PUT',
      body: JSON.stringify({ groupIds }),
    });
  },
  reorderFormFields: async (groupId: string, fieldIds: string[]) => {
    return apiRequest<any>(`/employee-applications/form-settings/groups/${groupId}/reorder-fields`, {
      method: 'PUT',
      body: JSON.stringify({ fieldIds }),
    });
  },

  // Qualifications management
  updateQualificationsConfig: async (config: { isEnabled?: boolean; enableCertificateUpload?: boolean; defaultRows?: Record<string, unknown>[] }) => {
    return apiRequest<any>('/employee-applications/form-settings/qualifications', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
  updateWeekdayShiftScheduleConfig: async (config: { isEnabled: boolean }) => {
    return apiRequest<any>('/employee-applications/form-settings/weekday-shift-schedule', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
  addQualificationsField: async (data: {
    id: string;
    label: string;
    type: string;
    isRequired?: boolean;
    isEnabled?: boolean;
    placeholder?: string;
    validation?: any;
    options?: Array<{ label: string; value: string }>;
    gridRows?: string[];
    order?: number;
  }) => {
    return apiRequest<any>('/employee-applications/form-settings/qualifications/fields', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  updateQualificationsField: async (fieldId: string, data: {
    label?: string;
    type?: string;
    isRequired?: boolean;
    isEnabled?: boolean;
    placeholder?: string;
    validation?: any;
    options?: Array<{ label: string; value: string }>;
    gridRows?: string[];
    order?: number;
  }) => {
    return apiRequest<any>(`/employee-applications/form-settings/qualifications/fields/${fieldId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  deleteQualificationsField: async (fieldId: string) => {
    return apiRequest<any>(`/employee-applications/form-settings/qualifications/fields/${fieldId}`, {
      method: 'DELETE',
    });
  },
  reorderQualificationsFields: async (fieldIds: string[]) => {
    return apiRequest<any>('/employee-applications/form-settings/qualifications/reorder-fields', {
      method: 'PUT',
      body: JSON.stringify({ fieldIds }),
    });
  },

  resolveQualificationProfile: async (params?: {
    divisionId?: string;
    departmentId?: string;
    designationId?: string;
  }) => {
    const search = new URLSearchParams();
    if (params?.divisionId) search.set('division_id', params.divisionId);
    if (params?.departmentId) search.set('department_id', params.departmentId);
    if (params?.designationId) search.set('designation_id', params.designationId);
    const q = search.toString();
    return apiRequest<any>(`/employee-applications/qualification-profiles/resolve${q ? `?${q}` : ''}`, {
      method: 'GET',
    });
  },
  listQualificationProfiles: async () => {
    return apiRequest<any>('/employee-applications/qualification-profiles', { method: 'GET' });
  },
  lookupQualificationProfile: async (params: {
    scopeType: string;
    divisionId?: string;
    departmentId?: string;
    designationId?: string;
  }) => {
    const search = new URLSearchParams({ scopeType: params.scopeType });
    if (params.divisionId) search.set('division_id', params.divisionId);
    if (params.departmentId) search.set('department_id', params.departmentId);
    if (params.designationId) search.set('designation_id', params.designationId);
    return apiRequest<any>(`/employee-applications/qualification-profiles/lookup?${search.toString()}`, {
      method: 'GET',
    });
  },
  upsertQualificationProfile: async (body: {
    scopeType: string;
    division_id?: string | null;
    department_id?: string | null;
    designation_id?: string | null;
    isEnabled?: boolean;
    enableCertificateUpload?: boolean;
    fields?: unknown[];
    defaultRows?: Record<string, unknown>[];
  }) => {
    return apiRequest<any>('/employee-applications/qualification-profiles', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  deleteQualificationProfile: async (id: string) => {
    return apiRequest<any>(`/employee-applications/qualification-profiles/${id}`, { method: 'DELETE' });
  },
  copyQualificationProfileFromGlobal: async () => {
    return apiRequest<any>('/employee-applications/qualification-profiles/copy-from-global', {
      method: 'GET',
    });
  },


  deleteEmployee: async (empNo: string) => {
    return apiRequest<any>(`/employees/${empNo}`, { method: 'DELETE' });
  },

  getEmployeeCount: async (is_active?: boolean) => {
    const query = is_active !== undefined ? `?is_active=${is_active}` : '';
    return apiRequest<any>(`/employees/count${query}`, { method: 'GET' });
  },

  getEmployeeSettings: async () => {
    return apiRequest<any>('/employees/settings', { method: 'GET' });
  },

  updateEmployeeSettings: async (data: any) => {
    return apiRequest<any>('/employees/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },


  // Employee Profile Update Requests
  getEmployeeUpdateRequests: async (params?: { status?: string }) => {
    const query = params?.status ? `?status=${params.status}` : '';
    return apiRequest<any[]>(`/employee-updates${query}`, { method: 'GET' });
  },

  getMyEmployeeUpdateRequests: async (params?: { status?: string }) => {
    const query = params?.status ? `?status=${params.status}` : '';
    return apiRequest<any[]>(`/employee-updates/my${query}`, { method: 'GET' });
  },

  createEmployeeUpdateRequest: async (data: { requestedChanges: any; comments?: string; type?: string; employeeId?: string }) => {
    return apiRequest<any>('/employee-updates', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  approveEmployeeUpdateRequest: async (id: string, selectedFields?: string[]) => {
    return apiRequest<any>(`/employee-updates/${id}/approve`, {
      method: 'PUT',
      body: selectedFields ? JSON.stringify({ selectedFields }) : undefined,
    });
  },

  rejectEmployeeUpdateRequest: async (id: string, comments?: string) => {
    return apiRequest<any>(`/employee-updates/${id}/reject`, {
      method: 'PUT',
      body: JSON.stringify({ comments }),
    });
  },

  // Workspaces
  getMyWorkspaces: async () => {
    return apiRequest<any>('/workspaces/my-workspaces', { method: 'GET' });
  },

  switchWorkspace: async (workspaceId: string) => {
    return apiRequest<any>('/workspaces/switch', {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    });
  },

  getWorkspaces: async () => {
    return apiRequest<any>('/workspaces', { method: 'GET' });
  },





  getWorkspace: async (id: string) => {
    return apiRequest<any>(`/workspaces/${id}`, { method: 'GET' });
  },

  createWorkspace: async (data: any) => {
    return apiRequest<any>('/workspaces', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateWorkspace: async (id: string, data: any) => {
    return apiRequest<any>(`/workspaces/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteWorkspace: async (id: string) => {
    return apiRequest<any>(`/workspaces/${id}`, { method: 'DELETE' });
  },

  // Workspace modules
  addModuleToWorkspace: async (workspaceId: string, data: any) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/modules`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateWorkspaceModule: async (workspaceId: string, moduleCode: string, data: any) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/modules/${moduleCode}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  removeModuleFromWorkspace: async (workspaceId: string, moduleCode: string) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/modules/${moduleCode}`, { method: 'DELETE' });
  },

  // Workspace users
  getWorkspaceUsers: async (workspaceId: string) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/users`, { method: 'GET' });
  },

  assignUserToWorkspace: async (workspaceId: string, data: { userId: string; role?: string; isPrimary?: boolean; scopeConfig?: any }) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/assign`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  removeUserFromWorkspace: async (workspaceId: string, userId: string) => {
    return apiRequest<any>(`/workspaces/${workspaceId}/users/${userId}`, { method: 'DELETE' });
  },

  // Modules (system modules management)
  getModules: async () => {
    return apiRequest<any>('/workspaces/modules', { method: 'GET' });
  },

  getModule: async (id: string) => {
    return apiRequest<any>(`/workspaces/modules/${id}`, { method: 'GET' });
  },

  createModule: async (data: any) => {
    return apiRequest<any>('/workspaces/modules', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateModule: async (id: string, data: any) => {
    return apiRequest<any>(`/workspaces/modules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteModule: async (id: string) => {
    return apiRequest<any>(`/workspaces/modules/${id}`, { method: 'DELETE' });
  },

  // ==========================================
  // ARREARS MANAGEMENT
  // ==========================================

  // Get arrears for payroll inclusion
  getArrearsForPayroll: async (filters: { employeeId?: string; month?: number; year?: number }) => {
    const params = new URLSearchParams();
    if (filters.employeeId) params.append('employeeId', filters.employeeId);
    if (filters.month) params.append('month', filters.month.toString());
    if (filters.year) params.append('year', filters.year.toString());

    return apiRequest<{ data: any[]; count: number }>(`/arrears/for-payroll?${params.toString()}`);
  },

  // Update arrears settlement status
  updateArrearsSettlement: async (id: string, data: { amount: number; payrollId?: string; month: number; year: number }) => {
    return apiRequest(`/arrears/${id}/settlement`, {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: {
        'Content-Type': 'application/json',
      },
    });
  },

  // Generic GET method
  get: async <T = any>(url: string): Promise<ApiResponse<T>> => {
    return apiRequest<T>(url, { method: 'GET' });
  },

  // Generic PUT method
  put: async <T = any>(url: string, data: any): Promise<ApiResponse<T>> => {
    const response = await fetch(`${API_BASE_URL}${url}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(await auth.getAuthHeader())
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Request failed');
    }

    return response.json();
  },

  // Generic DELETE method
  delete: async <T = any>(url: string): Promise<ApiResponse<T>> => {
    const response = await fetch(`${API_BASE_URL}${url}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(await auth.getAuthHeader())
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Request failed');
    }

    return response.json();
  },

  // Generic POST method
  post: async <T = any>(url: string, data: any): Promise<ApiResponse<T>> => {
    const response = await fetch(`${API_BASE_URL}${url}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await auth.getAuthHeader())
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Request failed');
    }

    return response.json();
  },

  // ==========================================
  // LEAVE MANAGEMENT
  // ==========================================

  // Get my leaves
  getMyLeaves: async (filters?: { status?: string; fromDate?: string; toDate?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/leaves/my${query}`, { method: 'GET' });
  },

  // Get all leaves (admin) - supports pagination, search, division, designation
  getLeaves: async (filters?: { status?: string; employeeId?: string | string[]; department?: string | string[]; division?: string | string[]; designation?: string | string[]; search?: string; fromDate?: string; toDate?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employeeId) params.append('employeeId', Array.isArray(filters.employeeId) ? filters.employeeId.join(',') : filters.employeeId);
    if (filters?.department) params.append('department', Array.isArray(filters.department) ? filters.department.join(',') : filters.department);
    if (filters?.division) params.append('division', Array.isArray(filters.division) ? filters.division.join(',') : filters.division);
    if (filters?.designation) params.append('designation', Array.isArray(filters.designation) ? filters.designation.join(',') : filters.designation);
    if (filters?.search) params.append('search', filters.search);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    if (filters?.page != null) params.append('page', String(filters.page));
    if (filters?.limit != null) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/leaves${query}`, { method: 'GET' });
  },

  downloadLeaveODReportPDF: async (filters: { 
    status?: string; 
    fromDate?: string; 
    toDate?: string; 
    leaveType?: string; 
    department?: string | string[]; 
    division?: string | string[];
    designation?: string | string[];
    group?: string | string[];
    employeeId?: string | string[];
    search?: string;
    includeLeaves?: boolean;
    includeODs?: boolean;
    includeSummary?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters.status) params.append('status', filters.status);
    if (filters.fromDate) params.append('fromDate', filters.fromDate);
    if (filters.toDate) params.append('toDate', filters.toDate);
    if (filters.leaveType) params.append('leaveType', filters.leaveType);
    if (filters.department) params.append('department', Array.isArray(filters.department) ? filters.department.join(',') : filters.department);
    if (filters.division) params.append('division', Array.isArray(filters.division) ? filters.division.join(',') : filters.division);
    if (filters.designation) params.append('designation', Array.isArray(filters.designation) ? filters.designation.join(',') : filters.designation);
    if (filters.group) params.append('group', Array.isArray(filters.group) ? filters.group.join(',') : filters.group);
    if (filters.employeeId) params.append('employeeId', Array.isArray(filters.employeeId) ? filters.employeeId.join(',') : filters.employeeId);
    if (filters.search) params.append('search', filters.search);
    if (filters.includeLeaves !== undefined) params.append('includeLeaves', String(filters.includeLeaves));
    if (filters.includeODs !== undefined) params.append('includeODs', String(filters.includeODs));
    if (filters.includeSummary !== undefined) params.append('includeSummary', String(filters.includeSummary));

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const url = `${API_BASE_URL}/leaves/export/pdf?${params.toString()}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    return response.blob();
  },

  downloadLeaveODReportXLSX: async (filters: { 
    status?: string; 
    fromDate?: string; 
    toDate?: string; 
    leaveType?: string; 
    department?: string | string[]; 
    division?: string | string[];
    designation?: string | string[];
    group?: string | string[];
    employeeId?: string | string[];
    search?: string;
    includeLeaves?: boolean;
    includeODs?: boolean;
    includeSummary?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters.status) params.append('status', filters.status);
    if (filters.fromDate) params.append('fromDate', filters.fromDate);
    if (filters.toDate) params.append('toDate', filters.toDate);
    if (filters.leaveType) params.append('leaveType', filters.leaveType);
    if (filters.department) params.append('department', Array.isArray(filters.department) ? filters.department.join(',') : filters.department);
    if (filters.division) params.append('division', Array.isArray(filters.division) ? filters.division.join(',') : filters.division);
    if (filters.designation) params.append('designation', Array.isArray(filters.designation) ? filters.designation.join(',') : filters.designation);
    if (filters.group) params.append('group', Array.isArray(filters.group) ? filters.group.join(',') : filters.group);
    if (filters.employeeId) params.append('employeeId', Array.isArray(filters.employeeId) ? filters.employeeId.join(',') : filters.employeeId);
    if (filters.search) params.append('search', filters.search);
    if (filters.includeLeaves !== undefined) params.append('includeLeaves', String(filters.includeLeaves));
    if (filters.includeODs !== undefined) params.append('includeODs', String(filters.includeODs));
    if (filters.includeSummary !== undefined) params.append('includeSummary', String(filters.includeSummary));

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const url = `${API_BASE_URL}/leaves/export/xlsx?${params.toString()}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'Failed to download Excel report');
    }

    return response.blob();
  },

  // Dashboard stats (global or filtered) for superadmin cards
  getLeaveDashboardStats: async (filters?: {
    search?: string;
    division?: string | string[];
    department?: string | string[];
    designation?: string | string[];
    placeVisited?: string;
    fromDate?: string;
    toDate?: string;
    /** Applied only to leave aggregates */
    leaveStatus?: string;
    /** Applied only to OD aggregates */
    odStatus?: string;
    /** Legacy: when set without leaveStatus/odStatus, applies to both */
    status?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.search) params.append('search', filters.search);
    if (filters?.division) params.append('division', Array.isArray(filters.division) ? filters.division.join(',') : filters.division);
    if (filters?.department) params.append('department', Array.isArray(filters.department) ? filters.department.join(',') : filters.department);
    if (filters?.designation) params.append('designation', Array.isArray(filters.designation) ? filters.designation.join(',') : filters.designation);
    if (filters?.placeVisited) params.append('placeVisited', filters.placeVisited);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    if (filters?.leaveStatus) params.append('leaveStatus', filters.leaveStatus);
    if (filters?.odStatus) params.append('odStatus', filters.odStatus);
    if (filters?.status) params.append('status', filters.status);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<{ data: { totalLeaves: number; totalODs: number; totalPending: number; totalApproved: number } }>(`/leaves/dashboard-stats${query}`, { method: 'GET' });
  },

  // Get single leave
  getLeave: async (id: string) => {
    return apiRequest<any>(`/leaves/${id}`, { method: 'GET' });
  },

  // Apply for leave
  applyLeave: async (data: any) => {
    return apiRequest<any>('/leaves', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Update leave
  updateLeave: async (id: string, data: any) => {
    return apiRequest<any>(`/leaves/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Cancel leave
  cancelLeave: async (id: string, reason?: string) => {
    return apiRequest<any>(`/leaves/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Get pending leave approvals (supports pagination and filters)
  getPendingLeaveApprovals: async (params?: { page?: number; limit?: number; search?: string; leaveType?: string; fromDate?: string; toDate?: string; department?: string | string[]; division?: string | string[]; designation?: string | string[] }) => {
    const q = new URLSearchParams();
    if (params?.page != null) q.append('page', String(params.page));
    if (params?.limit != null) q.append('limit', String(params.limit));
    if (params?.search) q.append('search', params.search);
    if (params?.leaveType) q.append('leaveType', params.leaveType);
    if (params?.fromDate) q.append('fromDate', params.fromDate);
    if (params?.toDate) q.append('toDate', params.toDate);
    if (params?.department) q.append('department', Array.isArray(params.department) ? params.department.join(',') : params.department);
    if (params?.division) q.append('division', Array.isArray(params.division) ? params.division.join(',') : params.division);
    if (params?.designation) q.append('designation', Array.isArray(params.designation) ? params.designation.join(',') : params.designation);
    const query = q.toString();
    return apiRequest<any>(`/leaves/pending-approvals${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  // Process leave action (approve/reject)
  processLeaveAction: async (id: string, action: 'approve' | 'reject', comments?: string) => {
    return apiRequest<any>(`/leaves/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify({ action, comments }),
    });
  },

  // Revoke leave approval (within 2-3 hours)
  revokeLeaveApproval: async (id: string, reason?: string) => {
    return apiRequest<any>(`/leaves/${id}/revoke`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // ==========================================
  // SHIFT ROSTER
  // ==========================================
  // Roster
  getRoster: (month: string, params?: {
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employeeGroupId?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
    employeeNumbers?: string;
  }) => {
    const qs = new URLSearchParams({ month });
    if (params?.departmentId) qs.append('departmentId', params.departmentId);
    if (params?.divisionId) qs.append('divisionId', params.divisionId);
    if (params?.designationId) qs.append('designationId', params.designationId);
    if (params?.employeeGroupId) qs.append('employeeGroupId', params.employeeGroupId);
    if (params?.search) qs.append('search', params.search);
    if (params?.startDate) qs.append('startDate', params.startDate);
    if (params?.endDate) qs.append('endDate', params.endDate);
    if (params?.page != null) qs.append('page', String(params.page));
    if (params?.limit != null) qs.append('limit', String(params.limit));
    if (params?.employeeNumbers) qs.append('employeeNumbers', params.employeeNumbers);
    return apiRequest(`/shifts/roster?${qs.toString()}`);
  },
  saveRoster: (data: {
    month: string;
    strict: boolean;
    entries: any[];
    startDate?: string;
    endDate?: string;
  }) => apiRequest('/shifts/roster', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  autoFillNextCycleRoster: (params?: { targetMonth?: string; departmentId?: string; divisionId?: string }) =>
    apiRequest<{ filled: number; holidaysRespected: number; previousRange: { startDate: string; endDate: string }; nextRange: { startDate: string; endDate: string } }>('/shifts/roster/auto-fill-next-cycle', {
      method: 'POST',
      body: JSON.stringify(params || {}),
    }),

  syncRosterToAttendance: (data?: {
    month?: string;
    date?: string;
    startDate?: string;
    endDate?: string;
    employeeNumbers?: string[];
  }) =>
    apiRequest<{ synced: number; reprocessed: number; skipped: number; totalEntries: number }>('/shifts/roster/sync-attendance', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),

  // ==========================================
  // LEAVE SPLIT APIs
  // ==========================================

  // Validate splits before creating
  validateLeaveSplits: async (leaveId: string, splits: any[]) => {
    return apiRequest<any>(`/leaves/${leaveId}/validate-splits`, {
      method: 'POST',
      body: JSON.stringify({ splits }),
    });
  },

  // Create splits for a leave
  createLeaveSplits: async (leaveId: string, splits: any[]) => {
    return apiRequest<any>(`/leaves/${leaveId}/split`, {
      method: 'POST',
      body: JSON.stringify({ splits }),
    });
  },

  // Get splits for a leave
  getLeaveSplits: async (leaveId: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/splits`, { method: 'GET' });
  },

  // Get split summary for a leave
  getLeaveSplitSummary: async (leaveId: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/split-summary`, { method: 'GET' });
  },

  // Update a single split
  updateLeaveSplit: async (leaveId: string, splitId: string, data: any) => {
    return apiRequest<any>(`/leaves/${leaveId}/splits/${splitId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Delete a split
  deleteLeaveSplit: async (leaveId: string, splitId: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/splits/${splitId}`, { method: 'DELETE' });
  },

  // Get approved records for a date (for conflict checking)
  getApprovedRecordsForDate: async (employeeId: string, employeeNumber: string, date: string) => {
    const params = new URLSearchParams();
    if (employeeId) params.append('employeeId', employeeId);
    if (employeeNumber) params.append('employeeNumber', employeeNumber);
    if (date) params.append('date', date);
    return apiRequest<any>(`/leaves/approved-records?${params.toString()}`, {
      method: 'GET',
    });
  },

  /** Per-day attendance occupancy for a leave (approve/reject guidance). */
  getLeaveAttendancePreview: async (leaveId: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/attendance-preview`, { method: 'GET' });
  },

  // Get leave statistics
  getLeaveStats: async (filters?: { employeeId?: string; department?: string; year?: string }) => {
    const params = new URLSearchParams();
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.department) params.append('department', filters.department);
    if (filters?.year) params.append('year', filters.year);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/leaves/stats${query}`, { method: 'GET' });
  },

  // Delete leave
  deleteLeave: async (id: string) => {
    return apiRequest<any>(`/leaves/${id}`, { method: 'DELETE' });
  },

  // ==========================================
  // CCL (Compensatory Casual Leave) APIs
  // ==========================================
  getCCLAssignedByUsers: async (params: { employeeId?: string; empNo?: string }) => {
    const q = new URLSearchParams();
    if (params.employeeId) q.append('employeeId', params.employeeId);
    if (params.empNo) q.append('empNo', params.empNo);
    return apiRequest<any>(`/leaves/ccl/assigned-by-users?${q.toString()}`, { method: 'GET' });
  },
  validateCCLDate: async (date: string, params?: { employeeId?: string; empNo?: string; isHalfDay?: boolean; halfDayType?: 'first_half' | 'second_half' | null }) => {
    const q = new URLSearchParams();
    q.append('date', date);
    if (params?.employeeId) q.append('employeeId', params.employeeId);
    if (params?.empNo) q.append('empNo', params.empNo);
    if (params?.isHalfDay !== undefined) q.append('isHalfDay', String(params.isHalfDay));
    if (params?.halfDayType) q.append('halfDayType', params.halfDayType);
    return apiRequest<any>(`/leaves/ccl/validate-date?${q.toString()}`, { method: 'GET' });
  },
  getMyCCLs: async () => apiRequest<any>('/leaves/ccl/my', { method: 'GET' }),
  getPendingCCLApprovals: async () => apiRequest<any>('/leaves/ccl/pending-approvals', { method: 'GET' }),
  getCCLs: async (params?: { status?: string; employeeId?: string; fromDate?: string; toDate?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.append('status', params.status);
    if (params?.employeeId) q.append('employeeId', params.employeeId);
    if (params?.fromDate) q.append('fromDate', params.fromDate);
    if (params?.toDate) q.append('toDate', params.toDate);
    if (params?.page) q.append('page', String(params.page));
    if (params?.limit) q.append('limit', String(params.limit));
    return apiRequest<any>(`/leaves/ccl${q.toString() ? `?${q.toString()}` : ''}`, { method: 'GET' });
  },
  getCCL: async (id: string) => apiRequest<any>(`/leaves/ccl/${id}`, { method: 'GET' }),
  applyCCL: async (data: { date: string; isHalfDay: boolean; halfDayType?: 'first_half' | 'second_half'; assignedBy: string; purpose: string; empNo?: string; employeeId?: string }) => {
    return apiRequest<any>('/leaves/ccl', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  processCCLAction: async (id: string, action: 'approve' | 'reject', comments?: string) => {
    return apiRequest<any>(`/leaves/ccl/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify({ action, comments }),
    });
  },
  cancelCCL: async (id: string, reason?: string) => {
    return apiRequest<any>(`/leaves/ccl/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Get leave conflicts for attendance date
  getLeaveConflicts: async (employeeNumber: string, date: string) => {
    return apiRequest<any>(`/leaves/conflicts?employeeNumber=${employeeNumber}&date=${date}`, {
      method: 'GET',
    });
  },

  // Revoke leave for attendance (full-day leave)
  revokeLeaveForAttendance: async (leaveId: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/revoke-for-attendance`, {
      method: 'POST',
    });
  },

  // Update leave for attendance (multi-day leave adjustments)
  updateLeaveForAttendance: async (leaveId: string, employeeNumber: string, date: string) => {
    return apiRequest<any>(`/leaves/${leaveId}/update-for-attendance`, {
      method: 'POST',
      body: JSON.stringify({ employeeNumber, date }),
    });
  },

  // ==========================================
  // OD (ON DUTY) MANAGEMENT
  // ==========================================

  // Get my ODs
  getMyODs: async (filters?: { status?: string; fromDate?: string; toDate?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/leaves/od/my${query}`, { method: 'GET' });
  },

  // Get all ODs (admin) - supports pagination, search, division, designation
  getODs: async (filters?: { status?: string; employeeId?: string | string[]; department?: string | string[]; division?: string | string[]; designation?: string | string[]; search?: string; placeVisited?: string; fromDate?: string; toDate?: string; page?: number; limit?: number; segment?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employeeId) params.append('employeeId', Array.isArray(filters.employeeId) ? filters.employeeId.join(',') : filters.employeeId);
    if (filters?.department) params.append('department', Array.isArray(filters.department) ? filters.department.join(',') : filters.department);
    if (filters?.division) params.append('division', Array.isArray(filters.division) ? filters.division.join(',') : filters.division);
    if (filters?.designation) params.append('designation', Array.isArray(filters.designation) ? filters.designation.join(',') : filters.designation);
    if (filters?.search) params.append('search', filters.search);
    if (filters?.placeVisited) params.append('placeVisited', filters.placeVisited);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    if (filters?.page != null) params.append('page', String(filters.page));
    if (filters?.limit != null) params.append('limit', String(filters.limit));
    if (filters?.segment) params.append('segment', filters.segment);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/leaves/od${query}`, { method: 'GET' });
  },

  // Get single OD
  getOD: async (id: string) => {
    return apiRequest<any>(`/leaves/od/${id}`, { method: 'GET' });
  },

  // Apply for OD
  applyOD: async (data: any) => {
    return apiRequest<any>('/leaves/od', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Update OD
  updateOD: async (id: string, data: any) => {
    return apiRequest<any>(`/leaves/od/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /** Append GPS trail points while OD is draft (continuous tracking). */
  appendODLocationTrail: async (
    id: string,
    body: {
      points: Array<{
        latitude: number;
        longitude: number;
        capturedAt?: string;
        address?: string;
        accuracy?: number;
        heading?: number;
        speed?: number;
        source?: 'web' | 'mobile';
      }>;
      client?: 'web' | 'mobile';
    }
  ) => {
    return apiRequest<any>(`/leaves/od/${id}/location-trail`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  
  // Check if date is holiday for an employee (OD specific); may include punch-based half/full for HOL/WO
  checkODHoliday: async (employeeId?: string, empNo?: string, date?: string) => {
    const q = new URLSearchParams();
    if (employeeId) q.append('employeeId', employeeId);
    if (empNo) q.append('empNo', empNo);
    if (date) q.append('date', date);
    return apiRequest<ODHolidayCheckResponse>(`/leaves/od/check-holiday?${q.toString()}`, { method: 'GET' });
  },

  // Cancel OD
  cancelOD: async (id: string, reason?: string) => {
    return apiRequest<any>(`/leaves/od/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Get pending OD approvals (supports pagination and filters)
  getPendingODApprovals: async (params?: { page?: number; limit?: number; search?: string; odType?: string; fromDate?: string; toDate?: string; department?: string | string[]; division?: string | string[]; designation?: string | string[] }) => {
    const q = new URLSearchParams();
    if (params?.page != null) q.append('page', String(params.page));
    if (params?.limit != null) q.append('limit', String(params.limit));
    if (params?.search) q.append('search', params.search);
    if (params?.odType) q.append('odType', params.odType);
    if (params?.fromDate) q.append('fromDate', params.fromDate);
    if (params?.toDate) q.append('toDate', params.toDate);
    if (params?.department) q.append('department', Array.isArray(params.department) ? params.department.join(',') : params.department);
    if (params?.division) q.append('division', Array.isArray(params.division) ? params.division.join(',') : params.division);
    if (params?.designation) q.append('designation', Array.isArray(params.designation) ? params.designation.join(',') : params.designation);
    const query = q.toString();
    return apiRequest<any>(`/leaves/od/pending-approvals${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  // Process OD action (approve/reject)
  processODAction: async (
    id: string,
    action: 'approve' | 'reject',
    comments?: string,
    options?: {
      classificationDecision?: 'full_day' | 'half_day';
      halfDayType?: 'first_half' | 'second_half' | null;
      consent?: boolean;
      acknowledgeAttendanceOverlap?: boolean;
    }
  ) => {
    return apiRequest<any>(`/leaves/od/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify({
        action,
        comments,
        classificationDecision: options?.classificationDecision,
        halfDayType: options?.halfDayType,
        consent: options?.consent,
        acknowledgeAttendanceOverlap: options?.acknowledgeAttendanceOverlap,
      }),
    });
  },

  // Revoke OD approval (workflow step reset; server enforces role rules, no time window)
  revokeODApproval: async (id: string, reason?: string) => {
    return apiRequest<any>(`/leaves/od/${id}/revoke`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Update OD outcome
  updateODOutcome: async (id: string, data: { actualOutcome?: string; actualExpense?: number }) => {
    return apiRequest<any>(`/leaves/od/${id}/outcome`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Delete OD
  deleteOD: async (id: string) => {
    return apiRequest<any>(`/leaves/od/${id}`, { method: 'DELETE' });
  },

  // ==========================================
  // DIVISION/DEPARTMENT MANAGEMENT
  // ==========================================



  // ==========================================
  // LEAVE/OD SETTINGS
  // ==========================================

  // Get leave/OD/CCL/complaint settings
  getLeaveSettings: async (type: 'leave' | 'od' | 'ccl' | 'complaint') => {
    return apiRequest<any>(`/leaves/settings/${type}`, { method: 'GET' });
  },

  // Save leave/OD/CCL/complaint settings
  saveLeaveSettings: async (type: 'leave' | 'od' | 'ccl' | 'complaint', data: any) => {
    return apiRequest<any>(`/leaves/settings/${type}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Update leave/OD/CCL/complaint settings (alias for saveLeaveSettings)
  updateLeaveSettings: async (type: 'leave' | 'od' | 'ccl' | 'complaint', data: any) => {
    return apiRequest<any>(`/leaves/settings/${type}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Get leave/OD/CCL/complaint types
  getLeaveTypes: async (type: 'leave' | 'od' | 'ccl' | 'complaint') => {
    return apiRequest<any>(`/leaves/types/${type}`, { method: 'GET' });
  },

  // ==========================================
  // RESIGNATION POLICY & REQUESTS
  // ==========================================
  getResignationSettings: async () => {
    return apiRequest<any>('/resignations/settings', { method: 'GET' });
  },
  saveResignationSettings: async (data: any) => {
    return apiRequest<any>('/resignations/settings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  createResignationRequest: async (data: { emp_no: string; leftDate: string; remarks?: string, requestType?: 'resignation' | 'termination' | 'obsconded' | 'absconded' }) => {
    return apiRequest<any>('/resignations', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getResignationPendingApprovals: async () => {
    return apiRequest<any>('/resignations/pending-approvals', { method: 'GET' });
  },
  approveResignationRequest: async (id: string, data: { action: 'approve' | 'reject'; comments?: string; newLeftDate?: string }) => {
    return apiRequest<any>(`/resignations/${id}/approve`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  getResignationRequests: async (params?: { emp_no?: string, requestType?: string }) => {
    const q = new URLSearchParams();
    if (params?.emp_no) q.append('emp_no', params.emp_no);
    if (params?.requestType) q.append('requestType', params.requestType);
    const queryString = q.toString() ? `?${q.toString()}` : '';
    return apiRequest<any>(`/resignations${queryString}`, { method: 'GET' });
  },
  updateResignationLWD: async (id: string, data: { newLeftDate: string; comments?: string }) => {
    return apiRequest<any>(`/resignations/${id}/lwd`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // ==========================================
  // PROMOTIONS & TRANSFERS
  // ==========================================
  getPromotionTransferSettings: async () => {
    return apiRequest<any>('/promotions-transfers/settings', { method: 'GET' });
  },
  savePromotionTransferSettings: async (data: { workflow?: any }) => {
    return apiRequest<any>('/promotions-transfers/settings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getPromotionTransferPayrollMonths: async (opts?: { count?: number; past?: number; future?: number }) => {
    const params = new URLSearchParams();
    if (opts?.past != null) params.append('past', String(opts.past));
    if (opts?.future != null) params.append('future', String(opts.future));
    if (opts?.count != null && !params.has('past') && !params.has('future')) {
      params.append('count', String(opts.count));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any[]>(`/promotions-transfers/payroll-months${qs}`, { method: 'GET' });
  },
  createPromotionTransferRequest: async (data: Record<string, unknown>) => {
    return apiRequest<any>('/promotions-transfers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getPromotionTransferPendingApprovals: async () => {
    return apiRequest<any>('/promotions-transfers/pending-approvals', { method: 'GET' });
  },
  getPromotionTransferRequests: async (params?: { emp_no?: string }) => {
    const q = new URLSearchParams();
    if (params?.emp_no) q.append('emp_no', params.emp_no);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return apiRequest<any>(`/promotions-transfers${qs}`, { method: 'GET' });
  },
  getPromotionTransferRequest: async (id: string) => {
    return apiRequest<any>(`/promotions-transfers/${id}`, { method: 'GET' });
  },
  promotionTransferAction: async (id: string, data: { action: 'approve' | 'reject'; comments?: string }) => {
    return apiRequest<any>(`/promotions-transfers/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  cancelPromotionTransferRequest: async (id: string, data: { comments?: string }) => {
    return apiRequest<any>(`/promotions-transfers/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  deletePromotionTransferRequest: async (id: string) => {
    return apiRequest<any>(`/promotions-transfers/${id}`, { method: 'DELETE' });
  },

  // ==========================================
  // LOAN & SALARY ADVANCE APIs
  // ==========================================

  // Get loan/salary advance settings
  getLoanSettings: async (type: 'loan' | 'salary_advance') => {
    return apiRequest<any>(`/loans/settings/${type}`, { method: 'GET' });
  },

  // Save loan/salary advance settings
  saveLoanSettings: async (type: 'loan' | 'salary_advance', data: any) => {
    return apiRequest<any>(`/loans/settings/${type}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Update loan/salary advance settings
  updateLoanSettings: async (type: 'loan' | 'salary_advance', data: any) => {
    return apiRequest<any>(`/loans/settings/${type}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getLoanWorkflow: async (type: 'loan' | 'salary_advance') => {
    return apiRequest<any>(`/loans/settings/${type}/workflow`, { method: 'GET' });
  },

  updateLoanWorkflow: async (type: 'loan' | 'salary_advance', workflow: any) => {
    return apiRequest<any>(`/loans/settings/${type}/workflow`, {
      method: 'PUT',
      body: JSON.stringify(workflow),
    });
  },



  // Get all loans
  getLoans: async (filters?: { status?: string; employeeId?: string; department?: string; requestType?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.department) params.append('department', filters.department);
    if (filters?.requestType) params.append('requestType', filters.requestType);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/loans${query}`, { method: 'GET' });
  },

  // Get loan report summary
  getLoanReportSummary: async (filters?: any) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.keys(filters).forEach(key => {
        if (filters[key] !== undefined && filters[key] !== null) {
          params.append(key, String(filters[key]));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/loans/reports/summary${query}`, { method: 'GET' });
  },

  // Export loans report (XLSX)
  exportLoanReport: async (filters?: any) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.keys(filters).forEach(key => {
        if (filters[key] !== undefined && filters[key] !== null) {
          params.append(key, String(filters[key]));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/loans/reports/export${query}`, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`
      }
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  // Export loans report (PDF)
  exportLoanReportPDF: async (filters?: any) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.keys(filters).forEach(key => {
        if (filters[key] !== undefined && filters[key] !== null) {
          params.append(key, String(filters[key]));
        }
      });
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await fetch(`${API_BASE_URL}/loans/reports/export-pdf${query}`, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`
      }
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  // Get my loans
  getMyLoans: async (filters?: { status?: string; requestType?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.requestType) params.append('requestType', filters.requestType);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/loans/my${query}`, { method: 'GET' });
  },

  // Get single loan
  getLoan: async (id: string) => {
    return apiRequest<any>(`/loans/${id}`, { method: 'GET' });
  },

  // Apply for loan/advance
  applyLoan: async (data: any) => {
    return apiRequest<any>('/loans', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Preview EMI, pre-EMI, and auto commence month for loan application form */
  getEmiApplicationPreview: async (params: {
    amount: number | string;
    duration: number | string;
    empNo?: string;
    employeeId?: string;
    interestStartPayrollMonth?: string;
  }) => {
    const q = new URLSearchParams();
    q.set('amount', String(params.amount));
    q.set('duration', String(params.duration));
    if (params.empNo) q.set('empNo', params.empNo);
    if (params.employeeId) q.set('employeeId', params.employeeId);
    if (params.interestStartPayrollMonth) q.set('interestStartPayrollMonth', params.interestStartPayrollMonth);
    return apiRequest<any>(`/loans/emi-application-preview?${q.toString()}`, { method: 'GET' });
  },

  // Attendance summary (last 6 months) for loan apply dialog
  getLoanApplicationAttendanceSummary: async (params: { employeeId: string; empNo: string }) => {
    const q = new URLSearchParams();
    q.set('employeeId', params.employeeId);
    q.set('empNo', params.empNo);
    return apiRequest<any>(`/loans/attendance-summary-for-application?${q.toString()}`, { method: 'GET' });
  },

  // Update loan/advance
  updateLoan: async (id: string, data: any) => {
    return apiRequest<any>(`/loans/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  correctLoanRepayment: async (
    id: string,
    data: {
      totalPaid?: number;
      installmentsPaid?: number;
      remainingBalance?: number;
      totalInstallments?: number;
      remarks?: string;
      changeReason: string;
    }
  ) => {
    return apiRequest<any>(`/loans/${id}/repayment-correction`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Get pending approvals
  getPendingLoanApprovals: async () => {
    return apiRequest<any>('/loans/pending-approvals', { method: 'GET' });
  },

  // Process loan action (approve/reject/forward)
  processLoanAction: async (id: string, payload: any) => {
    return apiRequest<any>(`/loans/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  // Cancel loan
  cancelLoan: async (id: string, reason?: string) => {
    return apiRequest<any>(`/loans/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Disburse loan
  disburseLoan: async (id: string, data: {
    disbursementMethod?: string;
    transactionReference?: string;
    remarks?: string;
    firstDeductionPayrollMonth?: string;
  }) => {
    return apiRequest<any>(`/loans/${id}/disburse`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Record EMI payment
  payEMI: async (id: string, data: { amount: number; paymentDate?: string; remarks?: string; payrollCycle?: string }) => {
    return apiRequest<any>(`/loans/${id}/pay-emi`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Record advance deduction
  payAdvance: async (id: string, data: { amount: number; paymentDate?: string; remarks?: string; payrollCycle?: string }) => {
    return apiRequest<any>(`/loans/${id}/pay-advance`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Get transaction history
  getLoanTransactions: async (id: string) => {
    return apiRequest<any>(`/loans/${id}/transactions`, { method: 'GET' });
  },

  // Get early settlement preview
  getSettlementPreview: async (id: string, settlementDate?: string) => {
    const query = settlementDate ? `?settlementDate=${settlementDate}` : '';
    return apiRequest<any>(`/loans/${id}/settlement-preview${query}`, { method: 'GET' });
  },

  // Get loans where current user is a guarantor
  getGuarantorRequests: async () => {
    return apiRequest<any>('/loans/guarantor-requests', { method: 'GET' });
  },

  // Process guarantor action (accept/reject)
  processGuarantorAction: async (loanId: string, action: 'accepted' | 'rejected', remarks?: string) => {
    return apiRequest<any>(`/loans/${loanId}/guarantor-action`, {
      method: 'PUT',
      body: JSON.stringify({ action, remarks }),
    });
  },

  addLoanGuarantors: async (loanId: string, guarantorIds: string[]) => {
    return apiRequest<any>(`/loans/${loanId}/guarantors`, {
      method: 'PUT',
      body: JSON.stringify({ guarantorIds }),
    });
  },

  getGuarantorCandidates: async (params?: {
    search?: string;
    limit?: number;
    loanId?: string;
    applicantEmployeeId?: string;
    requestType?: 'loan' | 'salary_advance';
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.append('search', params.search);
    if (params?.limit) qs.append('limit', String(params.limit));
    if (params?.loanId) qs.append('loanId', params.loanId);
    if (params?.applicantEmployeeId) qs.append('applicantEmployeeId', params.applicantEmployeeId);
    if (params?.requestType) qs.append('requestType', params.requestType);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<any>(`/loans/guarantor-candidates${query}`, { method: 'GET' });
  },

  // Add leave/OD/CCL/complaint type
  addLeaveType: async (type: 'leave' | 'od' | 'ccl' | 'complaint', data: any) => {
    return apiRequest<any>(`/leaves/types/${type}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },



  // Initialize default settings
  initializeLeaveSettings: async () => {
    return apiRequest<any>('/leaves/settings/initialize', { method: 'POST' });
  },

  // ==========================================
  // GENERAL COMPLAINTS (maintenance database)
  // ==========================================
  getGeneralComplaintCategories: async () => {
    return apiRequest<{
      all: Array<{ id: number; name: string; description?: string | null; parent_id?: number | null; requires_approval?: boolean }>;
      categories: Array<{ id: number; name: string; description?: string | null; parent_id?: number | null; requires_approval?: boolean }>;
      subCategoriesByParent: Record<string, Array<{ id: number; name: string; description?: string | null; parent_id?: number | null }>>;
    }>('/general-complaints/categories', { method: 'GET' });
  },
  getGeneralComplaints: async (filters: { status?: string; search?: string; page?: number; limit?: number } = {}) => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') query.set(key, String(value));
    });
    const suffix = query.toString();
    return apiRequest<{
      complaints: GeneralComplaint[];
      pagination: { total: number; page: number; limit: number; totalPages: number };
      stats: { total: number; pending: number; in_progress: number; completed: number; cancelled: number };
    }>(`/general-complaints/my${suffix ? `?${suffix}` : ''}`, { method: 'GET' });
  },
  getGeneralComplaint: async (id: string | number) => {
    return apiRequest<GeneralComplaint>(`/general-complaints/${encodeURIComponent(String(id))}`, { method: 'GET' });
  },
  createGeneralComplaint: async (data: {
    title: string;
    description?: string;
    category_id: number;
    sub_category_id?: number | null;
    college_id?: number | null;
    college_name?: string;
    block_no?: string;
    floor_no?: string;
    room_no?: string;
    photo_url?: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
  }) => {
    return apiRequest<{ id: number; complaint_number: string; status: string }>('/general-complaints', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  addGeneralComplaintComment: async (id: string | number, comment: string) => {
    return apiRequest<any>(`/general-complaints/${encodeURIComponent(String(id))}/comments`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  },
  submitGeneralComplaintFeedback: async (id: string | number, isSatisfied: boolean, comment?: string) => {
    return apiRequest<any>(`/general-complaints/${encodeURIComponent(String(id))}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ is_satisfied: isSatisfied, comment }),
    });
  },

  // ==========================================
  // COMPLAINTS MODULE
  // ==========================================
  applyComplaint: async (data: { employeeId?: string; empNo?: string; complaintType: string; imageUrl?: string; remarks: string }) => {
    return apiRequest<any>('/complaints', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getMyComplaints: async () => {
    return apiRequest<any>('/complaints/my', { method: 'GET' });
  },
  getPendingComplaintApprovals: async () => {
    return apiRequest<any>('/complaints/pending-approvals', { method: 'GET' });
  },
  getComplaints: async () => {
    return apiRequest<any>('/complaints', { method: 'GET' });
  },
  getComplaintDetails: async (id: string) => {
    return apiRequest<any>(`/complaints/${id}`, { method: 'GET' });
  },
  processComplaintAction: async (id: string, action: 'approve' | 'reject', comments: string) => {
    return apiRequest<any>(`/complaints/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify({ action, comments }),
    });
  },
  cancelComplaint: async (id: string) => {
    return apiRequest<any>(`/complaints/${id}/cancel`, {
      method: 'PUT',
    });
  },

  // ==========================================
  // EARNED LEAVE (EL)
  // ==========================================

  // Trigger bulk EL update for all employees for a given payroll month/year
  updateAllEL: async (payload: { month?: number; year?: number }) => {
    return apiRequest<any>('/leaves/earned/update-all', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Attendance
  // Monthly Summary
  getMonthlySummary: async (employeeId?: string, month?: string, year?: number, monthNumber?: number) => {
    const params = new URLSearchParams();
    if (month) params.append('month', month);
    if (year) params.append('year', String(year));
    if (monthNumber) params.append('monthNumber', String(monthNumber));
    const query = params.toString() ? `?${params.toString()}` : '';
    const endpoint = employeeId ? `/attendance/monthly-summary/${employeeId}${query}` : `/attendance/monthly-summary${query}`;
    return apiRequest<any>(endpoint, { method: 'GET' });
  },

  calculateMonthlySummary: async (employeeId: string, year?: number, monthNumber?: number) => {
    return apiRequest<any>(`/attendance/monthly-summary/calculate/${employeeId}`, {
      method: 'POST',
      body: JSON.stringify({ year, monthNumber }),
    });
  },

  calculateAllMonthlySummaries: async (year?: number, monthNumber?: number) => {
    return apiRequest<any>('/attendance/monthly-summary/calculate-all', {
      method: 'POST',
      body: JSON.stringify({ year, monthNumber }),
    });
  },

  getAttendanceCalendar: async (employeeNumber: string, year?: number, month?: number) => {
    const params = new URLSearchParams();
    params.append('employeeNumber', employeeNumber);
    if (year) params.append('year', String(year));
    if (month) params.append('month', String(month));
    return apiRequest<any>(`/attendance/calendar?${params.toString()}`, { method: 'GET' });
  },

  getAttendanceList: async (employeeNumber: string, startDate?: string, endDate?: string, page?: number, limit?: number) => {
    const params = new URLSearchParams();
    params.append('employeeNumber', employeeNumber);
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    if (page) params.append('page', String(page));
    if (limit) params.append('limit', String(limit));
    return apiRequest<any>(`/attendance/list?${params.toString()}`, { method: 'GET' });
  },

  getAttendanceDetail: async (employeeNumber: string, date: string) => {
    const params = new URLSearchParams();
    params.append('employeeNumber', employeeNumber);
    params.append('date', date);
    return apiRequest<any>(`/attendance/detail?${params.toString()}`, { method: 'GET' });
  },

  getEmployeesWithAttendance: async (date?: string, page?: number, limit?: number) => {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    if (page != null) params.append('page', String(page));
    if (limit != null) params.append('limit', String(limit));
    const q = params.toString();
    return apiRequest<any>(`/attendance/employees${q ? `?${q}` : ''}`, { method: 'GET' });
  },

  getMonthlyAttendance: async (
    year: number,
    month: number,
    filters?: {
      page?: number;
      limit?: number;
      search?: string;
      divisionId?: string;
      departmentId?: string;
      designationId?: string;
      startDate?: string;
      endDate?: string;
      mode?: 'complete' | 'present_absent' | 'in_out' | 'leaves' | 'od' | 'ot';
    }
  ) => {
    const params = new URLSearchParams();
    params.append('year', String(year));
    params.append('month', String(month));

    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    if (filters?.search) params.append('search', filters.search);
    if (filters?.divisionId) params.append('divisionId', filters.divisionId);
    if (filters?.departmentId) params.append('departmentId', filters.departmentId);
    if (filters?.designationId) params.append('designationId', filters.designationId);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.mode) params.append('mode', filters.mode);

    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/attendance/monthly${query}`, {
      method: 'GET',
    });
  },

  getMonthlySummaryContributions: async (employeeId: string, year: number, month: number) => {
    const params = new URLSearchParams({
      employeeId,
      year: String(year),
      month: String(month),
    });
    return apiRequest<{ contributingDates: Record<string, unknown> | null; emp_no?: string; month?: string }>(
      `/attendance/monthly/summary-detail?${params.toString()}`,
      { method: 'GET' }
    );
  },

  downloadMonthlyAttendanceExport: async (filters: {
    year: number;
    month: number;
    search?: string;
    divisionId?: string;
    departmentId?: string;
    designationId?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const params = new URLSearchParams();
    params.append('year', String(filters.year));
    params.append('month', String(filters.month));
    if (filters.search) params.append('search', filters.search);
    if (filters.divisionId) params.append('divisionId', filters.divisionId);
    if (filters.departmentId) params.append('departmentId', filters.departmentId);
    if (filters.designationId) params.append('designationId', filters.designationId);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/attendance/monthly/export?${params.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      let message = 'Failed to export attendance';
      try {
        const body = await res.json();
        message = body.message || message;
      } catch {
        /* binary error body */
      }
      throw new Error(message);
    }

    const blob = await res.blob();
    const monthStr = `${filters.year}-${String(filters.month).padStart(2, '0')}`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance_${monthStr}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return { success: true };
  },

  // Attendance Settings
  getAttendanceSettings: async () => {
    return apiRequest<any>('/attendance/settings', { method: 'GET' });
  },

  updateAttendanceSettings: async (data: any) => {
    return apiRequest<any>('/attendance/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Attendance Upload
  uploadAttendanceExcel: async (file: File) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);

    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/attendance/upload`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Upload failed');
    }
    return data;
  },

  downloadAttendanceTemplate: async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/upload/template`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`,
      },
    });
    if (!response.ok) throw new Error('Failed to download template');
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'attendance_template.xlsx';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  getScopedShiftData: async () => {
    return apiRequest<{
      divisions: Division[];
      departments: Department[];
      designations: Designation[];
    }>('/shifts/scoped', { method: 'GET' });
  },

  // Confused Shifts
  getConfusedShifts: async (filters?: { status?: string; startDate?: string; endDate?: string; department?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.department) params.append('department', filters.department);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/shifts/confused${query}`, { method: 'GET' });
  },

  getConfusedShift: async (id: string) => {
    return apiRequest<any>(`/shifts/confused/${id}`, { method: 'GET' });
  },

  resolveConfusedShift: async (id: string, shiftId: string, comments?: string) => {
    return apiRequest<any>(`/shifts/confused/${id}/resolve`, {
      method: 'PUT',
      body: JSON.stringify({ shiftId, comments }),
    });
  },

  dismissConfusedShift: async (id: string, comments?: string) => {
    return apiRequest<any>(`/shifts/confused/${id}/dismiss`, {
      method: 'PUT',
      body: JSON.stringify({ comments }),
    });
  },

  autoAssignConfusedShift: async (id: string) => {
    return apiRequest<any>(`/shifts/confused/${id}/auto-assign`, {
      method: 'PUT',
    });
  },

  autoAssignAllConfusedShifts: async () => {
    return apiRequest<any>('/shifts/confused/auto-assign-all', {
      method: 'PUT',
    });
  },

  getConfusedShiftStats: async () => {
    return apiRequest<any>('/shifts/confused/stats', { method: 'GET' });
  },

  // Attendance audits (pre-payroll validation)
  getAttendanceAuditTypes: async () => {
    return apiRequest<any>('/attendance/audit/types', { method: 'GET' });
  },

  runAttendanceAudit: async (payload: {
    type: string;
    month: string;
    divisionIds?: string[];
    departmentIds?: string[];
    empNos?: string;
    onlyMismatches?: boolean;
    limit?: number;
  }) => {
    return apiRequest<any>('/attendance/audit/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAttendanceAuditCompare: async (employeeId: string, month: string) => {
    const params = new URLSearchParams({ employeeId, month });
    return apiRequest<any>(`/attendance/audit/compare?${params.toString()}`, { method: 'GET' });
  },

  getAttendanceAuditOverview: async (params: {
    month: string;
    divisionIds?: string[];
    departmentIds?: string[];
    empNos?: string;
    onlyIssues?: boolean;
    limit?: number;
    page?: number;
  }) => {
    const q = new URLSearchParams({ month: params.month });
    if (params.divisionIds?.length) q.set('divisionIds', params.divisionIds.join(','));
    if (params.departmentIds?.length) q.set('departmentIds', params.departmentIds.join(','));
    if (params.empNos) q.set('empNos', params.empNos);
    if (params.onlyIssues === false) q.set('onlyIssues', '0');
    if (params.limit != null) q.set('limit', String(params.limit));
    if (params.page != null) q.set('page', String(params.page));
    return apiRequest<any>(`/attendance/audit/overview?${q.toString()}`, { method: 'GET' });
  },

  // Pre-Scheduled Shifts
  getPreScheduledShifts: async (filters?: { employeeNumber?: string; startDate?: string; endDate?: string; shiftId?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.employeeNumber) params.append('employeeNumber', filters.employeeNumber);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.shiftId) params.append('shiftId', filters.shiftId);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/shifts/pre-schedule${query}`, { method: 'GET' });
  },

  createPreScheduledShift: async (data: { employeeNumber: string; shiftId: string; date: string; notes?: string }) => {
    return apiRequest<any>('/shifts/pre-schedule', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  bulkCreatePreScheduledShifts: async (schedules: Array<{ employeeNumber: string; shiftId: string; date: string; notes?: string }>) => {
    return apiRequest<any>('/shifts/pre-schedule/bulk', {
      method: 'POST',
      body: JSON.stringify({ schedules }),
    });
  },

  updatePreScheduledShift: async (id: string, data: { shiftId?: string; notes?: string }) => {
    return apiRequest<any>(`/shifts/pre-schedule/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deletePreScheduledShift: async (id: string) => {
    return apiRequest<any>(`/shifts/pre-schedule/${id}`, { method: 'DELETE' });
  },

  // Shift Sync
  syncShifts: async (
    optionsOrStartDate?: {
      startDate?: string;
      endDate?: string;
      employeeNumber?: string;
      search?: string;
      divisionId?: string;
      departmentId?: string;
      designationId?: string;
    } | string,
    endDate?: string,
    employeeNumber?: string
  ) => {
    let bodyData: any = {};
    if (typeof optionsOrStartDate === 'object' && optionsOrStartDate !== null) {
      bodyData = optionsOrStartDate;
    } else {
      bodyData = { startDate: optionsOrStartDate, endDate, employeeNumber };
    }
    return apiRequest<any>('/shifts/sync', {
      method: 'POST',
      body: JSON.stringify(bodyData),
    });
  },

  // ==========================================
  // OVERTIME (OT) APIs
  // ==========================================

  // Get OT requests
  getOTRequests: async (filters?: {
    employeeId?: string;
    employeeNumber?: string;
    date?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.employeeNumber) params.append('employeeNumber', filters.employeeNumber);
    if (filters?.date) params.append('date', filters.date);
    if (filters?.status) params.append('status', filters.status);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.page != null) params.append('page', String(filters.page));
    if (filters?.limit != null) params.append('limit', String(filters.limit));
    return apiRequest<any>(`/ot?${params.toString()}`);
  },

  // Get single OT request
  getOTRequest: async (id: string) => {
    return apiRequest<any>(`/ot/${id}`);
  },

  // Create OT request
  createOT: async (data: { employeeId: string; employeeNumber: string; date: string; otOutTime: string; shiftId?: string; manuallySelectedShiftId?: string; comments?: string; photoEvidence?: any; geoLocation?: any }) => {
    return apiRequest<any>('/ot', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Approve OT request
  approveOT: async (id: string) => {
    return apiRequest<any>(`/ot/${id}/approve`, {
      method: 'PUT',
    });
  },

  // Reject OT request
  rejectOT: async (id: string, reason?: string) => {
    return apiRequest<any>(`/ot/${id}/reject`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Check ConfusedShift for employee date
  checkConfusedShift: async (employeeNumber: string, date: string) => {
    return apiRequest<any>(`/ot/check-confused/${employeeNumber}/${date}`);
  },

  // Convert extra hours from attendance to OT
  convertExtraHoursToOT: async (data: { employeeId: string; employeeNumber: string; date: string }) => {
    return apiRequest<any>('/ot/convert-from-attendance', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // ==========================================
  // PERMISSION APIs
  // ==========================================

  // Get permission requests
  getPermissions: async (filters?: {
    employeeId?: string;
    employeeNumber?: string;
    date?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.employeeNumber) params.append('employeeNumber', filters.employeeNumber);
    if (filters?.date) params.append('date', filters.date);
    if (filters?.status) params.append('status', filters.status);
    if (filters?.startDate) params.append('startDate', filters.startDate);
    if (filters?.endDate) params.append('endDate', filters.endDate);
    if (filters?.page != null) params.append('page', String(filters.page));
    if (filters?.limit != null) params.append('limit', String(filters.limit));
    return apiRequest<any>(`/permissions?${params.toString()}`);
  },

  // Get single permission request
  getPermission: async (id: string) => {
    return apiRequest<any>(`/permissions/${id}`);
  },

  // Create permission request
  createPermission: async (data: {
    employeeId: string;
    employeeNumber: string;
    date: string;
    permissionStartTime?: string;
    permissionEndTime?: string;
    purpose: string;
    comments?: string;
    photoEvidence?: any;
    geoLocation?: any;
    permissionType?: 'mid_shift' | 'late_in' | 'early_out';
    permittedEdgeTime?: string;
  }) => {
    return apiRequest<any>('/permissions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Approve permission request
  approvePermission: async (id: string) => {
    return apiRequest<any>(`/permissions/${id}/approve`, {
      method: 'PUT',
    });
  },

  // Reject permission request
  rejectPermission: async (id: string, reason?: string) => {
    return apiRequest<any>(`/permissions/${id}/reject`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  getPermissionQR: async (id: string) => {
    return apiRequest<any>(`/permissions/${id}/qr`);
  },



  // Get outpass by QR code (public - no auth required)
  getOutpassByQR: async (qrCode: string) => {
    // Public endpoint - don't send auth token
    const url = `${API_BASE_URL}/permissions/outpass/${qrCode}`;
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          message: data.message || 'An error occurred',
          error: data.error || data.message || `HTTP ${response.status}`,
        };
      }

      return {
        success: true,
        ...data,
      };
    } catch (error) {
      console.error(`[API Error] GET ${url}`, error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Network error occurred',
        error: error instanceof Error ? error.message : 'Network error occurred',
      };
    }
  },

  // Update inTime for attendance
  updateAttendanceInTime: async (employeeNumber: string, date: string, inTime: string, shiftRecordId?: string) => {
    return apiRequest<any>(`/attendance/${employeeNumber}/${date}/intime`, {
      method: 'PUT',
      body: JSON.stringify({ inTime, shiftRecordId }),
    });
  },

  // Update outTime for attendance
  updateAttendanceOutTime: async (employeeNumber: string, date: string, outTime: string, shiftRecordId?: string) => {
    return apiRequest<any>(`/attendance/${employeeNumber}/${date}/outtime`, {
      method: 'PUT',
      body: JSON.stringify({ outTime, shiftRecordId }),
    });
  },

  // Get available shifts for an employee
  getAvailableShifts: async (employeeNumber: string, date: string) => {
    return apiRequest<any>(`/attendance/${employeeNumber}/${date}/available-shifts`, {
      method: 'GET',
    });
  },

  // Assign shift to attendance record
  assignShiftToAttendance: async (employeeNumber: string, date: string, shiftId: string, shiftRecordId?: string) => {
    return apiRequest<any>(`/attendance/${employeeNumber}/${date}/shift`, {
      method: 'PUT',
      body: JSON.stringify({ shiftId, shiftRecordId }),
    });
  },

  // Allowances & Deductions
  getAllAllowancesDeductions: async (category?: 'allowance' | 'deduction', isActive?: boolean) => {
    const params = new URLSearchParams();
    if (category) params.append('category', category);
    if (isActive !== undefined) params.append('isActive', String(isActive));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any[]>(`/allowances-deductions${query}`, { method: 'GET' });
  },

  getAllowances: async (isActive?: boolean) => {
    const query = isActive !== undefined ? `?isActive=${isActive}` : '';
    return apiRequest<any[]>(`/allowances-deductions/allowances${query}`, { method: 'GET' });
  },

  getDeductions: async (isActive?: boolean) => {
    const query = isActive !== undefined ? `?isActive=${isActive}` : '';
    return apiRequest<any[]>(`/allowances-deductions/deductions${query}`, { method: 'GET' });
  },

  getAllowanceDeduction: async (id: string) => {
    return apiRequest<any>(`/allowances-deductions/${id}`, { method: 'GET' });
  },

  createAllowanceDeduction: async (data: {
    name: string;
    category: 'allowance' | 'deduction';
    description?: string;
    globalRule: {
      type: 'fixed' | 'percentage';
      amount?: number;
      percentage?: number;
      percentageBase?: 'basic' | 'gross';
      minAmount?: number | null;
      maxAmount?: number | null;
    };
    isActive?: boolean;
  }) => {
    return apiRequest<any>('/allowances-deductions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateAllowanceDeduction: async (id: string, data: {
    name?: string;
    description?: string;
    globalRule?: {
      type: 'fixed' | 'percentage';
      amount?: number;
      percentage?: number;
      percentageBase?: 'basic' | 'gross';
      minAmount?: number | null;
      maxAmount?: number | null;
    };
    isActive?: boolean;
  }) => {
    return apiRequest<any>(`/allowances-deductions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  addOrUpdateDepartmentRule: async (id: string, data: {
    divisionId?: string;
    departmentId: string;
    type: 'fixed' | 'percentage';
    amount?: number;
    percentage?: number;
    percentageBase?: 'basic' | 'gross';
    minAmount?: number | null;
    maxAmount?: number | null;
    basedOnPresentDays?: boolean;
  }) => {
    return apiRequest<any>(`/allowances-deductions/${id}/department-rule`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  removeDepartmentRule: async (id: string, deptId: string, divisionId?: string) => {
    const url = divisionId
      ? `/allowances-deductions/${id}/department-rule/${deptId}?divisionId=${encodeURIComponent(divisionId)}`
      : `/allowances-deductions/${id}/department-rule/${deptId}`;
    return apiRequest<void>(url, {
      method: 'DELETE',
    });
  },

  getResolvedRule: async (id: string, deptId: string) => {
    return apiRequest<any>(`/allowances-deductions/${id}/resolved/${deptId}`, { method: 'GET' });
  },

  deleteAllowanceDeduction: async (id: string) => {
    return apiRequest<void>(`/allowances-deductions/${id}`, { method: 'DELETE' });
  },

  // Overtime Settings
  // Overtime Settings
  getOvertimeSettings: async () => {
    return apiRequest<any>('/ot/settings', { method: 'GET' });
  },

  saveOvertimeSettings: async (data: {
    payPerHour?: number;
    multiplier?: number;
    minOTHours?: number;
    roundingMinutes?: number;
    recognitionMode?: string;
    thresholdHours?: number | null;
    roundUpIfFractionMinutesGte?: number | null;
    otHourRanges?: Array<{
      minMinutes: number;
      maxMinutes: number;
      creditedMinutes: number;
      label?: string;
    }>;
    autoCreateOtRequest?: boolean;
    defaultWorkingHoursPerDay?: number;
    allowBackdated?: boolean;
    maxBackdatedDays?: number;
    allowFutureDated?: boolean;
    maxAdvanceDays?: number;
    workflow?: any;
  }) => {
    return apiRequest<any>('/ot/settings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  previewOTExtraHours: async (params: { employeeId: string; employeeNumber: string; date: string }) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest<any>(`/ot/preview-extra-hours?${q}`, { method: 'GET' });
  },

  simulateOtHoursPolicy: async (body: {
    rawHours: number;
    departmentId?: string;
    divisionId?: string;
    policy?: Record<string, unknown>;
  }) => {
    return apiRequest<any>('/ot/simulate-hours-policy', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  // Payroll
  calculatePayroll: async (
    employeeId: string,
    month: string,
    query: string = '',
    arrears?: Array<{ id: string; amount: number; employeeId?: string }>,
    deductions?: Array<{ id: string; amount: number; employeeId?: string }>
  ) => {
    const path = `/payroll/calculate${query || ''}`;
    const formattedArrears = arrears?.map((a) => ({ arrearId: a.id, amount: a.amount, employeeId: a.employeeId })) || [];
    const formattedDeductions = deductions?.map((d) => ({ deductionId: d.id, amount: d.amount, employeeId: d.employeeId })) || [];
    return apiRequest<any>(path, {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        month,
        arrears: formattedArrears,
        deductions: formattedDeductions,
      }),
    });
  },

  calculatePayrollBulk: async (data: {
    month: string;
    divisionId?: string;
    departmentId?: string;
    /** Same search as Pay Register list (Enter in search box); limits bulk calculate to matching emp_no/name/dept/etc. */
    search?: string;
    employeeGroupId?: string;
    strategy?: string;
    preview?: boolean;
    /** Per-employee arrears (employeeId required); same semantics as single calculate body.arrears */
    arrears?: Array<{ arrearId: string; amount: number; employeeId: string }>;
    /** Per-employee manual deductions (employeeId required); same as single calculate body.deductions */
    deductions?: Array<{ deductionId: string; amount: number; employeeId: string }>;
  }) => {
    return apiRequest<any>('/payroll/bulk-calculate', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  exportPayrollExcel: async (params: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    status?: string;
    search?: string;
    employeeIds?: string[];
    strategy?: 'new' | 'legacy' | 'dynamic';
  }) => {
    const query = new URLSearchParams();
    query.append('month', params.month);
    if (params.departmentId) query.append('departmentId', params.departmentId);
    if (params.divisionId) query.append('divisionId', params.divisionId);
    if (params.designationId) query.append('designationId', params.designationId);
    if (params.employee_group_id) query.append('employee_group_id', params.employee_group_id);
    if (params.status) query.append('status', params.status);
    if (params.search) query.append('search', params.search);
    if (params.employeeIds && params.employeeIds.length > 0) {
      query.append('employeeIds', params.employeeIds.join(','));
    }
    if (params.strategy) {
      query.append('strategy', params.strategy);
    }

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/payroll/export?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || 'Failed to export payroll');
    }

    const blob = await response.blob();
    return blob;
  },

  getPayrollRecord: async (employeeId: string, month: string) => {
    return apiRequest<any>(`/payroll/${employeeId}/${month}`, { method: 'GET' });
  },

  getPayslip: async (employeeId: string, month: string) => {
    return apiRequest<any>(`/payroll/payslip/${employeeId}/${month}`, { method: 'GET' });
  },

  getPayrollRecords: async (params: {
    month?: string;
    employeeId?: string;
    departmentId?: string;
    divisionId?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) => {
    const queryParams = new URLSearchParams();
    if (params.month) queryParams.append('month', params.month);
    if (params.employeeId) queryParams.append('employeeId', params.employeeId);
    if (params.departmentId) queryParams.append('departmentId', params.departmentId);
    if (params.divisionId) queryParams.append('divisionId', params.divisionId);
    if (params.status) queryParams.append('status', params.status);
    if (params.page) queryParams.append('page', String(params.page));
    if (params.limit) queryParams.append('limit', String(params.limit));
    const query = queryParams.toString();
    return apiRequest<{
      success: boolean;
      data?: unknown[];
      count?: number;
      total?: number;
      hasMore?: boolean;
      page?: number;
      message?: string;
    }>(`/payroll${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  releasePayslips: async (body: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    recordIds?: string[];
  }) => {
    return apiRequest<{
      success: boolean;
      count?: number;
      modifiedCount?: number;
      message?: string;
      stats?: {
        total: number;
        alreadyReleased: number;
        pendingRelease: number;
        batchNotReady: number;
        noBatch: number;
        notEligible: number;
        newlyReleased?: number;
      };
    }>(
      '/payroll/release',
      { method: 'PUT', body: JSON.stringify(body) }
    );
  },

  /** Paysheet table data: headers + rows from config output columns (same as Excel export). secondSalary=1 uses saved 2nd salary records (same columns as 2nd salary Excel export). */
  /** Excel: sheets Regular, 2nd salary, Comparison (paired columns + Δ Net). */
  exportPaysheetBundleExcel: async (params: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    status?: string;
    search?: string;
    employeeIds?: string[];
    /** combined = single table; by_department = division/department sections */
    format?: 'combined' | 'by_department';
  }) => {
    const queryParams = new URLSearchParams();
    queryParams.append('month', params.month);
    if (params.format) queryParams.append('format', params.format);
    if (params.departmentId) queryParams.append('departmentId', params.departmentId);
    if (params.divisionId) queryParams.append('divisionId', params.divisionId);
    if (params.designationId) queryParams.append('designationId', params.designationId);
    if (params.employee_group_id) queryParams.append('employee_group_id', params.employee_group_id);
    if (params.status) queryParams.append('status', params.status);
    if (params.search) queryParams.append('search', params.search);
    if (params.employeeIds?.length) queryParams.append('employeeIds', params.employeeIds.join(','));
    const query = queryParams.toString();
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`${API_BASE_URL}/payroll/paysheet/export-bundle?${query}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || 'Failed to export paysheet bundle');
    }
    return response.blob();
  },

  getPaysheetData: async (params: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    status?: string;
    search?: string;
    employeeIds?: string[];
    source?: 'existing' | 'calculate';
    secondSalary?: boolean;
  }) => {
    const queryParams = new URLSearchParams();
    if (params.month) queryParams.append('month', params.month);
    if (params.departmentId) queryParams.append('departmentId', params.departmentId);
    if (params.divisionId) queryParams.append('divisionId', params.divisionId);
    if (params.designationId) queryParams.append('designationId', params.designationId);
    if (params.employee_group_id) queryParams.append('employee_group_id', params.employee_group_id);
    if (params.status) queryParams.append('status', params.status);
    if (params.search) queryParams.append('search', params.search);
    if (params.employeeIds?.length) queryParams.append('employeeIds', params.employeeIds.join(','));
    if (params.source) queryParams.append('source', params.source);
    if (params.secondSalary) queryParams.append('secondSalary', '1');
    const query = queryParams.toString();
    return apiRequest<{
      headers: string[];
      rows: Record<string, unknown>[];
      paysheetModification?: PaysheetModificationSettings;
    }>(`/payroll/paysheet${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  getPaysheetModificationSettings: async () => {
    return apiRequest<{ success: boolean; data: PaysheetModificationSettings }>(
      '/payroll/paysheet-modification/settings',
      { method: 'GET' }
    );
  },

  listPaysheetAdjustments: async (params?: { month?: string; status?: string; payrollBatchId?: string }) => {
    const queryParams = new URLSearchParams();
    if (params?.month) queryParams.append('month', params.month);
    if (params?.status) queryParams.append('status', params.status);
    if (params?.payrollBatchId) queryParams.append('payrollBatchId', params.payrollBatchId);
    const query = queryParams.toString();
    return apiRequest<PaysheetAdjustmentRequest[]>(
      `/payroll/paysheet-adjustments${query ? `?${query}` : ''}`,
      { method: 'GET' }
    );
  },

  createPaysheetAdjustment: async (body: {
    payrollRecordId: string;
    columnHeader: string;
    fieldPath: string;
    proposedValue: number;
    reason: string;
  }) => {
    return apiRequest<PaysheetAdjustmentRequest>('/payroll/paysheet-adjustments', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  approvePaysheetAdjustment: async (id: string, comments?: string) => {
    return apiRequest<PaysheetAdjustmentRequest>(
      `/payroll/paysheet-adjustments/${id}/approve`,
      { method: 'POST', body: JSON.stringify({ comments: comments || '' }) }
    );
  },

  rejectPaysheetAdjustment: async (id: string, comments?: string) => {
    return apiRequest<PaysheetAdjustmentRequest>(
      `/payroll/paysheet-adjustments/${id}/reject`,
      { method: 'POST', body: JSON.stringify({ comments: comments || '' }) }
    );
  },

  /** Pay-cycle aware default month (previous completed period vs today in IST). */
  getPaysheetDefaultMonth: async () => {
    return apiRequest<{ month: string; containingMonth: string }>(
      '/payroll/paysheet/default-month',
      { method: 'GET' }
    );
  },

  getPayrollById: async (payrollId: string) => {
    return apiRequest<PayrollRecordResponse>(`/payroll/record/${payrollId}`, { method: 'GET' });
  },

  getPayrollConfig: async () => {
    return apiRequest<{ success: boolean; data: PayrollConfig }>('/payroll/config', { method: 'GET' });
  },

  putPayrollConfig: async (body: {
    enabled?: boolean;
    steps?: PayrollConfigStep[];
    outputColumns?: PayrollOutputColumn[];
    statutoryProratePaidDaysColumnHeader?: string;
    statutoryProrateTotalDaysColumnHeader?: string;
    professionTaxSlabEarningsColumnHeader?: string;
    loanAdvancePayableColumnHeader?: string;
    allowPaysheetModification?: boolean;
  }) => {
    return apiRequest<{ success: boolean; data: PayrollConfig }>('/payroll/config', { method: 'PUT', body: JSON.stringify(body) });
  },

  getStatutoryConfig: async () => {
    return apiRequest<StatutoryDeductionConfig>('/payroll/statutory-config', { method: 'GET' });
  },
  putStatutoryConfig: async (body: { esi?: Partial<StatutoryESI>; pf?: Partial<StatutoryPF>; professionTax?: Partial<StatutoryProfessionTax> }) => {
    return apiRequest<StatutoryDeductionConfig>('/payroll/statutory-config', { method: 'PUT', body: JSON.stringify(body) });
  },

  getPayRegisterSummary: async (params?: { month?: string; filter_department?: string; filter_status?: string }) => {
    const queryParams = new URLSearchParams();
    if (params?.month) queryParams.append('month', params.month);
    if (params?.filter_department) queryParams.append('filter_department', params.filter_department);
    if (params?.filter_status) queryParams.append('filter_status', params.filter_status);
    const query = queryParams.toString();
    return apiRequest<any>(`/pay-register/summary${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  // Payroll Batch API
  getPayrollBatches: async (params?: { month?: string; departmentId?: string; divisionId?: string; status?: string; page?: number; limit?: number }) => {
    const queryParams = new URLSearchParams();
    if (params?.month) queryParams.append('month', params.month);
    if (params?.departmentId) queryParams.append('departmentId', params.departmentId);
    if (params?.divisionId) queryParams.append('divisionId', params.divisionId);
    if (params?.status) queryParams.append('status', params.status);
    if (params?.page) queryParams.append('page', params.page.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    const query = queryParams.toString();
    return apiRequest<any>(`/payroll-batch${query ? `?${query}` : ''}`, { method: 'GET' });
  },

  getPayrollBatch: async (id: string) => {
    return apiRequest<any>(`/payroll-batch/${id}`, { method: 'GET' });
  },

  holdBatchSalary: async (id: string, payload: { payrollRecordIds: string[]; reason: string }) => {
    return apiRequest<any>(`/payroll-batch/${id}/hold-salary`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  releaseBatchSalary: async (id: string, payload: { payrollRecordIds: string[] }) => {
    return apiRequest<any>(`/payroll-batch/${id}/release-salary`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getBatchSalaryHoldHistory: async (id: string) => {
    return apiRequest<any>(`/payroll-batch/${id}/salary-hold-history`, { method: 'GET' });
  },

  exportBatchHeldSalaryPdf: async (id: string) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE_URL}/payroll-batch/${id}/export-held-salary-pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Export failed');
    return response.blob();
  },

  validatePayrollBatch: async (id: string) => {
    return apiRequest<{
      allEmployeesCalculated: boolean;
      missingEmployees?: string[];
      missingEmployeeDetails?: {
        employeeId?: string;
        emp_no?: string;
        employee_name?: string;
        department_name?: string;
        designation_name?: string;
        doj?: string;
      }[];
      salaryPendingEmployees?: string[];
      salaryPendingEmployeeDetails?: {
        employeeId?: string;
        emp_no?: string;
        employee_name?: string;
        department_name?: string;
        designation_name?: string;
        doj?: string;
      }[];
      lastValidatedAt?: string;
    }>(`/payroll-batch/${id}/validation`, { method: 'GET' });
  },

  calculatePayrollBatch: async (data: { departmentId?: string; divisionId?: string; month: string; calculateAll?: boolean }) => {
    return apiRequest<any>(`/payroll-batch/calculate`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  approveBatch: async (
    id: string,
    reason?: string,
    options?: { proceedAnyway?: boolean },
  ) => {
    return apiRequest<any>(`/payroll-batch/${id}/approve`, {
      method: 'PUT',
      body: JSON.stringify({
        reason,
        proceedAnyway: Boolean(options?.proceedAnyway),
      }),
    });
  },

  freezeBatch: async (id: string, reason?: string) => {
    return apiRequest<any>(`/payroll-batch/${id}/freeze`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  completeBatch: async (id: string, reason?: string) => {
    return apiRequest<any>(`/payroll-batch/${id}/complete`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  requestRecalculation: async (id: string, reason: string) => {
    return apiRequest<any>(`/payroll-batch/${id}/request-recalculation`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  grantRecalculation: async (id: string, reason: string = 'Granted via UI', expiryHours: number = 24) => {
    return apiRequest<any>(`/payroll-batch/${id}/grant-recalculation`, {
      method: 'POST',
      body: JSON.stringify({ reason, expiryHours }),
    });
  },

  bulkApproveBatches: async (
    batchIds: string[],
    reason?: string,
    options?: { proceedAnyway?: boolean },
  ) => {
    return apiRequest<any>(`/payroll-batch/bulk-approve`, {
      method: 'POST',
      body: JSON.stringify({
        batchIds,
        reason,
        proceedAnyway: Boolean(options?.proceedAnyway),
      }),
    });
  },

  bulkFreezeBatches: async (batchIds: string[], reason?: string) => {
    return apiRequest<any>(`/payroll-batch/bulk-freeze`, {
      method: 'POST',
      body: JSON.stringify({ batchIds, reason }),
    });
  },

  bulkCompleteBatches: async (batchIds: string[], reason?: string) => {
    return apiRequest<any>(`/payroll-batch/bulk-complete`, {
      method: 'POST',
      body: JSON.stringify({ batchIds, reason }),
    });
  },

  approvePayroll: async (payrollRecordId: string, comments?: string) => {
    return apiRequest<any>(`/payroll/${payrollRecordId}/approve`, {
      method: 'PUT',
      body: JSON.stringify({ comments }),
    });
  },

  processPayroll: async (payrollRecordId: string) => {
    return apiRequest<any>(`/payroll/${payrollRecordId}/process`, {

      method: 'PUT',
    });
  },

  recalculatePayroll: async (employeeId: string, month: string) => {
    return apiRequest<any>('/payroll/recalculate', {
      method: 'POST',
      body: JSON.stringify({ employeeId, month }),
    });
  },

  getPayrollTransactionsWithAnalytics: async (params?: { month: string; employeeId?: string; departmentId?: string }) => {
    const query = new URLSearchParams();
    if (params?.month) query.append('month', params.month);
    if (params?.employeeId) query.append('employeeId', params.employeeId);
    if (params?.departmentId) query.append('departmentId', params.departmentId);
    return apiRequest<any>(`/payroll/transactions/analytics${query.toString() ? `?${query.toString()}` : ''}`, {
      method: 'GET',
    });
  },

  getDeductionsAnalytics: async (params: {
    startMonth: string;
    endMonth: string;
    employeeId?: string;
    departmentId?: string;
    divisionId?: string;
    groupBy?: 'employee' | 'department' | 'division' | 'month';
  }) => {
    const query = new URLSearchParams();
    query.append('startMonth', params.startMonth);
    query.append('endMonth', params.endMonth);
    if (params.employeeId) query.append('employeeId', params.employeeId);
    if (params.departmentId) query.append('departmentId', params.departmentId);
    if (params.divisionId) query.append('divisionId', params.divisionId);
    if (params.groupBy) query.append('groupBy', params.groupBy);
    return apiRequest<any>(`/payroll/deductions/analytics?${query.toString()}`, {
      method: 'GET',
    });
  },

  // Pay Register APIs
  getPayRegister: async (employeeId: string, month: string) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}`, {
      method: 'GET',
    });
  },

  createPayRegister: async (employeeId: string, month: string) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}`, {
      method: 'POST',
    });
  },

  updatePayRegister: async (employeeId: string, month: string, data: any) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  updateDailyRecord: async (employeeId: string, month: string, date: string, data: any) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}/daily/${date}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  bulkAssignPayRegisterDailyRecords: async (
    employeeId: string,
    month: string,
    data: {
      fromDate: string;
      toDate: string;
      status: string;
      leaveType?: string | null;
      leaveNature?: string | null;
      shiftId?: string | null;
      shiftName?: string | null;
      remarks?: string | null;
      skipWeekOffs?: boolean;
    }
  ) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}/daily-range`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  syncPayRegister: async (
    employeeId: string,
    month: string,
    opts?: { force?: boolean; minimal?: boolean }
  ) => {
    const body: Record<string, boolean> = {};
    if (opts?.force) body.force = true;
    if (opts?.minimal) body.minimal = true;
    return apiRequest<any>(`/pay-register/${employeeId}/${month}/sync`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  bulkSyncPayRegister: async (
    month: string,
    body?: {
      divisionIds?: string[];
      departmentIds?: string[];
      employeeGroupId?: string;
      search?: string;
      forceEmployeeIds?: string[];
      concurrency?: number;
    }
  ) => {
    return api.bulkSyncPayRegisterWithProgress(month, body);
  },

  bulkSyncPayRegisterWithProgress: async (
    month: string,
    body?: {
      divisionIds?: string[];
      departmentIds?: string[];
      employeeGroupId?: string;
      search?: string;
      forceEmployeeIds?: string[];
      concurrency?: number;
    },
    onProgress?: PayRegisterBulkSyncProgressCallback
  ) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson, application/json',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API_BASE_URL}/pay-register/bulk-sync/${month}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...(body || {}), streamProgress: true }),
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('ndjson')) {
      const json = await response.json();
      if (!response.ok) {
        return {
          ...(typeof json === 'object' && json !== null ? json : {}),
          success: false,
          statusCode: response.status,
          message: json?.message || json?.error || 'Bulk sync failed',
        };
      }
      return { success: true, ...json };
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return { success: false, message: 'Streaming not supported by browser' };
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: ApiResponse<{
      month: string;
      total: number;
      synced: number;
      skippedLocked: number;
      skippedPayrollCompleted: number;
      failed: Array<{ employeeId: string; error: string }>;
      perEmployeeMs: number;
      durationMs: number;
      avgMsPerEmployee: number;
    }> = { success: false, message: 'No response' };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          onProgress?.(event);
          if (event.phase === 'done' && event.success) {
            finalResult = {
              success: true,
              data: event.data,
              message: event.message,
            };
          }
          if (event.phase === 'error' || event.success === false) {
            finalResult = {
              success: false,
              message: event.message || 'Bulk sync failed',
            };
          }
        } catch {
          // ignore malformed line
        }
      }
    }

    return finalResult;
  },

  setPayRegisterSummaryLock: async (month: string, data: { employeeIds: string[]; locked: boolean }) => {
    return apiRequest<{ success: boolean; modifiedCount?: number; matchedCount?: number; message?: string }>(
      `/pay-register/summary-lock/${month}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  getPayRegisterLockedEmployees: async (
    month: string,
    filters?: {
      departmentIds?: string[];
      divisionIds?: string[];
      search?: string;
      employeeGroupId?: string;
    },
  ) => {
    const query = new URLSearchParams();
    const { appendPayRegisterOrgFilters } = await import('@/lib/payRegisterApiFilters');
    if (filters) {
      appendPayRegisterOrgFilters(query, {
        departmentIds: filters.departmentIds,
        divisionIds: filters.divisionIds,
      });
      if (filters.search) query.append('search', filters.search);
      if (filters.employeeGroupId) query.append('employeeGroupId', filters.employeeGroupId);
    }
    const qs = query.toString();
    return apiRequest<{
      success: boolean;
      data?: Array<{
        employeeId: string;
        employee_name: string;
        emp_no: string;
        division?: string;
        department?: string;
        designation?: string;
      }>;
      count?: number;
      message?: string;
    }>(`/pay-register/locked-employees/${month}${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  getPayRegisterHistory: async (employeeId: string, month: string) => {
    return apiRequest<any>(`/pay-register/${employeeId}/${month}/history`, {
      method: 'GET',
    });
  },

  getEmployeesWithPayRegister: async (
    month: string,
    filters?: {
      departmentIds?: string[];
      divisionIds?: string[];
      status?: string;
      page?: number;
      limit?: number;
      search?: string;
      employeeGroupId?: string;
      /** Set false for sync/bulk ops — omits heavy dailyRecords from response */
      includeDailyRecords?: boolean;
    },
  ) => {
    const query = new URLSearchParams();
    const { appendPayRegisterOrgFilters } = await import('@/lib/payRegisterApiFilters');
    if (filters) {
      appendPayRegisterOrgFilters(query, {
        departmentIds: filters.departmentIds,
        divisionIds: filters.divisionIds,
      });
      if (filters.status) query.append('status', filters.status);
      if (filters.page) query.append('page', filters.page.toString());
      if (filters.limit !== undefined) query.append('limit', filters.limit.toString());
      if (filters.search) query.append('search', filters.search);
      if (filters.employeeGroupId) query.append('employeeGroupId', filters.employeeGroupId);
      if (filters.includeDailyRecords === false) query.append('includeDailyRecords', 'false');
    }
    return apiRequest<{ data: any[], pagination?: any, success: boolean, message?: string }>(`/pay-register/employees/${month}${query.toString() ? `?${query.toString()}` : ''}`, {
      method: 'GET',
    });
  },

  exportPayRegisterSummary: async (params: {
    month: string;
    departmentIds?: string[];
    divisionIds?: string[];
    designationId?: string;
    search?: string;
    employeeGroupId?: string;
  }) => {
    const { payRegisterExportQueryParams } = await import('@/lib/payRegisterApiFilters');
    const query = payRegisterExportQueryParams(params);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/pay-register/export-summary/${params.month}?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = text || 'Failed to export pay register summary';
      try {
        const parsed = JSON.parse(text);
        if (parsed.error || parsed.message) errorMsg = parsed.error || parsed.message;
      } catch {}
      throw new Error(errorMsg);
    }

    const blob = await response.blob();
    return blob;
  },

  exportPayRegisterSummaryPDF: async (params: {
    month: string;
    departmentIds?: string[];
    divisionIds?: string[];
    designationId?: string;
    search?: string;
    employeeGroupId?: string;
  }) => {
    const { payRegisterExportQueryParams } = await import('@/lib/payRegisterApiFilters');
    const query = payRegisterExportQueryParams(params);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/pay-register/export-summary-pdf/${params.month}?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = text || 'Failed to export pay register summary PDF';
      try {
        const parsed = JSON.parse(text);
        if (parsed.error || parsed.message) errorMsg = parsed.error || parsed.message;
      } catch {}
      throw new Error(errorMsg);
    }

    return response.blob();
  },

  exportPayRegisterModifications: async (params: {
    month: string;
    departmentIds?: string[];
    divisionIds?: string[];
    search?: string;
    employeeGroupId?: string;
  }) => {
    const { payRegisterExportQueryParams } = await import('@/lib/payRegisterApiFilters');
    const query = payRegisterExportQueryParams(params);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(
      `${API_BASE_URL}/pay-register/export-modifications/${params.month}?${query.toString()}`,
      { method: 'GET', credentials: 'include', headers }
    );

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = text || 'Failed to export pay register modifications';
      try {
        const parsed = JSON.parse(text);
        if (parsed.error || parsed.message) errorMsg = parsed.error || parsed.message;
      } catch {}
      throw new Error(errorMsg);
    }

    return response.blob();
  },

  exportPayRegisterModificationsPDF: async (params: {
    month: string;
    departmentIds?: string[];
    divisionIds?: string[];
    search?: string;
    employeeGroupId?: string;
  }) => {
    const { payRegisterExportQueryParams } = await import('@/lib/payRegisterApiFilters');
    const query = payRegisterExportQueryParams(params);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(
      `${API_BASE_URL}/pay-register/export-modifications-pdf/${params.month}?${query.toString()}`,
      { method: 'GET', credentials: 'include', headers }
    );

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = text || 'Failed to export pay register modifications PDF';
      try {
        const parsed = JSON.parse(text);
        if (parsed.error || parsed.message) errorMsg = parsed.error || parsed.message;
      } catch {}
      throw new Error(errorMsg);
    }

    return response.blob();
  },

  uploadPayRegisterSummary: async (month: string, data: Record<string, unknown>[]) => {
    return apiRequest<{ successCount: number; failCount: number; errors: string[] }>(`/pay-register/upload-summary/${month}`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    });
  },

  // Get attendance data for a range of months (NEW)
  getAttendanceDataRange: async (employeeId: string, startMonth: string, endMonth: string) => {
    const query = new URLSearchParams();
    query.append('employeeId', employeeId);
    query.append('startMonth', startMonth);
    query.append('endMonth', endMonth);
    return apiRequest<any>(`/payroll/attendance-range?${query.toString()}`, { method: 'GET' });
  },

  // Arrears APIs - Get all arrears
  getArrears: async (filters?: { status?: string; employeeId?: string; department?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.department) params.append('department', filters.department);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/arrears${query}`, { method: 'GET' });
  },

  // Get single arrears
  getArrearsById: async (id: string) => {
    return apiRequest<any>(`/arrears/${id}`, { method: 'GET' });
  },

  // Create arrears
  createArrears: async (data: any) => {
    return apiRequest<any>('/arrears', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Update arrears
  updateArrears: async (id: string, data: any) => {
    return apiRequest<any>(`/arrears/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Get pending arrears for employee
  getPendingArrears: async (employeeId: string) => {
    return apiRequest<any>(`/arrears/employee/${employeeId}/pending`, { method: 'GET' });
  },

  // Get pending arrears approvals
  getPendingArrearsApprovals: async () => {
    return apiRequest<any>('/arrears/pending-approvals', { method: 'GET' });
  },

  // Process arrears action (approve/reject/forward)
  processArrearsAction: async (id: string, action: 'approve' | 'reject' | 'forward', comments?: string) => {
    return apiRequest<any>(`/arrears/${id}/action`, {
      method: 'PUT',
      body: JSON.stringify({ action, comments }),
    });
  },

  // Revoke arrears approval
  revokeArrearsApproval: async (id: string, reason?: string) => {
    return apiRequest<any>(`/arrears/${id}/revoke`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    });
  },

  // Get arrears statistics
  getArrearsStats: async () => {
    return apiRequest<any>('/arrears/stats/summary', { method: 'GET' });
  },

  // Edit arrears details (at any approval level)
  editArrears: async (id: string, data: { startMonth?: string; endMonth?: string; monthlyAmount?: number; totalAmount?: number; reason?: string }) => {
    return apiRequest<any>(`/arrears/${id}/edit`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Uploads (backend returns { success, url, key, filename } at top level; apiRequest spreads it)
  uploadEvidence: async (file: File): Promise<ApiResponse<{ url: string; key: string; filename: string }> & { url?: string; key?: string; filename?: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<{ url: string; key: string; filename: string }>('/upload/evidence', {
      method: 'POST',
      body: formData,
    }) as Promise<ApiResponse<{ url: string; key: string; filename: string }> & { url?: string; key?: string; filename?: string }>;
  },

  uploadProfile: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<{ url: string; filename: string }>('/upload/profile', {
      method: 'POST',
      body: formData,
    });
  },

  uploadCompanyLogo: async (
    file: File
  ): Promise<ApiResponse<{ url: string; filename: string }> & { url?: string; filename?: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<{ url: string; filename: string }>('/upload/company-logo', {
      method: 'POST',
      body: formData,
    }) as Promise<ApiResponse<{ url: string; filename: string }> & { url?: string; filename?: string }>;
  },

  // Asset management
  getAssetMetadata: async () => {
    return apiRequest<any>('/assets/metadata', { method: 'GET' });
  },

  getAssets: async (filters?: { status?: string; visibilityScope?: string; isActive?: boolean; search?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.visibilityScope) params.append('visibilityScope', filters.visibilityScope);
    if (filters?.isActive !== undefined) params.append('isActive', String(filters.isActive));
    if (filters?.search) params.append('search', filters.search);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/assets${query}`, { method: 'GET' });
  },

  createAsset: async (data: any) => {
    return apiRequest<any>('/assets', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateAssetRecord: async (id: string, data: any) => {
    return apiRequest<any>(`/assets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteAssetRecord: async (id: string) => {
    return apiRequest<any>(`/assets/${id}`, {
      method: 'DELETE',
    });
  },

  assignAsset: async (assetId: string, data: any) => {
    return apiRequest<any>(`/assets/${assetId}/assign`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getAssetAssignments: async (filters?: { status?: string; employeeId?: string; assetId?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employeeId) params.append('employeeId', filters.employeeId);
    if (filters?.assetId) params.append('assetId', filters.assetId);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/assets/assignments${query}`, { method: 'GET' });
  },

  getMyAssetAssignments: async () => {
    return apiRequest<any>('/assets/my', { method: 'GET' });
  },

  returnAssetAssignment: async (assignmentId: string, data: any) => {
    return apiRequest<any>(`/assets/assignments/${assignmentId}/return`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Transition arrears to next approval level (SuperAdmin)
  transitionArrears: async (id: string, nextStatus: string, data?: { startMonth?: string; endMonth?: string; monthlyAmount?: number; totalAmount?: number; reason?: string; comments?: string }) => {
    return apiRequest<any>(`/arrears/${id}/transition`, {
      method: 'PUT',
      body: JSON.stringify({ nextStatus, ...data }),
    });
  },

  // Manual Deductions APIs (same flow as arrears, but applied as deduction)
  getManualDeductions: async (filters?: { status?: string; employee?: string; department?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.employee) params.append('employee', filters.employee);
    if (filters?.department) params.append('department', filters.department);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<any>(`/manual-deductions${query}`, { method: 'GET' });
  },
  getDeductionById: async (id: string) => apiRequest<any>(`/manual-deductions/${id}`, { method: 'GET' }),
  createDeduction: async (data: any) => apiRequest<any>('/manual-deductions', { method: 'POST', body: JSON.stringify(data) }),
  createDeductionsBulk: async (items: Array<{ employee: string; amount: number; reason?: string; remarks?: string }>) =>
    apiRequest<any>('/manual-deductions/bulk', { method: 'POST', body: JSON.stringify({ items }) }),
  bulkApproveDeductions: async (ids: string[]) =>
    apiRequest<any>('/manual-deductions/bulk-approve', { method: 'PUT', body: JSON.stringify({ ids }) }),
  updateDeduction: async (id: string, data: any) => apiRequest<any>(`/manual-deductions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getPendingDeductions: async (employeeId: string) => apiRequest<any>(`/manual-deductions/employee/${employeeId}/pending`, { method: 'GET' }),
  getPendingDeductionApprovals: async () => apiRequest<any>('/manual-deductions/pending-approvals', { method: 'GET' }),
  processDeductionAction: async (id: string, approved: boolean, comments?: string, modifiedAmount?: number) => apiRequest<any>(`/manual-deductions/${id}/action`, {
    method: 'PUT',
    body: JSON.stringify({ approved, comments, modifiedAmount }),
  }),
  submitDeductionForApproval: async (id: string) => apiRequest<any>(`/manual-deductions/${id}/submit`, { method: 'PUT' }),
  cancelDeduction: async (id: string) => apiRequest<any>(`/manual-deductions/${id}/cancel`, { method: 'PUT' }),
  removeDeduction: async (id: string, reason?: string) => apiRequest<any>(`/manual-deductions/${id}`, {
    method: 'DELETE',
    body: reason ? JSON.stringify({ reason }) : undefined,
  }),
  revokeDeductionApproval: async (id: string, reason?: string) => apiRequest<any>(`/manual-deductions/${id}/revoke`, { method: 'PUT', body: JSON.stringify({ reason }) }),
  getDeductionStats: async () => apiRequest<any>('/manual-deductions/stats/summary', { method: 'GET' }),
  editDeduction: async (id: string, data: { startMonth?: string; endMonth?: string; monthlyAmount?: number; totalAmount?: number; reason?: string }) =>
    apiRequest<any>(`/manual-deductions/${id}/edit`, { method: 'PUT', body: JSON.stringify(data) }),
  transitionDeduction: async (id: string, nextStatus: string, data?: Record<string, unknown>) =>
    apiRequest<any>(`/manual-deductions/${id}/transition`, { method: 'PUT', body: JSON.stringify({ nextStatus, ...data }) }),
  getDeductionsForPayroll: async (params?: { employeeId?: string; month?: string; year?: string }) => {
    const q = new URLSearchParams();
    if (params?.employeeId) q.append('employeeId', params.employeeId);
    if (params?.month) q.append('month', params.month);
    if (params?.year) q.append('year', params.year);
    return apiRequest<any>(`/manual-deductions/for-payroll?${q.toString()}`, { method: 'GET' });
  },

  // Workflows
  // (Workflow methods moved up to avoid duplicates)
  // Activity Feed
  getRecentActivity: async () => {
    return apiRequest<any>('/attendance/activity/recent', { method: 'GET' });
  },

  // Live Attendance
  getLiveAttendanceReport: async (params?: {
    date?: string;
    divisionIds?: string[];
    departmentIds?: string[];
    shiftIds?: string[];
  }) => {
    const query = new URLSearchParams();
    if (params?.date) query.append('date', params.date);
    for (const id of params?.divisionIds ?? []) {
      const s = String(id).trim();
      if (s) query.append('division', s);
    }
    for (const id of params?.departmentIds ?? []) {
      const s = String(id).trim();
      if (s) query.append('department', s);
    }
    for (const id of params?.shiftIds ?? []) {
      const s = String(id).trim();
      if (s) query.append('shift', s);
    }
    const queryString = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<LiveAttendanceReportData>(`/attendance/reports/live${queryString}`, { method: 'GET' });
  },

  getLiveAttendanceFilterOptions: async () => {
    return apiRequest<{
      divisions: LiveAttendanceFilterOption[];
      departments: LiveAttendanceFilterOption[];
      shifts: LiveAttendanceFilterOption[];
    }>('/attendance/reports/live/filters', { method: 'GET' });
  },

  // Security Gate Pass
  getTodayPermissions: async () => {
    return apiRequest<any>('/security/permissions/today', { method: 'GET' });
  },

  verifyGatePass: async (qrSecret: string) => {
    return apiRequest<any>('/security/verify', {
      method: 'POST',
      body: JSON.stringify({ qrSecret }),
    });
  },

  generateGateOutQR: async (permissionId: string) => {
    return apiRequest<any>(`/security/gate-pass/out/${permissionId}`, { method: 'POST' });
  },

  generateGateInQR: async (permissionId: string) => {
    return apiRequest<any>(`/security/gate-pass/in/${permissionId}`, { method: 'POST' });
  },

  // ==========================================
  // BONUS MANAGEMENT APIs
  // ==========================================

  getBonusPolicies: async () => {
    return apiRequest<BonusPolicy[]>('/bonus/policies', { method: 'GET' });
  },

  getBonusPolicy: async (id: string) => {
    return apiRequest<BonusPolicy>(`/bonus/policies/${id}`, { method: 'GET' });
  },

  createBonusPolicy: async (data: Partial<BonusPolicy>) => {
    return apiRequest<BonusPolicy>('/bonus/policies', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateBonusPolicy: async (id: string, data: Partial<BonusPolicy>) => {
    return apiRequest<BonusPolicy>(`/bonus/policies/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteBonusPolicy: async (id: string) => {
    return apiRequest<void>(`/bonus/policies/${id}`, { method: 'DELETE' });
  },

  getBonusBatches: async (filters?: { startMonth?: string; endMonth?: string; department?: string; division?: string }) => {
    const query = filters ? '?' + new URLSearchParams(filters as any).toString() : '';
    return apiRequest<BonusBatch[]>(`/bonus/batches${query}`, { method: 'GET' });
  },

  createBonusBatch: async (data: { startMonth: string; endMonth: string; policyId: string; departmentId?: string; divisionId?: string }) => {
    return apiRequest<BonusBatch>('/bonus/batches', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getBonusBatch: async (id: string) => {
    return apiRequest<{ batch: BonusBatch; records: BonusRecord[] }>(`/bonus/batches/${id}`, { method: 'GET' });
  },

  updateBonusBatchStatus: async (id: string, status: 'approved' | 'frozen') => {
    return apiRequest<BonusBatch>(`/bonus/batches/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  requestBonusRecalculation: async (id: string, reason: string) => {
    return apiRequest<BonusBatch>(`/bonus/batches/${id}/recalculate-request`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  updateBonusRecord: async (id: string, data: { finalBonus: number; remarks?: string }) => {
    return apiRequest<BonusRecord>(`/bonus/records/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Bulk Employee A&D Update
  downloadEmployeeADUpdateTemplate: async () => {
    return api.downloadAllowanceDeductionTemplate();
  },

  updateEmployeeADBulk: async (data: FormData) => {
    return apiRequest<any>('/allowances-deductions/bulk-update', {
      method: 'POST',
      body: data,
    });
  },

  // Bulk Employee Update (backend: /api/salary-updates/bulk-update/*)
  downloadEmployeeUpdateTemplate: async (
    fields?: string[],
    components?: string[],
    filters?: { division_id?: string; department_id?: string; designation_id?: string; employee_group_id?: string }
  ) => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    let url = `${API_BASE_URL}/salary-updates/bulk-update/template`;
    const params = new URLSearchParams();
    if (fields && fields.length > 0) {
      params.set('fields', fields.join(','));
    }
    if (components && components.length > 0) {
      params.set('components', components.join(','));
    }
    if (filters?.division_id) params.set('division_id', filters.division_id);
    if (filters?.department_id) params.set('department_id', filters.department_id);
    if (filters?.designation_id) params.set('designation_id', filters.designation_id);
    if (filters?.employee_group_id) params.set('employee_group_id', filters.employee_group_id);
    const query = params.toString();
    if (query) {
      url += `?${query}`;
    }
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!response.ok) throw new Error('Failed to download template');
    const blob = await response.blob();
    if (typeof window !== 'undefined' && window.URL && document) {
      const objectUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = 'EmployeeUpdateTemplate.xlsx';
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(objectUrl);
      document.body.removeChild(a);
    }
    return blob;
  },

  updateEmployeeBulk: async (data: FormData) => {
    return apiRequest<any>('/salary-updates/bulk-update/upload', {
      method: 'POST',
      body: data,
    });
  },

  // Second Salary Bulk Update
  downloadSecondSalaryTemplate: async () => {
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE_URL}/salary-updates/second-salary/template`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!response.ok) throw new Error('Failed to download template');
    return response.blob();
  },

  updateSecondSalaryBulk: async (data: FormData) => {
    return apiRequest<any>('/salary-updates/second-salary/upload', {
      method: 'POST',
      body: data,
    });
  },

  exportSecondSalaryExcel: async (params: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    employeeIds?: string[];
    search?: string;
  }) => {
    const query = new URLSearchParams();
    query.append('month', params.month);
    if (params.departmentId) query.append('departmentId', params.departmentId);
    if (params.divisionId) query.append('divisionId', params.divisionId);
    if (params.search) query.append('search', params.search);
    if (params.employeeIds && params.employeeIds.length > 0) {
      query.append('employeeIds', params.employeeIds.join(','));
    }

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/second-salary/export?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || 'Failed to export second salary');
    }

    const blob = await response.blob();
    return blob;
  },

  exportSalaryComparisonExcel: async (params: {
    month: string;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    search?: string;
  }) => {
    const query = new URLSearchParams();
    query.append('month', params.month);
    if (params.departmentId) query.append('departmentId', params.departmentId);
    if (params.divisionId) query.append('divisionId', params.divisionId);
    if (params.designationId) query.append('designationId', params.designationId);
    if (params.search) query.append('search', params.search);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/second-salary/comparison/export?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || 'Failed to export salary comparison');
    }

    const blob = await response.blob();
    return blob;
  },

  getJobStatus: async (jobId: string, queue: string = 'payroll') => {
    return apiRequest<any>(`/jobs/status/${jobId}?queue=${queue}`, { method: 'GET' });
  },

  // ==========================================
  // LEAVE POLICY SETTINGS
  // ==========================================

  getLeavePolicySettings: async () => {
    return apiRequest<any>('/settings/leave-policy', { method: 'GET' });
  },

  updateLeavePolicySettings: async (data: any) => {
    return apiRequest<any>('/settings/leave-policy', {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: {
        'Content-Type': 'application/json'
      }
    });
  },

  resetLeavePolicySettings: async () => {
    return apiRequest<any>('/settings/leave-policy/reset', {
      method: 'POST'
    });
  },

  previewELCalculation: async (data: { employeeId: string; month: number; year: number }) => {
    return apiRequest<any>('/settings/leave-policy/preview', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  // ==========================================
  // ANNUAL CL RESET API
  // ==========================================

  performAnnualCLReset: async (data: { targetYear?: number; confirmReset?: boolean }) => {
    return apiRequest<any>('/leaves/annual-reset', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  getCLResetStatus: async (filters?: { employeeIds?: string; departmentId?: string; divisionId?: string }) => {
    const params = new URLSearchParams();
    if (filters?.employeeIds) params.append('employeeIds', filters.employeeIds);
    if (filters?.departmentId) params.append('departmentId', filters.departmentId);
    if (filters?.divisionId) params.append('divisionId', filters.divisionId);
    const query = params.toString() ? `?${params.toString()}` : '';

    return apiRequest<any>(`/leaves/annual-reset/status${query}`, { method: 'GET' });
  },

  getNextCLResetDate: async () => {
    return apiRequest<any>('/leaves/annual-reset/next-date', { method: 'GET' });
  },

  previewAnnualReset: async (data: { sampleSize?: number }) => {
    return apiRequest<any>('/leaves/annual-reset/preview', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  getLeaveRegisterYear: async (employeeId: string, financialYear: string) => {
    const q = new URLSearchParams({ financialYear: String(financialYear) });
    return apiRequest<any>(`/leaves/leave-register-year/${employeeId}?${q}`, { method: 'GET' });
  },

  /** Admin: adjust scheduled CL / CCL / EL pool on one payroll month slot + recompute apply ceiling & sync consumption. */
  patchLeaveRegisterYearMonthSlot: async (
    employeeId: string,
    body: {
      financialYear: string;
      payrollCycleMonth: number;
      payrollCycleYear: number;
      clCredits?: number;
      compensatoryOffs?: number;
      elCredits?: number;
      lockedCredits?: number;
      validateWithRecords?: boolean;
      carryUnusedToNextMonth?: boolean;
      usedCl?: number;
      usedCcl?: number;
      usedEl?: number;
      reason: string;
    }
  ) => {
    return apiRequest<any>(`/leaves/leave-register-year/${employeeId}/month-slot`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  /** Admin: adjust many FY payroll slots in one save; optional unused-pool carry through closed periods (IST). */
  patchLeaveRegisterYearBulkMonthSlots: async (
    employeeId: string,
    body: {
      financialYear: string;
      slots: Array<{
        payrollCycleMonth: number;
        payrollCycleYear: number;
        clCredits?: number;
        compensatoryOffs?: number;
        elCredits?: number;
        lockedCredits?: number;
        usedCl?: number;
        usedCcl?: number;
        usedEl?: number;
      }>;
      validateWithRecords?: boolean;
      carryForwardUnused?: boolean;
      reason: string;
    }
  ) => {
    return apiRequest<any>(`/leaves/leave-register-year/${employeeId}/bulk-month-slots`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  /** Admin: refresh monthlyApply* from Leave rows only (same FY month slot). */
  syncLeaveRegisterYearMonthApply: async (
    employeeId: string,
    body: { financialYear: string; payrollCycleMonth: number; payrollCycleYear: number }
  ) => {
    return apiRequest<any>(`/leaves/leave-register-year/${employeeId}/sync-month-apply`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  /** Stored monthly apply ceiling / consumption for payroll period of fromDate (CL apply dialog). */
  /** Payroll period start/end (IST) for a calendar date — matches backend dateCycleService. */
  getLeavePayrollPeriodBounds: async (date: string) => {
    const q = new URLSearchParams();
    q.set('date', date);
    return apiRequest<{
      date: string;
      timezone: string;
      payrollCycle: { start: string; end: string; month: number; year: number; label: string };
    }>(`/leaves/payroll-period-bounds?${q}`, { method: 'GET' });
  },

  getLeaveApplyPeriodContext: async (params: {
    fromDate: string;
    employeeId?: string;
    refresh?: boolean;
    leaveType?: string;
  }) => {
    const q = new URLSearchParams();
    q.set('fromDate', params.fromDate);
    if (params.employeeId) q.set('employeeId', params.employeeId);
    if (params.refresh) q.set('refresh', '1');
    if (params.leaveType) q.set('leaveType', params.leaveType);
    return apiRequest<any>(`/leaves/apply-period-context?${q}`, { method: 'GET' });
  },

  listLeaveRegister: async (params?: {
    financialYear?: string;
    month?: number;
    year?: number;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.financialYear) q.set('financialYear', params.financialYear);
    if (params?.month != null) q.set('month', String(params.month));
    if (params?.year != null) q.set('year', String(params.year));
    if (params?.departmentId) q.set('departmentId', params.departmentId);
    if (params?.divisionId) q.set('divisionId', params.divisionId);
    if (params?.designationId) q.set('designationId', params.designationId);
    if (params?.employee_group_id) q.set('employee_group_id', params.employee_group_id);
    if (params?.search) q.set('search', params.search);
    if (params?.page != null) q.set('page', String(params.page));
    if (params?.limit != null) q.set('limit', String(params.limit));
    const qs = q.toString();
    return apiRequest<any>(`/leaves/register${qs ? `?${qs}` : ''}`, { method: 'GET' });
  },

  /** A4 landscape PDF; same query filters as listLeaveRegister (exports all matches, not one page). */
  downloadLeaveRegisterPdf: async (params?: {
    financialYear?: string;
    month?: number;
    year?: number;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    search?: string;
    /** Omit or true = include; set false to exclude that leave block from every month column. */
    includeCL?: boolean;
    includeCCL?: boolean;
    includeEL?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.financialYear) q.set('financialYear', params.financialYear);
    if (params?.month != null) q.set('month', String(params.month));
    if (params?.year != null) q.set('year', String(params.year));
    if (params?.departmentId) q.set('departmentId', params.departmentId);
    if (params?.divisionId) q.set('divisionId', params.divisionId);
    if (params?.designationId) q.set('designationId', params.designationId);
    if (params?.employee_group_id) q.set('employee_group_id', params.employee_group_id);
    if (params?.search) q.set('search', params.search);
    if (params?.includeCL === false) q.set('includeCL', 'false');
    if (params?.includeCCL === false) q.set('includeCCL', 'false');
    if (params?.includeEL === false) q.set('includeEL', 'false');
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`${API_BASE_URL}/leaves/register/export/pdf?${q.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!response.ok) {
      const text = await response.text();
      let errorMsg = 'Failed to download leave register PDF';
      try {
        const json = JSON.parse(text);
        errorMsg = json.message || errorMsg;
      } catch {
        /* ignore */
      }
      throw new Error(errorMsg);
    }
    return await response.blob();
  },

  /** Excel workbook: About sheet + one sheet per selected leave type; same filters as list. */
  downloadLeaveRegisterXlsx: async (params?: {
    financialYear?: string;
    month?: number;
    year?: number;
    departmentId?: string;
    divisionId?: string;
    designationId?: string;
    employee_group_id?: string;
    search?: string;
    includeCL?: boolean;
    includeCCL?: boolean;
    includeEL?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.financialYear) q.set('financialYear', params.financialYear);
    if (params?.month != null) q.set('month', String(params.month));
    if (params?.year != null) q.set('year', String(params.year));
    if (params?.departmentId) q.set('departmentId', params.departmentId);
    if (params?.divisionId) q.set('divisionId', params.divisionId);
    if (params?.designationId) q.set('designationId', params.designationId);
    if (params?.employee_group_id) q.set('employee_group_id', params.employee_group_id);
    if (params?.search) q.set('search', params.search);
    if (params?.includeCL === false) q.set('includeCL', 'false');
    if (params?.includeCCL === false) q.set('includeCCL', 'false');
    if (params?.includeEL === false) q.set('includeEL', 'false');
    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`${API_BASE_URL}/leaves/register/export/xlsx?${q.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!response.ok) {
      const text = await response.text();
      let errorMsg = 'Failed to download leave register Excel';
      try {
        const json = JSON.parse(text);
        errorMsg = json.message || errorMsg;
      } catch {
        /* ignore */
      }
      throw new Error(errorMsg);
    }
    return await response.blob();
  },

  getEmployeeLeaveRegisterDetail: async (
    employeeId: string,
    params?: { financialYear?: string; month?: number; year?: number }
  ) => {
    const q = new URLSearchParams();
    if (params?.financialYear) q.set('financialYear', params.financialYear);
    if (params?.month != null) q.set('month', String(params.month));
    if (params?.year != null) q.set('year', String(params.year));
    const qs = q.toString();
    return apiRequest<any>(`/leaves/register/employee/${employeeId}${qs ? `?${qs}` : ''}`, { method: 'GET' });
  },

  /** Apply initial CL balance from policy to all employees (manual; creates ADJUSTMENT transactions). Not the annual reset. */
  performInitialCLSync: async (confirm: boolean = true) => {
    return apiRequest<any>('/leaves/initial-cl-sync', {
      method: 'POST',
      body: JSON.stringify({ confirm }),
    });
  },
  /** Preview initial CL/EL/CCL sync rows before apply. */
  previewInitialCLSync: async (params?: {
    search?: string;
    departmentId?: string;
    divisionId?: string;
    page?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.departmentId) query.append('departmentId', params.departmentId);
    if (params?.divisionId) query.append('divisionId', params.divisionId);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : '';
    try {
      return await apiRequest<any>(`/leaves/initial-cl-sync/preview${qs}`, { method: 'GET' });
    } catch (e: any) {
      // Fallback for environments where GET preview route is unavailable but POST is wired.
      return apiRequest<any>(`/leaves/initial-cl-sync/preview${qs}`, { method: 'POST' });
    }
  },
  /** Apply initial sync: scope "listed" = payload employees only; "all" = every active employee (CL from policy; EL/CCL only on listed). */
  applyInitialCLSync: async (payload: {
    confirm: boolean;
    scope?: 'listed' | 'all';
    reason?: string;
    employees?: Array<{
      employeeId: string;
      targetCL?: number;
      targetEL?: number;
      targetCCL?: number;
    }>;
  }) => {
    return apiRequest<any>('/leaves/initial-cl-sync/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  initLeavePolicySettings: async () => {
    return apiRequest<any>('/settings/leave-policy/init', {
      method: 'POST'
    });
  },

  // ==========================================
  // REPORTS API
  // ==========================================

  getAttendanceReportSummary: async (params: {
    startDate?: string;
    endDate?: string;
    employeeId?: string | string[];
    employeeGroupId?: string | string[];
    departmentId?: string | string[];
    divisionId?: string | string[];
    designationId?: string | string[];
    page?: number;
    limit?: number;
    search?: string;
    groupBy?: string;
    month?: string;
    year?: string;
  }) => {
    const query = new URLSearchParams();
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.employeeId) query.append('employeeId', Array.isArray(params.employeeId) ? params.employeeId.join(',') : params.employeeId);
    if (params.employeeGroupId) query.append('employeeGroupId', Array.isArray(params.employeeGroupId) ? params.employeeGroupId.join(',') : params.employeeGroupId);
    if (params.departmentId) query.append('departmentId', Array.isArray(params.departmentId) ? params.departmentId.join(',') : params.departmentId);
    if (params.divisionId) query.append('divisionId', Array.isArray(params.divisionId) ? params.divisionId.join(',') : params.divisionId);
    if (params.designationId) query.append('designationId', Array.isArray(params.designationId) ? params.designationId.join(',') : params.designationId);
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    if (params.search) query.append('search', params.search);
    if (params.groupBy) query.append('groupBy', params.groupBy);
    if (params.month) query.append('month', params.month);
    if (params.year) query.append('year', params.year);

    return apiRequest<any>(`/attendance/reports/summary?${query.toString()}`, { method: 'GET' });
  },

  getThumbReports: async (params: {
    startDate?: string;
    endDate?: string;
    employeeId?: string | string[];
    employeeGroupId?: string | string[];
    departmentId?: string | string[];
    divisionId?: string | string[];
    designationId?: string | string[];
    month?: string;
    year?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.employeeId) query.append('employeeId', Array.isArray(params.employeeId) ? params.employeeId.join(',') : params.employeeId);
    if (params.employeeGroupId) query.append('employeeGroupId', Array.isArray(params.employeeGroupId) ? params.employeeGroupId.join(',') : params.employeeGroupId);
    if (params.departmentId) query.append('departmentId', Array.isArray(params.departmentId) ? params.departmentId.join(',') : params.departmentId);
    if (params.divisionId) query.append('divisionId', Array.isArray(params.divisionId) ? params.divisionId.join(',') : params.divisionId);
    if (params.designationId) query.append('designationId', Array.isArray(params.designationId) ? params.designationId.join(',') : params.designationId);
    if (params.month) query.append('month', params.month);
    if (params.year) query.append('year', params.year);
    if (params.search) query.append('search', params.search);
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());

    return apiRequest<any>(`/attendance/reports/thumb?${query.toString()}`, { method: 'GET' });
  },

  exportAttendanceReport: async (params: {
    startDate?: string;
    endDate?: string;
    employeeId?: string | string[];
    employeeGroupId?: string | string[];
    search?: string;
    departmentId?: string | string[];
    divisionId?: string | string[];
    designationId?: string | string[];
    strict?: boolean;
    groupBy?: string;
    month?: string;
    year?: string;
  }) => {
    const query = new URLSearchParams();
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.month) query.append('month', params.month);
    if (params.year) query.append('year', params.year);
    if (params.employeeId) query.append('employeeId', Array.isArray(params.employeeId) ? params.employeeId.join(',') : params.employeeId);
    if (params.employeeGroupId) query.append('employeeGroupId', Array.isArray(params.employeeGroupId) ? params.employeeGroupId.join(',') : params.employeeGroupId);
    if (params.search) query.append('search', params.search);
    if (params.departmentId) query.append('departmentId', Array.isArray(params.departmentId) ? params.departmentId.join(',') : params.departmentId);
    if (params.divisionId) query.append('divisionId', Array.isArray(params.divisionId) ? params.divisionId.join(',') : params.divisionId);
    if (params.designationId) query.append('designationId', Array.isArray(params.designationId) ? params.designationId.join(',') : params.designationId);
    if (params.strict) query.append('strict', 'true');
    if (params.groupBy) query.append('groupBy', params.groupBy);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch(`${API_BASE_URL}/attendance/reports/export?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = 'Failed to export Excel report';
      try {
        const json = JSON.parse(text);
        errorMsg = json.message || errorMsg;
      } catch (e) { }
      throw new Error(errorMsg);
    }
    return await response.blob();
  },

  exportAttendanceReportPDF: async (params: {
    startDate?: string;
    endDate?: string;
    employeeId?: string | string[];
    search?: string;
    departmentId?: string | string[];
    divisionId?: string | string[];
    designationId?: string | string[];
    strict?: boolean;
    groupBy?: string;
    month?: string;
    year?: string;
  }) => {
    const query = new URLSearchParams();
    if (params.startDate) query.append('startDate', params.startDate);
    if (params.endDate) query.append('endDate', params.endDate);
    if (params.month) query.append('month', params.month);
    if (params.year) query.append('year', params.year);
    if (params.employeeId) query.append('employeeId', Array.isArray(params.employeeId) ? params.employeeId.join(',') : params.employeeId);
    if (params.search) query.append('search', params.search);
    if (params.departmentId) query.append('departmentId', Array.isArray(params.departmentId) ? params.departmentId.join(',') : params.departmentId);
    if (params.divisionId) query.append('divisionId', Array.isArray(params.divisionId) ? params.divisionId.join(',') : params.divisionId);
    if (params.designationId) query.append('designationId', Array.isArray(params.designationId) ? params.designationId.join(',') : params.designationId);
    if (params.strict) query.append('strict', 'true');
    if (params.groupBy) query.append('groupBy', params.groupBy);

    auth.recordActivity();
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch(`${API_BASE_URL}/attendance/reports/export-pdf?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMsg = 'Failed to export PDF report';
      try {
        const json = JSON.parse(text);
        errorMsg = json.message || errorMsg;
      } catch (e) { }
      throw new Error(errorMsg);
    }
    return await response.blob();
  },

  // ==========================================
  // IN-APP NOTIFICATIONS
  // ==========================================
  getNotifications: async (params?: {
    page?: number;
    limit?: number;
    isRead?: boolean;
    module?: string;
  }): Promise<ApiResponse<InAppNotification[]>> => {
    const query = new URLSearchParams();
    if (params?.page != null) query.append('page', String(params.page));
    if (params?.limit != null) query.append('limit', String(params.limit));
    if (typeof params?.isRead === 'boolean') query.append('isRead', String(params.isRead));
    if (params?.module) query.append('module', params.module);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<InAppNotification[]>(`/notifications${suffix}`, { method: 'GET' });
  },

  getNotificationUnreadCount: async (): Promise<ApiResponse<NotificationUnreadCountResponse>> => {
    return apiRequest<NotificationUnreadCountResponse>('/notifications/unread-count', { method: 'GET' });
  },

  markNotificationRead: async (id: string) => {
    return apiRequest<any>(`/notifications/${id}/read`, { method: 'PATCH' });
  },

  markAllNotificationsRead: async () => {
    return apiRequest<any>('/notifications/read-all', { method: 'PATCH' });
  },

  getPushVapidPublic: async (): Promise<ApiResponse<{ configured: boolean; publicKey: string | null }>> => {
    return apiRequest<{ configured: boolean; publicKey: string | null }>('/notifications/push/vapid-public', {
      method: 'GET',
    });
  },

  getPushSubscriptionStatus: async (): Promise<ApiResponse<{ subscribed: boolean; count?: number }>> => {
    return apiRequest<{ subscribed: boolean; count?: number }>('/notifications/push/status', {
      method: 'GET',
    });
  },

  subscribePush: async (subscription: Record<string, unknown>) => {
    return apiRequest('/notifications/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    });
  },

  unsubscribePush: async (endpoint: string) => {
    return apiRequest('/notifications/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    });
  },

  // Communications API Methods
  sendBroadcast: async (data: Record<string, any>) => {
    return apiRequest<any>('/communications/send', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getSmsTemplates: async (params?: { search?: string; category?: string; channel?: string; activeOnly?: boolean }) => {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.category) query.append('category', params.category);
    if (params?.channel) query.append('channel', params.channel);
    if (params?.activeOnly) query.append('activeOnly', 'true');
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<any[]>(`/communications/templates${suffix}`, { method: 'GET' });
  },

  createSmsTemplate: async (data: Record<string, any>) => {
    return apiRequest<any>('/communications/templates', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateSmsTemplate: async (id: string, data: Record<string, any>) => {
    return apiRequest<any>(`/communications/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  deleteSmsTemplate: async (id: string) => {
    return apiRequest<any>(`/communications/templates/${id}`, {
      method: 'DELETE',
    });
  },

  getCommunicationReports: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    channel?: string;
    recipientType?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const query = new URLSearchParams();
    if (params?.page != null) query.append('page', String(params.page));
    if (params?.limit != null) query.append('limit', String(params.limit));
    if (params?.search) query.append('search', params.search);
    if (params?.status) query.append('status', params.status);
    if (params?.channel) query.append('channel', params.channel);
    if (params?.recipientType) query.append('recipientType', params.recipientType);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<any>(`/communications/reports${suffix}`, { method: 'GET' });
  },

  getCommunicationStats: async () => {
    return apiRequest<any>('/communications/stats', { method: 'GET' });
  },

  downloadHolidaysPDF: async (params: { year?: string; division?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params.year) query.append('year', params.year);
    if (params.division) query.append('division', params.division);
    if (params.search) query.append('search', params.search);

    const token = auth.getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/holidays/export/pdf?${query.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      throw new Error('Failed to export PDF');
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Holidays_Report_${params.year || 'All'}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },

  downloadHolidaysXLSX: async (params: { year?: string; division?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params.year) query.append('year', params.year);
    if (params.division) query.append('division', params.division);
    if (params.search) query.append('search', params.search);

    const token = auth.getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/holidays/export/xlsx?${query.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      throw new Error('Failed to export Excel report');
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Holidays_Report_${params.year || 'All'}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },

  getTransportReports: async (params?: {
    search?: string;
    status?: string;
    academicYear?: string;
    page?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.status) query.append('status', params.status);
    if (params?.academicYear) query.append('academicYear', params.academicYear);
    if (params?.page) query.append('page', params.page.toString());
    if (params?.limit) query.append('limit', params.limit.toString());

    return apiRequest<any>(`/transport/reports?${query.toString()}`, { method: 'GET' });
  },

  exportTransportReports: async (params?: {
    search?: string;
    status?: string;
    academicYear?: string;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.status) query.append('status', params.status);
    if (params?.academicYear) query.append('academicYear', params.academicYear);

    const token = auth.getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/transport/reports/export?${query.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      throw new Error('Failed to export Transport report');
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Employee_Transport_Requests_${new Date().toISOString().split('T')[0]}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  },

  getBusWiseReports: async (params?: {
    date?: string;
    search?: string;
    onlyLate?: boolean;
    page?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.date) query.append('date', params.date);
    if (params?.search) query.append('search', params.search);
    if (params?.onlyLate !== undefined) query.append('onlyLate', params.onlyLate.toString());
    if (params?.page) query.append('page', params.page.toString());
    if (params?.limit) query.append('limit', params.limit.toString());

    return apiRequest<any>(`/transport/bus-reports?${query.toString()}`, { method: 'GET' });
  }
};

export const reportsApi = api;


