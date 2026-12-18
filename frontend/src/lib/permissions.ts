/**
 * Role-Based Permission System
 * 
 * Centralized permission checks for all workspace features.
 * Each function returns true/false based on user role.
 */

export type UserRole = 'super_admin' | 'sub_admin' | 'hr' | 'hod' | 'manager' | 'employee';

export interface User {
    role: UserRole;
    roles?: UserRole[];
    dataScope?: 'all' | 'department' | 'division' | 'own';
    departments?: any[];
    featureControl?: string[];
    /** Holiday groups this user may manage (scoped calendar write). */
    managedHolidayGroupIds?: string[];
    holidayDivisionMapping?: { division: string; departments: string[]; employeeGroups: string[] }[];
    profileApprovalConfig?: {
        allFields: boolean;
        allowedFields: string[];
    };
}

// ==========================================
// ROLE HIERARCHY
// ==========================================

const ROLE_LEVELS: Record<UserRole, number> = {
    super_admin: 100,
    sub_admin: 80,
    hr: 60,
    hod: 50,
    manager: 40,
    employee: 10,
};

/**
 * Check if user has at least the specified role level
 */
export function hasRoleLevel(user: User | null | undefined, minRole: UserRole): boolean {
    if (!user) return false;
    const userLevel = ROLE_LEVELS[user.role] || 0;
    const minLevel = ROLE_LEVELS[minRole] || 0;
    return userLevel >= minLevel;
}

/**
 * Check if user has any of the specified roles
 */
export function hasAnyRole(user: User | null | undefined, roles: UserRole[]): boolean {
    if (!user) return false;
    return roles.includes(user.role);
}

/**
 * Check if user is in a management role (can see others' data and take actions)
 */
export function isManagementRole(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager']);
}

// ==========================================
// PAGE ACCESS PERMISSIONS
// ==========================================

export const PAGE_PERMISSIONS: Record<string, UserRole[]> = {
    '/dashboard': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/employees': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/attendance': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/leaves': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/ccl': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/departments': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/shifts': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/shift-roster': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/payroll-transactions': ['sub_admin', 'hr', 'manager', 'employee'],
    '/pay-register': ['sub_admin', 'hr', 'manager', 'employee'],
    '/payments': ['sub_admin', 'hr', 'manager', 'employee'],
    '/payslips': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/allowances-deductions': ['sub_admin', 'hr', 'manager', 'employee'],
    '/loans': ['sub_admin', 'hr', 'manager', 'employee'],
    '/arrears': ['sub_admin', 'hr', 'manager', 'employee'],
    '/ot-permissions': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/reports': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/settings': ['sub_admin', 'hr', 'manager', 'employee'],
    '/users': ['sub_admin', 'hr', 'manager'],
    '/profile': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/confused-shifts': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/holidays': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/resignations': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/promotions-transfers': ['sub_admin', 'hr', 'hod', 'manager', 'employee', 'super_admin'],
    '/complaints': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/transport': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/divisions': ['sub_admin', 'hr'],
    '/employee-updates': ['sub_admin', 'hr', 'hod', 'manager', 'employee'],
    '/superadmin/holidays': ['sub_admin', 'hr', 'manager'],
    '/superadmin/manual-deductions': ['sub_admin', 'hr', 'super_admin'],
};

export function canAccessPage(user: User, pagePath: string): boolean {
    // Hard stop: only super_admin can access any superadmin route.
    if (pagePath.startsWith('/superadmin')) {
        return user.role === 'super_admin';
    }

    const allowedRoles = PAGE_PERMISSIONS[pagePath];
    if (!allowedRoles) return true; // Default allow if not specified
    return hasAnyRole(user, allowedRoles);
}

// ==========================================
// EMPLOYEE MANAGEMENT PERMISSIONS
// ==========================================

export function canViewEmployees(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'EMPLOYEES');
}

export function canViewApplications(user: User): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (canViewFeature(user, 'EMPLOYEE_APPLICATIONS')) return true;
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canVerifyFeature(user, 'EMPLOYEES');
}

/**
 * Stage 3: Finalize Salary - Restricted to Super Admin ONLY as per requirement.
 */
export function canFinalizeSalary(user: User): boolean {
    return hasAnyRole(user, ['super_admin']);
}

export function canCreateEmployee(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'EMPLOYEES');
}

/** Create or edit employee applications — EMPLOYEE_APPLICATIONS:write, EMPLOYEES:write, or EMPLOYEES:verify. */
export function canCreateApplication(user: User): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (canManageFeature(user, 'EMPLOYEE_APPLICATIONS')) return true;
    if (!hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager'])) return false;
    return canManageFeature(user, 'EMPLOYEES') || canVerifyFeature(user, 'EMPLOYEES');
}

/** Set second salary on applications/employees — SuperAdmin or explicit EMPLOYEES:second_salary. */
export function canEditSecondSalary(user: User): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!user.featureControl || user.featureControl.length === 0) return false;
    return user.featureControl.includes('EMPLOYEES:second_salary');
}

export function canEditEmployee(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'EMPLOYEES');
}

export function canDeleteEmployee(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'EMPLOYEES');
}

export function canExportEmployees(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'EMPLOYEES');
}

export function canImportEmployees(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'EMPLOYEES');
}

// ==========================================
// ATTENDANCE PERMISSIONS
// ==========================================

export function canViewAttendance(user: User): boolean {
    return true && canViewFeature(user, 'ATTENDANCE'); // All roles can view attendance (scoped by backend)
}

export function canEditAttendance(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod']) && canManageFeature(user, 'ATTENDANCE');
}

export function canApproveAttendance(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod']) && canManageFeature(user, 'ATTENDANCE');
}

export function canExportAttendance(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'ATTENDANCE');
}

// ==========================================
// LEAVE MANAGEMENT PERMISSIONS
// ==========================================

export function canViewLeaves(user: User): boolean {
    return true && canViewFeature(user, 'LEAVE_OD'); // All roles can view leaves (scoped by backend)
}

export function canApplyLeave(user: User): boolean {
    return true && canManageFeature(user, 'LEAVE_OD'); // All roles can apply for leaves
}

export function canApproveLeaves(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'LEAVE_OD');
}

export function canRejectLeaves(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'LEAVE_OD');
}

export function canDeleteLeaves(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'LEAVE_OD');
}

// ==========================================
// PAYROLL PERMISSIONS
// ==========================================

export function canViewPayroll(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'PAYMENTS');
}

export function canProcessPayroll(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'PAYMENTS');
}

export function canEditPayroll(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'PAYMENTS');
}

export function canViewPayslips(user: User): boolean {
    return true && canViewFeature(user, 'PAYSLIPS'); // All roles (employees see their own)
}

/** PAYSLIPS:write or admin — view payslips for employees within data scope */
export function canViewScopedPayslips(user: User): boolean {
    if (!user) return false;
    if (hasAnyRole(user, ['super_admin', 'sub_admin', 'hr'])) return true;
    return canManageFeature(user, 'PAYSLIPS');
}

/** Self-only payslip viewer (PAYSLIPS:read without write) */
export function canViewOwnPayslipsOnly(user: User): boolean {
    return canViewPayslips(user) && !canViewScopedPayslips(user);
}

export function canReleasePayslips(user: User): boolean {
    if (!user) return false;
    if (hasAnyRole(user, ['super_admin', 'sub_admin', 'hr'])) return true;
    if (!user.featureControl || user.featureControl.length === 0) return false;
    return user.featureControl.includes('PAYSLIPS:release');
}

export function canGeneratePayslips(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'PAYSLIPS');
}

export function canViewPayRegister(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'manager', 'employee']) && canViewFeature(user, 'PAY_REGISTER');
}

export function canManagePayRegister(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'PAY_REGISTER');
}

export function canViewAllowances(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'ALLOWANCES_DEDUCTIONS');
}

export function canManageAllowances(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'ALLOWANCES_DEDUCTIONS');
}

export function canViewLoans(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canViewFeature(user, 'LOANS');
}

export function canManageLoans(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'LOANS');
}

export function canViewArrears(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'ARREARS');
}

export function canManageArrears(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'ARREARS');
}

// ==========================================
// DEPARTMENT MANAGEMENT PERMISSIONS
// ==========================================

export function canViewDepartments(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager']) && canViewFeature(user, 'DEPARTMENTS');
}

export function canCreateDepartment(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'DEPARTMENTS');
}

export function canEditDepartment(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'DEPARTMENTS');
}

export function canDeleteDepartment(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'manager', 'employee']) && canManageFeature(user, 'DEPARTMENTS');
}

export function canViewDepartmentSettings(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canViewFeature(user, 'DEPARTMENTAL_SETTINGS');
}

export function canManageDepartmentSettings(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'DEPARTMENTAL_SETTINGS');
}

// ==========================================
// DIVISION MANAGEMENT PERMISSIONS
// ==========================================

export function canViewDivisions(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr']) && canViewFeature(user, 'DIVISIONS');
}

export function canManageDivisions(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr']) && canManageFeature(user, 'DIVISIONS');
}

// ==========================================
// EMPLOYEE UPDATES PERMISSIONS
// ==========================================

export function canViewEmployeeUpdates(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr']) && canViewFeature(user, 'EMPLOYEE_UPDATES');
}

export function canManageEmployeeUpdates(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr']) && canManageFeature(user, 'EMPLOYEE_UPDATES');
}

// ==========================================
// SHIFT MANAGEMENT PERMISSIONS
// ==========================================

export function canViewShifts(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager']) && canViewFeature(user, 'SHIFTS');
}

export function canCreateShift(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'SHIFTS');
}

export function canEditShift(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'SHIFTS');
}

export function canDeleteShift(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager', 'employee']) && canManageFeature(user, 'SHIFTS');
}

export function canAssignShifts(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'SHIFTS');
}

export function canViewShiftRoster(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'SHIFT_ROSTER');
}

export function canManageShiftRoster(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'SHIFT_ROSTER');
}

export function canViewConfusedShifts(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'CONFUSED_SHIFTS');
}

export function canResolveConfusedShifts(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'CONFUSED_SHIFTS');
}

// ==========================================
// USER MANAGEMENT PERMISSIONS
// ==========================================

// ==========================================
// RESIGNATION PERMISSIONS
// ==========================================

export function canViewResignation(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'RESIGNATION');
}

export function canApplyResignation(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'RESIGNATION');
}

export function canApproveResignation(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager']) && canManageFeature(user, 'RESIGNATION');
}

/**
 * Terminate read permission — TERMINATION:read (or TERMINATION:write / legacy RESIGNATION:terminate).
 */
export function canViewTerminationRequests(
    user: User,
    settings?: { workflow?: { terminationAllowedRoles?: string[] } }
): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager'])) return false;

    if (!user.featureControl || user.featureControl.length === 0) {
        const role = String(user.role || '').toLowerCase();
        const allowedRoles = settings?.workflow?.terminationAllowedRoles || ['super_admin', 'hr'];
        return allowedRoles.includes(role);
    }

    return canViewFeature(user, 'TERMINATION');
}

/**
 * Terminate write permission — TERMINATION:write.
 */
export function canTerminateEmployee(
    user: User,
    settings?: { workflow?: { terminationAllowedRoles?: string[] } }
): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager'])) return false;

    if (!user.featureControl || user.featureControl.length === 0) {
        const role = String(user.role || '').toLowerCase();
        const allowedRoles = settings?.workflow?.terminationAllowedRoles || ['super_admin', 'hr'];
        return allowedRoles.includes(role);
    }

    return canManageFeature(user, 'TERMINATION');
}

/**
 * Abscond read permission — ABSCOND:read (or ABSCOND:write).
 */
export function canViewAbscondRequests(
    user: User,
    settings?: { workflow?: { terminationAllowedRoles?: string[] } }
): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager'])) return false;

    if (!user.featureControl || user.featureControl.length === 0) {
        const role = String(user.role || '').toLowerCase();
        const allowedRoles = settings?.workflow?.terminationAllowedRoles || ['super_admin', 'hr'];
        return allowedRoles.includes(role);
    }

    return canViewFeature(user, 'ABSCOND');
}

/**
 * Abscond write permission — ABSCOND:write.
 */
export function canAbscondEmployee(
    user: User,
    settings?: { workflow?: { terminationAllowedRoles?: string[] } }
): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager'])) return false;

    if (!user.featureControl || user.featureControl.length === 0) {
        const role = String(user.role || '').toLowerCase();
        const allowedRoles = settings?.workflow?.terminationAllowedRoles || ['super_admin', 'hr'];
        return allowedRoles.includes(role);
    }

    return canManageFeature(user, 'ABSCOND');
}

export function canAccessResignationsPage(user: User): boolean {
    return canViewResignation(user) || canViewTerminationRequests(user) || canViewAbscondRequests(user);
}

export function canManageResignationRequest(
    user: User,
    requestType?: string,
    settings?: { workflow?: { terminationAllowedRoles?: string[] } }
): boolean {
    if (requestType === 'termination') {
        return canTerminateEmployee(user, settings);
    }
    if (requestType === 'obsconded' || requestType === 'absconded') {
        return canAbscondEmployee(user, settings);
    }
    return canApproveResignation(user);
}

// ==========================================
// PROMOTIONS & TRANSFERS (split modules + legacy combined key)
// ==========================================

export type PtRequestType = 'promotion' | 'demotion' | 'transfer' | 'increment';

/** Salary-path types live under PROMOTIONS; org-move-only under TRANSFERS. */
export function isPromotionRequestType(requestType: string | null | undefined): boolean {
    return requestType === 'promotion' || requestType === 'demotion' || requestType === 'increment';
}

export function isTransferRequestType(requestType: string | null | undefined): boolean {
    return requestType === 'transfer';
}

function canViewPromotionsModule(user: User): boolean {
    return canViewFeature(user, 'PROMOTIONS') || canViewFeature(user, 'PROMOTIONS_TRANSFERS');
}

function canManagePromotionsModule(user: User): boolean {
    return canManageFeature(user, 'PROMOTIONS') || canManageFeature(user, 'PROMOTIONS_TRANSFERS');
}

function canViewTransfersModule(user: User): boolean {
    return canViewFeature(user, 'TRANSFERS') || canViewFeature(user, 'PROMOTIONS_TRANSFERS');
}

function canManageTransfersModule(user: User): boolean {
    return canManageFeature(user, 'TRANSFERS') || canManageFeature(user, 'PROMOTIONS_TRANSFERS');
}

export function canViewPromotionTransfer(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return (
        hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) &&
        (canViewPromotionsModule(user) || canViewTransfersModule(user))
    );
}

export function canViewPromotionRequests(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewPromotionsModule(user);
}

export function canViewTransferRequests(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewTransfersModule(user);
}

export function canViewPtRequestType(user: User, requestType: string | null | undefined): boolean {
    if (isTransferRequestType(requestType)) return canViewTransferRequests(user);
    if (isPromotionRequestType(requestType)) return canViewPromotionRequests(user);
    return canViewPromotionTransfer(user);
}

/** Create/manage promotions, demotions, or increments. */
export function canCreatePromotion(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManagePromotionsModule(user);
}

/** Create/manage transfers. */
export function canCreateTransfer(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageTransfersModule(user);
}

export function canCreatePromotionTransfer(user: User): boolean {
    return canCreatePromotion(user) || canCreateTransfer(user);
}

export function canCreatePtRequestType(user: User, requestType: string | null | undefined): boolean {
    if (isTransferRequestType(requestType)) return canCreateTransfer(user);
    if (isPromotionRequestType(requestType)) return canCreatePromotion(user);
    return false;
}

export function canApprovePromotion(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager']) && canManagePromotionsModule(user);
}

export function canApproveTransfer(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager']) && canManageTransfersModule(user);
}

export function canApprovePromotionTransfer(user: User): boolean {
    return canApprovePromotion(user) || canApproveTransfer(user);
}

export function canApprovePtRequestType(user: User, requestType: string | null | undefined): boolean {
    if (isTransferRequestType(requestType)) return canApproveTransfer(user);
    if (isPromotionRequestType(requestType)) return canApprovePromotion(user);
    return false;
}

/** Hard-delete requests (super/sub-admin only; server enforces scope and blocks approved rows). */
export function canDeletePromotionTransferRequest(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return (
        user.role === 'sub_admin' &&
        (canManagePromotionsModule(user) || canManageTransfersModule(user))
    );
}

export function canDeletePtRequestType(user: User, requestType: string | null | undefined): boolean {
    if (user.role === 'super_admin') return true;
    if (user.role !== 'sub_admin') return false;
    if (isTransferRequestType(requestType)) return canManageTransfersModule(user);
    if (isPromotionRequestType(requestType)) return canManagePromotionsModule(user);
    return false;
}

// ==========================================
// USER MANAGEMENT PERMISSIONS
// ==========================================

export function canViewUsers(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canViewFeature(user, 'USERS');
}

export function canCreateUser(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canManageFeature(user, 'USERS');
}

export function canEditUser(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canManageFeature(user, 'USERS');
}

export function canDeleteUser(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canManageFeature(user, 'USERS');
}

export function canResetPassword(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canManageFeature(user, 'USERS');
}

// ==========================================
// REPORT PERMISSIONS
// ==========================================

export function canViewReports(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canViewFeature(user, 'REPORTS');
}

export function canExportReports(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'REPORTS');
}

export function canViewFinancialReports(user: User): boolean {
    return hasAnyRole(user, ['sub_admin', 'hr', 'employee']) && canViewFeature(user, 'REPORTS');
}

// ==========================================
// SETTINGS PERMISSIONS
// ==========================================

export function canViewSettings(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'GENERAL_SETTINGS');
}

export function canEditSettings(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'GENERAL_SETTINGS');
}

// ==========================================
// BONUS MANAGEMENT PERMISSIONS
// ==========================================

export function canViewBonusPolicies(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'BONUS_POLICIES');
}

export function canManageBonusPolicies(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'BONUS_POLICIES');
}

export function canViewBonusCalculator(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'BONUS_CALCULATOR');
}

export function canViewBonusBatches(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canViewFeature(user, 'BONUS_BATCHES');
}

export function canManageBonusBatches(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'employee']) && canManageFeature(user, 'BONUS_BATCHES');
}

// ==========================================
// FEATURE CONTROL OVERRIDE
// ==========================================

/**
 * Check if user has access to a specific feature
 * Respects user-specific featureControl overrides
 */
export function hasFeatureAccess(user: User, featureCode: string): boolean {
    if (!user) return false;
    // If user has featureControl array, check if feature is included
    if (user.featureControl && Array.isArray(user.featureControl)) {
        // Backward compatibility: Exact match checks for full access or legacy format
        if (user.featureControl.includes(featureCode)) return true;

        // Granular check: Check for specific read/write permissions
        // If simply checking for "access" (read), we accept read or write
        return user.featureControl.includes(`${featureCode}:read`) ||
            user.featureControl.includes(`${featureCode}:write`);
    }
    // Default: allow access (will be controlled by role-based permissions)
    return true;
}

/**
 * Check if user has explicit READ permission for a feature
 * Accepts 'feature', 'feature:read', or 'feature:write'
 * When featureControl is empty (not yet resolved from Settings), defaults to true for backward compatibility.
 */
export function canViewFeature(user: User, featureCode: string): boolean {
    if (!user) return false;
    if (!user.featureControl || user.featureControl.length === 0) return true; // Default allow if empty (legacy/role-based)

    return user.featureControl.includes(featureCode) ||
        user.featureControl.includes(`${featureCode}:read`) ||
        user.featureControl.includes(`${featureCode}:write`);
}

/**
 * Check if user has explicit WRITE permission for a feature
 * Accepts 'feature' or 'feature:write'
 * When featureControl is empty (e.g. before layout has resolved from Settings), returns false so write
 * actions are not shown until read/write are properly loaded — fixes immediate post-login showing write.
 */
export function canManageFeature(user: User, featureCode: string): boolean {
    if (!user) return false;
    if (!user.featureControl || user.featureControl.length === 0) return false; // No write until resolved

    return user.featureControl.includes(featureCode) ||
        user.featureControl.includes(`${featureCode}:write`);
}

/**
 * Generic granular permission check
 */
export function hasGranularPermission(user: User, featureCode: string, type: 'read' | 'write'): boolean {
    if (type === 'read') return canViewFeature(user, featureCode);
    if (type === 'write') return canManageFeature(user, featureCode);
    return false;
}

/**
 * Check if user has VERIFY permission for a feature.
 * This is completely independent of read/write — must be explicitly granted.
 * Accepts 'feature:verify' ONLY. Write does NOT imply verify.
 */
export function canVerifyFeature(user: User, featureCode: string): boolean {
    if (!user) return false;
    // Superadmin and Sub Admin ALWAYS have verify permission if no explicit control
    if (hasAnyRole(user, ['super_admin', 'sub_admin']) && (!user.featureControl || user.featureControl.length === 0)) return true;
    if (!user.featureControl || user.featureControl.length === 0) return true; // Default allow if empty (legacy/role-based)

    return user.featureControl.includes(featureCode) ||
        user.featureControl.includes(`${featureCode}:verify`);
}

/**
 * Check if user has BANK permission for a feature.
 * Must be explicitly granted with 'feature:bank'.
 */
export function canBankUpdateFeature(user: User, featureCode: string): boolean {
    if (!user) return false;
    if (!user.featureControl || user.featureControl.length === 0) return true; // Default allow if empty (legacy/role-based)

    return user.featureControl.includes(featureCode) ||
        user.featureControl.includes(`${featureCode}:bank`);
}

/** OD evidence from device gallery / file picker (not live camera). Must be explicitly granted with LEAVE_OD:file. */
export function canOdUploadFromDevice(user: User | null | undefined): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!user.featureControl || user.featureControl.length === 0) return false;
    return user.featureControl.includes('LEAVE_OD:file');
}

/**
 * Specifically for bank details update workflow
 */
export function canUpdateBankDetails(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'manager']) && canBankUpdateFeature(user, 'EMPLOYEES');
}

// ==========================================
/**
 * Sub Admin / Principal profile approval permission (SDMS flow).
 * Allowed if super_admin, or user has explicit EMPLOYEES:profile_approval or EMPLOYEES:edit.
 */
export function canApproveProfileRequests(user: User | null | undefined): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    if (!user.featureControl || user.featureControl.length === 0) {
        return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr']);
    }
    return user.featureControl.includes('EMPLOYEES:profile_approval');
}

export function canViewProfileRequests(user: User | null | undefined): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    return canApproveProfileRequests(user) || canViewFeature(user, 'PROFILE_REQUESTS');
}

const PROFILE_FIELD_ALIASES: Record<string, string[]> = {
    phone: ['phone_number', 'contact_number'],
    phone_number: ['phone', 'contact_number'],
    contact_number: ['phone', 'phone_number'],
    personal_email: ['email'],
    email: ['personal_email'],
    profilePhoto: ['profile_photo'],
    profile_photo: ['profilePhoto'],
    proposedSalary: ['gross_salary'],
    gross_salary: ['proposedSalary'],
    address: ['present_address'],
    present_address: ['address'],
    employee_group_id: ['employee_group', 'employeeGroupId', 'employeeGroup'],
    employee_group: ['employee_group_id'],
    dob: ['date_of_birth'],
    date_of_birth: ['dob'],
    doj: ['joining_date'],
    joining_date: ['doj'],
    bank_account_no: ['bankAccountNo'],
    bankAccountNo: ['bank_account_no'],
    bank_name: ['bankName'],
    bankName: ['bank_name'],
    bank_place: ['bankPlace'],
    bankPlace: ['bank_place'],
    ifsc_code: ['ifscCode'],
    ifscCode: ['ifsc_code'],
    salary_mode: ['salaryMode'],
    salaryMode: ['salary_mode'],
    second_salary: ['secondSalary'],
    secondSalary: ['second_salary'],
    division_id: ['divisionId', 'division'],
    department_id: ['departmentId', 'department'],
    designation_id: ['designationId', 'designation'],
};

/**
 * Check if the user is authorized to approve a specific profile field.
 * Returns true if super_admin or if user has global approval or the field is in allowedFields.
 */
export function canApproveProfileField(user: User | null | undefined, fieldId: string): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    const config = (user as any).profileApprovalConfig;
    if (!config || config.allFields !== false) return true;
    const allowed = Array.isArray(config.allowedFields) ? config.allowedFields : [];
    if (allowed.includes(fieldId)) return true;
    const aliases = PROFILE_FIELD_ALIASES[fieldId] || [];
    return aliases.some(alias => allowed.includes(alias));
}

/**
 * Returns list of allowed fields for profile approval, or null if unrestricted.
 */
export function getAllowedProfileApprovalFields(user: User | null | undefined): string[] | null {
    if (!user) return null;
    if (user.role === 'super_admin') return null;
    const config = (user as any).profileApprovalConfig;
    if (!config || config.allFields !== false) return null;
    return Array.isArray(config.allowedFields) ? config.allowedFields : [];
}

// DATA SCOPE HELPERS
// ==========================================

export function canViewAllData(user: User): boolean {
    return user.dataScope === 'all' || hasAnyRole(user, ['sub_admin']);
}

export function canViewDepartmentData(user: User): boolean {
    return user.dataScope === 'department' || hasAnyRole(user, ['hr', 'hod']);
}

export function canViewDivisionData(user: User): boolean {
    return user.dataScope === 'division';
}

export function canViewOwnDataOnly(user: User): boolean {
    return user.dataScope === 'own' || user.role === 'employee';
}

// ==========================================
// OT & PERMISSIONS
// ==========================================

export function canViewOT(user: User): boolean {
    return true && canViewFeature(user, 'OT_PERMISSIONS'); // All roles can view (scoped by backend)
}

export function canApplyOT(user: User): boolean {
    return true && canManageFeature(user, 'OT_PERMISSIONS'); // All roles can apply
}

export function canApproveOT(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'OT_PERMISSIONS');
}

export function canRejectOT(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'OT_PERMISSIONS');
}

export function canViewPermissions(user: User): boolean {
    return true && canViewFeature(user, 'OT_PERMISSIONS'); // All roles can view (scoped by backend)
}

export function canApplyPermission(user: User): boolean {
    return true && canManageFeature(user, 'OT_PERMISSIONS'); // All roles can apply
}

export function canApprovePermission(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'OT_PERMISSIONS');
}

export function canRejectPermission(user: User, minRole: UserRole): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager', 'employee']) && canManageFeature(user, 'OT_PERMISSIONS');
}

// ==========================================
// HOLIDAY CALENDAR PERMISSIONS
// ==========================================

export function canViewHolidayCalendar(user: User): boolean {
    return true && canViewFeature(user, 'HOLIDAY_CALENDAR');
}

export function canManageHolidayCalendar(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return canManageFeature(user, 'HOLIDAY_CALENDAR');
}

/** Global manage: can create/edit GLOBAL holidays (org-wide) and holiday groups. */
export function canManageHolidayCalendarGlobal(user: User): boolean {
    if (user.role === 'super_admin') return true;
    return canManageFeature(user, 'HOLIDAY_CALENDAR_MANAGE_GLOBAL');
}

export function canManageHolidayGroups(user: User): boolean {
    return canManageHolidayCalendarGlobal(user);
}

function mappingRowsOverlap(
    holidayRows: { division: string; departments?: string[]; employeeGroups?: string[] }[] | undefined,
    userRows: { division: string; departments?: string[]; employeeGroups?: string[] }[] | undefined
): boolean {
    const norm = (rows?: { division: string; departments?: string[]; employeeGroups?: string[] }[]) =>
        (rows || []).map((m) => ({
            division: String(m.division),
            departments: (m.departments || []).map(String),
            employeeGroups: (m.employeeGroups || []).map(String),
        }));
    const h = norm(holidayRows);
    const u = norm(userRows);
    if (!h.length || !u.length) return false;
    return h.some((hr) =>
        u.some((ur) => {
            if (hr.division !== ur.division) return false;
            const deptOk =
                hr.departments.length === 0 || ur.departments.length === 0
                    ? true
                    : hr.departments.some((d) => ur.departments.includes(d));
            if (!deptOk) return false;
            const grpOk =
                hr.employeeGroups.length === 0 || ur.employeeGroups.length === 0
                    ? true
                    : hr.employeeGroups.some((g) => ur.employeeGroups.includes(g));
            return grpOk;
        })
    );
}

/** Whether the user may edit/deactivate this holiday row (scoped managers: group or mapping rows). */
export function canEditHolidayRecord(
    user: User,
    holiday: {
        scope?: string;
        groupId?: string | { _id: string };
        divisionMapping?: {
            division: string | { _id: string; name?: string; code?: string };
            departments?: (string | { _id: string; name?: string })[];
            employeeGroups?: (string | { _id: string; name?: string; code?: string })[];
        }[];
    }
): boolean {
    if (!canManageHolidayCalendar(user)) return false;
    if (canManageHolidayCalendarGlobal(user)) return true;
    if (holiday.scope === 'GLOBAL') return false;
    if (holiday.scope === 'MAPPING') {
        return mappingRowsOverlap(
            (holiday.divisionMapping || []).map((m) => ({
                division: typeof m.division === 'object' ? (m.division as { _id: string })._id : m.division,
                departments: (m.departments || []).map((d) => (typeof d === 'object' ? (d as { _id: string })._id : d)),
                employeeGroups: (m.employeeGroups || []).map((g) => (typeof g === 'object' ? (g as { _id: string })._id : g)),
            })),
            user.holidayDivisionMapping
        );
    }
    const gid = typeof holiday.groupId === 'object' ? holiday.groupId?._id : holiday.groupId;
    if (!gid) return false;
    const allowed = user.managedHolidayGroupIds || [];
    return allowed.includes(gid);
}

export function canViewComplaints(user: User): boolean {
    return true && canViewFeature(user, 'COMPLAINTS');
}

export function canApplyComplaints(user: User): boolean {
    return true && canManageFeature(user, 'COMPLAINTS');
}

export function canActionComplaints(user: User): boolean {
    return hasAnyRole(user, ['super_admin', 'sub_admin', 'hr', 'hod', 'manager']) && canManageFeature(user, 'COMPLAINTS');
}

