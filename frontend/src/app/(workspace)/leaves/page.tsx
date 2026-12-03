'use client';

import { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import {
  leavesStateToUrlFilters,
  splitUrlIdList,
} from '@/lib/leaves/urlFilters';
import {
  useLeavesUrlDateRestoreFlag,
  useLeavesUrlHydration,
  useSyncLeavesUrlFilters,
} from '@/lib/leaves/useLeavesUrlFilters';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import dynamic from 'next/dynamic';
import { api } from '@/lib/api';
import {
  buildLeaveODPayPeriodOptions,
  matchLeaveODPayPeriodSelectValue,
} from '@/lib/payPeriodRange';
import {
  buildCrossPayrollPeriodLeaveError,
  capToDateToPayrollPeriod,
  getLeaveApplyPayrollPeriod,
  earliestIsoDate,
} from '@/lib/leavePayrollPeriod';
import {
  computeCapTrackedEffectiveRemaining,
  fyBalanceForCapTrackedType,
  resolvePooledMonthlyRemaining,
  todayIsoDate,
} from '@/lib/leaveApplyPeriodContext';
import {
  getApplyDateCheckBannerState,
  getLeaveAttendanceSuggestion,
  isDayFullyCovered,
  resolveDayHalfCoverage,
} from '@/lib/leaveApplyApprovedRecords';
import { ACTION_REQUIRED_EXPORT_STATUS } from '@/lib/leaveOdReportExport';
import { getHoursOdAttendanceSuggestion } from '@/lib/hoursOdAttendanceSuggestion';
import { computeHoursOdCredit, formatMinsAsHm, timeStringsOverlap } from '@/lib/hoursOdOverlap';
import LeaveApplyDateCheckBanner from '@/components/leave/LeaveApplyDateCheckBanner';
import LeaveDetailAttendancePreview from '@/components/leave/LeaveDetailAttendancePreview';
import type { LeaveAttendancePreview } from '@/lib/leaveDetailAttendancePreview';
import {
  calculateLeaveNumberOfDays,
  checkDayHalfCoverageConflict,
  expandLeaveToDailySegments,
  getLeaveDetailDisplay,
  isSameCalendarDay,
  normalizeLeaveBoundaries,
  type LeaveBoundaryInput,
} from '@/lib/leaveDayRange';
import LeaveDayPortionControls from '@/components/leave/LeaveDayPortionControls';
import { PreviousOrgScopeBadge } from '@/components/leave/PreviousOrgScopeBadge';
import ODDetailCard from '@/components/od/ODDetailCard';
import {
  getLeaveOdRecordOrgIds,
  getPreviousOrgActionHint,
  isLeaveOdInUserOrgScope,
  isPreviousOrgLeaveOdForViewer,
} from '@/lib/leaveOdOrgScope';
import {
  buildStatusLabelMap,
  formatLeaveStatusLabel as fmtLeaveStatus,
  formatOdStatusLabel as fmtOdStatus,
  leaveStatusFilterFromDefs,
  odStatusFilterFromDefs,
  type LeaveOdStatusDef,
} from '@/lib/leaveOdStatus';
import {
  OD_WEB_TRAIL_BATCH_FLUSH,
  OD_WEB_TRAIL_FLUSH_MS,
  OD_WEB_TRAIL_POLL_MS,
  OD_WEB_TRAIL_POSITION_OPTIONS,
  shouldAppendOdWebTrailPoint,
} from '@/lib/odWebTrailSampling';
import { getOdDisplayPunchTimings, isCoEligibleOdForPunchDisplay } from '@/lib/odPunchTimings';
import { formatOdEvidenceMinutes } from '@/lib/formatOdDuration';
import {
  joinOdTrailRoom,
  leaveOdTrailRoom,
  publishOdTrailPoints,
  subscribeOdTrailUpdates,
} from '@/lib/odTrailSocket';
import { MultiSelect } from '@/components/MultiSelect';
import {
  buildDivisionToDepartmentIdsMap,
  getDepartmentsForDivision,
} from '@/lib/divisionDepartmentUtils';
import { auth } from '@/lib/auth';
import {
  canViewLeaves,
  canApproveLeaves,  // Used as canManageLeaves
  canOdUploadFromDevice,
} from '@/lib/permissions';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { toast } from 'react-toastify';
import Swal from 'sweetalert2';

import LocationPhotoCapture from '@/components/LocationPhotoCapture';
import EmployeeSelect from '@/components/EmployeeSelect';
import { EmployeeIdentityFromRecord } from '@/components/employee/EmployeeIdentityFromRecord';
const DualLocationMap = dynamic(() => import('@/components/DualLocationMap'), { ssr: false });
const ODRequestsMap = dynamic(() => import('@/components/ODRequestsMap'), { ssr: false });
import {
  Calendar,
  Briefcase,
  Clock3,
  CheckCircle2,
  XCircle,
  Plus,
  Search,
  Filter,
  ChevronRight,
  Eye,
  X,
  MapPin,
  ShieldCheck,
  RotateCw,
  AlertCircle,
  Clock,
  Check,
  Circle,
  FileText,
  FileSpreadsheet,
  Loader2,
  CheckCircle,
  MoreVertical,
  Edit,
  Trash2,
  Trash,
  User,
  Info,
  ChevronLeft,
  ArrowRight,
  ArrowLeft,
  Download,
  FileDown,
  Star
} from 'lucide-react';

/** Leave/OD type row from settings API (shape may vary). */
type LeaveOdTypeRow = Record<string, unknown> & {
  code?: string;
  typeCode?: string;
  name?: string;
  label?: string;
  sortOrder?: number;
  isActive?: boolean;
};

/** Stable value/label for leave & OD type dropdowns (settings may use code/name or legacy fields). */
function leaveOdTypeOptionKey(t: LeaveOdTypeRow | null | undefined): string {
  const raw = t?.code ?? t?.typeCode ?? t?._id;
  return raw != null && String(raw).trim() !== '' ? String(raw).trim() : '';
}

function leaveOdTypeOptionLabel(t: LeaveOdTypeRow | null | undefined): string {
  const raw = t?.name ?? t?.label ?? t?.code ?? t?.typeCode;
  return raw != null && String(raw).trim() !== '' ? String(raw).trim() : 'Type';
}

function normalizeLeaveOdTypesForSelect(types: unknown): LeaveOdTypeRow[] {
  if (!Array.isArray(types)) return [];
  return types
    .filter((t): t is LeaveOdTypeRow => !!t && typeof t === 'object' && (t as LeaveOdTypeRow).isActive !== false)
    .map((t) => {
      const code = leaveOdTypeOptionKey(t);
      const name = leaveOdTypeOptionLabel(t);
      return { ...t, code, name };
    })
    .filter((t) => t.code)
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
}

// Custom Stat Card
// Custom Stat Card
// Custom Stat Card
// Detailed Stat Card Component
const StatusBreakdownModal = ({ 
  isOpen, 
  onClose, 
  title, 
  breakdown,
  resolveLabel,
}: { 
  isOpen: boolean, 
  onClose: () => void, 
  title: string, 
  breakdown: Record<string, number>;
  resolveLabel?: (statusCode: string) => string;
}) => {
  if (!isOpen) return null;

  const entries = Object.entries(breakdown)
    .filter(([_, val]) => val > 0)
    .sort((a, b) => b[1] - a[1]);

  const formatBreakdownLabel = (key: string) => {
    if (resolveLabel) return resolveLabel(key);
    return key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-200">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/50">
          <h3 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">{title} Breakdown</h3>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors">
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>
        <div className="p-6 max-h-[60vh] overflow-y-auto">
          {entries.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-slate-400 text-sm font-medium">No intermediate records found.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {entries.map(([key, val]) => (
                <div key={key} className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/50">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {formatBreakdownLabel(key)}
                  </span>
                  <span className="text-lg font-black text-slate-900 dark:text-white">{val}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="p-6 bg-slate-50/50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800">
          <button
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-black uppercase tracking-widest hover:opacity-90 transition-opacity"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

const DetailedStatCard = ({ 
  title, 
  total, 
  breakdown, 
  icon: Icon, 
  colorClass, 
  loading 
}: { 
  title: string, 
  total: number, 
  breakdown: Array<{ label: string, value: number, color: string, onClick?: () => void, clickable?: boolean }>, 
  icon: any, 
  colorClass: string, 
  loading?: boolean 
}) => (
  <div className="relative overflow-hidden rounded-[2.5rem] border border-white/20 dark:border-slate-800 bg-white/70 dark:bg-slate-900/70 backdrop-blur-2xl p-6 sm:p-8 transition-all hover:shadow-2xl hover:shadow-slate-200/50 dark:hover:shadow-none group">
    <div className="relative z-10">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
          <div className={`flex h-12 w-12 items-center justify-center rounded-2xl shadow-lg ${colorClass} text-white`}>
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">{title}</p>
            <h3 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-1">
              {loading ? "..." : total} <span className="text-xs font-bold text-slate-400 uppercase tracking-widest ml-1">Total</span>
            </h3>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {breakdown.map((item, idx) => (
          <div 
            key={idx} 
            onClick={item.onClick}
            className={`relative p-4 rounded-3xl bg-slate-50/50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/50 transition-all ${item.clickable ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 hover:scale-[1.05] hover:border-blue-500/50 active:scale-95' : 'hover:scale-[1.02]'}`}
          >
            <div className="flex items-center justify-between mb-1">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">{item.label}</p>
              {item.clickable && <div className="p-0.5 rounded-full bg-blue-500/10 text-blue-600"><Plus className="w-2 h-2" /></div>}
            </div>
            <div className="flex items-center gap-2">
              <div className={`w-1.5 h-1.5 rounded-full ${item.color}`} />
              <p className="text-xl font-black text-slate-900 dark:text-white">{loading ? "..." : item.value}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
    <div className={`absolute -right-12 -top-12 h-48 w-48 rounded-full opacity-[0.03] group-hover:opacity-[0.05] transition-opacity ${colorClass}`} />
  </div>
);

const StatCard = ({ title, value, icon: Icon, bgClass, iconClass, dekorClass, loading }: { title: string, value: number | string, icon: any, bgClass: string, iconClass: string, dekorClass?: string, loading?: boolean }) => (
  <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 transition-all hover:shadow-xl dark:border-slate-800 dark:bg-slate-900 group">
    <div className="flex items-center justify-between gap-3 sm:gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-400 dark:text-slate-500 truncate group-hover:text-blue-500 transition-colors">{title}</p>
        <div className="mt-1 sm:mt-2 flex items-baseline gap-2">
          {loading ? (
            <div className="h-8 w-16 bg-slate-200 dark:bg-slate-700 rounded animate-pulse"></div>
          ) : (
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">{value}</h3>
          )}
        </div>
      </div>
      <div className={`flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-2xl shadow-lg shrink-0 transition-transform group-hover:scale-110 ${bgClass} ${iconClass}`}>
        <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
      </div>
    </div>
    {dekorClass && <div className={`absolute -right-4 -bottom-4 h-20 w-20 sm:h-24 sm:w-24 rounded-full opacity-10 group-hover:opacity-20 transition-all ${dekorClass}`} />}
  </div>
);




interface LeaveSplit {
  _id?: string;
  date: string;
  leaveType: string;
  leaveNature?: 'paid' | 'lop' | 'without_pay';
  isHalfDay?: boolean;
  halfDayType?: 'first_half' | 'second_half' | null;
  status: 'approved' | 'rejected';
  numberOfDays?: number;
  notes?: string | null;
}

interface LeaveSplitSummary {
  originalDays: number;
  originalLeaveType: string;
  totalSplits: number;
  approvedDays: number;
  rejectedDays: number;
  breakdown: Record<
    string,
    {
      leaveType: string;
      status: string;
      days: number;
    }
  >;
}

interface Employee {
  _id: string;
  employee_name: string;
  emp_no: string;
  department?: { _id: string; name: string };
  designation?: { _id: string; name: string };
  phone_number?: string;
  // Some systems may use first_name/last_name
  first_name?: string;
  last_name?: string;
}

// Helper to get display name
const getEmployeeName = (emp: Employee) => {
  if (emp.employee_name) return emp.employee_name;
  if (emp.first_name && emp.last_name) return `${emp.first_name} ${emp.last_name}`;
  if (emp.first_name) return emp.first_name;
  return emp.emp_no;
};

// Helper to get initials
const getEmployeeInitials = (emp: Employee) => {
  const name = getEmployeeName(emp);
  const parts = name.trim().split(' ');
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
  }
  return (name[0] || 'E').toUpperCase();
};

const formatDate = (date: any) => {
  if (!date) return '-';
  const d = new Date(date);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

interface LeaveApplication {
  _id: string;
  employeeId?: {
    _id: string;
    employee_name?: string;
    first_name?: string;
    last_name?: string;
    emp_no: string;
    designation?: { _id?: string; name?: string; code?: string };
    designation_id?: { _id?: string; name?: string; code?: string } | string;
  };
  emp_no?: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  numberOfDays: number;
  isHalfDay?: boolean;
  halfDayType?: string;
  fromIsHalfDay?: boolean;
  fromHalfDayType?: string;
  toIsHalfDay?: boolean;
  toHalfDayType?: string;
  purpose: string;
  contactNumber?: string;
  status: string;
  originalLeaveType?: string;
  splitStatus?: 'pending_split' | 'split_approved' | 'split_rejected' | null;
  splits?: LeaveSplit[];
  splitSummary?: LeaveSplitSummary | null;
  department?: { name: string };
  designation?: { name: string };
  appliedAt: string;
  appliedBy?: { _id: string; name: string; email: string };
  workflow?: {
    nextApprover?: string;
    nextApproverRole?: string;
    approvalChain?: Array<{
      stepOrder?: number;
      role?: string;
      stepRole?: string;
      label?: string;
      status?: string;
      actionBy?: string | { _id: string };
      actionByName?: string;
      actionByRole?: string;
      comments?: string;
      updatedAt?: string;
    }>;
    history?: any[];
  };
  changeHistory?: Array<{
    field: string;
    originalValue: any;
    newValue: any;
    modifiedBy?: { _id: string; name: string; email: string; role: string };
    modifiedByName?: string;
    modifiedByRole?: string;
    modifiedAt: string;
    reason?: string;
  }>;
  approvals?: {
    hod?: {
      approvedAt?: string;
    };
    hr?: {
      approvedAt?: string;
    };
  };
}

interface ODApplication {
  _id: string;
  employeeId?: {
    _id?: string;
    employee_name?: string;
    first_name?: string;
    last_name?: string;
    emp_no: string;
    designation?: { _id?: string; name?: string; code?: string };
    designation_id?: { _id?: string; name?: string; code?: string } | string;
  };
  emp_no?: string;
  odType: string;
  odType_extended?: 'full_day' | 'half_day' | 'hours' | null;
  odStartTime?: string;
  odEndTime?: string;
  durationHours?: number;
  fromDate: string;
  toDate: string;
  numberOfDays: number;
  isHalfDay?: boolean;
  halfDayType?: string;
  purpose: string;
  placeVisited?: string;
  contactNumber?: string;
  startEvidence?: {
    photoEvidence?: { url?: string; key?: string; exifLocation?: { latitude?: number; longitude?: number } };
    geoLocation?: { latitude?: number; longitude?: number; address?: string; capturedAt?: string };
    submittedAt?: string;
  };
  endEvidence?: {
    photoEvidence?: { url?: string; key?: string; exifLocation?: { latitude?: number; longitude?: number } };
    geoLocation?: { latitude?: number; longitude?: number; address?: string; capturedAt?: string };
    submittedAt?: string;
  };
  evidenceDurationMinutes?: number;
  photoEvidence?: { url?: string; key?: string; exifLocation?: { latitude?: number; longitude?: number } };
  geoLocation?: { latitude?: number; longitude?: number; address?: string; capturedAt?: string };
  status: string;
  department?: { name: string };
  designation?: { name: string };
  appliedAt: string;
  appliedBy?: { _id: string; name: string; email: string };
  assignedBy?: { name: string };
  workflow?: {
    nextApprover?: string;
    nextApproverRole?: string;
    approvalChain?: Array<{
      stepOrder?: number;
      role?: string;
      stepRole?: string;
      label?: string;
      status?: string;
      actionBy?: string | { _id: string };
      actionByName?: string;
      actionByRole?: string;
      comments?: string;
      updatedAt?: string;
    }>;
    history?: any[];
  };
  changeHistory?: Array<{
    field: string;
    originalValue: any;
    newValue: any;
    modifiedBy?: { _id: string; name: string; email: string; role: string };
    modifiedByName?: string;
    modifiedByRole?: string;
    modifiedAt: string;
    reason?: string;
  }>;
  approvals?: {
    hod?: {
      approvedAt?: string;
    };
    hr?: {
      approvedAt?: string;
    };
  };
}

const getStatusColor = (status: string) => {
  switch (status) {
    case 'draft':
      return 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300';
    case 'approved':
      return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
    case 'pending':
      return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400';
    case 'hod_approved':
    case 'manager_approved':
    case 'reporting_manager_approved':
    case 'hr_approved':
    case 'principal_approved':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
    case 'rejected':
    case 'hod_rejected':
    case 'hr_rejected':
    case 'manager_rejected':
    case 'reporting_manager_rejected':
    case 'principal_rejected':
      return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
    case 'cancelled':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-400';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-400';
  }
};

/** Mirrors backend `isOdApplicantOwner` for client-side checks (trail + OUT UX). */
const isOdApplicantOwnerClient = (od: any, user: any) => {
  if (!od || !user) return false;
  const uid = String(user._id || user.id || '').trim();
  if (od.appliedBy && uid && String(od.appliedBy?._id || od.appliedBy) === uid) return true;
  const empId = od.employeeId?._id || od.employeeId;
  if (user.employeeRef && empId && String(empId) === String(user.employeeRef)) return true;
  if (empId && uid && String(empId) === uid) return true;
  if (empId && user.userId && String(empId) === String(user.userId)) return true;
  if (user.employeeId && od.emp_no) {
    const a = String(user.employeeId).trim().toLowerCase();
    const b = String(od.emp_no).trim().toLowerCase();
    if (a && b && a === b) return true;
  }
  const userEmpNoCandidates = [user.emp_no, user.empNo, user.employeeNumber, user.employee_no, user.username, user.email]
    .filter(Boolean)
    .map((v: any) => String(v).trim().toLowerCase());
  const odEmpNoCandidates = [od.emp_no, od?.employeeId?.emp_no].filter(Boolean).map((v: any) => String(v).trim().toLowerCase());
  if (userEmpNoCandidates.some((val: string) => odEmpNoCandidates.includes(val))) return true;
  return false;
};

const canSubmitOdOutFromDetails = (od: any, user: any) => {
  if (!od || !user) return false;
  if (od.status !== 'draft') return false;
  if (od?.endEvidence?.submittedAt) return false;

  // Privileged roles can always submit OUT evidence for draft OD
  if (['super_admin', 'sub_admin', 'hr', 'manager', 'hod'].includes(user.role || '')) {
    return true;
  }

  const userId = String(user._id || '').trim();
  const appliedById = String(od?.appliedBy?._id || od?.appliedBy || '').trim();
  if (userId && appliedById && userId === appliedById) return true;

  const userEmpRef = String(user.employeeRef || '').trim();
  const odEmpId = String(od?.employeeId?._id || od?.employeeId || '').trim();
  if (userEmpRef && odEmpId && userEmpRef === odEmpId) return true;

  const userEmpNo = String(user.employeeId || user.emp_no || '').trim().toLowerCase();
  const odEmpNo = String(od?.emp_no || od?.employeeId?.emp_no || '').trim().toLowerCase();
  if (userEmpNo && odEmpNo && userEmpNo === odEmpNo) return true;

  return false;
};

const hasOdInEvidenceSubmitted = (od: any) => {
  if (!od) return false;
  const start = od.startEvidence || {};
  const photoUrl = start?.photoEvidence?.url || od.photoEvidence?.url;
  const geo = start?.geoLocation || od.geoLocation;
  const lat = geo != null && typeof geo === 'object' ? Number(geo.latitude) : NaN;
  const lng = geo != null && typeof geo === 'object' ? Number(geo.longitude) : NaN;
  return Boolean(photoUrl && Number.isFinite(lat) && Number.isFinite(lng));
};

/** Continuous GPS trail only after OD IN is saved, for the OD employee (not managers viewing another draft). */
const canRecordOdLocationTrail = (od: any, user: any) => {
  if (!od || !user) return false;
  if (od.status !== 'draft' || od?.endEvidence?.submittedAt) return false;
  if (!hasOdInEvidenceSubmitted(od)) return false;
  return isOdApplicantOwnerClient(od, user);
};

// Helper to format date for HTML date input (YYYY-MM-DD)
const formatDateForInput = (dateStr: string) => {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getISTDateParts = (value: Date | string) => {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) return null;
  return { year: Number(year), month: Number(month), day: Number(day) };
};

const parseDateOnly = (value: Date | string) => {
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(`${str}T00:00:00`);
  }
  const ist = getISTDateParts(str);
  if (ist) return new Date(ist.year, ist.month - 1, ist.day);
  const d = new Date(str);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const toISODate = (date: Date | string) => {
  const d = parseDateOnly(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const clampSplitsToRange = (leave: LeaveApplication, splits: LeaveSplit[]) => {
  const start = parseDateOnly(leave.fromDate).getTime();
  const end = parseDateOnly(leave.toDate).getTime();
  const byKey = new Map<string, LeaveSplit>();

  splits.forEach((s) => {
    const d = parseDateOnly(s.date);
    const t = d.getTime();
    if (Number.isNaN(t) || t < start || t > end) return;
    const iso = toISODate(d);
    const key = `${iso}_${s.isHalfDay ? s.halfDayType || 'half' : 'full'}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        ...s,
        date: iso,
        numberOfDays: s.numberOfDays ?? (s.isHalfDay ? 0.5 : 1),
        halfDayType: s.isHalfDay ? (s.halfDayType as any) || 'first_half' : null,
      });
    }
  });

  return Array.from(byKey.values()).sort(
    (a, b) => parseDateOnly(a.date).getTime() - parseDateOnly(b.date).getTime()
  );
};

const buildDateRange = (input: LeaveBoundaryInput & { fromDate: string; toDate: string }) => {
  return expandLeaveToDailySegments(input).map((seg) => ({
    date: seg.dateStr,
    leaveType: '',
    status: 'approved' as const,
    isHalfDay: seg.isHalfDay,
    halfDayType: seg.halfDayType,
    numberOfDays: seg.numberOfDays,
  }));
};

const getRequestedDays = (input: LeaveBoundaryInput): number => {
  if (!input.fromDate || !input.toDate) return 0;
  return calculateLeaveNumberOfDays(input);
};

const leaveBoundaryFromForm = (form: {
  fromDate: string;
  toDate: string;
  isHalfDay: boolean;
  halfDayType: 'first_half' | 'second_half' | null;
  fromIsHalfDay?: boolean;
  toIsHalfDay?: boolean;
}): LeaveBoundaryInput => {
  const to = form.toDate || form.fromDate;
  const same = isSameCalendarDay(form.fromDate, to);
  if (same) {
    const half = form.isHalfDay || Boolean(form.fromIsHalfDay);
    return {
      fromDate: form.fromDate,
      toDate: to,
      isHalfDay: half,
      halfDayType: half ? form.halfDayType : null,
    };
  }
  return {
    fromDate: form.fromDate,
    toDate: to,
    fromIsHalfDay: Boolean(form.fromIsHalfDay),
    toIsHalfDay: Boolean(form.toIsHalfDay),
  };
};

const ACTIVE_REQUEST_STATUSES = new Set([
  'draft',
  'pending',
  'reporting_manager_approved',
  'manager_approved',
  'hod_approved',
  'hr_approved',
  'principal_approved',
  'approved',
]);

const normalizeRequestDate = (value: unknown) => {
  if (!value) return '';
  const str = typeof value === 'string' ? value : new Date(value as any).toISOString();
  return str.length >= 10 ? str.slice(0, 10) : str;
};

const expandRequestToSegments = (item: {
  fromDate?: string;
  toDate?: string;
  isHalfDay?: boolean;
  halfDayType?: string | null;
  fromIsHalfDay?: boolean;
  toIsHalfDay?: boolean;
}) => {
  const from = normalizeRequestDate(item?.fromDate || '');
  const to = normalizeRequestDate(item?.toDate || item?.fromDate || '');
  if (!from || !to) return [];
  return expandLeaveToDailySegments({
    fromDate: from,
    toDate: to,
    isHalfDay: item?.isHalfDay,
    halfDayType: (item?.halfDayType as 'first_half' | 'second_half') || null,
    fromIsHalfDay: item?.fromIsHalfDay,
    toIsHalfDay: item?.toIsHalfDay,
  });
};

const findActiveHalfDayConflict = (
  existingRequests: Array<{
    fromDate?: string;
    toDate?: string;
    isHalfDay?: boolean;
    halfDayType?: string | null;
    fromIsHalfDay?: boolean;
    toIsHalfDay?: boolean;
    status?: string;
    odType_extended?: string | null;
    odStartTime?: string | null;
    odEndTime?: string | null;
  }>,
  requested: LeaveBoundaryInput & {
    requestLabel: 'leave' | 'od';
    odType_extended?: string | null;
    odStartTime?: string | null;
    odEndTime?: string | null;
  }
) => {
  const reqIsHours = requested.odType_extended === 'hours';
  const reqFrom = normalizeRequestDate(requested.fromDate);
  const reqTo = normalizeRequestDate(requested.toDate || requested.fromDate);

  if (reqIsHours && reqFrom) {
    for (const item of existingRequests) {
      if (!ACTIVE_REQUEST_STATUSES.has(String(item?.status || ''))) continue;
      const existFrom = normalizeRequestDate(item?.fromDate || '');
      const existTo = normalizeRequestDate(item?.toDate || item?.fromDate || '');
      if (!existFrom || reqFrom < existFrom || reqFrom > existTo) continue;

      const ext = String(item?.odType_extended || '');
      const isHoursExisting = ext === 'hours';
      const isHalfExisting = Boolean(item?.isHalfDay || ext === 'half_day');
      const isFullExisting = !isHoursExisting && !isHalfExisting;

      if (requested.requestLabel === 'leave' || !item.odType_extended) {
        if (!item.isHalfDay && requested.requestLabel === 'leave') {
          return `An active full-day ${requested.requestLabel.toUpperCase()} conflicts on ${reqFrom}.`;
        }
      }

      if (isFullExisting) {
        return `An active full-day OD conflicts on ${reqFrom} with hour-based OD.`;
      }
      if (
        isHoursExisting &&
        item.odStartTime &&
        item.odEndTime &&
        requested.odStartTime &&
        requested.odEndTime &&
        timeStringsOverlap(
          requested.odStartTime,
          requested.odEndTime,
          item.odStartTime,
          item.odEndTime
        )
      ) {
        return `An active hour-based OD (${item.odStartTime}–${item.odEndTime}) overlaps your window on ${reqFrom}.`;
      }
    }
    return null;
  }

  const requestedSegments = expandLeaveToDailySegments(requested);

  for (const item of existingRequests) {
    if (!ACTIVE_REQUEST_STATUSES.has(String(item?.status || ''))) continue;
    const existingSegments = expandRequestToSegments(item);
    for (const reqSeg of requestedSegments) {
      const existSeg = existingSegments.find((e) => e.dateStr === reqSeg.dateStr);
      if (!existSeg) continue;
      if (
        checkDayHalfCoverageConflict(
          { isHalfDay: reqSeg.isHalfDay, halfDayType: reqSeg.halfDayType },
          { isHalfDay: existSeg.isHalfDay, halfDayType: existSeg.halfDayType }
        )
      ) {
        const halfLabel = (half: string | null) =>
          half === 'second_half' ? 'second-half' : half === 'first_half' ? 'first-half' : 'full-day';
        if (!reqSeg.isHalfDay || !existSeg.isHalfDay) {
          return `An active ${requested.requestLabel.toUpperCase()} conflicts on ${reqSeg.dateStr} (you: ${halfLabel(reqSeg.isHalfDay ? reqSeg.halfDayType : null)}, existing: ${halfLabel(existSeg.isHalfDay ? existSeg.halfDayType : null)}).`;
        }
        return `An active ${halfLabel(existSeg.halfDayType)} ${requested.requestLabel.toUpperCase()} already exists on ${reqSeg.dateStr}.`;
      }
    }
  }

  return null;
};

// Min/max date strings from leave or OD policy (allowBackdated, maxBackdatedDays, allowFutureDated, maxAdvanceDays)
const getPolicyDateBounds = (policy: { allowBackdated?: boolean; maxBackdatedDays?: number; allowFutureDated?: boolean; maxAdvanceDays?: number }) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let minDate = new Date(today);
  let maxDate = new Date(today);
  if (policy.allowBackdated && (policy.maxBackdatedDays ?? 0) > 0) {
    minDate.setDate(minDate.getDate() - (policy.maxBackdatedDays ?? 0));
  }
  if (policy.allowFutureDated && (policy.maxAdvanceDays ?? 0) > 0) {
    maxDate.setDate(maxDate.getDate() + (policy.maxAdvanceDays ?? 0));
  }
  return {
    minDate: minDate.toISOString().split('T')[0],
    maxDate: maxDate.toISOString().split('T')[0],
  };
};

function showOdSinglePunchAlert(dateStr?: string) {
  Swal.fire({
    icon: 'warning',
    title: 'OD Application Not Allowed',
    html: `
      <div style="text-align: left; font-size: 13px; line-height: 1.5; color: #1e293b;">
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; color: #92400e;">
          <strong style="display: block; font-size: 13px; margin-bottom: 4px;">⚠️ Single Punch Detected ${dateStr ? `for ${dateStr}` : ''}:</strong>
          An IN punch is recorded, but the OUT punch is missing (partial day attendance).
        </div>
        <p style="margin: 0 0 6px 0; font-weight: 700; color: #0f172a; font-size: 13px;">OD Application Criteria & Policy Rules:</p>
        <ul style="margin: 0 0 14px 18px; padding: 0; color: #334155; font-size: 12.5px; line-height: 1.6;">
          <li style="margin-bottom: 6px;">
            <strong style="color: #0f172a;">Two Punches (IN & OUT):</strong> OD application is <strong>permitted</strong> when both punches exist (e.g., worked half day or official duty hours during the shift).
          </li>
          <li style="margin-bottom: 6px;">
            <strong style="color: #0f172a;">Null Punches (No punches):</strong> OD application is <strong>permitted</strong> when no punches are recorded (full day official duty away from office).
          </li>
          <li style="margin-bottom: 6px;">
            <strong style="color: #b91c1c;">Single Punch (IN only):</strong> OD application is <strong>strictly restricted</strong>. Employees cannot apply for OD on partial attendance days with only a single punch.
          </li>
        </ul>
        <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; color: #1e40af; font-size: 12.5px; line-height: 1.5;">
          ℹ️ <strong>Action Required:</strong> Please contact your Reporting Manager or HR to regularize your missing punch / attendance before applying for On Duty.
        </div>
      </div>
    `,
    confirmButtonText: 'Understood',
    confirmButtonColor: '#7c3aed',
    customClass: {
      container: '!z-[99999]',
      popup: 'rounded-2xl shadow-2xl',
      confirmButton: 'rounded-xl px-6 py-2.5 font-medium text-sm',
    },
  });
}

function showOdPastDateAlert(dateStr?: string) {
  Swal.fire({
    icon: 'warning',
    title: 'Past Date OD Restricted',
    html: `
      <div style="text-align: left; font-size: 13px; line-height: 1.5; color: #1e293b;">
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; color: #92400e;">
          <strong style="display: block; font-size: 13px; margin-bottom: 4px;">⚠️ Backdated Application Restricted ${dateStr ? `for ${dateStr}` : ''}:</strong>
          OD applications for past dates cannot be submitted by regular employees.
        </div>
        <p style="margin: 0 0 6px 0; font-weight: 700; color: #0f172a; font-size: 13px;">Past Date Policy Guidelines:</p>
        <ul style="margin: 0 0 14px 18px; padding: 0; color: #334155; font-size: 12.5px; line-height: 1.6;">
          <li style="margin-bottom: 6px;">
            When the date changes, OD requests for past dates can <strong>only</strong> be submitted by authorized users who have the <strong>File Upload</strong> permission granted in <strong>User Management</strong>.
          </li>
          <li style="margin-bottom: 6px;">
            Regular employees may only submit OD requests for the <strong>current date</strong> or <strong>future dates</strong>.
          </li>
        </ul>
        <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; color: #1e40af; font-size: 12.5px; line-height: 1.5;">
          ℹ️ <strong>Action Required:</strong> Please contact HR or your administrator if you need a past-dated OD to be applied on your behalf.
        </div>
      </div>
    `,
    confirmButtonText: 'Understood',
    confirmButtonColor: '#7c3aed',
    customClass: {
      container: '!z-[99999]',
      popup: 'rounded-2xl shadow-2xl',
      confirmButton: 'rounded-xl px-6 py-2.5 font-medium text-sm',
    },
  });
}

function LeavesPageContent() {
  const initialUrl = useLeavesUrlHydration();
  const restoreDateFromUrl = useLeavesUrlDateRestoreFlag(initialUrl);
  const { getModuleConfig, hasPermission, activeWorkspace } = useWorkspace();
  const [activeTab, setActiveTab] = useState<'leaves' | 'od' | 'pending' | 'in_progress'>(
    initialUrl.tab || 'leaves'
  );
  const [pendingTab, setPendingTab] = useState<'leaves' | 'od'>(initialUrl.pending || 'leaves');
  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [ods, setODs] = useState<ODApplication[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState<LeaveApplication[]>([]);
  const [pendingODs, setPendingODs] = useState<ODApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [showExportPDFDialog, setShowExportPDFDialog] = useState(false);
  const [exportPDFOptions, setExportPDFOptions] = useState({ includeLeaves: true, includeODs: true });
  const [exportingExcel, setExportingExcel] = useState(false);
  const [showFilters, setShowFilters] = useState(
    Boolean(
      initialUrl.division ||
        initialUrl.dept ||
        initialUrl.designation ||
        initialUrl.leaveStatus ||
        initialUrl.odStatus ||
        initialUrl.odPlace ||
        initialUrl.leaveType ||
        initialUrl.odType
    )
  );

  // Pay cycle start / end day from settings (aligned with attendance payroll month)
  const [payCycleStartDay, setPayCycleStartDay] = useState(1);
  const [payCycleEndDay, setPayCycleEndDay] = useState<number | null>(null);

  // Date range filter — defaults to current pay-cycle (startDay of month/prev month → today)
  const getDefaultDateRange = (startDay: number = 1) => {
    const now = new Date();
    const today = now.getDate();
    let startDate = new Date(now);

    // If startDay > 1 and today < startDay, cycle started in previous month
    if (startDay > 1 && today < startDay) {
      startDate.setMonth(startDate.getMonth() - 1);
    }

    startDate.setDate(startDay);
    
    // Default end date: End of next month to show future applications/holidays
    const endDate = new Date(now);
    endDate.setMonth(endDate.getMonth() + 2);
    endDate.setDate(0);

    const format = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: format(startDate), to: format(endDate) };
  };

  const getPreviousPayCycle = (startDay: number = 1) => {
    const { from } = getDefaultDateRange(startDay);
    const startDate = new Date(from);

    const prevEnd = new Date(startDate);
    prevEnd.setDate(prevEnd.getDate() - 1);

    const prevStart = new Date(startDate);
    prevStart.setMonth(prevStart.getMonth() - 1);

    const format = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: format(prevStart), to: format(prevEnd) };
  };

  const getLast3MonthsPayCycle = (startDay: number = 1) => {
    const { to } = getDefaultDateRange(startDay);
    const { from } = getDefaultDateRange(startDay);
    const startDate = new Date(from);
    startDate.setMonth(startDate.getMonth() - 2); // 3 cycles total including current

    const format = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: format(startDate), to };
  };

  const [dateRange, setDateRange] = useState(() =>
    initialUrl.from && initialUrl.to
      ? { from: initialUrl.from, to: initialUrl.to }
      : getDefaultDateRange(1)
  );
  const [error, setError] = useState<string | null>(null);

  const payPeriodOptions = useMemo(
    () =>
      buildLeaveODPayPeriodOptions({
        payrollCycleStartDay: payCycleStartDay,
        payrollCycleEndDay: payCycleEndDay,
        monthsBack: 18,
        getDefaultRange: () => getDefaultDateRange(payCycleStartDay),
        defaultLabel: 'This period (default)',
      }),
    [payCycleStartDay, payCycleEndDay]
  );

  const payPeriodSelectValue = useMemo(
    () =>
      matchLeaveODPayPeriodSelectValue(dateRange, payPeriodOptions, () =>
        getDefaultDateRange(payCycleStartDay)
      ),
    [dateRange.from, dateRange.to, payPeriodOptions, payCycleStartDay]
  );

  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);

  // Permission checks using read/write pattern
  // Write permission enables ALL actions (apply, approve, reject, cancel)
  // Read permission blocks all actions (view only)
  // Future: When implementing granular permissions, only permissions.ts needs updating
  const user = auth.getUser();
  const hasViewPermission = user ? canViewLeaves(user as any) : false;
  const hasManagePermission = user ? canApproveLeaves(user as any) : false; // Write permission for ALL actions
  /** Backend allows PDF/Excel export for these roles only (scoped via workspace middleware). */
  const canExportLeaveODReport =
    !!user &&
    hasViewPermission &&
    ['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(user.role);

  const openExportPDFDialog = () => {
    setExportPDFOptions({
      includeLeaves: activeTab !== 'od',
      includeODs: activeTab !== 'leaves',
    });
    setShowExportPDFDialog(true);
  };

  const runExcelExport = (options = { includeLeaves: true, includeODs: true, includeSummary: true }) => {
    exportToXLSX(options);
  };

  // Permission states (Workspace based)
  const [canApplyLeaveForSelf, setCanApplyLeaveForSelf] = useState(false);
  const [canApplyLeaveForOthers, setCanApplyLeaveForOthers] = useState(false);
  const [canApplyODForSelf, setCanApplyODForSelf] = useState(false);
  const [canApplyODForOthers, setCanApplyODForOthers] = useState(false);
  const [canApplyForSelf, setCanApplyForSelf] = useState(false);
  const [canApplyForOthers, setCanApplyForOthers] = useState(false);
  const [canRevoke, setCanRevoke] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');

  // Dialog states
  const [showApplyDialog, setShowApplyDialog] = useState(false);
  const [applyType, setApplyType] = useState<'leave' | 'od'>('leave');
  const [showDetailDialog, setShowDetailDialog] = useState(false);
  const [isChangeHistoryExpanded, setIsChangeHistoryExpanded] = useState(false);
  const [isBreakdownExpanded, setIsBreakdownExpanded] = useState(false);
  const [selectedItem, setSelectedItem] = useState<LeaveApplication | ODApplication | null>(null);
  const [detailType, setDetailType] = useState<'leave' | 'od'>('leave');
  const [actionComment, setActionComment] = useState('');
  /** Shortfall / authority-required OD: approver must pick half/full + consent. */
  const [odAuthorityDecision, setOdAuthorityDecision] = useState<'full_day' | 'half_day' | ''>('');
  const [odAuthorityHalf, setOdAuthorityHalf] = useState<'first_half' | 'second_half'>('first_half');
  const [odAuthorityConsent, setOdAuthorityConsent] = useState(false);
  const [odAuthorityAckOverlap, setOdAuthorityAckOverlap] = useState(false);
  const [leaveAttendancePreview, setLeaveAttendancePreview] = useState<LeaveAttendancePreview | null>(null);
  const [leaveAttendancePreviewLoading, setLeaveAttendancePreviewLoading] = useState(false);
  const [leaveAttendancePreviewError, setLeaveAttendancePreviewError] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState(false);
  const [splitDrafts, setSplitDrafts] = useState<LeaveSplit[]>([]);
  const [splitWarnings, setSplitWarnings] = useState<string[]>([]);
  const [splitErrors, setSplitErrors] = useState<string[]>([]);
  const [splitSaving, setSplitSaving] = useState(false);
  const [actionProcessing, setActionProcessing] = useState<{ type: 'leave' | 'od'; id: string } | null>(null);

  const isRequestActionBusy = (type: 'leave' | 'od', id: string) =>
    actionProcessing?.type === type && actionProcessing?.id === id;

  const isDetailActionBusy = () =>
    selectedItem != null && isRequestActionBusy(detailType, selectedItem._id);

  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editFormData, setEditFormData] = useState<any>({});
  const [editSinglePunchInfo, setEditSinglePunchInfo] = useState<{
    blocked: boolean;
    dateStr: string;
    isSinglePunchIn: boolean;
    message: string;
  } | null>(null);
  const lastAlertedEditSinglePunchRef = useRef<string | null>(null);
  const lastAlertedApplySinglePunchRef = useRef<string | null>(null);

  useEffect(() => {
    if (!showEditDialog || detailType !== 'od' || !selectedItem || !editFormData.fromDate) {
      setEditSinglePunchInfo(null);
      if (!showEditDialog) {
        lastAlertedEditSinglePunchRef.current = null;
      }
      return;
    }

    const origFromStr = formatDateForInput(selectedItem.fromDate);
    const origToStr = formatDateForInput(selectedItem.toDate);
    const targetFrom = editFormData.fromDate;
    const targetTo = editFormData.toDate || targetFrom;
    const dateChanged = targetFrom !== origFromStr || targetTo !== origToStr;

    const empId = (selectedItem as any).employeeId?._id || (selectedItem as any).employeeId;
    const empNo = (selectedItem as any).emp_no || (selectedItem as any).employeeId?.emp_no;
    if (!empId || !empNo) {
      setEditSinglePunchInfo(null);
      return;
    }

    let cancelled = false;
    api.getApprovedRecordsForDate(empId, empNo, targetFrom)
      .then((response) => {
        if (cancelled) return;
        const att: any = response?.success ? response?.data?.attendanceInfo : null;
        if (att?.hasAttendance) {
          const hasIn = att.hasIn !== undefined ? att.hasIn : Boolean(att.punchInTime);
          const hasOut = att.hasOut !== undefined ? att.hasOut : Boolean(att.punchOutTime && att.punchOutTime !== att.punchInTime);
          const isSinglePunchIn = att.isSinglePunchIn !== undefined ? att.isSinglePunchIn : (hasIn && !hasOut);
          const isSinglePunch = att.isSinglePunch !== undefined ? att.isSinglePunch : (!(!hasIn && !hasOut) && !(hasIn && hasOut));

          if (isSinglePunchIn || isSinglePunch) {
            setEditSinglePunchInfo({
              blocked: dateChanged,
              dateStr: targetFrom,
              isSinglePunchIn,
              message: `There is a single punch (${isSinglePunchIn ? 'IN only' : 'single punch'}) on ${targetFrom}, so the system cannot give access to apply or update OD on this date.`,
            });
            if (dateChanged && lastAlertedEditSinglePunchRef.current !== targetFrom) {
              lastAlertedEditSinglePunchRef.current = targetFrom;
              showOdSinglePunchAlert(targetFrom);
            }
            return;
          }
        }
        setEditSinglePunchInfo(null);
      })
      .catch(() => {
        if (!cancelled) setEditSinglePunchInfo(null);
      });

    return () => {
      cancelled = true;
    };
  }, [showEditDialog, detailType, selectedItem, editFormData.fromDate, editFormData.toDate]);

  // Leave types and OD types
  const [leaveTypes, setLeaveTypes] = useState<any[]>([]);
  const [odTypes, setODTypes] = useState<any[]>([]);
  const [leaveStatusDefs, setLeaveStatusDefs] = useState<LeaveOdStatusDef[]>([]);
  const [odStatusDefs, setOdStatusDefs] = useState<LeaveOdStatusDef[]>([]);

  // Leave / OD policy (backdated & future-date bounds)
  const defaultPolicy = { allowBackdated: false, maxBackdatedDays: 0, allowFutureDated: true, maxAdvanceDays: 90 };
  const [leavePolicy, setLeavePolicy] = useState<typeof defaultPolicy>(defaultPolicy);
  const [odPolicy, setODPolicy] = useState<typeof defaultPolicy>({ ...defaultPolicy, allowBackdated: true, maxBackdatedDays: 30 });
  const [leaveWorkflowAllowHigherAuthority, setLeaveWorkflowAllowHigherAuthority] = useState(false);
  const [leaveWorkflowRoleOrder, setLeaveWorkflowRoleOrder] = useState<string[]>([]);
  const [odWorkflowAllowHigherAuthority, setODWorkflowAllowHigherAuthority] = useState(false);
  const [odWorkflowRoleOrder, setODWorkflowRoleOrder] = useState<string[]>([]);

  // Employees for "Apply For" selection
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [divisions, setDivisions] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [defaultEmployees, setDefaultEmployees] = useState<Employee[]>([]); // Store initial loaded employees
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchTerm, setSearchTerm] = useState(''); // Global search for lists
  const [showEmployeeDropdown, setShowEmployeeDropdown] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);

  // CL balances for selected month/year (when leave type is CL)
  const [clBalanceForMonth, setClBalanceForMonth] = useState<number | null>(null);
  const [clAnnualBalance, setClAnnualBalance] = useState<number | null>(null);
  const [cclBalance, setCclBalance] = useState<number | null>(null);
  const [clBalanceLoading, setClBalanceLoading] = useState(false);
  const [clMonthlyCap, setClMonthlyCap] = useState<number | null>(null);
  const [pendingDaysInCycle, setPendingDaysInCycle] = useState<number | null>(null);
  const [isCCLIncluded, setIsCCLIncluded] = useState(false);
  const [isELIncluded, setIsELIncluded] = useState(false);
  const [elBalance, setElBalance] = useState<number | null>(null);
  const [pooledLimit, setPooledLimit] = useState<number | null>(null);
  /** Full payload from GET /leaves/apply-period-context (stored slot + balances). */
  const [applyPeriodContext, setApplyPeriodContext] = useState<any | null>(null);
  const [loadingMessage, setLoadingMessage] = useState<string>('');

  /** Same apply-period context while editing a leave (CL → monthly cap panel). */
  const [editClCapLoading, setEditClCapLoading] = useState(false);
  const [editClApplyContext, setEditClApplyContext] = useState<any | null>(null);

  // Form state
  const [formData, setFormData] = useState<{
    leaveType: string;
    odType: string;
    odType_extended: string;
    odStartTime: string | null;
    odEndTime: string | null;
    fromDate: string;
    toDate: string;
    purpose: string;
    contactNumber: string;
    placeVisited: string;
    isHalfDay: boolean;
    halfDayType: 'first_half' | 'second_half' | null;
    fromIsHalfDay: boolean;
    toIsHalfDay: boolean;
    remarks: string;
  }>({
    leaveType: '',
    odType: '',
    odType_extended: 'full_day',
    odStartTime: '',
    odEndTime: '',
    fromDate: '',
    toDate: '',
    purpose: '',
    contactNumber: '',
    placeVisited: '',
    isHalfDay: false,
    halfDayType: null,
    fromIsHalfDay: false,
    toIsHalfDay: false,
    remarks: '',
  });

  const [applyLeavePayrollPeriod, setApplyLeavePayrollPeriod] = useState<{
    from: string;
    to: string;
    month: number;
    year: number;
  } | null>(null);
  const [editLeavePayrollPeriod, setEditLeavePayrollPeriod] = useState<{
    from: string;
    to: string;
    month: number;
    year: number;
  } | null>(null);

  useEffect(() => {
    if (applyType !== 'leave' || !formData.fromDate) {
      setApplyLeavePayrollPeriod(null);
      return;
    }
    const local = getLeaveApplyPayrollPeriod(formData.fromDate, payCycleStartDay, payCycleEndDay);
    setApplyLeavePayrollPeriod(local);
    let cancelled = false;
    api
      .getLeavePayrollPeriodBounds(formData.fromDate)
      .then((res) => {
        if (cancelled || !res?.success || !res.data?.payrollCycle) return;
        const c = res.data.payrollCycle;
        setApplyLeavePayrollPeriod({
          from: c.start,
          to: c.end,
          month: c.month,
          year: c.year,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [applyType, formData.fromDate, payCycleStartDay, payCycleEndDay]);

  useEffect(() => {
    if (detailType !== 'leave' || !editFormData.fromDate) {
      setEditLeavePayrollPeriod(null);
      return;
    }
    const local = getLeaveApplyPayrollPeriod(editFormData.fromDate, payCycleStartDay, payCycleEndDay);
    setEditLeavePayrollPeriod(local);
    let cancelled = false;
    api
      .getLeavePayrollPeriodBounds(editFormData.fromDate)
      .then((res) => {
        if (cancelled || !res?.success || !res.data?.payrollCycle) return;
        const c = res.data.payrollCycle;
        setEditLeavePayrollPeriod({
          from: c.start,
          to: c.end,
          month: c.month,
          year: c.year,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [detailType, editFormData.fromDate, payCycleStartDay, payCycleEndDay]);

  const [leaveFilters, setLeaveFilters] = useState({
    employeeNumber: initialUrl.q || '',
    /** Status filter for leave lists (workspace leave workflow). */
    leaveStatus: initialUrl.leaveStatus || '',
    /** Status filter for OD lists (OD workflow — no principal-only steps). */
    odStatus: initialUrl.odStatus || '',
    leaveType: initialUrl.leaveType || '',
    odType: initialUrl.odType || '',
    odPlace: initialUrl.odPlace || '',
    startDate: '',
    endDate: '',
    division: splitUrlIdList(initialUrl.division),
    department: splitUrlIdList(initialUrl.dept),
    designation: splitUrlIdList(initialUrl.designation),
  });
  const [showODMap, setShowODMap] = useState(false);
  const [odMapRequests, setODMapRequests] = useState<ODApplication[]>([]);
  const [odMapLoading, setODMapLoading] = useState(false);

  // OD IN Evidence State
  const [odInEvidenceFile, setOdInEvidenceFile] = useState<File | null>(null);
  const [odInLocationData, setOdInLocationData] = useState<any | null>(null);
  // OD OUT Evidence State (draft -> pending)
  const [showOutEvidenceDialog, setShowOutEvidenceDialog] = useState(false);
  const [odOutEvidenceFile, setOdOutEvidenceFile] = useState<File | null>(null);
  const [odInPhotoFromDeviceFile, setOdInPhotoFromDeviceFile] = useState(false);
  const [odOutPhotoFromDeviceFile, setOdOutPhotoFromDeviceFile] = useState(false);
  const [odOutLocationData, setOdOutLocationData] = useState<any | null>(null);
  const [submittingOutEvidence, setSubmittingOutEvidence] = useState(false);
  const [odTrailPublishMode, setOdTrailPublishMode] = useState<'idle' | 'socket' | 'http' | 'error'>('idle');

  // Approved records info for conflict checking
  const [approvedRecordsInfo, setApprovedRecordsInfo] = useState<{
    hasLeave: boolean;
    hasOD: boolean;
    leaveInfo: any;
    odInfo: any;
    hoursOdsOnDate?: Array<{
      id?: string;
      odStartTime?: string | null;
      odEndTime?: string | null;
      durationHours?: number | null;
    }>;
    attendanceInfo?: {
      hasAttendance: boolean;
      status: string | null;
      firstHalfPresent: boolean;
      secondHalfPresent: boolean;
      fullDayPresent: boolean;
      label: string | null;
      punchInTime?: string | null;
      punchOutTime?: string | null;
      shiftStartTime?: string | null;
      shiftEndTime?: string | null;
      hasIn?: boolean;
      hasOut?: boolean;
      isNullPunches?: boolean;
      isTwoPunches?: boolean;
      isSinglePunchIn?: boolean;
      isSinglePunchOut?: boolean;
      isSinglePunch?: boolean;
    } | null;
  } | null>(null);
  const [checkingApprovedRecords, setCheckingApprovedRecords] = useState(false);

  const [holidayInfo, setHolidayInfo] = useState<{
    isHolidayOrWeekOff: boolean;
    message: string;
    hasPunches?: boolean;
    suggestedOdTypeExtended?: 'half_day' | 'full_day' | null;
    totalWorkingHours?: number | null;
  } | null>(null);
  const [checkingHoliday, setCheckingHoliday] = useState(false);

  const [breakdownModal, setBreakdownModal] = useState<{
    isOpen: boolean;
    title: string;
    data: Record<string, number>;
    kind: 'leave' | 'od';
  }>({
    isOpen: false,
    title: '',
    data: {},
    kind: 'leave',
  });

  const leaveStatusLabelMap = useMemo(() => buildStatusLabelMap(leaveStatusDefs), [leaveStatusDefs]);
  const odStatusLabelMap = useMemo(() => buildStatusLabelMap(odStatusDefs), [odStatusDefs]);

  const formatLeaveLbl = useCallback((s?: string) => fmtLeaveStatus(s, leaveStatusLabelMap), [leaveStatusLabelMap]);
  const formatOdLbl = useCallback((s?: string) => fmtOdStatus(s, odStatusLabelMap), [odStatusLabelMap]);

  const leavesUrlFilters = useMemo(
    () =>
      leavesStateToUrlFilters({
        activeTab,
        pendingTab,
        dateRange,
        divisionIds: leaveFilters.division,
        departmentIds: leaveFilters.department,
        designationIds: leaveFilters.designation,
        search: leaveFilters.employeeNumber,
        leaveStatus: leaveFilters.leaveStatus,
        odStatus: leaveFilters.odStatus,
        odPlace: leaveFilters.odPlace,
        leaveType: leaveFilters.leaveType,
        odType: leaveFilters.odType,
      }),
    [activeTab, pendingTab, dateRange, leaveFilters]
  );

  useSyncLeavesUrlFilters(leavesUrlFilters, true);

  // Form validation for Apply button
  const isFormValid = () => {
    // 1. Common required fields
    if (!formData.fromDate || !formData.toDate || !formData.purpose || !formData.contactNumber) {
      return false;
    }

    // 2. Employee selection (required for non-employee roles)
    if (currentUser?.role !== 'employee' && !selectedEmployee) {
      return false;
    }

    // 3. Type-specific validation
    if (applyType === 'leave') {
      if (!formData.leaveType) return false;
    } else {
      // OD Validation
      if (!formData.odType || !formData.placeVisited) return false;

      // Hours-specific OD
      if (formData.odType_extended === 'hours') {
        if (!formData.odStartTime || !formData.odEndTime) return false;
      }

      // Photo Evidence & Location required for OD (typically mandatory in this system)
      if (!odInEvidenceFile || !odInLocationData) return false;
    }

    // 4. CL monthly-limit exhaustion
    // The apply dialog already fetches CL monthly apply remaining (see getLeaveApplyPeriodContext).
    // If the remaining limit is 0, disable Apply to prevent backend rejection.
    if (applyType === 'leave') {
      const isCL =
        formData.leaveType === 'CL' || String(formData.leaveType || '').toUpperCase() === 'CL';
      if (isCL && clBalanceForMonth !== null && clBalanceForMonth <= 0) {
        return false;
      }
    }

    return true;
  };

  useEffect(() => {
    const user = auth.getUser();
    if (user) {
      setCurrentUser(user);
      if (user.role === 'super_admin') {
        setIsSuperAdmin(true);
      }
    }
    loadData(user, dateRange);
    loadTypes();
    void (async () => {
      try {
        const response = await api.getCurrentUser();
        if (response.success) {
          const userData = (response as any).user || (response as any).data?.user;
          if (userData) {
            setCurrentUser(userData);
            if (userData.role === 'super_admin') setIsSuperAdmin(true);
          }
        }
      } catch (e) {
        console.error('[Workspace Leaves] getCurrentUser failed:', e);
      }
    })();
  }, []);

  // Fetch pay cycle start / end day settings on mount (same source as attendance payroll month)
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const [startRes, endRes] = await Promise.all([
          api.getSetting('payroll_cycle_start_day'),
          api.getSetting('payroll_cycle_end_day'),
        ]);
        if (startRes?.data?.value) {
          const startDay = parseInt(startRes.data.value, 10);
          if (!isNaN(startDay) && startDay >= 1 && startDay <= 31) {
            setPayCycleStartDay(startDay);
            if (!restoreDateFromUrl) {
              setDateRange(getDefaultDateRange(startDay));
            }
          }
        }
        if (endRes?.data?.value) {
          const endDay = parseInt(endRes.data.value, 10);
          if (!isNaN(endDay) && endDay >= 1 && endDay <= 31) {
            setPayCycleEndDay(endDay);
          }
        }
      } catch (err) {
        console.error('Failed to fetch payroll cycle settings:', err);
      }
    };
    fetchSettings();
  }, []);

  // Re-fetch when date range or list-level filters change
  useEffect(() => {
    if (currentUser) {
      loadData(currentUser, dateRange);
    }
  }, [
    dateRange.from,
    dateRange.to,
    leaveFilters.employeeNumber,
    leaveFilters.division,
    leaveFilters.department,
    leaveFilters.designation,
  ]);

  // Load employees and permissions when user or workspace changes
  useEffect(() => {
    if (currentUser) {
      // For Admins/HR/HODs, we can load employees even if activeWorkspace is not yet ready
      // as they have a broader scope. For employees, we load self.
      const isAdmin = ['hr', 'super_admin', 'sub_admin', 'manager', 'hod'].includes(currentUser.role);
      if (isAdmin || activeWorkspace) {
        loadEmployees();
        checkWorkspacePermission();
        loadOrganizationFilters();
      }
    }
  }, [currentUser, activeWorkspace?._id]);

  const loadData = async (user?: any, range?: { from: string; to: string }) => {
    setLoading(true);
    const activeRange = range || dateRange;
    const commonFilters = {
      fromDate: activeRange.from,
      toDate: activeRange.to,
      search: leaveFilters.employeeNumber?.trim() || undefined,
      division: leaveFilters.division.length > 0 ? leaveFilters.division : undefined,
      department: leaveFilters.department.length > 0 ? leaveFilters.department : undefined,
      designation: leaveFilters.designation.length > 0 ? leaveFilters.designation : undefined,
    };
    try {
      const role = user?.role || currentUser?.role;
      const isEmployee = role === 'employee';

      if (isEmployee) {
        // Employee Plan: Fetch MY leaves/ODs scoped by date range
        const [leavesRes, odsRes] = await Promise.all([
          api.getMyLeaves({ fromDate: activeRange.from, toDate: activeRange.to }),
          api.getMyODs({ fromDate: activeRange.from, toDate: activeRange.to }),
        ]);

        const myLeaves = leavesRes.success ? (leavesRes.data as LeaveApplication[]) : [];
        const myODs = odsRes.success ? (odsRes.data as ODApplication[]) : [];

        setLeaves(myLeaves);
        setODs(myODs);

        // For employees, "Pending" means "My Pending Requests"
        setPendingLeaves(myLeaves.filter(l => l.status === 'pending'));
        setPendingODs(myODs.filter(o => o.status === 'pending'));

        // Reset check (management feature)
        setCheckingApprovedRecords(false);

      } else {
        // Manager/HOD/Admin Plan:
        const [leavesRes, odsRes, pendingLeavesRes, pendingODsRes] = await Promise.all([
          api.getLeaves({ limit: 500, ...commonFilters }),
          api.getODs({ limit: 500, ...commonFilters }),
          api.getPendingLeaveApprovals({ limit: 1000, ...commonFilters }),
          api.getPendingODApprovals({ limit: 1000, ...commonFilters }),
        ]);

        if (leavesRes.success) setLeaves(leavesRes.data || []);
        if (odsRes.success) setODs(odsRes.data || []);
        if (pendingLeavesRes.success) setPendingLeaves(pendingLeavesRes.data || []);
        if (pendingODsRes.success) setPendingODs(pendingODsRes.data || []);
      }

    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to load data';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const loadCurrentUser = async () => {
    try {
      const response = await api.getCurrentUser();
      if (response.success) {
        // getCurrentUser returns { user, workspaces, activeWorkspace }
        const userData = (response as any).user || (response as any).data?.user;
        if (userData) {
          setCurrentUser(userData);
        }
      }
    } catch (err) {
      console.error('Failed to load current user:', err);
    }
  };

  const checkWorkspacePermission = async () => {
    try {
      const workspaceId = activeWorkspace?._id;
      const isAdmin = currentUser && ['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser.role);

      console.log('[Workspace Leaves] Checking permissions for workspace:', workspaceId, activeWorkspace?.name);

      if (!workspaceId && !isAdmin) {
        console.log('[Workspace Leaves] No workspace ID found and not an admin. Resetting permissions.');
        setCanApplyLeaveForSelf(false);
        setCanApplyLeaveForOthers(false);
        setCanApplyODForSelf(false);
        setCanApplyODForOthers(false);
        setCanApplyForSelf(false);
        setCanApplyForOthers(false);
        return;
      }

      // Employee workspace: can only apply for self (if enabled)
      if (activeWorkspace?.type === 'employee') {
        console.log('[Workspace Leaves] Employee workspace - allowing self-application only');
        setCanApplyLeaveForSelf(true);
        setCanApplyLeaveForOthers(false);
        setCanApplyODForSelf(true);
        setCanApplyODForOthers(false);
        setCanApplyForSelf(true);
        setCanApplyForOthers(false);
        return;
      }

      // Check both leave and od settings for workspace permissions (and workflow options for approve/reject visibility)
      const [leaveSettingsRes, odSettingsRes] = await Promise.all([
        api.getLeaveSettings('leave'),
        api.getLeaveSettings('od'),
      ]);

      console.log('[Workspace Leaves] Leave settings response:', leaveSettingsRes);
      console.log('[Workspace Leaves] OD settings response:', odSettingsRes);

      // Apply workflow "allow higher authority" and role order so Pending tab shows Approve/Reject when setting is on
      if (leaveSettingsRes.success && leaveSettingsRes.data?.workflow) {
        const wf = leaveSettingsRes.data.workflow as { allowHigherAuthorityToApproveLowerLevels?: boolean; steps?: { stepOrder: number; approverRole: string }[] };
        setLeaveWorkflowAllowHigherAuthority(Boolean(wf.allowHigherAuthorityToApproveLowerLevels));
        const steps = (wf.steps || []).slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
        setLeaveWorkflowRoleOrder(steps.map((st: any) => String(st.approverRole || '').toLowerCase()).filter(Boolean));
      }
      if (odSettingsRes.success && odSettingsRes.data?.workflow) {
        const wf = odSettingsRes.data.workflow as { allowHigherAuthorityToApproveLowerLevels?: boolean; steps?: { stepOrder: number; approverRole: string }[] };
        setODWorkflowAllowHigherAuthority(Boolean(wf.allowHigherAuthorityToApproveLowerLevels));
        const steps = (wf.steps || []).slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
        setODWorkflowRoleOrder(steps.map((st: any) => String(st.approverRole || '').toLowerCase()).filter(Boolean));
      }

      const mergeRoleWithWorkspaceFlag = (roleAllowed: boolean, workspaceExplicit: boolean | undefined) => {
        if (workspaceExplicit === undefined) return roleAllowed;
        return Boolean(workspaceExplicit) && roleAllowed;
      };

      const wsIdStr = workspaceId ? String(workspaceId) : '';
      type WorkspaceApplyPermFlags = { self: boolean | undefined; others: boolean | undefined };
      const emptyWorkspaceApplyPerm: WorkspaceApplyPermFlags = { self: undefined, others: undefined };

      const readWorkspaceApplyPerm = (settingsData: any, module: 'leave' | 'od'): WorkspaceApplyPermFlags => {
        if (!settingsData) return emptyWorkspaceApplyPerm;
        const raw = settingsData?.settings?.workspacePermissions?.[wsIdStr];
        if (!raw) return emptyWorkspaceApplyPerm;
        if (module === 'leave') {
          if (raw.leave) {
            return { self: raw.leave.canApplyForSelf, others: raw.leave.canApplyForOthers };
          }
          return { self: raw.canApplyForSelf, others: raw.canApplyForOthers };
        }
        if (raw.od) {
          return { self: raw.od.canApplyForSelf, others: raw.od.canApplyForOthers };
        }
        return { self: raw.canApplyForSelf, others: raw.canApplyForOthers };
      };

      const leaveWsPerm: WorkspaceApplyPermFlags =
        leaveSettingsRes.success && wsIdStr ? readWorkspaceApplyPerm(leaveSettingsRes.data, 'leave') : emptyWorkspaceApplyPerm;
      const odWsPerm: WorkspaceApplyPermFlags =
        odSettingsRes.success && wsIdStr ? readWorkspaceApplyPerm(odSettingsRes.data, 'od') : emptyWorkspaceApplyPerm;

      let leaveSelf = false;
      let leaveOthers = false;
      let odSelf = false;
      let odOthers = false;
      if (currentUser) {
        if (currentUser.role === 'employee') {
          leaveSelf = true;
          leaveOthers = false;
          odSelf = true;
          odOthers = false;
        } else if (['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser.role)) {
          leaveSelf = true;
          leaveOthers = true;
          odSelf = true;
          odOthers = true;
        }
      }

      leaveSelf = mergeRoleWithWorkspaceFlag(leaveSelf, leaveWsPerm.self);
      leaveOthers = mergeRoleWithWorkspaceFlag(leaveOthers, leaveWsPerm.others);
      odSelf = mergeRoleWithWorkspaceFlag(odSelf, odWsPerm.self);
      odOthers = mergeRoleWithWorkspaceFlag(odOthers, odWsPerm.others);

      setCanApplyLeaveForSelf(leaveSelf);
      setCanApplyLeaveForOthers(leaveOthers);
      setCanApplyODForSelf(odSelf);
      setCanApplyODForOthers(odOthers);
      setCanApplyForSelf(leaveSelf || odSelf);
      setCanApplyForOthers(leaveOthers || odOthers);
    } catch (err) {
      console.error('[Workspace Leaves] Failed to check workspace permission:', err);
      setCanApplyLeaveForSelf(false);
      setCanApplyLeaveForOthers(false);
      setCanApplyODForSelf(false);
      setCanApplyODForOthers(false);
      setCanApplyForSelf(false);
      setCanApplyForOthers(false);
    }
  };

  const loadEmployees = async () => {
    try {
      if (!currentUser) return;

      // Load employees logic (based on Role)
      if (currentUser) {
        // 1. Employee: Load self profile only
        if (currentUser.role === 'employee') {
          // console.log('[Workspace Leaves] Loading data for employee:', currentUser);
          // Try to get employee details using linked employeeId or emp_no
          const identifier = (currentUser as any).emp_no || currentUser.employeeId;

          let employeeLoaded = false;

          if (identifier) {
            try {
              const response = await api.getEmployee(identifier);
              if (response.success && response.data) {
                setEmployees([response.data]);
                employeeLoaded = true;
              }
            } catch (fetchErr: any) {
              // Only log if it's not a known "deactivated" error which we handle by fallback
              if (!fetchErr?.message?.includes('deactivated')) {
                console.error('Error fetching employee details:', fetchErr);
              }
            }
          }

          // Fallback: If API failed or no identifier, but we are logged in as employee,
          // create a synthetic employee object from currentUser to allow application
          if (!employeeLoaded) {
            // console.warn('Using synthetic employee data from currentUser');
            const syntheticEmployee: any = {
              _id: currentUser!.id || 'current-user',
              emp_no: identifier || 'UNKNOWN',
              employee_name: currentUser!.name,
              email: currentUser!.email,
              role: 'employee',
              phone_number: (currentUser as any).phone_number || (currentUser as any).phone || '',
              department: currentUser!.department,
            };
            setEmployees([syntheticEmployee]);
          }

        }
        // 2. HOD: Access to own department employees
        else {
          // console.log(`[Workspace Leaves] Loading employees for ${currentUser.role}.`);

          const query: any = { is_active: true };
          if (currentUser.role === 'hod') {
            const deptId = typeof currentUser.department === 'object' && currentUser.department ? currentUser.department._id : currentUser.department;
            if (deptId) {
              query.department_id = deptId;
            }
          }

          const response = await api.getEmployees(query);
          if (response.success) {
            if (!Array.isArray(response.data)) {
              console.error('[Workspace Leaves] Expected array for employees but got:', typeof response.data);
              setEmployees([]);
              return;
            }

            let employeesList = response.data;

            // Ensure current user is included in the list (if they have an emp_no)
            const identifier = (currentUser as any).emp_no || currentUser.employeeId;
            const selfExists = employeesList.some((emp: any) => emp && (emp.emp_no === identifier || emp._id === currentUser.id));

            if (!selfExists && identifier) {
              try {
                const selfRes = await api.getEmployee(identifier);
                if (selfRes.success && selfRes.data) {
                  employeesList = [selfRes.data, ...employeesList];
                }
              } catch (err) {
                console.error('Error fetching self for list:', err);
              }
            }

            setEmployees(employeesList);
            setDefaultEmployees(employeesList); // Set defaults
          } else {
            // Suppress error for deactivated accounts as this is expected state for some contexts
            if (response.message !== 'Employee account is deactivated') {
              console.error('[Workspace Leaves] Failed to fetch employees:', response.message);
            }
          }
        }
      } else {
        // Fallback if currentUser not loaded yet
        setEmployees([]);
      }
    } catch (err: any) {
      console.error('Failed to load employees [Critical]:', err?.message || err);
      // Attempt to print full error object if possible
      try {
        console.error(JSON.stringify(err, null, 2));
      } catch (e) { /* ignore */ }
      setEmployees([]);
    }
  };

  const loadTypes = async () => {
    try {
      // Load from settings API
      const [leaveSettingsRes, odSettingsRes] = await Promise.all([
        api.getLeaveSettings('leave'),
        api.getLeaveSettings('od'),
      ]);

      // Extract leave types from settings (field is 'types' not 'leaveTypes')
      let fetchedLeaveTypes: any[] = [];
      if (leaveSettingsRes.success && leaveSettingsRes.data?.types) {
        fetchedLeaveTypes = normalizeLeaveOdTypesForSelect(leaveSettingsRes.data.types);
      }

      // Store leave policy settings
      if (leaveSettingsRes.success && leaveSettingsRes.data?.settings) {
        const s = leaveSettingsRes.data.settings;
        setLeavePolicy({
          allowBackdated: s.allowBackdated ?? false,
          maxBackdatedDays: s.maxBackdatedDays ?? 0,
          allowFutureDated: s.allowFutureDated ?? true,
          maxAdvanceDays: s.maxAdvanceDays ?? 90,
        });
      }
      // Leave workflow: allow higher authority to approve lower levels
      if (leaveSettingsRes.success && leaveSettingsRes.data?.workflow) {
        const wf = leaveSettingsRes.data.workflow as { allowHigherAuthorityToApproveLowerLevels?: boolean; steps?: { stepOrder: number; approverRole: string }[] };
        setLeaveWorkflowAllowHigherAuthority(Boolean(wf.allowHigherAuthorityToApproveLowerLevels));
        const steps = (wf.steps || []).slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
        setLeaveWorkflowRoleOrder(steps.map((st: any) => String(st.approverRole || '').toLowerCase()).filter(Boolean));
      }
      if (leaveSettingsRes.success && Array.isArray(leaveSettingsRes.data?.statuses)) {
        setLeaveStatusDefs(leaveSettingsRes.data.statuses as LeaveOdStatusDef[]);
      }

      // Extract OD types from settings (field is 'types' not 'odTypes')
      let fetchedODTypes: any[] = [];
      if (odSettingsRes.success && odSettingsRes.data?.types) {
        fetchedODTypes = normalizeLeaveOdTypesForSelect(odSettingsRes.data.types);
      }

      // Store OD policy settings
      if (odSettingsRes.success && odSettingsRes.data?.settings) {
        const s = odSettingsRes.data.settings;
        setODPolicy({
          allowBackdated: s.allowBackdated ?? true,
          maxBackdatedDays: s.maxBackdatedDays ?? 30,
          allowFutureDated: s.allowFutureDated ?? true,
          maxAdvanceDays: s.maxAdvanceDays ?? 90,
        });
      }
      // OD workflow: allow higher authority to approve lower levels
      if (odSettingsRes.success && odSettingsRes.data?.workflow) {
        const wf = odSettingsRes.data.workflow as { allowHigherAuthorityToApproveLowerLevels?: boolean; steps?: { stepOrder: number; approverRole: string }[] };
        setODWorkflowAllowHigherAuthority(Boolean(wf.allowHigherAuthorityToApproveLowerLevels));
        const steps = (wf.steps || []).slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
        setODWorkflowRoleOrder(steps.map((st: any) => String(st.approverRole || '').toLowerCase()).filter(Boolean));
      }
      if (odSettingsRes.success && Array.isArray(odSettingsRes.data?.statuses)) {
        setOdStatusDefs(odSettingsRes.data.statuses as LeaveOdStatusDef[]);
      }

      // Use fetched types or defaults
      if (fetchedLeaveTypes.length > 0) {
        setLeaveTypes(fetchedLeaveTypes);
      } else {
        // Fallback defaults
        setLeaveTypes([
          { code: 'CL', name: 'Casual Leave' },
          { code: 'SL', name: 'Sick Leave' },
          { code: 'EL', name: 'Earned Leave' },
          { code: 'LWP', name: 'Leave Without Pay' },
        ]);
      }

      if (fetchedODTypes.length > 0) {
        setODTypes(fetchedODTypes);
      } else {
        // Fallback defaults
        setODTypes([
          { code: 'OFFICIAL', name: 'Official Work' },
          { code: 'TRAINING', name: 'Training' },
          { code: 'MEETING', name: 'Meeting' },
          { code: 'CLIENT', name: 'Client Visit' },
        ]);
      }
    } catch (err) {
      console.error('Failed to load types:', err);
      // Set defaults if API fails
      setLeaveTypes([
        { code: 'CL', name: 'Casual Leave' },
        { code: 'SL', name: 'Sick Leave' },
        { code: 'EL', name: 'Earned Leave' },
        { code: 'LWP', name: 'Leave Without Pay' },
      ]);
      setODTypes([
        { code: 'OFFICIAL', name: 'Official Work' },
        { code: 'TRAINING', name: 'Training' },
        { code: 'MEETING', name: 'Meeting' },
        { code: 'CLIENT', name: 'Client Visit' },
      ]);
    }
  };

  const loadOrganizationFilters = async () => {
    try {
      const [divRes, deptRes, desRes] = await Promise.all([
        api.getDivisions(true),
        api.getDepartments(true),
        api.getAllDesignations(true),
      ]);
      if (divRes.success) setDivisions(divRes.data || []);
      if (deptRes.success) setDepartments(deptRes.data || []);
      if (desRes.success) setDesignations(desRes.data || []);
    } catch (err) {
      console.error('[Workspace Leaves] Failed to load org filter options:', err);
    }
  };

  const scopedDivisions = useMemo(() => {
    let divs = divisions;
    if (currentUser && currentUser.dataScope !== 'all') {
      if (currentUser.allowedDivisions && currentUser.allowedDivisions.length > 0) {
        const allowedIds = currentUser.allowedDivisions.map((d: any) => (typeof d === 'string' ? d : d._id));
        divs = divs.filter((d: any) => allowedIds.includes(d._id));
      } else if (currentUser.divisionMapping && currentUser.divisionMapping.length > 0) {
        const mappedDivIds = currentUser.divisionMapping.map((m: any) =>
          typeof m.division === 'string' ? m.division : m.division._id
        );
        divs = divs.filter((d: any) => mappedDivIds.includes(d._id));
      } else if (currentUser.division) {
        const divId = typeof currentUser.division === 'string' ? currentUser.division : currentUser.division._id;
        divs = divs.filter((d: any) => d._id === divId);
      } else if (currentUser.scope === 'restricted') {
        divs = [];
      }
    }
    const sc = activeWorkspace?.scopeConfig;
    if (sc?.divisions && sc.divisions.length > 0) {
      const allow = new Set(sc.divisions.map((id: any) => String(typeof id === 'string' ? id : id._id)));
      divs = divs.filter((d: any) => allow.has(String(d._id)));
    }
    return divs;
  }, [currentUser, divisions, activeWorkspace?.scopeConfig]);

  const divisionDeptMap = useMemo(
    () => buildDivisionToDepartmentIdsMap(divisions, departments),
    [divisions, departments]
  );

  const getScopedDepartmentsForDivision = useCallback(
    (selectedDivisionId: string) => {
      const eligibleDepts = selectedDivisionId
        ? getDepartmentsForDivision(selectedDivisionId, divisions, departments, divisionDeptMap)
        : departments;

      if (!currentUser || currentUser.dataScope === 'all') return eligibleDepts;

      // When a division is selected in the filter, scope to that division only — do not fall back to a single global department.
      if (selectedDivisionId) {
        if (currentUser.divisionMapping && currentUser.divisionMapping.length > 0) {
          const mapping = currentUser.divisionMapping.find((m: any) => {
            const mDivId = typeof m.division === 'string' ? m.division : m.division._id;
            return String(mDivId) === String(selectedDivisionId);
          });

          if (mapping) {
            if (!mapping.departments || mapping.departments.length === 0) return eligibleDepts;
            const allowedDeptIds = new Set(
              mapping.departments.map((dd: any) => String(typeof dd === 'string' ? dd : dd._id))
            );
            const scoped = eligibleDepts.filter((d: any) => allowedDeptIds.has(String(d._id)));
            return scoped.length > 0 ? scoped : eligibleDepts;
          }
        }

        if (currentUser.allowedDivisions && currentUser.allowedDivisions.length > 0) {
          const allowedDivIds = currentUser.allowedDivisions.map((d: any) =>
            String(typeof d === 'string' ? d : d._id)
          );
          if (allowedDivIds.includes(String(selectedDivisionId))) {
            if (currentUser.departments && currentUser.departments.length > 0) {
              const allowedDeptIds = new Set(
                currentUser.departments.map((d: any) => String(typeof d === 'object' ? d._id : d))
              );
              const scoped = eligibleDepts.filter((d: any) => allowedDeptIds.has(String(d._id)));
              return scoped.length > 0 ? scoped : eligibleDepts;
            }
            return eligibleDepts;
          }
        }

        return eligibleDepts;
      }

      if (currentUser.divisionMapping && currentUser.divisionMapping.length > 0) {
        const pool: any[] = [];
        for (const m of currentUser.divisionMapping) {
          const mDivId = typeof m.division === 'string' ? m.division : m.division._id;
          pool.push(...getDepartmentsForDivision(mDivId, divisions, departments, divisionDeptMap));
        }
        return Array.from(new Map(pool.map((d) => [String(d._id), d])).values());
      }

      if (currentUser.departments && currentUser.departments.length > 0) {
        const allowedDeptIds = new Set(
          currentUser.departments.map((d: any) => String(typeof d === 'object' ? d._id : d))
        );
        return departments.filter((d: any) => allowedDeptIds.has(String(d._id)));
      }

      if (currentUser.department) {
        const deptId =
          typeof currentUser.department === 'string'
            ? currentUser.department
            : currentUser.department._id;
        return departments.filter((d: any) => String(d._id) === String(deptId));
      }

      return eligibleDepts;
    },
    [currentUser, departments, divisions, divisionDeptMap]
  );

  const scopedDepartmentFilterOptions = useMemo(() => {
    const selectedDivs = leaveFilters.division;
    let pool: any[] = [];
    if (selectedDivs.length === 0) {
      for (const d of scopedDivisions) {
        pool.push(...getScopedDepartmentsForDivision(d._id));
      }
      pool = Array.from(new Map(pool.map((x) => [x._id, x])).values());
    } else {
      for (const divId of selectedDivs) {
        pool.push(...getScopedDepartmentsForDivision(divId));
      }
      pool = Array.from(new Map(pool.map((x) => [x._id, x])).values());
    }
    const sc = activeWorkspace?.scopeConfig;
    if (sc?.departments && sc.departments.length > 0) {
      const allow = new Set(sc.departments.map((id: any) => String(typeof id === 'string' ? id : id._id)));
      pool = pool.filter((d: any) => allow.has(String(d._id)));
    }
    return pool;
  }, [scopedDivisions, getScopedDepartmentsForDivision, leaveFilters.division, activeWorkspace?.scopeConfig]);

  const scopedDesignationFilterOptions = useMemo(() => {
    const deptIds = new Set(scopedDepartmentFilterOptions.map((d: any) => String(d._id)));
    const linked = designations.filter((des: any) => {
      const depId = des?.department_id?._id ?? des?.department_id ?? des?.department?._id ?? des?.department;
      if (depId == null || depId === '') return true;
      return deptIds.has(String(depId));
    });
    return linked.length > 0 ? linked : designations;
  }, [designations, scopedDepartmentFilterOptions]);

  useEffect(() => {
    if (scopedDivisions.length !== 1) return;
    const onlyId = String(scopedDivisions[0]._id);
    setLeaveFilters((prev) => {
      if (prev.division.length > 0) return prev;
      return { ...prev, division: [onlyId] };
    });
  }, [scopedDivisions]);

  useEffect(() => {
    const dIds = new Set(scopedDepartmentFilterOptions.map((d: any) => String(d._id)));
    setLeaveFilters((prev) => {
      const nextDept = prev.department.filter((id) => dIds.has(String(id)));
      if (nextDept.length === prev.department.length) return prev;
      return { ...prev, department: nextDept };
    });
  }, [scopedDepartmentFilterOptions]);

  // Filter employees based on search
  // Filter employees based on search
  // Debounced Search Effect
  useEffect(() => {
    const timer = setTimeout(async () => {
      // If search is empty, revert to default
      if (!employeeSearch.trim()) {
        if (employees.length !== defaultEmployees.length) {
          setEmployees(defaultEmployees);
        }
        return;
      }

      // If search matches one of the local employees, we can show that (client-side filter)
      // BUT for better coverage, we'll fetch from server if it's not a generic query
      setIsSearching(true);

      try {
        const query: any = { is_active: true, search: employeeSearch };

        // Apply same restrictions as loadEmployees
        if (currentUser.role === 'hod') {
          const deptId = typeof currentUser.department === 'object' && currentUser.department ? currentUser.department._id : currentUser.department;
          if (deptId) {
            query.department_id = deptId;
          }
        }

        // Keep current user in list if they match (handled by backend or we append)
        const response = await api.getEmployees(query);

        if (response.success && Array.isArray(response.data)) {
          // Ensure the currently selected employee is preserved if they wouldn't be in the new list?
          // For now just show results.
          setEmployees(response.data);
        }
      } catch (err) {
        console.error('Error searching employees:', err);
      } finally {
        setIsSearching(false);
      }

    }, 500); // 500ms debounce

    return () => clearTimeout(timer);
  }, [employeeSearch, currentUser, defaultEmployees]); // Depend on defaultEmployees for revert

  const filteredEmployees = useMemo(() => {
    return employees.filter((emp) => {
      const searchLower = employeeSearch.toLowerCase();
      const fullName = getEmployeeName(emp).toLowerCase();
      return (
        fullName.includes(searchLower) ||
        emp.emp_no?.toLowerCase().includes(searchLower) ||
        emp.department?.name?.toLowerCase().includes(searchLower)
      );
    });
  }, [employees, employeeSearch]);
  const openApplyDialog = (type: 'leave' | 'od') => {
    setApplyType(type);
    resetForm();
    
    // Immediate prefill for employees from currentUser object (faster than waiting for Employees list)
    if (currentUser?.role === 'employee' && (currentUser.phone_number || currentUser.phone)) {
      setFormData(prev => ({ 
        ...prev, 
        contactNumber: currentUser.phone_number || currentUser.phone || '' 
      }));
    }
    
    setShowApplyDialog(true);
  };

  const handleSelectEmployee = (employee: Employee) => {
    setSelectedEmployee(employee);
    setEmployeeSearch('');
    setShowEmployeeDropdown(false);
    
    // Always update contact number from profile if available, otherwise clear it to avoid stale data
    const phoneNumber = employee.phone_number || (employee as any).phone || '';
    setFormData(prev => ({ ...prev, contactNumber: phoneNumber }));
  };

  // Auto-select employee for employee role when dialog opens
  useEffect(() => {
    console.log('[Workspace Leaves] Auto-select effect. Show:', showApplyDialog, 'Role:', currentUser?.role, 'Employees:', employees.length);
    if (showApplyDialog && currentUser?.role === 'employee' && employees.length > 0) {
      if (!selectedEmployee || selectedEmployee._id !== employees[0]._id) {
        console.log('[Workspace Leaves] Auto-selecting employee:', employees[0]);
        handleSelectEmployee(employees[0]);
      }
    }
  }, [showApplyDialog, currentUser, employees]);



  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setLoadingMessage('Initializing...');

    try {
      let employeeToApplyFor = selectedEmployee;

      console.log('[Workspace Leaves] Apply. Selected:', selectedEmployee, 'Role:', currentUser?.role, 'Employees count:', employees.length);

      // Fallback: If no employee selected but current user is employee
      if (!employeeToApplyFor && currentUser?.role === 'employee') {
        if (employees.length > 0) {
          employeeToApplyFor = employees[0];
        } else {
          console.warn('[Workspace Leaves] Constructing synthetic employee in handleApply fallback');
          const userEmpNo = (currentUser as any).emp_no || currentUser.employeeId || (currentUser as any).employee_no || 'UNKNOWN';
          const userEmpId = (currentUser as any).employeeRef || (currentUser as any)._id || currentUser.id || 'current-user';
          employeeToApplyFor = {
            _id: userEmpId,
            emp_no: userEmpNo,
            employee_name: currentUser.name || 'Current User',
            email: currentUser.email || '',
            role: 'employee',
            phone_number: (currentUser as any).phone_number || (currentUser as any).phone || '',
            department: currentUser.department,
          } as Employee;
        }
      }

      if (!employeeToApplyFor) {
        toast.error('Please select an employee');
        setLoading(false);
        return;
      }

      // 1. Validation
      const policy = applyType === 'leave' ? leavePolicy : odPolicy;
      const { minDate: policyMin, maxDate: policyMax } = getPolicyDateBounds(policy);
      const canUploadFile = canOdUploadFromDevice(currentUser);

      if (applyType === 'leave') {
        if (formData.fromDate && (formData.fromDate < policyMin || formData.fromDate > policyMax)) {
          toast.error(`From date must be within the allowed range (${policyMin} to ${policyMax}) as per leave settings.`);
          setLoading(false);
          return;
        }
        if (formData.toDate && (formData.toDate < policyMin || formData.toDate > policyMax)) {
          toast.error(`To date must be within the allowed range (${policyMin} to ${policyMax}) as per leave settings.`);
          setLoading(false);
          return;
        }
      } else {
        // applyType === 'od'
        // Future date limit check
        if (policy.allowFutureDated && policy.maxAdvanceDays && formData.fromDate && formData.fromDate > policyMax) {
          toast.error(`Date cannot be more than ${policy.maxAdvanceDays} day(s) in advance as per OD settings.`);
          setLoading(false);
          return;
        }
        // Past date validation: regular employees are capped for past dates,
        // but users who have the file upload option are granted the back date apply option.
        const todayStr = todayIsoDate();
        const isPastDate = (formData.fromDate && formData.fromDate < todayStr) || (formData.toDate && formData.toDate < todayStr);
        if (isPastDate && !canUploadFile) {
          showOdPastDateAlert(formData.fromDate);
          setLoading(false);
          return;
        }
      }

      if (applyType === 'od') {
        const todayStr = todayIsoDate();
        const isPastDate = (formData.fromDate && formData.fromDate < todayStr) || (formData.toDate && formData.toDate < todayStr);
        if (isPastDate && !canOdUploadFromDevice(currentUser)) {
          showOdPastDateAlert(formData.fromDate);
          setLoading(false);
          return;
        }

        // Single punch restriction on partial / attendance days (for users without file upload permission)
        if (!canOdUploadFromDevice(currentUser) && approvedRecordsInfo?.attendanceInfo?.hasAttendance) {
          const att: any = approvedRecordsInfo.attendanceInfo;
          const hasIn = att.hasIn !== undefined ? att.hasIn : Boolean(att.punchInTime);
          const hasOut = att.hasOut !== undefined ? att.hasOut : Boolean(att.punchOutTime && att.punchOutTime !== att.punchInTime);
          const isSinglePunchIn = att.isSinglePunchIn !== undefined ? att.isSinglePunchIn : (hasIn && !hasOut);
          const isSinglePunch = att.isSinglePunch !== undefined ? att.isSinglePunch : (!(!hasIn && !hasOut) && !(hasIn && hasOut));

          if (isSinglePunchIn || isSinglePunch) {
            showOdSinglePunchAlert(formData.fromDate);
            setLoading(false);
            return;
          }
        }

        if (!canOdUploadFromDevice(currentUser) && applyDateCheckState?.blocked) {
          if (/single punch/i.test(applyDateCheckState.headline || '') || /single punch/i.test(applyDateCheckState.body || '')) {
            showOdSinglePunchAlert(formData.fromDate);
            setLoading(false);
            return;
          }
        }
      }

      if (applyType === 'leave') {
        if (!formData.leaveType || !formData.fromDate || !formData.toDate || !formData.purpose) {
          toast.error('Please fill all required fields');
          setLoading(false);
          return;
        }
        const crossPeriodErr = buildCrossPayrollPeriodLeaveError(
          formData.fromDate,
          formData.toDate || formData.fromDate,
          payCycleStartDay,
          payCycleEndDay
        );
        if (crossPeriodErr) {
          toast.error(crossPeriodErr);
          setLoading(false);
          return;
        }
        const selectedLeaveType = String(formData.leaveType || '').toUpperCase();
        if (['CL', 'CCL', 'EL'].includes(selectedLeaveType)) {
          const empId = hasValidEmployeeId ? String(targetEmployeeId) : undefined;
          if (!empId) {
            toast.error(`Please select a valid employee before applying ${selectedLeaveType}`);
            setLoading(false);
            return;
          }
          try {
            const ctxRes = await api.getLeaveApplyPeriodContext({
              fromDate: formData.fromDate,
              employeeId: empId,
              leaveType: selectedLeaveType as 'CL' | 'CCL' | 'EL',
            });
            const ctx = ctxRes?.success ? ctxRes?.data : null;
            const effectiveRemaining = computeCapTrackedEffectiveRemaining(ctx, selectedLeaveType);
            if (effectiveRemaining != null && effectiveRemaining <= 0) {
              toast.error(`Insufficient ${selectedLeaveType} balance for the selected payroll period`);
              setLoading(false);
              return;
            }
          } catch {
            toast.error(`Could not validate ${selectedLeaveType} balance right now. Please try again.`);
            setLoading(false);
            return;
          }
        }
      } else {
        if (!formData.odType || !formData.fromDate || !formData.toDate || !formData.purpose || !formData.placeVisited) {
          toast.error('Please fill all required fields');
          setLoading(false);
          return;
        }
        if (formData.odType_extended === 'hours' && (!formData.odStartTime || !formData.odEndTime)) {
          toast.error('Please provide start and end times for hour-based OD');
          setLoading(false);
          return;
        }
      }

      const isSingleDayRequest = formData.fromDate === formData.toDate || !formData.toDate;

      // Check for conflicts
      if (approvedRecordsInfo && isSingleDayRequest && formData.odType_extended !== 'hours') {
        if (isDayFullyCovered(resolveDayHalfCoverage(approvedRecordsInfo))) {
          toast.error(
            'This date is already fully covered (attendance and approved record). No new application is needed.'
          );
          setLoading(false);
          return;
        }
      }

      if (approvedRecordsInfo) {
        const hasFullDayApproved =
          (approvedRecordsInfo.hasLeave && !approvedRecordsInfo.leaveInfo?.isHalfDay) ||
          (approvedRecordsInfo.hasOD &&
            approvedRecordsInfo.odInfo?.odType_extended !== 'hours' &&
            !approvedRecordsInfo.odInfo?.isHalfDay);

        if (hasFullDayApproved) {
          toast.error('Employee already has an approved full-day record on this date');
          setLoading(false);
          return;
        }

        if (formData.isHalfDay && formData.odType_extended !== 'hours') {
          const approvedHalfDayType = approvedRecordsInfo.hasLeave
            ? approvedRecordsInfo.leaveInfo?.halfDayType
            : approvedRecordsInfo.odInfo?.halfDayType;
          if (approvedHalfDayType === formData.halfDayType) {
            toast.error(`Employee already has ${formData.halfDayType?.replace('_', ' ')} approved on this date`);
            setLoading(false);
            return;
          }
        }
      }

      // Attendance-first safety at apply-time (single-day leave/OD): block same-half/full-day overlap.
      const isHalfDayOdRequest =
        applyType === 'od' &&
        (formData.odType_extended === 'half_day' || Boolean(formData.isHalfDay));
      const isHoursOdRequest = applyType === 'od' && formData.odType_extended === 'hours';
      if (
        approvedRecordsInfo?.attendanceInfo &&
        isSingleDayRequest &&
        (applyType === 'leave' || (applyType === 'od' && !isHoursOdRequest))
      ) {
        const isHalfDayRequest =
          applyType === 'leave' ? Boolean(formData.isHalfDay) : isHalfDayOdRequest;
        const attendanceGuidance = getLeaveAttendanceSuggestion(approvedRecordsInfo.attendanceInfo, {
          isHalfDay: isHalfDayRequest,
          halfDayType: formData.halfDayType || null,
        });
        if (attendanceGuidance.blocked) {
          toast.error(
            attendanceGuidance.suggestion ||
              `Attendance conflicts with this ${applyType === 'leave' ? 'leave' : 'OD'} request.`
          );
          setLoading(false);
          return;
        }
      }

      if (
        isHoursOdRequest &&
        approvedRecordsInfo &&
        isSingleDayRequest &&
        formData.odStartTime &&
        formData.odEndTime
      ) {
        const hoursGuidance = getHoursOdAttendanceSuggestion(
          approvedRecordsInfo.attendanceInfo,
          formData.odStartTime,
          formData.odEndTime
        );
        if (hoursGuidance.blocked) {
          if (/single punch|null punches/i.test(hoursGuidance.suggestion || '')) {
            showOdSinglePunchAlert(formData.fromDate);
          } else {
            toast.error(hoursGuidance.suggestion || 'Hour-based OD conflicts with attendance punches.');
          }
          setLoading(false);
          return;
        }
        const hoursOds = approvedRecordsInfo.hoursOdsOnDate || [];
        for (const h of hoursOds) {
          if (
            h.odStartTime &&
            h.odEndTime &&
            timeStringsOverlap(formData.odStartTime, formData.odEndTime, h.odStartTime, h.odEndTime)
          ) {
            toast.error(
              `Hour-based OD overlaps existing OD (${h.odStartTime}–${h.odEndTime}) on this date.`
            );
            setLoading(false);
            return;
          }
        }
      }
      // Active-request conflict rules:
      // - opposite half on the same day is allowed
      // - same half is blocked
      // - any active half-day blocks a new full-day request on that date
      // - any active full-day blocks any additional request on that date
      if (formData.fromDate && employeeToApplyFor) {
        const requestedFrom = normalizeRequestDate(formData.fromDate);
        const requestedTo = normalizeRequestDate(formData.toDate || formData.fromDate);
        const targetEmpId = String((employeeToApplyFor as any)._id || '').trim();
        const requestedBoundary =
          applyType === 'leave'
            ? leaveBoundaryFromForm(formData)
            : {
                fromDate: requestedFrom,
                toDate: requestedTo,
                isHalfDay: Boolean(formData.isHalfDay),
                halfDayType: formData.isHalfDay ? formData.halfDayType : null,
                odType_extended: formData.odType_extended || null,
                odStartTime: formData.odStartTime || null,
                odEndTime: formData.odEndTime || null,
              };

        try {
          let activeLeaves: LeaveApplication[] = [];
          let activeOds: ODApplication[] = [];

          if (currentUser?.role === 'employee') {
            const [leaveRes, odRes] = await Promise.all([
              api.getMyLeaves({ fromDate: requestedFrom, toDate: requestedTo }),
              api.getMyODs({ fromDate: requestedFrom, toDate: requestedTo }),
            ]);
            activeLeaves = leaveRes?.success && Array.isArray(leaveRes.data) ? (leaveRes.data as LeaveApplication[]) : [];
            activeOds = odRes?.success && Array.isArray(odRes.data) ? (odRes.data as ODApplication[]) : [];
          } else if (targetEmpId) {
            const [leaveRes, odRes] = await Promise.all([
              api.getLeaves({ employeeId: targetEmpId, fromDate: requestedFrom, toDate: requestedTo, page: 1, limit: 100 }),
              api.getODs({ employeeId: targetEmpId, fromDate: requestedFrom, toDate: requestedTo, page: 1, limit: 100 }),
            ]);
            activeLeaves = leaveRes?.success && Array.isArray(leaveRes.data) ? (leaveRes.data as LeaveApplication[]) : [];
            activeOds = odRes?.success && Array.isArray(odRes.data) ? (odRes.data as ODApplication[]) : [];
          }

          const conflictMessage = findActiveHalfDayConflict(
            [...activeLeaves, ...activeOds],
            { ...requestedBoundary, requestLabel: applyType }
          );

          if (conflictMessage) {
            toast.error(conflictMessage);
            setLoading(false);
            return;
          }
        } catch {
          // Keep submit working if the pre-check API fails; backend validations remain authoritative.
        }
      }

      // 2. Prepare Payload
      setLoadingMessage('Preparing application...');
      const contactNum = formData.contactNumber || employeeToApplyFor.phone_number || '';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let payload: any = {
        // Only send empNo if NOT employee role (admin applying for others)
        // Employees applying for self should omit empNo to trigger backend "self" logic
        ...(currentUser?.role !== 'employee' ? { empNo: employeeToApplyFor.emp_no } : {}),
        fromDate: formData.fromDate,
        toDate: formData.toDate,
        purpose: formData.purpose,
        contactNumber: contactNum,
        remarks: formData.remarks,
        isHalfDay: formData.isHalfDay,
        halfDayType: formData.isHalfDay ? formData.halfDayType : null,
      };

      if (applyType === 'leave') {
        const norm = normalizeLeaveBoundaries(leaveBoundaryFromForm(formData));
        payload.isHalfDay = norm.isHalfDay;
        payload.halfDayType = norm.halfDayType;
        payload.fromIsHalfDay = norm.fromIsHalfDay;
        payload.fromHalfDayType = norm.fromHalfDayType;
        payload.toIsHalfDay = norm.toIsHalfDay;
        payload.toHalfDayType = norm.toHalfDayType;
        payload.leaveType = formData.leaveType;
      } else {
        payload.odType = formData.odType;
        payload.placeVisited = formData.placeVisited;
        payload.odType_extended = formData.odType_extended;
        if (formData.odType_extended === 'hours') {
          payload.odStartTime = formData.odStartTime;
          payload.odEndTime = formData.odEndTime;
        }
      }

      // 3. Evidence Upload (mandatory for OD)
      if (applyType === 'od') {
        if (!odInEvidenceFile) {
          toast.error('Photo evidence is required for OD applications');
          setLoading(false);
          return;
        }

        if (odInEvidenceFile) {
          // Check file size (20MB limit)
          const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
          if (odInEvidenceFile.size > MAX_FILE_SIZE) {
            toast.error('The selected photo is too large. please upload a photo smaller than 20MB.');
            setLoading(false);
            return;
          }

          setLoadingMessage('Uploading photo');
          const uploadRes = await api.uploadEvidence(odInEvidenceFile);
          // API returns { success, url, key, filename } at top level (no .data wrapper)
          if (uploadRes.success && uploadRes.url) {
            payload.startEvidence = {
              photoEvidence: {
                url: uploadRes.url,
                key: uploadRes.key,
                exifLocation: (odInEvidenceFile as any).exifLocation
              },
              geoLocation: odInLocationData,
              submittedAt: new Date().toISOString(),
              exifDateTime: (odInEvidenceFile as any).exifDateTime || undefined,
              photoFromDeviceFile: odInPhotoFromDeviceFile,
            };
            // Backward compatibility
            payload.photoEvidence = payload.startEvidence.photoEvidence;
            payload.geoLocation = payload.startEvidence.geoLocation;
          } else {
            toast.error('Failed to upload photo evidence');
            setLoading(false);
            return;
          }
        }
      }

      // 4. Submit
      setLoadingMessage('Submitting Request');
      const response = applyType === 'leave'
        ? await api.applyLeave(payload)
        : await api.applyOD(payload);

      if (response.success) {
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: `${applyType === 'leave' ? 'Leave' : 'OD'} applied successfully`,
          timer: 2000,
          showConfirmButton: false,
        });
        setShowApplyDialog(false);
        resetForm();
        loadData();
      } else {
        const errMsg = response.error || 'Failed to apply';
        if (applyType === 'od') {
          if (/single punch|null punches/i.test(errMsg)) {
            showOdSinglePunchAlert(formData.fromDate);
          } else if (/past dates|file upload permission/i.test(errMsg)) {
            showOdPastDateAlert(formData.fromDate);
          } else {
            Swal.fire({
              icon: 'error',
              title: 'Cannot Apply OD',
              text: errMsg,
              confirmButtonColor: '#7c3aed',
              customClass: {
                container: '!z-[99999]',
                popup: 'rounded-2xl shadow-2xl',
                confirmButton: 'rounded-xl px-5 py-2 font-medium',
              },
            });
          }
        } else {
          toast.error(errMsg);
        }
      }
    } catch (err: any) {
      const errMsg = err.message || 'An error occurred';
      if (applyType === 'od') {
        if (/single punch|null punches/i.test(errMsg)) {
          showOdSinglePunchAlert(formData.fromDate);
        } else if (/past dates|file upload permission/i.test(errMsg)) {
          showOdPastDateAlert(formData.fromDate);
        } else {
          Swal.fire({
            icon: 'error',
            title: 'Cannot Apply OD',
            text: errMsg,
            confirmButtonColor: '#7c3aed',
            customClass: {
              container: '!z-[99999]',
              popup: 'rounded-2xl shadow-2xl',
              confirmButton: 'rounded-xl px-5 py-2 font-medium',
            },
          });
        }
      } else {
        toast.error(errMsg);
      }
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  const handleAction = async (id: string, type: 'leave' | 'od', action: 'approve' | 'reject', comments: string = '') => {
    if (isRequestActionBusy(type, id)) return;
    setActionProcessing({ type, id });
    try {
      let response;
      if (type === 'leave') {
        response = await api.processLeaveAction(id, action, comments);
      } else {
        response = await api.processODAction(id, action, comments);
      }

      if (response.success) {
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: `${type === 'leave' ? 'Leave' : 'OD'} ${action}ed successfully`,
          timer: 2000,
          showConfirmButton: false,
        });
        loadData();
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Failed',
          text: response.error || 'Action failed',
        });
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Error',
        text: err.message || 'Action failed',
      });
    } finally {
      setActionProcessing(null);
    }
  };

  const handleSubmitODEndEvidence = async () => {
    if (!selectedItem || detailType !== 'od') return;
    if (!odOutEvidenceFile || !odOutLocationData) {
      toast.error('OD OUT photo and GPS location are required');
      return;
    }

    try {
      setSubmittingOutEvidence(true);
      const MAX_FILE_SIZE = 20 * 1024 * 1024;
      if (odOutEvidenceFile.size > MAX_FILE_SIZE) {
        toast.error('The selected photo is too large. please upload a photo smaller than 20MB.');
        return;
      }

      const uploadRes = await api.uploadEvidence(odOutEvidenceFile);
      if (!uploadRes.success || !uploadRes.url) {
        toast.error('Failed to upload OD OUT photo evidence');
        return;
      }

      const g = odOutLocationData as {
        latitude: number;
        longitude: number;
        capturedAt?: Date | string;
        address?: string;
        accuracy?: number;
      };
      const capturedAtIso =
        g.capturedAt instanceof Date ? g.capturedAt.toISOString() : g.capturedAt;
      // Retrieve locally saved location trail points
      const localKey = `od_trail_${String(selectedItem._id)}`;
      let locationTrail = undefined;
      try {
        const stored = localStorage.getItem(localKey);
        if (stored) {
          locationTrail = JSON.parse(stored);
        }
      } catch (e) {
        console.error('Failed to parse local location trail points:', e);
      }

      const endEvidence = {
        photoEvidence: {
          url: uploadRes.url,
          key: uploadRes.key,
          exifLocation: (odOutEvidenceFile as any).exifLocation,
        },
        geoLocation: {
          latitude: Number(g.latitude),
          longitude: Number(g.longitude),
          ...(capturedAtIso ? { capturedAt: capturedAtIso } : {}),
          ...(g.address ? { address: g.address } : {}),
          ...(g.accuracy != null ? { accuracy: g.accuracy } : {}),
        },
        submittedAt: new Date().toISOString(),
        exifDateTime: (odOutEvidenceFile as any).exifDateTime || undefined,
        photoFromDeviceFile: odOutPhotoFromDeviceFile,
      };

      const response = await api.updateOD(selectedItem._id, { 
        endEvidence,
        ...(locationTrail && locationTrail.length > 0 ? { locationTrail } : {})
      });
      if (response.success) {
        localStorage.removeItem(localKey);
        setShowOutEvidenceDialog(false);
        setOdOutEvidenceFile(null);
        setOdOutLocationData(null);
        setOdOutPhotoFromDeviceFile(false);
        setShowDetailDialog(false);
        setSelectedItem(null);
        await loadData();
        const classMsg =
          (response.data as any)?.durationClassification?.employeeMessage ||
          (response as any)?.data?.durationClassification?.employeeMessage;
        const needsAuth = (response.data as any)?.durationClassification?.requiresAuthorityDecision;
        if (needsAuth && classMsg) {
          Swal.fire({
            icon: 'warning',
            title: 'Higher authority review required',
            text: classMsg,
          });
        } else {
          const classified = (response.data as any)?.durationClassification?.status;
          const typeLabel =
            classified === 'full_day'
              ? 'Full day'
              : classified === 'half_day'
                ? 'Half day'
                : null;
          toast.success(
            typeLabel
              ? `OD OUT submitted as ${typeLabel}. Request moved to pending.`
              : 'OD OUT submitted. Request moved to pending.'
          );
        }
      } else {
        toast.error(response.error || 'Failed to submit OD OUT evidence');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to submit OD OUT evidence');
    } finally {
      setSubmittingOutEvidence(false);
    }
  };

  const odRoutePolyline = useMemo(() => {
    if (!selectedItem || detailType !== 'od') return [] as { latitude: number; longitude: number; capturedAt?: string }[];
    const t = (selectedItem as any).locationTrail;
    if (!Array.isArray(t) || !t.length) return [];
    return [...t]
      .sort((a: any, b: any) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime())
      .filter((p: any) => p?.latitude != null && p?.longitude != null)
      .map((p: any) => ({
        latitude: Number(p.latitude),
        longitude: Number(p.longitude),
        capturedAt: p?.capturedAt ? new Date(p.capturedAt).toISOString() : undefined,
      }))
      .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
  }, [selectedItem, detailType]);

  useEffect(() => {
    if (!showDetailDialog || detailType !== 'od' || !selectedItem?._id) return undefined;
    const odId = String(selectedItem._id);
    void joinOdTrailRoom(odId);
    const offSocket = subscribeOdTrailUpdates(odId, (points) => {
      setSelectedItem((prev: any) => {
        if (!prev || String(prev._id) !== odId) return prev;
        const merged = [...(Array.isArray(prev.locationTrail) ? prev.locationTrail : []), ...points];
        return { ...prev, locationTrail: merged };
      });
    });
    return () => {
      offSocket();
      leaveOdTrailRoom(odId);
    };
  }, [showDetailDialog, detailType, selectedItem?._id]);

  useEffect(() => {
    if (detailType !== 'od' || !showDetailDialog) {
      setOdTrailPublishMode('idle');
    }
  }, [detailType, showDetailDialog, selectedItem?._id]);

  /** Single stable dep for the OD trail geolocation effect (avoids variable-length dependency arrays + HMR issues). */
  const odLocationTrailWatchKey = useMemo(() => {
    if (typeof window === 'undefined') return 'ssr';
    const si = selectedItem as any;
    const cu = currentUser as any;
    if (!showDetailDialog || detailType !== 'od' || !si?._id || showOutEvidenceDialog) return 'off';
    if (!canRecordOdLocationTrail(si, cu)) return 'off';
    return [
      'on',
      String(si._id),
      String(si.status ?? ''),
      si?.endEvidence?.submittedAt ? '1' : '0',
      hasOdInEvidenceSubmitted(si) ? '1' : '0',
      String(cu?._id ?? ''),
      String((cu as any)?.id ?? ''),
      String(cu?.employeeRef ?? ''),
      String(cu?.emp_no ?? ''),
      String(cu?.employeeId ?? ''),
      String(cu?.role ?? ''),
    ].join('|');
  }, [showDetailDialog, detailType, selectedItem, currentUser, showOutEvidenceDialog]);

  useEffect(() => {
    if (typeof window === 'undefined' || !navigator?.geolocation) return undefined;
    if (!odLocationTrailWatchKey.startsWith('on|')) return undefined;
    const od = selectedItem as any;
    if (!canRecordOdLocationTrail(od, currentUser) || !od?._id) return undefined;

    const odId = String(od._id);
    let lastLat: number | null = null;
    let lastLng: number | null = null;
    let lastSend = 0;

    const onReading = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const now = Date.now();
      if (!shouldAppendOdWebTrailPoint(lastLat, lastLng, lastSend, lat, lng, now)) return;
      lastLat = lat;
      lastLng = lng;
      lastSend = now;
      const acc = pos.coords.accuracy;
      const h = pos.coords.heading;
      const sp = pos.coords.speed;
      
      const newPoint = {
        latitude: lat,
        longitude: lng,
        capturedAt: new Date().toISOString(),
        accuracy: acc != null && Number.isFinite(acc) && acc <= 1e6 ? acc : undefined,
        heading: h != null && Number.isFinite(h) ? h : undefined,
        speed: sp != null && Number.isFinite(sp) ? sp : undefined,
        source: 'web',
      };

      const localKey = `od_trail_${odId}`;
      let points = [];
      try {
        const stored = localStorage.getItem(localKey);
        if (stored) points = JSON.parse(stored);
      } catch (e) {
        console.error('Failed to parse local points:', e);
      }
      points.push(newPoint);
      localStorage.setItem(localKey, JSON.stringify(points));
      
      // Update publish mode display state
      setOdTrailPublishMode('http');
    };

    const watchId = navigator.geolocation.watchPosition(onReading, () => {}, OD_WEB_TRAIL_POSITION_OPTIONS);
    const pollInterval = window.setInterval(() => {
      navigator.geolocation.getCurrentPosition(onReading, () => {}, OD_WEB_TRAIL_POSITION_OPTIONS);
    }, OD_WEB_TRAIL_POLL_MS);

    return () => {
      window.clearInterval(pollInterval);
      navigator.geolocation.clearWatch(watchId);
    };
  }, [odLocationTrailWatchKey]);

  const resetForm = () => {
    setFormData({
      leaveType: '',
      odType: '',
      odType_extended: 'full_day',
      odStartTime: '',
      odEndTime: '',
      fromDate: '',
      toDate: '',
      purpose: '',
      contactNumber: '',
      placeVisited: '',
      isHalfDay: false,
      halfDayType: null,
      fromIsHalfDay: false,
      toIsHalfDay: false,
      remarks: '',
    });
    setSelectedEmployee(null);
    setEmployeeSearch('');
    setShowEmployeeDropdown(false);
    setOdInEvidenceFile(null);
    setOdInLocationData(null);
    setOdInPhotoFromDeviceFile(false);
    setOdOutEvidenceFile(null);
    setOdOutLocationData(null);
    setOdOutPhotoFromDeviceFile(false);
    setLoadingMessage('');
    setError(null);
  };

  // Check approved records when employee and date are selected
  useEffect(() => {
    const checkApprovedRecords = async () => {
      const userEmpNo = (currentUser as any)?.emp_no || currentUser?.employeeId || (currentUser as any)?.employee_no;
      const userEmpId = (currentUser as any)?.employeeRef || (currentUser as any)?._id || currentUser?.id;
      const targetEmp =
        selectedEmployee ||
        (currentUser?.role === 'employee'
          ? (employees.length > 0
              ? employees[0]
              : {
                  _id: userEmpId,
                  emp_no: userEmpNo,
                })
          : (employees.length > 0 ? employees[0] : null));

      if (!targetEmp?._id || !targetEmp?.emp_no || !formData.fromDate) {
        setApprovedRecordsInfo(null);
        return;
      }

      // Only check if it's a single day (same fromDate and toDate)
      if (formData.fromDate === formData.toDate || !formData.toDate) {
        setCheckingApprovedRecords(true);
        try {
          const response = await api.getApprovedRecordsForDate(
            targetEmp._id,
            targetEmp.emp_no,
            formData.fromDate
          );

          if (response.success && response.data) {
            setApprovedRecordsInfo(response.data);

            // Trigger single-punch alert immediately when selecting a single-punch date for OD apply
            if (applyType === 'od' && !canOdUploadFromDevice(currentUser) && response.data.attendanceInfo?.hasAttendance) {
              const att: any = response.data.attendanceInfo;
              const hasIn = att.hasIn !== undefined ? att.hasIn : Boolean(att.punchInTime);
              const hasOut = att.hasOut !== undefined ? att.hasOut : Boolean(att.punchOutTime && att.punchOutTime !== att.punchInTime);
              const isSinglePunchIn = att.isSinglePunchIn !== undefined ? att.isSinglePunchIn : (hasIn && !hasOut);
              const isSinglePunch = att.isSinglePunch !== undefined ? att.isSinglePunch : (!(!hasIn && !hasOut) && !(hasIn && hasOut));
              if ((isSinglePunchIn || isSinglePunch) && lastAlertedApplySinglePunchRef.current !== formData.fromDate) {
                lastAlertedApplySinglePunchRef.current = formData.fromDate;
                showOdSinglePunchAlert(formData.fromDate);
              }
            }

            // Auto-select opposite half if approved half-day exists
            if (response.data.hasLeave && response.data.leaveInfo?.isHalfDay) {
              const approvedHalf = response.data.leaveInfo.halfDayType;
              if (approvedHalf === 'first_half') {
                setFormData(prev => ({
                  ...prev,
                  isHalfDay: true,
                  halfDayType: 'second_half'
                }));
              } else if (approvedHalf === 'second_half') {
                setFormData(prev => ({
                  ...prev,
                  isHalfDay: true,
                  halfDayType: 'first_half'
                }));
              }
            } else if (response.data.hasOD && response.data.odInfo?.isHalfDay) {
              const approvedHalf = response.data.odInfo.halfDayType;
              if (approvedHalf === 'first_half') {
                setFormData(prev => ({
                  ...prev,
                  isHalfDay: true,
                  halfDayType: 'second_half'
                }));
              } else if (approvedHalf === 'second_half') {
                setFormData(prev => ({
                  ...prev,
                  isHalfDay: true,
                  halfDayType: 'first_half'
                }));
              }
            }
          } else {
            setApprovedRecordsInfo(null);
          }
        } catch (err) {
          console.error('Error checking approved records:', err);
          setApprovedRecordsInfo(null);
        } finally {
          setCheckingApprovedRecords(false);
        }
      } else {
        setApprovedRecordsInfo(null);
      }
    };

    checkApprovedRecords();
  }, [selectedEmployee, formData.fromDate, formData.toDate, currentUser, employees]);

  // Check holiday status for OD
  useEffect(() => {
    const checkHolidayStatus = async () => {
      const targetEmp = selectedEmployee || (currentUser?.role === 'employee' ? { _id: (currentUser as any).id, emp_no: (currentUser as any).emp_no || (currentUser as any).employeeId } : null);

      if (applyType !== 'od' || !formData.fromDate || !targetEmp) {
        setHolidayInfo(null);
        return;
      }

      setCheckingHoliday(true);
      try {
        const response = await api.checkODHoliday(
          targetEmp._id,
          targetEmp.emp_no,
          formData.fromDate
        );
        if (response.success) {
          setHolidayInfo({
            isHolidayOrWeekOff: response.isHolidayOrWeekOff || false,
            message: response.message || 'Holiday/Week-off detected',
            hasPunches: response.hasPunches,
            suggestedOdTypeExtended: response.suggestedOdTypeExtended,
            totalWorkingHours: response.totalWorkingHours,
          });
          const d = formData.fromDate;
          if (
            response.isHolidayOrWeekOff &&
            response.hasPunches &&
            (response.suggestedOdTypeExtended === 'half_day' || response.suggestedOdTypeExtended === 'full_day')
          ) {
            setFormData((prev) => {
              if (applyType !== 'od' || prev.fromDate !== d) return prev;
              if (response.suggestedOdTypeExtended === 'half_day') {
                return {
                  ...prev,
                  odType_extended: 'half_day',
                  isHalfDay: true,
                  halfDayType: (prev.halfDayType as any) || 'first_half',
                  toDate: prev.fromDate,
                };
              }
              return {
                ...prev,
                odType_extended: 'full_day',
                isHalfDay: false,
                halfDayType: null,
                toDate: prev.fromDate,
              };
            });
          }
        } else {
          setHolidayInfo(null);
        }
      } catch (err) {
        console.error('Error checking holiday status:', err);
        setHolidayInfo(null);
      } finally {
        setCheckingHoliday(false);
      }
    };

    checkHolidayStatus();
  }, [applyType, formData.fromDate, selectedEmployee, currentUser]);

  const targetEmployeeForBalance = selectedEmployee || (employees.length > 0 ? employees[0] : null) ||
    (currentUser?.role === 'employee' ? { _id: (currentUser as any).id, emp_no: (currentUser as any).emp_no || (currentUser as any).employeeId } : null);
  const targetEmployeeId = targetEmployeeForBalance?._id;
  const targetEmpNo = targetEmployeeForBalance?.emp_no;
  const hasValidEmployeeId = targetEmployeeId && String(targetEmployeeId).length === 24 && !String(targetEmployeeId).startsWith('current');
  const hasValidEmpNo = targetEmpNo && String(targetEmpNo).trim() !== '' && String(targetEmpNo) !== 'UNKNOWN';
  const canFetchCLBalance = hasValidEmployeeId || hasValidEmpNo;

  const selectedLeaveTypeUpper = String(formData.leaveType || '').toUpperCase();
  const isCapTrackedLeave =
    applyType === 'leave' && ['CL', 'CCL', 'EL'].includes(selectedLeaveTypeUpper);
  const applyPeriodAnchorDate = formData.fromDate || todayIsoDate();
  const capLeaveDepleted =
    isCapTrackedLeave &&
    canFetchCLBalance &&
    !clBalanceLoading &&
    clBalanceForMonth !== null &&
    Number(clBalanceForMonth) <= 0;

  const isSingleDayApply =
    Boolean(formData.fromDate) &&
    (formData.fromDate === formData.toDate || !formData.toDate);

  const applyDateCheckState = useMemo(() => {
    if (!approvedRecordsInfo || !isSingleDayApply) return null;
    return getApplyDateCheckBannerState(approvedRecordsInfo, {
      applyType,
      isHalfDay:
        applyType === 'leave'
          ? Boolean(formData.isHalfDay)
          : formData.odType_extended === 'half_day' || Boolean(formData.isHalfDay),
      halfDayType: formData.halfDayType || null,
      odType_extended:
        applyType === 'od'
          ? (formData.odType_extended as 'full_day' | 'half_day' | 'hours' | null)
          : null,
      odStartTime: applyType === 'od' ? formData.odStartTime || undefined : undefined,
      odEndTime: applyType === 'od' ? formData.odEndTime || undefined : undefined,
    });
  }, [
    approvedRecordsInfo,
    isSingleDayApply,
    applyType,
    formData.isHalfDay,
    formData.odType_extended,
    formData.halfDayType,
    formData.odStartTime,
    formData.odEndTime,
  ]);

  const applyDateBlocked = Boolean(applyDateCheckState?.blocked);

  const halfDayControlsRef = useRef<HTMLDivElement>(null);

  const applyHalfDaySuggestion = useCallback(
    (half: 'first_half' | 'second_half') => {
      setFormData((prev) => {
        if (applyType === 'od') {
          return {
            ...prev,
            odType_extended: 'half_day',
            isHalfDay: true,
            halfDayType: half,
            toDate: prev.fromDate || prev.toDate,
          };
        }
        return {
          ...prev,
          isHalfDay: true,
          halfDayType: half,
          toDate: prev.fromDate || prev.toDate,
        };
      });
      requestAnimationFrame(() => {
        halfDayControlsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    },
    [applyType]
  );

  const applyHoursOdSuggestion = useCallback((start: string, end: string) => {
    setFormData((prev) => ({
      ...prev,
      odType_extended: 'hours',
      isHalfDay: false,
      odStartTime: start,
      odEndTime: end,
      toDate: prev.fromDate || prev.toDate,
    }));
  }, []);

  const focusHalfDayControls = useCallback(() => {
    halfDayControlsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  useEffect(() => {
    if (!showApplyDialog) {
      setClBalanceForMonth(null);
      setClAnnualBalance(null);
      setCclBalance(null);
      setClMonthlyCap(null);
      setPendingDaysInCycle(null);
      setIsCCLIncluded(false);
      setIsELIncluded(false);
      setElBalance(null);
      setPooledLimit(null);
      setApplyPeriodContext(null);
    }
  }, [showApplyDialog]);

  useEffect(() => {
    if (!showApplyDialog || applyType !== 'leave' || !isCapTrackedLeave) {
      return;
    }
    if (!canFetchCLBalance || !hasValidEmployeeId) {
      setClBalanceForMonth(null);
      setClMonthlyCap(null);
      setPooledLimit(null);
      setPendingDaysInCycle(null);
      setApplyPeriodContext(null);
      setCclBalance(null);
      setElBalance(null);
      setClAnnualBalance(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setClBalanceLoading(true);
      try {
        const res = await api.getLeaveApplyPeriodContext({
          fromDate: applyPeriodAnchorDate,
          employeeId: String(targetEmployeeId),
          leaveType: selectedLeaveTypeUpper,
        });
        if (cancelled) return;
        if (!res?.success || !res.data) {
          setApplyPeriodContext(null);
          setClBalanceForMonth(null);
          return;
        }
        const d = res.data;
        setApplyPeriodContext(d);
        if (!d.hasYearDoc || !d.hasSlot) {
          setClBalanceForMonth(null);
          setClMonthlyCap(null);
          setPooledLimit(null);
          setPendingDaysInCycle(null);
          setCclBalance(null);
          setElBalance(null);
          setClAnnualBalance(null);
          setIsCCLIncluded(false);
          setIsELIncluded(false);
          return;
        }
        const effectiveRemaining = computeCapTrackedEffectiveRemaining(d, selectedLeaveTypeUpper);
        const pooledRem = resolvePooledMonthlyRemaining(d);
        const ceiling =
          d.monthlyApplyCeiling != null
            ? Number(d.monthlyApplyCeiling)
            : pooledRem != null && d.monthlyApplyConsumed != null
              ? Number(d.monthlyApplyConsumed) + pooledRem
              : null;
        setClMonthlyCap(ceiling);
        setPooledLimit(ceiling);
        setClBalanceForMonth(effectiveRemaining);
        setPendingDaysInCycle(
          d.monthlyApplyLocked != null ? Number(d.monthlyApplyLocked) : null
        );
        setCclBalance(d.balances?.ccl != null ? Number(d.balances.ccl) : null);
        setElBalance(
          d.includeELInMonthlyPool && d.balances?.el != null
            ? Number(d.balances.el)
            : null
        );
        setIsCCLIncluded(true);
        setIsELIncluded(!!d.includeELInMonthlyPool);
        setClAnnualBalance(
          fyBalanceForCapTrackedType(d, selectedLeaveTypeUpper) ??
            (d.balances?.cl != null ? Number(d.balances.cl) : null)
        );
      } catch {
        if (!cancelled) {
          setApplyPeriodContext(null);
          setClBalanceForMonth(null);
        }
      } finally {
        if (!cancelled) setClBalanceLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    showApplyDialog,
    applyType,
    isCapTrackedLeave,
    selectedLeaveTypeUpper,
    applyPeriodAnchorDate,
    canFetchCLBalance,
    hasValidEmployeeId,
    targetEmployeeId,
  ]);

  const isEditCLSelected =
    showEditDialog &&
    detailType === 'leave' &&
    (editFormData.leaveType === 'CL' || editFormData.leaveType?.toUpperCase() === 'CL');

  useEffect(() => {
    if (!showEditDialog || detailType !== 'leave' || !isEditCLSelected || !editFormData.fromDate) {
      setEditClCapLoading(false);
      setEditClApplyContext(null);
      return;
    }
    const rawEmp = selectedItem?.employeeId as any;
    const empId = rawEmp && typeof rawEmp === 'object' ? rawEmp._id : rawEmp;
    const hasEmp = empId && String(empId).length === 24 && !String(empId).startsWith('current');
    if (!hasEmp) {
      setEditClCapLoading(false);
      setEditClApplyContext(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setEditClCapLoading(true);
      try {
        const res = await api.getLeaveApplyPeriodContext({
          fromDate: editFormData.fromDate,
          employeeId: String(empId),
          leaveType: 'CL',
        });
        if (cancelled) return;
        setEditClApplyContext(res?.success && res.data ? res.data : null);
      } catch {
        if (!cancelled) setEditClApplyContext(null);
      } finally {
        if (!cancelled) setEditClCapLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    showEditDialog,
    detailType,
    isEditCLSelected,
    editFormData.fromDate,
    editFormData.leaveType,
    selectedItem?._id,
    selectedItem?.employeeId,
  ]);

  const buildInitialSplits = (leave: LeaveApplication) => {
    if (!leave) return [];
    if (leave.splits && leave.splits.length > 0) {
      return clampSplitsToRange(
        leave,
        leave.splits.map((s) => ({
          _id: s._id,
          date: toISODate(s.date),
          leaveType: s.leaveType,
          leaveNature: s.leaveNature,
          isHalfDay: s.isHalfDay,
          halfDayType: (s.halfDayType as any) || null,
          status: s.status,
          notes: s.notes || null,
        }))
      );
    }
    const defaults = buildDateRange({
      fromDate: toISODate(parseDateOnly(leave.fromDate)),
      toDate: toISODate(parseDateOnly(leave.toDate)),
      isHalfDay: leave.isHalfDay,
      halfDayType: (leave.halfDayType as 'first_half' | 'second_half') || null,
      fromIsHalfDay: (leave as LeaveApplication & { fromIsHalfDay?: boolean }).fromIsHalfDay,
      toIsHalfDay: (leave as LeaveApplication & { toIsHalfDay?: boolean }).toIsHalfDay,
    });
    return defaults.map((d) => ({
      ...d,
      leaveType: leave.leaveType,
      status: 'approved' as const,
      numberOfDays: d.numberOfDays ?? (d.isHalfDay ? 0.5 : 1),
    }));
  };

  const openDetailDialog = async (item: LeaveApplication | ODApplication, type: 'leave' | 'od') => {
    try {
      setSplitMode(false);
      setSplitDrafts([]);
      setSplitWarnings([]);
      setSplitErrors([]);
      setSplitSaving(false);
      setActionComment('');
      setOdAuthorityConsent(false);
      setOdAuthorityAckOverlap(false);
      setLeaveAttendancePreview(null);
      setLeaveAttendancePreviewError(null);
      setLeaveAttendancePreviewLoading(type === 'leave');

      let enrichedItem = item;
      if (type === 'leave') {
        const response = await api.getLeave(item._id);
        if (response?.success && response.data) {
          enrichedItem = response.data;
        }
        const initialSplits = buildInitialSplits(enrichedItem as LeaveApplication);
        setSplitDrafts(initialSplits);
        const leaveItem = enrichedItem as LeaveApplication;
        setSplitMode((leaveItem.splits && leaveItem.splits.length > 0) || false);
        try {
          const previewRes = await api.getLeaveAttendancePreview(enrichedItem._id);
          if (previewRes?.success && previewRes.data) {
            setLeaveAttendancePreview(previewRes.data as LeaveAttendancePreview);
          } else {
            setLeaveAttendancePreviewError(previewRes?.error || 'Failed to load attendance preview');
          }
        } catch (previewErr: any) {
          setLeaveAttendancePreviewError(previewErr?.message || 'Failed to load attendance preview');
        } finally {
          setLeaveAttendancePreviewLoading(false);
        }
      } else {
        const response = await api.getOD(item._id);
        if (response?.success && response.data) {
          enrichedItem = response.data;
        }
        const dc = (enrichedItem as any)?.durationClassification;
        setOdAuthorityDecision(
          dc?.requiresAuthorityDecision
            ? ((enrichedItem as any)?.odType_extended === 'full_day' ? 'full_day' : 'half_day')
            : ''
        );
        setOdAuthorityHalf(
          (enrichedItem as any)?.halfDayType === 'second_half' ? 'second_half' : 'first_half'
        );
        setLeaveAttendancePreviewLoading(false);
      }

      setSelectedItem(enrichedItem);
      setDetailType(type);
      setShowDetailDialog(true);
      setIsChangeHistoryExpanded(false);
      setIsBreakdownExpanded(false);

      // Check if revocation is possible: 
      // 1. By the original actor who performed the last step
      // 2. By Super Admin or HR
      // 3. Within 48 hours window
      const authUser = auth.getUser() as any;
      const wf = (enrichedItem as any).workflow;
      const chain = wf?.approvalChain || [];
      const actionSteps = chain.filter((s: any) => s.status === 'approved' || s.status === 'rejected');
      const lastAction = actionSteps[actionSteps.length - 1];
      const userId = authUser?._id || authUser?.id;
      const userRole = authUser?.role;

      if (lastAction && userId) {
        const actorId = (lastAction.actionBy?._id || lastAction.actionBy)?.toString?.() || String(lastAction.actionBy);
        const performedAt = lastAction.updatedAt || (enrichedItem as any).approvals?.[lastAction.role || lastAction.stepRole]?.approvedAt;
        const hoursSince = performedAt ? (Date.now() - new Date(performedAt).getTime()) / (1000 * 60 * 60) : 999;

        const isOriginalActor = actorId === userId;
        const isHigherAuthority = ['super_admin', 'hr'].includes(userRole || '');
        const isWithinWindow = hoursSince <= 48; // Extended window

        setCanRevoke((isOriginalActor || isHigherAuthority) && isWithinWindow);
      } else {
        setCanRevoke(false);
      }
    } catch (err: any) {
      console.error('Failed to load leave details', err);
      toast.error(err.message || 'Failed to load leave details');
    }
  };

  const updateSplitDraft = (index: number, updates: Partial<LeaveSplit>) => {
    setSplitDrafts((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, ...updates };
        next.numberOfDays = next.isHalfDay ? 0.5 : 1;
        if (!next.isHalfDay) {
          next.halfDayType = null;
        }
        return next;
      })
    );
  };

  const validateSplitsForLeave = async () => {
    if (detailType !== 'leave' || !selectedItem) return null;
    setSplitErrors([]);
    setSplitWarnings([]);

    try {
      const payload = splitDrafts.map((s) => ({
        date: s.date,
        leaveType: s.leaveType,
        isHalfDay: s.isHalfDay || false,
        halfDayType: s.isHalfDay ? s.halfDayType : null,
        status: s.status,
        notes: s.notes,
      }));

      const resp = await api.validateLeaveSplits(selectedItem._id, payload);
      if (!resp.success && (resp as any).isValid === false) {
        setSplitErrors((resp as any).errors || ['Validation failed']);
      } else {
        setSplitErrors((resp as any).errors || []);
      }
      setSplitWarnings((resp as any).warnings || []);
      return resp;
    } catch (err: any) {
      setSplitErrors([err.message || 'Failed to validate splits']);
      return null;
    }
  };

  const saveSplits = async () => {
    if (detailType !== 'leave' || !selectedItem) return false;
    const validation = await validateSplitsForLeave();
    if (!validation || (validation as any).isValid === false) {
      return false;
    }

    try {
      const payload = splitDrafts.map((s) => ({
        date: s.date,
        leaveType: s.leaveType,
        isHalfDay: s.isHalfDay || false,
        halfDayType: s.isHalfDay ? s.halfDayType : null,
        status: s.status,
        notes: s.notes,
      }));

      const resp = await api.createLeaveSplits(selectedItem._id, payload);
      if (!resp.success) {
        setSplitErrors((resp as any).errors || ['Failed to save splits']);
        setSplitWarnings((resp as any).warnings || []);
        return false;
      }

      setSplitWarnings((resp as any).warnings || []);
      return true;
    } catch (err: any) {
      setSplitErrors([err.message || 'Failed to save splits']);
      return false;
    }
  };

  const handleDetailAction = async (action: 'approve' | 'reject' | 'cancel') => {
    if (!selectedItem) return;
    if (isRequestActionBusy(detailType, selectedItem._id)) return;

    if (
      detailType === 'leave' &&
      action === 'approve' &&
      leaveAttendancePreview?.approveBlocked
    ) {
      Swal.fire({
        icon: 'warning',
        title: 'Cannot approve',
        text: 'Attendance is present on every day of this leave. Reject the leave instead — the employee already attended.',
      });
      return;
    }

    setActionProcessing({ type: detailType, id: selectedItem._id });
    try {
      if (detailType === 'leave' && action === 'approve' && splitMode) {
        setSplitSaving(true);
        const saved = await saveSplits();
        if (!saved) {
          return;
        }
      }

      let response;

      if (action === 'cancel') {
        if (detailType === 'leave') {
          response = await api.cancelLeave(selectedItem._id);
        } else {
          // OD cancel if available
          response = { success: true };
        }
      } else {
        if (detailType === 'leave') {
          response = await api.processLeaveAction(selectedItem._id, action, actionComment);
        } else {
          const dc = (selectedItem as any)?.durationClassification;
          const needsAuthority = action === 'approve' && !!dc?.requiresAuthorityDecision;
          if (needsAuthority) {
            if (!odAuthorityDecision) {
              Swal.fire({
                icon: 'warning',
                title: 'Decision required',
                text: 'This OD did not meet the half-day duration threshold. Select Half day or Full day before approving.',
              });
              return;
            }
            if (!odAuthorityConsent) {
              Swal.fire({
                icon: 'warning',
                title: 'Consent required',
                text: 'Please tick the consent checkbox to confirm your decision for this shortfall OD.',
              });
              return;
            }
          }
          response = await api.processODAction(
            selectedItem._id,
            action,
            actionComment,
            needsAuthority
              ? {
                classificationDecision: odAuthorityDecision as 'full_day' | 'half_day',
                halfDayType: odAuthorityDecision === 'half_day' ? odAuthorityHalf : null,
                consent: true,
                acknowledgeAttendanceOverlap: odAuthorityAckOverlap,
              }
              : undefined
          );
        }
      }

      if (response.success) {
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: `${detailType === 'leave' ? 'Leave' : 'OD'} ${action}${action === 'cancel' ? 'led' : 'ed'} successfully`,
          timer: 2000,
          showConfirmButton: false,
        });
        setShowDetailDialog(false);
        setSelectedItem(null);
        setIsChangeHistoryExpanded(false);
        loadData();
        if (detailType === 'leave') {
          // refresh splits after action
          const refreshed = await api.getLeave(selectedItem._id);
          if (refreshed?.success && refreshed.data) {
            setSelectedItem(refreshed.data);
            setSplitDrafts(buildInitialSplits(refreshed.data));
          }
        }
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Failed',
          text: response.error || `Failed to ${action}`,
        });
        const suggested = (response as any)?.suggestedHalfDayType;
        if (suggested === 'first_half' || suggested === 'second_half') {
          setOdAuthorityDecision('half_day');
          setOdAuthorityHalf(suggested);
        }
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Error',
        text: err.message || `Failed to ${action}`,
      });
    } finally {
      setSplitSaving(false);
      setActionProcessing(null);
    }
  };

  const handleDeleteRequest = async (id: string, type: 'leave' | 'od') => {
    try {
      const result = await Swal.fire({
        title: `Delete ${type.toUpperCase()} Request?`,
        text: `This will permanently delete this ${type} application. This action cannot be undone.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#64748b',
        confirmButtonText: 'Yes, Delete',
        cancelButtonText: 'Cancel',
        reverseButtons: true
      });

      if (result.isConfirmed) {
        setLoading(true);
        const response = type === 'leave' ? await api.deleteLeave(id) : await api.deleteOD(id);
        if (response.success) {
          toast.success(`${type === 'leave' ? 'Leave' : 'OD'} application deleted`);
          setShowDetailDialog(false);
          setSelectedItem(null);
          loadData();
        } else {
          toast.error(response.error || 'Failed to delete');
        }
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete');
    } finally {
      setLoading(false);
    }
  };


  // Helper: department/division from the leave/OD request stamp (apply-time), not employee current org
  const getItemDepartmentName = (item: any) => {
    const { departmentName } = getLeaveOdRecordOrgIds(item as unknown as Record<string, unknown>, {
      divisions,
      departments,
    });
    return departmentName === 'N/A' || departmentName === 'undefined' ? '' : departmentName;
  };

  const getItemDivisionName = (item: any) => {
    const { divisionName } = getLeaveOdRecordOrgIds(item as unknown as Record<string, unknown>, {
      divisions,
      departments,
    });
    return divisionName === 'N/A' || divisionName === 'undefined' ? '' : divisionName;
  };

  // Helper: get designation name from item (top-level or nested on employeeId)
  const getItemDesignationName = (item: any) => {
    const emp = item?.employeeId as any;
    const fromDesigId =
      emp?.designation_id && typeof emp.designation_id === 'object' && emp.designation_id !== null && 'name' in emp.designation_id
        ? String((emp.designation_id as { name?: string }).name || '')
        : '';
    const populated =
      item?.designation?.name ||
      emp?.designation?.name ||
      fromDesigId;
    const fallback = item?.designation_name;
    const val = populated || fallback || '';
    return val === 'N/A' || val === 'undefined' ? '' : val;
  };

  /** Emp no then designation (matches API: Employee.designation virtual from designation_id) */
  const formatEmpNoWithDesignation = (item: any) => {
    const no = item?.employeeId?.emp_no || item?.emp_no || '';
    const des = getItemDesignationName(item);
    if (no && des) return `${no} · ${des}`;
    return no || des || '';
  };

  // Filter logic — leave vs OD use separate status/type keys so tab switches do not cross-contaminate.
  const filterData = (data: any[], listKind: 'leave' | 'od') => {
    const statusFilter = listKind === 'leave' ? leaveFilters.leaveStatus : leaveFilters.odStatus;
    const typeFilter = listKind === 'leave' ? leaveFilters.leaveType : leaveFilters.odType;
    return data.filter(item => {
      // 1. Search: name (all variants), emp_no, department, division
      const searchContent = (leaveFilters.employeeNumber || '').trim().toLowerCase();
      const itemDept = getItemDepartmentName(item);
      const itemDiv = getItemDivisionName(item);
      const fullName = [
        item.employeeId?.employee_name,
        item.employee_name,
        [item.employeeId?.first_name, item.employeeId?.last_name].filter(Boolean).join(' ')
      ].filter(Boolean).join(' ');
      const desig = getItemDesignationName(item);
      const matchesSearch = !searchContent ||
        (fullName.toLowerCase().includes(searchContent)) ||
        (item.emp_no?.toLowerCase().includes(searchContent)) ||
        (item.employeeId?.emp_no?.toLowerCase().includes(searchContent)) ||
        (itemDept?.toLowerCase().includes(searchContent)) ||
        (itemDiv?.toLowerCase().includes(searchContent)) ||
        (desig && desig.toLowerCase().includes(searchContent));

      // 2. Status Filter
      const matchesStatus = !statusFilter || item.status === statusFilter;

      // 3. Type filter (leave type vs OD type)
      const rowType = item.leaveType || item.odType;
      const matchesType = !typeFilter || (rowType && rowType === typeFilter);

      // 4–5. Division / Department filters use request stamp (apply-time), not employee current org
      const { divisionId: itemDivId, departmentId: itemDepId } = getLeaveOdRecordOrgIds(
        item as unknown as Record<string, unknown>
      );
      const matchesDivision =
        leaveFilters.division.length === 0 ||
        (itemDivId && leaveFilters.division.includes(itemDivId));
      const matchesDepartment =
        leaveFilters.department.length === 0 ||
        (itemDepId && leaveFilters.department.includes(itemDepId));

      const itemDesId = item.designation?._id || item.designation || item.designation_id || item.employeeId?.designation?._id || item.employeeId?.designation;
      const matchesDesignation = leaveFilters.designation.length === 0 || (itemDesId && leaveFilters.designation.includes(typeof itemDesId === 'object' ? itemDesId.toString() : itemDesId));

      // 6. Date Range Filter
      let matchesDate = true;
      if (leaveFilters.startDate || leaveFilters.endDate) {
        const itemDate = new Date(item.fromDate).getTime(); // Using fromDate as reference
        const start = leaveFilters.startDate ? new Date(leaveFilters.startDate).getTime() : 0;
        const end = leaveFilters.endDate ? new Date(leaveFilters.endDate).getTime() : Infinity;
        matchesDate = itemDate >= start && itemDate <= end;
      }

      // 7. OD Place Filter (apply only while viewing OD tab)
      const matchesODPlace = activeTab !== 'od' || !leaveFilters.odPlace || item.placeVisited === leaveFilters.odPlace;

      return matchesSearch && matchesStatus && matchesType && matchesDivision && matchesDepartment && matchesDesignation && matchesDate && matchesODPlace;
    });
  };

  const filteredLeaves = useMemo(() => filterData(leaves, 'leave'), [leaves, leaveFilters, activeTab, divisions, departments]);
  const filteredODs = useMemo(() => filterData(ods, 'od'), [ods, leaveFilters, activeTab, divisions, departments]);
  const filteredPendingLeaves = useMemo(() => filterData(pendingLeaves, 'leave'), [pendingLeaves, leaveFilters, activeTab, divisions, departments]);
  const filteredPendingODs = useMemo(() => filterData(pendingODs, 'od'), [pendingODs, leaveFilters, activeTab, divisions, departments]);

  const inProgressLeaves = useMemo(() => {
    const pendingIds = new Set(pendingLeaves.map(p => p._id));
    const userId = currentUser?.id || currentUser?._id;
    return leaves.filter(i => {
      if (['approved', 'rejected', 'cancelled'].includes(i.status) || pendingIds.has(i._id)) return false;
      // Only show if user has already acted on it (approved or rejected step in chain)
      const chain = (i as any).workflow?.approvalChain || [];
      return chain.some((s: any) =>
        (s.status === 'approved' || s.status === 'rejected') &&
        ((s.actionBy?._id || s.actionBy)?.toString() === String(userId))
      );
    });
  }, [leaves, pendingLeaves, currentUser]);

  const inProgressODs = useMemo(() => {
    const pendingIds = new Set(pendingODs.map(p => p._id));
    const userId = currentUser?.id || currentUser?._id;
    return ods.filter(i => {
      if (['approved', 'rejected', 'cancelled'].includes(i.status) || pendingIds.has(i._id)) return false;
      // Only show if user has already acted on it
      const chain = (i as any).workflow?.approvalChain || [];
      return chain.some((s: any) =>
        (s.status === 'approved' || s.status === 'rejected') &&
        ((s.actionBy?._id || s.actionBy)?.toString() === String(userId))
      );
    });
  }, [ods, pendingODs, currentUser]);

  const filteredInProgressLeaves = useMemo(() => filterData(inProgressLeaves, 'leave'), [inProgressLeaves, leaveFilters, activeTab, divisions, departments]);
  const filteredInProgressODs = useMemo(() => filterData(inProgressODs, 'od'), [inProgressODs, leaveFilters, activeTab, divisions, departments]);

  /** Shared filters for list load and PDF export (pay period + workspace filters). */
  const getLeavesODFilters = () => ({
    search: leaveFilters.employeeNumber?.trim() || undefined,
    department: leaveFilters.department.length > 0 ? leaveFilters.department : undefined,
    division: leaveFilters.division.length > 0 ? leaveFilters.division : undefined,
    designation: leaveFilters.designation.length > 0 ? leaveFilters.designation : undefined,
    fromDate: dateRange.from || undefined,
    toDate: dateRange.to || undefined,
  });

  const fetchAllODMapRequests = async () => {
    if (activeTab !== 'od') return;
    setODMapLoading(true);
    try {
      const baseFilters = {
        status: leaveFilters.odStatus || undefined,
        division: leaveFilters.division.length > 0 ? leaveFilters.division : undefined,
        department: leaveFilters.department.length > 0 ? leaveFilters.department : undefined,
        designation: leaveFilters.designation.length > 0 ? leaveFilters.designation : undefined,
        search: leaveFilters.employeeNumber?.trim() || undefined,
        placeVisited: leaveFilters.odPlace || undefined,
        fromDate: dateRange.from || undefined,
        toDate: dateRange.to || undefined,
      };

      const pageSize = 200;
      const first = await api.getODs({ ...baseFilters, page: 1, limit: pageSize });
      if (!first.success) {
        setODMapRequests([]);
        return;
      }

      const all = [...(first.data || [])];
      const total = Number((first as any).total || all.length);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));

      if (totalPages > 1) {
        const pagePromises: Promise<any>[] = [];
        for (let page = 2; page <= totalPages; page += 1) {
          pagePromises.push(api.getODs({ ...baseFilters, page, limit: pageSize }));
        }
        const rest = await Promise.all(pagePromises);
        rest.forEach((res) => {
          if (res?.success && Array.isArray(res.data)) all.push(...res.data);
        });
      }

      setODMapRequests(all);
    } catch (err) {
      console.error('Failed to load OD map records:', err);
      setODMapRequests([]);
    } finally {
      setODMapLoading(false);
    }
  };

  useEffect(() => {
    if (!showODMap) return;
    fetchAllODMapRequests();
  }, [
    showODMap,
    activeTab,
    leaveFilters.odStatus,
    leaveFilters.employeeNumber,
    leaveFilters.odPlace,
    leaveFilters.division,
    leaveFilters.department,
    leaveFilters.designation,
    dateRange.from,
    dateRange.to,
  ]);

  const odStatusFilterOptions = useMemo(() => odStatusFilterFromDefs(odStatusDefs), [odStatusDefs]);

  const leaveStatusFilterOptions = useMemo(() => {
    const fromDefs = leaveStatusFilterFromDefs(leaveStatusDefs);
    if (fromDefs.length > 1) return fromDefs;
    return [
      { value: '', label: 'All Status' },
      { value: 'pending', label: 'Pending' },
      { value: 'approved', label: 'Approved' },
      { value: 'rejected', label: 'Rejected' },
    ];
  }, [leaveStatusDefs]);

  const odMapFilterSummary = useMemo(() => {
    const parts: string[] = [];
    const selectedStatus = activeTab === 'od' ? leaveFilters.odStatus : leaveFilters.leaveStatus;
    if (selectedStatus) {
      const statusLabel =
        activeTab === 'od' ? formatOdLbl(selectedStatus) : formatLeaveLbl(selectedStatus);
      parts.push(`Status: ${statusLabel}`);
    }
    const selectedType = activeTab === 'od' ? leaveFilters.odType : leaveFilters.leaveType;
    if (selectedType) parts.push(`Type: ${selectedType.replaceAll('_', ' ')}`);
    if (leaveFilters.odPlace) parts.push(`Place: ${leaveFilters.odPlace}`);
    if (leaveFilters.employeeNumber?.trim()) parts.push(`Search: ${leaveFilters.employeeNumber.trim()}`);
    if (leaveFilters.division.length > 0) parts.push(`Divisions: ${leaveFilters.division.length}`);
    if (leaveFilters.department.length > 0) parts.push(`Departments: ${leaveFilters.department.length}`);
    if (leaveFilters.designation.length > 0) parts.push(`Designations: ${leaveFilters.designation.length}`);
    return parts.length > 0 ? parts.join(' | ') : 'All filters';
  }, [leaveFilters, activeTab, formatOdLbl, formatLeaveLbl]);

  const stats = useMemo(() => {
    const calc = (items: any[], pendingList: any[], kind: 'leave' | 'od') => {
      const pendingIds = new Set(pendingList.map(p => p._id));
      const userId = currentUser?.id || currentUser?._id;

      const finalRejectedStatuses = ['rejected', 'cancelled'];
      
      const counts: Record<string, number> = {};
      items.forEach(i => {
        counts[i.status] = (counts[i.status] || 0) + 1;
      });

      const approvedCount = counts['approved'] || 0;
      const rejectedCount = finalRejectedStatuses.reduce((sum, s) => sum + (counts[s] || 0), 0);
      
      const myActionsCount = pendingList.length;
      
      const inProgressItems = items.filter(i => {
        if (['approved', ...finalRejectedStatuses].includes(i.status) || pendingIds.has(i._id)) return false;
        const chain = (i as any).workflow?.approvalChain || [];
        return chain.some((s: any) =>
          (s.status === 'approved' || s.status === 'rejected') &&
          ((s.actionBy?._id || s.actionBy)?.toString() === String(userId))
        );
      });
      const inProgressCount = inProgressItems.length;

      // Others Pending = Total - Approved - Rejected - MyActions - InProgress
      const othersPendingCount = items.length - approvedCount - rejectedCount - myActionsCount - inProgressCount;

      const breakdownShared = {
        draft: counts['draft'] || 0,
        pending: counts['pending'] || 0,
        hod_approved: counts['hod_approved'] || 0,
        hod_rejected: counts['hod_rejected'] || 0,
        hr_approved: counts['hr_approved'] || 0,
        hr_rejected: counts['hr_rejected'] || 0,
        manager_approved: counts['manager_approved'] || 0,
        manager_rejected: counts['manager_rejected'] || 0,
        reporting_manager_approved: counts['reporting_manager_approved'] || 0,
        reporting_manager_rejected: counts['reporting_manager_rejected'] || 0,
      };

      const breakdown =
        kind === 'leave'
          ? {
              ...breakdownShared,
              principal_approved: counts['principal_approved'] || 0,
              principal_rejected: counts['principal_rejected'] || 0,
            }
          : breakdownShared;

      return {
        total: items.length,
        approved: approvedCount,
        rejected: rejectedCount,
        myActions: myActionsCount,
        inProgress: inProgressCount,
        totalPending: items.length - approvedCount - rejectedCount,
        othersPending: othersPendingCount,
        breakdown,
      };
    };

    const leavesStats = calc(filteredLeaves, filteredPendingLeaves, 'leave');
    const odsStats = calc(filteredODs, filteredPendingODs, 'od');

    return {
      leaves: leavesStats,
      ods: odsStats,
      totalMyActions: filteredPendingLeaves.length + filteredPendingODs.length,
      totalInProgress: leavesStats.inProgress + odsStats.inProgress
    };
  }, [filteredLeaves, filteredODs, filteredPendingLeaves, filteredPendingODs, currentUser]);

  const totalMyActions = stats.totalMyActions;
  const totalInProgress = stats.totalInProgress;

  // Build role order from the leave/OD's stored workflow (dynamic per record)
  const getRoleOrderFromItem = (item: LeaveApplication | ODApplication): string[] => {
    const chain = (item as any).workflow?.approvalChain;
    if (!chain || !Array.isArray(chain) || chain.length === 0) return [];
    const sorted = chain.slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
    return sorted.map((s: any) => s.role);
  };

  const exportToPDF = async (options = { includeLeaves: true, includeODs: true, includeSummary: true }) => {
    const toastId = toast.loading('Generating PDF report...');
    
    try {
      const baseFilters = getLeavesODFilters();
      const status =
        activeTab === 'pending'
          ? ACTION_REQUIRED_EXPORT_STATUS
          : activeTab === 'od'
            ? (leaveFilters.odStatus || undefined)
            : activeTab === 'leaves'
              ? (leaveFilters.leaveStatus || undefined)
              : undefined;
      const leaveType =
        options.includeLeaves && !options.includeODs
          ? (leaveFilters.leaveType || undefined)
          : options.includeODs && !options.includeLeaves
            ? (leaveFilters.odType || undefined)
            : activeTab === 'od'
              ? (leaveFilters.odType || undefined)
              : (leaveFilters.leaveType || undefined);

      const blob = await api.downloadLeaveODReportPDF({
        ...baseFilters,
        status,
        leaveType,
        includeLeaves: options.includeLeaves,
        includeODs: options.includeODs,
        includeSummary: options.includeSummary
      });

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Leave_OD_Report_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.update(toastId, { 
        render: 'PDF Downloaded Successfully!', 
        type: 'success', 
        isLoading: false, 
        autoClose: 2000 
      });
    } catch (err: any) {
      console.error('PDF Export Error:', err);
      toast.update(toastId, { 
        render: 'Failed to export PDF: ' + (err.message || 'Unknown error'), 
        type: 'error', 
        isLoading: false, 
        autoClose: 5000 
      });
    }
  };

  const exportToXLSX = async (options = { includeLeaves: true, includeODs: true, includeSummary: true }) => {
    if (exportingExcel) return;
    const toastId = toast.loading('Generating Excel report...');
    setExportingExcel(true);

    try {
      const baseFilters = getLeavesODFilters();
      const status =
        activeTab === 'pending'
          ? ACTION_REQUIRED_EXPORT_STATUS
          : activeTab === 'od'
            ? (leaveFilters.odStatus || undefined)
            : activeTab === 'leaves'
              ? (leaveFilters.leaveStatus || undefined)
              : undefined;
      const leaveType =
        options.includeLeaves && !options.includeODs
          ? (leaveFilters.leaveType || undefined)
          : options.includeODs && !options.includeLeaves
            ? (leaveFilters.odType || undefined)
            : activeTab === 'od'
              ? (leaveFilters.odType || undefined)
              : (leaveFilters.leaveType || undefined);

      const blob = await api.downloadLeaveODReportXLSX({
        ...baseFilters,
        status,
        leaveType,
        includeLeaves: options.includeLeaves,
        includeODs: options.includeODs,
        includeSummary: options.includeSummary,
      });

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Leave_OD_Report_${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.update(toastId, {
        render: 'Excel Downloaded Successfully!',
        type: 'success',
        isLoading: false,
        autoClose: 2000,
      });
    } catch (err: any) {
      console.error('Excel Export Error:', err);
      toast.update(toastId, {
        render: 'Failed to export Excel: ' + (err.message || 'Unknown error'),
        type: 'error',
        isLoading: false,
        autoClose: 5000,
      });
    } finally {
      setExportingExcel(false);
    }
  };

  const isPreviousOrgItem = useCallback(
    (item: LeaveApplication | ODApplication) =>
      isPreviousOrgLeaveOdForViewer(currentUser as any, item as unknown as Record<string, unknown>),
    [currentUser]
  );

  const canPerformAction = (item: LeaveApplication | ODApplication, source?: 'leave' | 'od') => {
    if (!currentUser) return false;
    if (currentUser.role === 'employee') return false;

    // Super Admin & Sub Admin: Always allow intervention unless record is already in a final state
    if (['super_admin', 'sub_admin'].includes(currentUser.role)) {
      return !['approved', 'rejected', 'cancelled'].includes(item.status);
    }

    // Block approve/reject when the record's stamped org is outside the viewer's scope (e.g. pre-transfer leave seen by new HOD).
    if (
      ['hod', 'manager', 'hr'].includes(currentUser.role) &&
      !isLeaveOdInUserOrgScope(currentUser as any, item as unknown as Record<string, unknown>)
    ) {
      return false;
    }

    const isOD = source === 'od' || ((item as any).odType !== undefined);
    const allowHigher = isOD ? odWorkflowAllowHigherAuthority : leaveWorkflowAllowHigherAuthority;
    // Use workflow order stored on the leave/OD (dynamic); fallback to global settings order if missing
    const itemRoleOrder = getRoleOrderFromItem(item);
    const globalRoleOrder = isOD ? odWorkflowRoleOrder : leaveWorkflowRoleOrder;
    const roleOrder = itemRoleOrder.length > 0 ? itemRoleOrder : globalRoleOrder;

    // Strict check: nextApproverRole must match user.role (current step = user's turn)
    const nextRole = String((item as any).workflow?.nextApproverRole || (item as any).workflow?.nextApprover || '').toLowerCase().trim();
    const userRole = String(currentUser.role || '').toLowerCase().trim();

    if (allowHigher && item.status.endsWith('_rejected') && item.status !== 'rejected') {
      const rejectingRole = item.status.replace('_rejected', '');
      if (roleOrder.length > 0) {
        const rejectIdx = roleOrder.indexOf(rejectingRole);
        let userIdx = roleOrder.indexOf(userRole);
        if (userIdx === -1 && (userRole === 'hr' || userRole === 'super_admin' || userRole === 'sub_admin')) userIdx = roleOrder.length;
        if (userIdx === -1 && userRole === 'manager') {
          const reportingIdx = roleOrder.indexOf('reporting_manager');
          const hrIdx = roleOrder.indexOf('hr');
          userIdx = reportingIdx >= 0 ? reportingIdx : (hrIdx >= 0 ? hrIdx : roleOrder.length);
        }
        if (rejectIdx >= 0 && userIdx > rejectIdx) return true;
      }
    }

    if (nextRole) {
      if (userRole === nextRole) return true;
      if (nextRole === 'final_authority' && userRole === 'hr') return true;
      // Reporting manager step: allow if user is in workflow.reportingManagerIds (e.g. HR who is RM for this employee)
      if (nextRole === 'reporting_manager') {
        if (['manager', 'hod'].includes(userRole)) return true;
        const reportingManagerIds = (item as any).workflow?.reportingManagerIds as string[] | undefined;
        const userId = String((currentUser as any).id ?? (currentUser as any)._id ?? '').trim();
        if (reportingManagerIds?.length && userId && reportingManagerIds.some((id: string) => String(id).trim() === userId)) return true;
      }
      // Setting: allow higher authority to approve lower levels (using this leave's workflow order)
      if (allowHigher && roleOrder.length > 0) {
        const nextIdx = roleOrder.indexOf(nextRole);
        let userIdx = roleOrder.indexOf(userRole);
        if (userIdx === -1 && (userRole === 'hr' || userRole === 'super_admin' || userRole === 'sub_admin')) userIdx = roleOrder.length;
        if (userIdx === -1 && userRole === 'manager') {
          const reportingIdx = roleOrder.indexOf('reporting_manager');
          const hrIdx = roleOrder.indexOf('hr');
          userIdx = reportingIdx >= 0 ? reportingIdx : (hrIdx >= 0 ? hrIdx : roleOrder.length);
        }
        if (nextIdx >= 0 && userIdx >= 0 && userIdx >= nextIdx) return true;
      }
      return false;
    }

    // 2. Fallback for legacy records (where workflow object might be missing)
    const status = item.status;
    const role = currentUser.role;

    if (status === 'pending') {
      return role === 'hod' || role === 'manager';
    }

    if (status === 'hod_approved' || status === 'manager_approved') {
      return role === 'hr';
    }

    return false;
  };

  const renderStatusWithOrgContext = (
    item: LeaveApplication | ODApplication,
    statusLabel: string,
    options?: { badgeSize?: 'sm' | 'md'; statusClassName?: string }
  ) => {
    const showPreviousOrg = isPreviousOrgItem(item);
    const statusClassName =
      options?.statusClassName ||
      `inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize border ${getStatusColor(item.status)}`;

    return (
      <div className="flex flex-col items-center gap-1">
        <span className={statusClassName}>{statusLabel}</span>
        {showPreviousOrg && (
          <PreviousOrgScopeBadge
            item={item as unknown as Record<string, unknown>}
            size={options?.badgeSize || 'sm'}
          />
        )}
      </div>
    );
  };

  // Dynamic Column Logic
  const { showDivision, showDepartment } = useMemo(() => {
    const isHOD = currentUser?.role === 'hod';
    if (isHOD) return { showDivision: false, showDepartment: false };

    let dataToCheck: any[] = [];
    if (activeTab === 'leaves') dataToCheck = leaves;
    else if (activeTab === 'od') dataToCheck = ods;

    const uniqueDivisions = new Set(
      dataToCheck
        .map((item) => getLeaveOdRecordOrgIds(item as unknown as Record<string, unknown>, { divisions, departments }).divisionName)
        .filter(Boolean)
    );

    return {
      showDivision: uniqueDivisions.size > 1,
      showDepartment: true // Always show department for non-HODs as per requirement
    };
  }, [leaves, ods, activeTab, currentUser, divisions, departments]);

  

  



  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 pb-10 pt-1">
      {/* Sticky Header */}
      <div className="sticky px-2 top-4 z-40 md:px-4 mb-2 md:mb-8">
        <div className="max-w-[1920px] mx-auto md:bg-white/70 md:dark:bg-slate-900/70 md:backdrop-blur-2xl md:rounded-[2.5rem] md:border md:border-white/20 md:dark:border-slate-800 md:shadow-2xl md:shadow-slate-200/50 md:dark:shadow-none min-h-[4.5rem] flex flex-row items-center 
         justify-between gap-4 px-4 sm:px-8 py-2 md:py-0">
          <div className="flex items-center gap-4">
            <div className="hidden md:flex h-10 w-10 rounded-xl bg-gradient-to-br from-green-500 to-green-600 items-center justify-center text-white shadow-lg shadow-green-500/20">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base md:text-xl font-black bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 uppercase tracking-tight whitespace-nowrap">
                Leave & OD
              </h1>
              <p className="hidden md:flex text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] items-center gap-2">
                Workspace <span className="h-1 w-1 rounded-full bg-slate-300"></span> Management
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 w-auto overflow-x-auto hide-scrollbar">
            {/* Pay Period / Date Range — Desktop Only */}
            <div className="hidden md:flex items-center gap-3 border-r border-slate-200 dark:border-slate-800 pr-4 mr-2 shrink-0">
              <select
                aria-label="Pay period"
                value={payPeriodSelectValue}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__custom__') return;
                  if (v === '__default__') {
                    setDateRange(getDefaultDateRange(payCycleStartDay));
                    return;
                  }
                  const opt = payPeriodOptions.find((o) => o.value === v);
                  if (opt) setDateRange({ from: opt.range.from, to: opt.range.to });
                }}
                className="h-7 min-w-[10rem] max-w-[15rem] rounded-lg border border-slate-200 bg-white py-0 pl-2 pr-6 text-[9px] font-black uppercase tracking-wider text-slate-800 shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <option value="__custom__">Custom range…</option>
                {payPeriodOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-inner shrink-0">
                <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                  className="bg-transparent text-[10px] font-black text-slate-600 dark:text-slate-300 outline-none cursor-pointer w-[95px]"
                />
                <span className="text-slate-300 dark:text-slate-600 font-bold shrink-0">→</span>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                  className="bg-transparent text-[10px] font-black text-slate-600 dark:text-slate-300 outline-none cursor-pointer w-[95px]"
                />
                {loading && (
                  <div className="w-3 h-3 border-2 border-blue-500 border-t-transparent rounded-full animate-spin shrink-0" />
                )}
              </div>
            </div>

            {canExportLeaveODReport && (
              <button
                type="button"
                onClick={openExportPDFDialog}
                className="group flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all active:scale-[0.98] shrink-0"
                title="Download PDF for current pay period and filters"
              >
                <FileText className="w-4 h-4" />
                <span className="hidden sm:inline">Download PDF</span>
              </button>
            )}
            {canExportLeaveODReport && (
              <button
                type="button"
                onClick={() =>
                  runExcelExport({
                    includeLeaves: activeTab !== 'od',
                    includeODs: activeTab !== 'leaves',
                    includeSummary: true,
                  })
                }
                disabled={exportingExcel}
                className="group flex items-center gap-2 h-9 px-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold shadow-sm hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 transition-all active:scale-[0.98] shrink-0 disabled:opacity-60 disabled:cursor-not-allowed"
                title="Download Excel with the same data as the PDF report"
              >
                {exportingExcel ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">{exportingExcel ? 'Exporting...' : 'Download Excel'}</span>
              </button>
            )}
            {hasManagePermission && (canApplyForSelf || canApplyForOthers || currentUser?.role === 'employee' || ['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser?.role)) && (
                <button
                  onClick={() => openApplyDialog('leave')}
                  className="group h-9 sm:h-11 px-4 sm:px-6 rounded-xl sm:rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all shadow-xl shadow-slate-900/10 dark:shadow-white/10 shrink-0"
                >
                  <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline">Apply Request</span>
                </button>
              )}
          </div>
        </div>
      </div>
      
      {/* Date Filter — Mobile Only */}
      <div className="md:hidden px-4 mb-4">
        <div className="flex flex-col gap-3 p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Pay Period</span>
            <select
              aria-label="Pay period"
              value={payPeriodSelectValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '__custom__') return;
                if (v === '__default__') {
                  setDateRange(getDefaultDateRange(payCycleStartDay));
                  return;
                }
                const opt = payPeriodOptions.find((o) => o.value === v);
                if (opt) setDateRange({ from: opt.range.from, to: opt.range.to });
              }}
              className="h-8 min-w-0 flex-1 max-w-[16rem] rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-900 px-2 text-[9px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-100"
            >
              <option value="__custom__">Custom range…</option>
              {payPeriodOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <div className="flex flex-1 items-center justify-between">
              <input
                type="date"
                value={dateRange.from}
                onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                className="bg-transparent text-[11px] font-bold text-slate-600 dark:text-slate-300 outline-none w-full"
              />
              <span className="text-slate-300 px-2">→</span>
              <input
                type="date"
                value={dateRange.to}
                onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                className="bg-transparent text-[11px] font-bold text-slate-600 dark:text-slate-300 outline-none text-right w-full"
              />
            </div>
          </div>
          {canExportLeaveODReport && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-700">
              <button
                type="button"
                onClick={openExportPDFDialog}
                className="flex items-center justify-center gap-2 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-semibold shadow-sm"
              >
                <FileText className="w-4 h-4" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  runExcelExport({
                    includeLeaves: activeTab !== 'od',
                    includeODs: activeTab !== 'leaves',
                    includeSummary: true,
                  })
                }
                disabled={exportingExcel}
                className="flex items-center justify-center gap-2 h-10 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold shadow-sm disabled:opacity-60"
              >
                {exportingExcel ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4" />
                )}
                {exportingExcel ? 'Exporting...' : 'Download Excel'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-[1920px] mx-auto px-2 sm:px-6">


        {/* Stats Grid */}
        {/* Stats Grid - Desktop */}
        {/* Stats Grid - Desktop */}
        <div className="hidden md:grid mb-8 grid-cols-1 lg:grid-cols-2 gap-6">
          <DetailedStatCard
            title="Leave Statistics"
            total={stats.leaves.total}
            icon={Calendar}
            colorClass="bg-gradient-to-br from-blue-500 to-blue-600"
            loading={loading}
            breakdown={[
              { label: 'Approved', value: stats.leaves.approved, color: 'bg-emerald-500' },
              { 
                label: 'Pending', 
                value: stats.leaves.totalPending, 
                color: 'bg-amber-500',
                clickable: true,
                onClick: () => setBreakdownModal({ isOpen: true, title: 'Leave Status', data: stats.leaves.breakdown, kind: 'leave' })
              },
              { label: 'Rejected', value: stats.leaves.rejected, color: 'bg-rose-600' },
            ]}
          />
          <DetailedStatCard
            title="OD Statistics"
            total={stats.ods.total}
            icon={Briefcase}
            colorClass="bg-gradient-to-br from-purple-500 to-purple-600"
            loading={loading}
            breakdown={[
              { label: 'Approved', value: stats.ods.approved, color: 'bg-emerald-500' },
              { 
                label: 'Pending', 
                value: stats.ods.totalPending, 
                color: 'bg-amber-500',
                clickable: true,
                onClick: () => setBreakdownModal({ isOpen: true, title: 'OD Status', data: stats.ods.breakdown, kind: 'od' })
              },
              { label: 'Rejected', value: stats.ods.rejected, color: 'bg-rose-600' },
            ]}
          />
        </div>

        {/* Mobile Stats (Grouped) */}
        <div className="md:hidden grid grid-cols-2 gap-3 mb-6">
          {/* Leave Stats Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 p-3 opacity-10">
              <Calendar className="w-12 h-12 text-blue-500" />
            </div>
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Leave Stats</h3>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Approved</span>
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.leaves.approved}</span>
              </div>
              <button 
                onClick={() => setBreakdownModal({ isOpen: true, title: 'Leave Status', data: stats.leaves.breakdown, kind: 'leave' })}
                className="w-full flex justify-between items-center p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                title="Click for breakdown"
              >
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Pending</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.leaves.totalPending}</span>
                  <Plus className="w-2 h-2 text-slate-400" />
                </div>
              </button>
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-rose-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Rejected</span>
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.leaves.rejected}</span>
              </div>
            </div>
          </div>

          {/* OD Stats Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 p-3 opacity-10">
              <Briefcase className="w-12 h-12 text-purple-500" />
            </div>
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">OD Stats</h3>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Approved</span>
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.ods.approved}</span>
              </div>
              <button 
                onClick={() => setBreakdownModal({ isOpen: true, title: 'OD Status', data: stats.ods.breakdown, kind: 'od' })}
                className="w-full flex justify-between items-center p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                title="Click for breakdown"
              >
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-violet-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Pending</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.ods.totalPending}</span>
                  <Plus className="w-2 h-2 text-slate-400" />
                </div>
              </button>
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-slate-500"></div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">Rejected</span>
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-white">{stats.ods.rejected}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Controls Section (Filters) */}
        <div className="mb-6 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="md:p-5 md:rounded-[2.5rem] md:border md:border-white/20 md:dark:border-slate-800 md:bg-white/60 md:dark:bg-slate-900/60 md:backdrop-blur-xl md:shadow-xl md:shadow-slate-200/50 md:dark:shadow-none transition-all">
            <div className="flex flex-wrap items-center gap-2 md:gap-6">
              {/* Search & Toggle */}
              <div className="flex items-center gap-2 w-full md:w-auto md:flex-1">
                <div className="flex-1 min-w-[200px] relative group">
                  <div className="absolute inset-0 bg-blue-500/5 rounded-2xl blur-xl transition-opacity opacity-0 group-focus-within:opacity-100" />
                  <input
                    type="text"
                    placeholder="Search Employee..."
                    value={leaveFilters.employeeNumber}
                    onChange={(e) => setLeaveFilters(prev => ({ ...prev, employeeNumber: e.target.value }))}
                    className="relative w-full h-10 md:h-11 pl-4 pr-12 rounded-xl md:rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs md:text-sm font-semibold focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all dark:text-white shadow-sm"
                  />
                  {/* Embedded Search Button */}
                  <button
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg bg-blue-500 text-white shadow-lg shadow-blue-500/20 active:scale-95 transition-all"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`md:hidden h-10 w-10 flex items-center justify-center rounded-xl border transition-all ${showFilters
                    ? 'bg-blue-500 border-blue-500 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                >
                  <Filter className="w-5 h-5" />
                </button>
              </div>

              <div className={`grid grid-cols-2 gap-2 w-full md:flex md:w-auto md:items-center md:gap-4 ${showFilters ? 'grid' : 'hidden md:flex'}`}>
                {/* Status Filter */}
                <div className="relative">
                  <Filter className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={activeTab === 'od' ? leaveFilters.odStatus : leaveFilters.leaveStatus}
                    onChange={(e) =>
                      setLeaveFilters(prev => (
                        activeTab === 'od'
                          ? { ...prev, odStatus: e.target.value }
                          : { ...prev, leaveStatus: e.target.value }
                      ))
                    }
                    className="h-10 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all appearance-none cursor-pointer w-full"
                  >
                    {(activeTab === 'od' ? odStatusFilterOptions : leaveStatusFilterOptions).map((opt) => (
                      <option key={opt.value || 'all'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Type Filter */}
                <div className="relative">
                  <Filter className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={activeTab === 'od' ? leaveFilters.odType : leaveFilters.leaveType}
                    onChange={(e) =>
                      setLeaveFilters(prev => (
                        activeTab === 'od'
                          ? { ...prev, odType: e.target.value }
                          : { ...prev, leaveType: e.target.value }
                      ))
                    }
                    className="h-10 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all appearance-none cursor-pointer w-full"
                  >
                    <option value="">All Types</option>
                    {activeTab === 'od' ? (
                      odTypes.map((t) => {
                        const v = leaveOdTypeOptionKey(t);
                        if (!v) return null;
                        return (
                          <option key={v} value={v}>
                            {leaveOdTypeOptionLabel(t)}
                          </option>
                        );
                      })
                    ) : (
                      leaveTypes.map((t) => {
                        const v = leaveOdTypeOptionKey(t);
                        if (!v) return null;
                        return (
                          <option key={v} value={v}>
                            {leaveOdTypeOptionLabel(t)}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>

                {/* OD Place Filter (only in OD tab) */}
                {activeTab === 'od' && (
                  <div className="relative">
                    <Filter className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={leaveFilters.odPlace}
                      onChange={(e) => setLeaveFilters(prev => ({ ...prev, odPlace: e.target.value }))}
                      className="h-10 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all appearance-none cursor-pointer w-full"
                    >
                      <option value="">All Places</option>
                      <option value="Organization Campus (Auto)">Organization Campus (Auto)</option>
                    </select>
                  </div>
                )}

                {/* Division Filter */}
                {currentUser?.role !== 'hod' && (
                <MultiSelect
                    label="Division"
                    options={scopedDivisions.map((d: any) => ({
                      id: d._id,
                      name: d.name ?? d.division_name ?? 'Division',
                    }))}
                    selectedIds={leaveFilters.division}
                    onChange={(vals) => setLeaveFilters(prev => ({ ...prev, division: vals, department: [] }))}
                    placeholder="All Divisions"
                    className="w-full md:w-32 xl:w-40"
                  />
                )}

                {/* Department Filter */}
                {currentUser?.role !== 'hod' && (
                  <MultiSelect
                    label="Department"
                    options={scopedDepartmentFilterOptions.map((d: any) => ({
                      id: d._id,
                      name: d.name ?? d.department_name ?? 'Department',
                    }))}
                    selectedIds={leaveFilters.department}
                    onChange={(vals) => setLeaveFilters(prev => ({ ...prev, department: vals }))}
                    placeholder="All Departments"
                    className="w-full md:w-32 xl:w-40"
                  />
                )}
                
                {/* Designation Filter */}
                {currentUser?.role !== 'hod' && (
                  <MultiSelect
                    label="Designation"
                    options={scopedDesignationFilterOptions.map((d: any) => ({
                      id: d._id,
                      name: d.name ?? d.designation_name ?? 'Designation',
                    }))}
                    selectedIds={leaveFilters.designation}
                    onChange={(vals) => setLeaveFilters(prev => ({ ...prev, designation: vals }))}
                    placeholder="All Designations"
                    className="w-full md:w-32 xl:w-40"
                  />
                )}
              </div>
              {activeTab === 'od' && (
                <div className="w-full md:w-auto md:ml-auto">
                  <button
                    onClick={() => setShowODMap(true)}
                    className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black uppercase tracking-wider transition-all"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Open OD Map
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="grid grid-cols-3 sm:inline-flex items-center p-1 rounded-xl bg-slate-100/50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 backdrop-blur-sm shadow-inner w-full sm:w-auto gap-1 sm:gap-0">
            {[
              { id: 'leaves', label: 'Leaves', icon: Calendar, count: filteredLeaves.length, activeColor: 'blue' },
              { id: 'od', label: 'On Duty', icon: Briefcase, count: filteredODs.length, activeColor: 'purple' },
              { id: 'pending', label: 'Actions Required', icon: Clock3, count: totalMyActions, activeColor: 'orange' },
              { id: 'in_progress', label: 'In Progress', icon: Clock, count: totalInProgress, activeColor: 'blue' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`group relative flex items-center justify-center gap-2 px-2 sm:px-6 py-2 rounded-lg text-[10px] sm:text-xs font-bold transition-all duration-300 whitespace-nowrap ${activeTab === tab.id
                  ? `bg-white dark:bg-slate-700 text-${tab.activeColor}-600 dark:text-${tab.activeColor}-400 shadow-sm ring-1 ring-slate-200/50 dark:ring-0`
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
              >
                <tab.icon className={`w-3.5 h-3.5 ${activeTab === tab.id ? `text-${tab.activeColor}-600 dark:text-${tab.activeColor}-400` : 'text-slate-400 group-hover:text-slate-600'}`} />
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className={`flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-black ${activeTab === tab.id
                    ? `bg-${tab.activeColor}-50 text-${tab.activeColor}-600 dark:bg-${tab.activeColor}-900/30 dark:text-${tab.activeColor}-300`
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-400'
                    }`}>
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          {activeTab === 'leaves' && (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto scrollbar-hide bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/60 dark:border-slate-800 shadow-sm overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/60 dark:border-slate-800">
                      {currentUser?.role !== 'employee' && (
                        <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Employee</th>
                      )}
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Division</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Department</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Leave Type</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Dates</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Duration</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Status</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Applied By</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {loading ? (
                      [...Array(5)].map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          {currentUser?.role !== 'employee' && (
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-700" />
                                <div className="space-y-1.5">
                                  <div className="h-3 w-24 bg-slate-200 dark:bg-slate-700 rounded" />
                                  <div className="h-2 w-16 bg-slate-200 dark:bg-slate-700 rounded" />
                                </div>
                              </div>
                            </td>
                          )}
                          <td className="px-6 py-4"><div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-20 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-28 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4 text-center"><div className="h-6 w-12 bg-slate-200 dark:bg-slate-700 rounded mx-auto" /></td>
                          <td className="px-6 py-4 text-center"><div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-20 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4 text-right"><div className="h-4 w-12 bg-slate-200 dark:bg-slate-700 rounded ml-auto" /></td>
                        </tr>
                      ))
                    ) : filteredLeaves.length === 0 ? (
                      <tr>
                        <td colSpan={currentUser?.role !== 'employee' ? 9 : 8} className="px-6 py-10 text-center text-slate-500 text-sm">
                          No leave applications found
                        </td>
                      </tr>
                    ) : (
                      filteredLeaves.map((leave) => (
                        <tr
                          key={leave._id}
                          onClick={() => openDetailDialog(leave, 'leave')}
                          className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer"
                        >
                          {currentUser?.role !== 'employee' && (
                            <td className="px-6 py-3.5">
                              <EmployeeIdentityFromRecord
                                record={leave as unknown as Record<string, unknown>}
                                lookups={{ divisions, departments, designations }}
                                size="sm"
                                avatarTone="blue"
                              />
                            </td>
                          )}
                          <td className="px-6 py-3.5">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDivisionName(leave) || 'N/A'}</span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDepartmentName(leave) || 'N/A'}</span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 capitalize">
                              {leave.leaveType?.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="text-sm text-slate-700 dark:text-slate-300">
                              <span className="font-medium">{formatDate(leave.fromDate)}</span>
                              {leave.fromDate !== leave.toDate && (
                                <span className="text-slate-400 mx-1.5">-</span>
                              )}
                              {leave.fromDate !== leave.toDate && (
                                <span>{formatDate(leave.toDate)}</span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3.5 text-center">
                            <div className="inline-flex items-center gap-1.5 bg-slate-100 rounded-md px-2 py-1 dark:bg-slate-800">
                              <span className="font-semibold text-slate-700 dark:text-slate-300 text-sm">
                                {leave.numberOfDays}d
                              </span>
                              {leave.isHalfDay && (
                                <span className="text-[10px] font-bold text-orange-600 uppercase">
                                  {leave.halfDayType === 'first_half' ? '(1st)' : '(2nd)'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3.5 text-center">
                            {renderStatusWithOrgContext(leave, leave.status?.replace('_', ' ') || '')}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {leave.appliedBy?.name || 'Self'}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDetailDialog(leave, 'leave');
                                }}
                                className="px-2 py-1 text-xs font-bold uppercase tracking-wider text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/30 rounded-lg transition-all"
                              >
                                View
                              </button>
                              {(isSuperAdmin || currentUser?.role === 'sub_admin' || currentUser?.role === 'employee') && leave.status === 'pending' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteRequest(leave._id, 'leave');
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all group"
                                  title="Delete Request"
                                >
                                  <Trash2 className="w-3.5 h-3.5 transition-transform group-hover:scale-110" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden space-y-4">
                {loading ? (
                  [...Array(3)].map((_, i) => (
                    <div key={i} className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm animate-pulse">
                      <div className="flex justify-between items-start mb-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                          <div className="space-y-2">
                            <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded"></div>
                            <div className="h-3 w-20 bg-slate-200 dark:bg-slate-700 rounded"></div>
                          </div>
                        </div>
                        <div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-lg"></div>
                      </div>
                      <div className="h-16 bg-slate-50 dark:bg-slate-800 rounded-xl"></div>
                    </div>
                  ))
                ) : filteredLeaves.length === 0 ? (
                  <div className="text-center py-10 text-slate-500 text-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
                    No leave applications found
                  </div>
                ) : (
                  filteredLeaves.map((leave) => (
                    <div
                      key={leave._id}
                      onClick={() => openDetailDialog(leave, 'leave')}
                      className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all"
                    >
                      <div className="flex justify-between items-start mb-3">
                                                <EmployeeIdentityFromRecord
                          record={leave as unknown as Record<string, unknown>}
                          lookups={{ divisions, departments, designations }}
                          size="md"
                          avatarTone="blue"
                        />
                      </div>

                      <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl">
                        <div className="flex flex-col">
                          <span className="text-[10px] uppercase font-bold text-slate-400">Duration</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {leave.numberOfDays} Day{leave.numberOfDays !== 1 ? 's' : ''} {leave.isHalfDay && `(${leave.halfDayType === 'first_half' ? '1st' : '2nd'} Half)`}
                          </span>
                        </div>
                        <div className="h-8 w-px bg-slate-200 dark:bg-slate-700"></div>
                        <div className="flex flex-col items-end">
                          <span className="text-[10px] uppercase font-bold text-slate-400">Dates</span>
                          <span className="font-semibold text-slate-900 dark:text-white text-right">
                            {formatDate(leave.fromDate)}
                            {leave.fromDate !== leave.toDate && ` - ${formatDate(leave.toDate)}`}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span>Applied by: <span className="font-semibold text-slate-700 dark:text-slate-300">{leave.appliedBy?.name || 'Self'}</span></span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}


          {activeTab === 'od' && (
            <>
              {showODMap && (
                <div className="fixed inset-0 z-[120] bg-slate-900/70 backdrop-blur-sm p-4 sm:p-6">
                  <div className="mx-auto w-full max-w-7xl h-[90vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col">
                    <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700">
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white uppercase tracking-wider">OD Location Map</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {dateRange.from} to {dateRange.to} | {odMapFilterSummary} | Records: {odMapRequests.length}
                        </p>
                      </div>
                      <button
                        onClick={() => setShowODMap(false)}
                        className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-700 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors"
                        aria-label="Close OD map"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="p-4 sm:p-6 flex-1 overflow-hidden">
                      {odMapLoading ? (
                        <div className="h-[72vh] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 flex items-center justify-center text-sm font-bold text-slate-500 dark:text-slate-300">
                          Loading all OD requests...
                        </div>
                      ) : (
                        <ODRequestsMap requests={odMapRequests as any} height="72vh" />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto scrollbar-hide bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/60 dark:border-slate-800 shadow-sm overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/60 dark:border-slate-800">
                      {currentUser?.role !== 'employee' && (
                        <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Employee</th>
                      )}
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Division</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Department</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">OD Type</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Place Visited</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Dates</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Duration</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Status</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Applied By</th>
                      <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {loading ? (
                      [...Array(5)].map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          {currentUser?.role !== 'employee' && (
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-700" />
                                <div className="space-y-1.5">
                                  <div className="h-3 w-24 bg-slate-200 dark:bg-slate-700 rounded" />
                                  <div className="h-2 w-16 bg-slate-200 dark:bg-slate-700 rounded" />
                                </div>
                              </div>
                            </td>
                          )}
                          <td className="px-6 py-4"><div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-20 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-28 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4 text-center"><div className="h-6 w-12 bg-slate-200 dark:bg-slate-700 rounded mx-auto" /></td>
                          <td className="px-6 py-4 text-center"><div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto" /></td>
                          <td className="px-6 py-4"><div className="h-4 w-20 bg-slate-200 dark:bg-slate-700 rounded" /></td>
                          <td className="px-6 py-4 text-right"><div className="h-4 w-12 bg-slate-200 dark:bg-slate-700 rounded ml-auto" /></td>
                        </tr>
                      ))
                    ) : filteredODs.length === 0 ? (
                      <tr>
                        <td colSpan={currentUser?.role !== 'employee' ? 10 : 9} className="px-6 py-10 text-center text-slate-500 text-sm italic">
                          No OD applications found
                        </td>
                      </tr>
                    ) : (
                      filteredODs.map((od) => (
                        <tr
                          key={od._id}
                          onClick={() => openDetailDialog(od, 'od')}
                          className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer"
                        >
                          {currentUser?.role !== 'employee' && (
                            <td className="px-6 py-3.5">
                              <EmployeeIdentityFromRecord
                                record={od as unknown as Record<string, unknown>}
                                lookups={{ divisions, departments, designations }}
                                size="sm"
                                avatarTone="violet"
                              />
                            </td>
                          )}
                          <td className="px-6 py-3.5">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDivisionName(od) || 'N/A'}</span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDepartmentName(od) || 'N/A'}</span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 capitalize">
                              {od.odType?.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 max-w-[180px] truncate text-sm text-slate-700 dark:text-slate-300" title={od.placeVisited}>
                            {od.placeVisited || '-'}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="text-sm text-slate-700 dark:text-slate-300">
                              <span className="font-medium">{formatDate(od.fromDate)}</span>
                              {od.fromDate !== od.toDate && (
                                <span className="text-slate-400 mx-1.5">-</span>
                              )}
                              {od.fromDate !== od.toDate && (
                                <span>{formatDate(od.toDate)}</span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3.5 text-center">
                            <div className="inline-flex items-center gap-1.5 bg-slate-100 rounded-md px-2 py-1 dark:bg-slate-800">
                              <span className="font-semibold text-slate-700 dark:text-slate-300 text-sm">
                                {od.numberOfDays}d
                              </span>
                              {od.isHalfDay && (
                                <span className="text-[10px] font-bold text-orange-600 uppercase">
                                  {od.halfDayType === 'first_half' ? '(1st)' : '(2nd)'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3.5 text-center">
                            {renderStatusWithOrgContext(od, formatOdLbl(od.status))}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {od.assignedBy?.name || od.appliedBy?.name || (od.appliedBy == null ? 'System' : 'Self')}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDetailDialog(od, 'od');
                                }}
                                className="px-2 py-1 text-xs font-bold uppercase tracking-wider text-purple-600 hover:bg-purple-50 dark:text-purple-400 dark:hover:bg-purple-900/30 rounded-lg transition-all"
                              >
                                View
                              </button>
                              {(isSuperAdmin || currentUser?.role === 'sub_admin' || currentUser?.role === 'employee') && ['pending', 'draft'].includes(od.status) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteRequest(od._id, 'od');
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all group"
                                  title="Delete OD"
                                >
                                  <Trash2 className="w-3.5 h-3.5 transition-transform group-hover:scale-110" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden space-y-4">
                {loading ? (
                  [...Array(3)].map((_, i) => (
                    <div key={i} className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm animate-pulse">
                      <div className="flex justify-between items-start mb-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                          <div className="space-y-2">
                            <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded"></div>
                            <div className="h-3 w-20 bg-slate-200 dark:bg-slate-700 rounded"></div>
                          </div>
                        </div>
                        <div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-lg"></div>
                      </div>
                      <div className="h-16 bg-slate-50 dark:bg-slate-800 rounded-xl"></div>
                    </div>
                  ))
                ) : filteredODs.length === 0 ? (
                  <div className="text-center py-10 text-slate-500 text-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
                    No OD applications found
                  </div>
                ) : (
                  filteredODs.map((od) => (
                    <div
                      key={od._id}
                      onClick={() => openDetailDialog(od, 'od')}
                      className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all"
                    >
                      <div className="flex justify-between items-start mb-3">
                                                <EmployeeIdentityFromRecord
                          record={od as unknown as Record<string, unknown>}
                          lookups={{ divisions, departments, designations }}
                          size="md"
                          avatarTone="violet"
                        />
                      </div>

                      {od.placeVisited && (
                        <div className="mb-3 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <Briefcase className="w-3.5 h-3.5 mt-0.5" />
                          <span>{od.placeVisited}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl">
                        <div className="flex flex-col">
                          <span className="text-[10px] uppercase font-bold text-slate-400">Duration</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {od.numberOfDays} Day{od.numberOfDays !== 1 ? 's' : ''} {od.isHalfDay && `(${od.halfDayType === 'first_half' ? '1st' : '2nd'} Half)`}
                          </span>
                        </div>
                        <div className="h-8 w-px bg-slate-200 dark:bg-slate-700"></div>
                        <div className="flex flex-col items-end">
                          <span className="text-[10px] uppercase font-bold text-slate-400">Dates</span>
                          <span className="font-semibold text-slate-900 dark:text-white text-right">
                            {formatDate(od.fromDate)}
                            {od.fromDate !== od.toDate && ` - ${formatDate(od.toDate)}`}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span>Applied by: <span className="font-semibold text-slate-700 dark:text-slate-300">{od.assignedBy?.name || od.appliedBy?.name || (od.appliedBy == null ? 'System' : 'Self')}</span></span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}


          {activeTab === 'pending' && (
            <div className="p-4 space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
              {/* Sub-tabs for Pending */}
              <div className="flex gap-2 mb-6 px-1">
                <button
                  onClick={() => setPendingTab('leaves')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all border ${
                    pendingTab === 'leaves'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-lg shadow-blue-500/20'
                      : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                  Pending Leaves ({filteredPendingLeaves.length})
                </button>
                <button
                  onClick={() => setPendingTab('od')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all border ${
                    pendingTab === 'od'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-lg shadow-purple-500/20'
                      : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800 hover:border-purple-400'
                  }`}
                >
                  <Briefcase className="w-4 h-4" />
                  Pending ODs ({filteredPendingODs.length})
                </button>
              </div>

              {loading ? (
                <div className="space-y-4">
                  <div className="h-5 w-40 bg-slate-200 dark:bg-slate-700 rounded animate-pulse mb-4"></div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {[...Array(3)].map((_, i) => (
                      <div key={i} className="h-56 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 animate-pulse">
                        <div className="flex justify-between mb-4">
                          <div className="flex gap-3">
                            <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                            <div className="space-y-2">
                              <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded"></div>
                              <div className="h-3 w-20 bg-slate-200 dark:bg-slate-700 rounded"></div>
                            </div>
                          </div>
                          <div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                        </div>
                        <div className="space-y-3">
                          <div className="h-4 w-full bg-slate-200 dark:bg-slate-700 rounded"></div>
                          <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-700 rounded"></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (<>
                {/* Pending Leaves Sub-tab */}
                {pendingTab === 'leaves' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between px-2">
                      <h3 className="inline-flex items-center gap-2 rounded-xl bg-blue-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-blue-700 dark:bg-blue-400/20 dark:text-blue-300 border border-blue-200/60 dark:border-blue-500/30">
                        <Calendar className="w-4 h-4" />
                        Pending Leaves ({filteredPendingLeaves.length})
                      </h3>
                    </div>

                    {/* Desktop Table: Pending Leaves */}
                    <div className="hidden md:block overflow-x-auto scrollbar-hide bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/60 dark:border-slate-800 shadow-sm overflow-hidden mb-6">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/60 dark:border-slate-800">
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Employee</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Division</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Department</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Type</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Dates</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Days</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Status</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Applied By</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredPendingLeaves.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="px-6 py-10 text-center text-slate-500 text-sm">
                                No pending leave applications found
                              </td>
                            </tr>
                          ) : (
                            filteredPendingLeaves.map((leave) => (
                              <tr key={leave._id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer" onClick={() => openDetailDialog(leave, 'leave')}>
                                <td className="px-6 py-3.5">
                                  <EmployeeIdentityFromRecord
                                    record={leave as unknown as Record<string, unknown>}
                                    lookups={{ divisions, departments, designations }}
                                    size="md"
                                    avatarTone="blue"
                                  />
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDivisionName(leave) || 'N/A'}</span>
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDepartmentName(leave) || 'N/A'}</span>
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300 capitalize">{leave.leaveType?.replace('_', ' ')}</span>
                                </td>
                                <td className="px-6 py-3.5 whitespace-nowrap">
                                  <div className="text-sm text-slate-700 dark:text-slate-300">
                                    <span className="font-medium">{formatDate(leave.fromDate)}</span>
                                    {leave.fromDate !== leave.toDate && <span className="text-slate-400 mx-1.5">-</span>}
                                    {leave.fromDate !== leave.toDate && <span>{formatDate(leave.toDate)}</span>}
                                  </div>
                                </td>
                                <td className="px-6 py-3.5 text-center">
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">{leave.numberOfDays}d</span>
                                </td>
                                <td className="px-6 py-3.5 text-center">
                                  {renderStatusWithOrgContext(leave, formatLeaveLbl(leave.status), {
                                    statusClassName: `inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${getStatusColor(leave.status)}`,
                                  })}
                                </td>
                                <td className="px-6 py-3.5 whitespace-nowrap">
                                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                    {leave.appliedBy?.name || 'Self'}
                                  </span>
                                </td>
                                <td className="px-6 py-3.5 text-right">
                                  {canPerformAction(leave, 'leave') && hasManagePermission && (
                                    <div className="flex items-center justify-end gap-1">
                                      <button type="button" disabled={isRequestActionBusy('leave', leave._id)} onClick={(e) => { e.stopPropagation(); handleAction(leave._id, 'leave', 'approve'); }} className="p-1.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded-lg transition-all disabled:opacity-50 disabled:pointer-events-none" title="Approve">
                                        {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                      </button>
                                      <button type="button" disabled={isRequestActionBusy('leave', leave._id)} onClick={(e) => { e.stopPropagation(); handleAction(leave._id, 'leave', 'reject'); }} className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all disabled:opacity-50 disabled:pointer-events-none" title="Reject">
                                        {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards: Pending Leaves */}
                    <div className="md:hidden grid grid-cols-1 gap-4">
                      {filteredPendingLeaves.map((leave) => (
                        <div
                          key={leave._id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openDetailDialog(leave, 'leave')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openDetailDialog(leave, 'leave');
                            }
                          }}
                          className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/60 bg-white p-5 shadow-sm transition-all hover:shadow-md hover:border-blue-200/60 dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
                        >
                          {/* Status Strip */}
                          <div className="absolute top-0 left-0 w-1 h-full bg-blue-500/80 rounded-l-2xl group-hover:w-1.5 transition-all" />

                          {/* Header: name, division & department beside name (no labels), emp no, designation under name */}
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <EmployeeIdentityFromRecord
                              record={leave as unknown as Record<string, unknown>}
                              lookups={{ divisions, departments, designations }}
                              size="md"
                              avatarTone="blue"
                            />
                            <div className="flex flex-col gap-1 items-end">
                              {renderStatusWithOrgContext(leave, formatLeaveLbl(leave.status), {
                                statusClassName: `shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusColor(leave.status)}`,
                                badgeSize: 'md',
                              })}
                              {(isSuperAdmin || currentUser?.role === 'sub_admin' || (leave.employeeId?._id === currentUser?.employeeRef || leave.appliedBy?._id === currentUser?._id || leave.appliedBy === currentUser?._id)) && leave.status === 'pending' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteRequest(leave._id, 'leave');
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                                  title="Delete Request"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Content */}
                          <div className="mb-4 space-y-2.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Type</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{leave.leaveType}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Duration</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{leave.numberOfDays} Day{leave.numberOfDays !== 1 ? 's' : ''}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Dates</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300 text-right">
                                {formatDate(leave.fromDate)}
                                {leave.fromDate !== leave.toDate && ` - ${formatDate(leave.toDate)}`}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Applied By</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{leave.appliedBy?.name || 'Self'}</span>
                            </div>
                            {leave.purpose && (
                              <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-700">
                                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 italic">
                                  "{leave.purpose}"
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Actions */}

                          {canPerformAction(leave, 'leave') && (hasManagePermission || hasManagePermission) && (
                            <div className="flex items-center gap-2 mt-auto" onClick={(e) => e.stopPropagation()}>
                              {hasManagePermission && (
                                <button
                                  type="button"
                                  disabled={isRequestActionBusy('leave', leave._id)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(leave._id, 'leave', 'approve');
                                  }}
                                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-500/10 py-2 text-sm font-semibold text-green-600 transition-colors hover:bg-green-500 hover:text-white dark:bg-green-500/20 dark:text-green-400 dark:hover:bg-green-500 dark:hover:text-white disabled:opacity-50 disabled:pointer-events-none"
                                  title="Approve Leave"
                                >
                                  {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check />} Approve
                                </button>
                              )}
                              {hasManagePermission && (
                                <button
                                  type="button"
                                  disabled={isRequestActionBusy('leave', leave._id)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(leave._id, 'leave', 'reject');
                                  }}
                                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500/10 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-500 hover:text-white dark:bg-red-500/20 dark:text-red-400 dark:hover:bg-red-500 dark:hover:text-white disabled:opacity-50 disabled:pointer-events-none"
                                  title="Reject Leave"
                                >
                                  {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <X />} Reject
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pending ODs Sub-tab */}
                {pendingTab === 'od' && (
                  <div>
                    <h3 className="inline-flex items-center gap-2 rounded-xl bg-purple-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-purple-700 dark:bg-purple-400/20 dark:text-purple-300 mb-3 border border-purple-200/60 dark:border-purple-500/30">
                      <Briefcase className="w-4 h-4" />
                      Pending ODs ({filteredPendingODs.length})
                    </h3>

                    {/* Desktop Table: Pending ODs */}
                    <div className="hidden md:block overflow-x-auto scrollbar-hide bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/60 dark:border-slate-800 shadow-sm overflow-hidden mb-6">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/60 dark:border-slate-800">
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Employee</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Division</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Department</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Type</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Dates</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Duration</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">Status</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Applied By</th>
                            <th className="px-6 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredPendingODs.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="px-6 py-10 text-center text-slate-500 text-sm">
                                No pending OD applications found
                              </td>
                            </tr>
                          ) : (
                            filteredPendingODs.map((od) => (
                              <tr key={od._id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer" onClick={() => openDetailDialog(od, 'od')}>
                                <td className="px-6 py-3.5">
                                  <EmployeeIdentityFromRecord
                                    record={od as unknown as Record<string, unknown>}
                                    lookups={{ divisions, departments, designations }}
                                    size="md"
                                    avatarTone="violet"
                                  />
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDivisionName(od) || 'N/A'}</span>
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{getItemDepartmentName(od) || 'N/A'}</span>
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300 capitalize">{od.odType?.replace('_', ' ')}</span>
                                </td>
                                <td className="px-6 py-3.5 whitespace-nowrap">
                                  <div className="text-sm text-slate-700 dark:text-slate-300">
                                    <span className="font-medium">{formatDate(od.fromDate)}</span>
                                    {od.fromDate !== od.toDate && <span className="text-slate-400 mx-1.5">-</span>}
                                    {od.fromDate !== od.toDate && <span>{formatDate(od.toDate)}</span>}
                                  </div>
                                </td>
                                <td className="px-6 py-3.5 text-center">
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">{od.numberOfDays}d</span>
                                </td>
                                <td className="px-6 py-3.5 text-center">
                                  {renderStatusWithOrgContext(od, formatOdLbl(od.status), {
                                    statusClassName: `inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${getStatusColor(od.status)}`,
                                  })}
                                </td>
                                <td className="px-6 py-3.5 whitespace-nowrap">
                                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                    {od.assignedBy?.name || od.appliedBy?.name || (od.appliedBy == null ? 'System' : 'Self')}
                                  </span>
                                </td>
                                <td className="px-6 py-3.5 text-right">
                                  {canPerformAction(od, 'od') && hasManagePermission && (
                                    <div className="flex items-center justify-end gap-1">
                                      <button type="button" disabled={isRequestActionBusy('od', od._id)} onClick={(e) => { e.stopPropagation(); handleAction(od._id, 'od', 'approve'); }} className="p-1.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/30 rounded-lg transition-all disabled:opacity-50 disabled:pointer-events-none" title="Approve">
                                        {isRequestActionBusy('od', od._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                      </button>
                                      <button type="button" disabled={isRequestActionBusy('od', od._id)} onClick={(e) => { e.stopPropagation(); handleAction(od._id, 'od', 'reject'); }} className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all disabled:opacity-50 disabled:pointer-events-none" title="Reject">
                                        {isRequestActionBusy('od', od._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards: Pending ODs */}
                    <div className="md:hidden grid grid-cols-1 gap-4">
                      {filteredPendingODs.map((od) => (
                        <div
                          key={od._id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openDetailDialog(od, 'od')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openDetailDialog(od, 'od');
                            }
                          }}
                          className="group relative flex flex-col justify-between rounded-xl border border-slate-200 border-l-4 border-l-purple-500 bg-white p-5 shadow-sm transition-all hover:shadow-md dark:border-slate-700 dark:bg-slate-800 cursor-pointer"
                        >

                          {/* Header: name, division & department beside name (no labels), emp no, designation under name */}
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <EmployeeIdentityFromRecord
                              record={od as unknown as Record<string, unknown>}
                              lookups={{ divisions, departments, designations }}
                              size="md"
                              avatarTone="violet"
                            />
                            <div className="flex flex-col gap-1 items-end">
                              {renderStatusWithOrgContext(od, formatOdLbl(od.status), {
                                statusClassName: `shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusColor(od.status)}`,
                                badgeSize: 'md',
                              })}
                              {(isSuperAdmin || currentUser?.role === 'sub_admin' || (od.employeeId?._id === currentUser?.employeeRef || od.appliedBy?._id === currentUser?._id || od.appliedBy === currentUser?._id)) && ['pending', 'draft'].includes(od.status) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteRequest(od._id, 'od');
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                                  title="Delete Request"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Content */}
                          <div className="mb-4 space-y-2.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Type</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{od.odType}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Duration</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{od.numberOfDays} Day{od.numberOfDays !== 1 ? 's' : ''}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Dates</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300 text-right">
                                {formatDate(od.fromDate)}
                                {od.fromDate !== od.toDate && ` - ${formatDate(od.toDate)}`}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Applied By</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{od.assignedBy?.name || od.appliedBy?.name || (od.appliedBy == null ? 'System' : 'Self')}</span>
                            </div>
                            {od.purpose && (
                              <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-700">
                                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 italic">
                                  "{od.purpose}"
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Actions */}
                          {canPerformAction(od, 'od') && (hasManagePermission || hasManagePermission) && (
                            <div className="flex items-center gap-2 mt-auto" onClick={(e) => e.stopPropagation()}>
                              {hasManagePermission && (
                                <button
                                  type="button"
                                  disabled={isRequestActionBusy('od', od._id)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(od._id, 'od', 'approve');
                                  }}
                                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-500/10 py-2 text-sm font-semibold text-green-600 transition-colors hover:bg-green-500 hover:text-white dark:bg-green-500/20 dark:text-green-400 dark:hover:bg-green-500 dark:hover:text-white disabled:opacity-50 disabled:pointer-events-none"
                                  title="Approve OD"
                                >
                                  {isRequestActionBusy('od', od._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check />} Approve
                                </button>
                              )}
                              {hasManagePermission && (
                                <button
                                  type="button"
                                  disabled={isRequestActionBusy('od', od._id)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(od._id, 'od', 'reject');
                                  }}
                                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500/10 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-500 hover:text-white dark:bg-red-500/20 dark:text-red-400 dark:hover:bg-red-500 dark:hover:text-white disabled:opacity-50 disabled:pointer-events-none"
                                  title="Reject OD"
                                >
                                  {isRequestActionBusy('od', od._id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <X />} Reject
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {totalMyActions === 0 && (
                  <div className="text-center py-12 text-slate-500">
                    No pending approvals
                  </div>
                )}
              </>)}
            </div>
          )}


          {activeTab === 'in_progress' && (
            <div className="p-4 space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
              {loading ? (
                <div className="space-y-4">
                  <div className="h-5 w-40 bg-slate-200 dark:bg-slate-700 rounded animate-pulse mb-4"></div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {[...Array(3)].map((_, i) => (
                      <div key={i} className="h-56 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 animate-pulse">
                        <div className="flex justify-between mb-4">
                          <div className="flex gap-3">
                            <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                            <div className="space-y-2">
                              <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded"></div>
                              <div className="h-3 w-20 bg-slate-200 dark:bg-slate-700 rounded"></div>
                            </div>
                          </div>
                          <div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                        </div>
                        <div className="space-y-3">
                          <div className="h-4 w-full bg-slate-200 dark:bg-slate-700 rounded"></div>
                          <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-700 rounded"></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (<>
                {/* In Progress Leaves */}
                {filteredInProgressLeaves.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between px-2">
                      <h3 className="inline-flex items-center gap-2 rounded-xl bg-blue-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-blue-700 dark:bg-blue-400/20 dark:text-blue-300 border border-blue-200/60 dark:border-blue-500/30">
                        <Calendar className="w-4 h-4" />
                        In Progress Leaves ({filteredInProgressLeaves.length})
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {filteredInProgressLeaves.map((leave) => (
                        <div key={leave._id} onClick={() => openDetailDialog(leave, 'leave')} className="cursor-pointer group relative flex flex-col justify-between rounded-2xl border border-slate-200/60 bg-white p-5 shadow-sm transition-all hover:shadow-md hover:border-blue-200/60 dark:border-slate-800 dark:bg-slate-900">
                          {/* Status Strip */}
                          <div className="absolute top-0 left-0 w-1 h-full bg-blue-500/80 rounded-l-2xl group-hover:w-1.5 transition-all" />

                          {/* Header */}
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <EmployeeIdentityFromRecord
                              record={leave as unknown as Record<string, unknown>}
                              lookups={{ divisions, departments, designations }}
                              size="md"
                              avatarTone="blue"
                            />
                            {renderStatusWithOrgContext(leave, formatLeaveLbl(leave.status), {
                              statusClassName: `shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusColor(leave.status)}`,
                              badgeSize: 'md',
                            })}
                          </div>

                          {/* Content */}
                          <div className="mb-0 space-y-2.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Type</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{leave.leaveType}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Duration</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{leave.numberOfDays} Day{leave.numberOfDays !== 1 ? 's' : ''}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Dates</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300 text-right">
                                {formatDate(leave.fromDate)}
                                {leave.fromDate !== leave.toDate && ` - ${formatDate(leave.toDate)}`}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* In Progress ODs */}
                {filteredInProgressODs.length > 0 && (
                  <div className="space-y-4">
                    <h3 className="inline-flex items-center gap-2 rounded-xl bg-purple-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-purple-700 dark:bg-purple-400/20 dark:text-purple-300 mb-0 border border-purple-200/60 dark:border-purple-500/30">
                      <Briefcase className="w-4 h-4" />
                      In Progress ODs ({filteredInProgressODs.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {filteredInProgressODs.map((od) => (
                        <div key={od._id} onClick={() => openDetailDialog(od, 'od')} className="cursor-pointer group relative flex flex-col justify-between rounded-xl border border-slate-200 border-l-4 border-l-purple-500 bg-white p-5 shadow-sm transition-all hover:shadow-md dark:border-slate-700 dark:bg-slate-800">
                          {/* Header */}
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <EmployeeIdentityFromRecord
                              record={od as unknown as Record<string, unknown>}
                              lookups={{ divisions, departments, designations }}
                              size="md"
                              avatarTone="violet"
                            />
                            {renderStatusWithOrgContext(od, formatOdLbl(od.status), {
                              statusClassName: `shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusColor(od.status)}`,
                              badgeSize: 'md',
                            })}
                          </div>

                          {/* Content */}
                          <div className="mb-0 space-y-2.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Type</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{od.odType}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Duration</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">{od.numberOfDays} Day{od.numberOfDays !== 1 ? 's' : ''}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-slate-500 dark:text-slate-400">Dates</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300 text-right">
                                {formatDate(od.fromDate)}
                                {od.fromDate !== od.toDate && ` - ${formatDate(od.toDate)}`}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {totalInProgress === 0 && (
                  <div className="text-center py-12 text-slate-500">
                    No in-progress requests
                  </div>
                )}
              </>)}
            </div>
          )}


        </div >

        {showApplyDialog && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overscroll-contain px-2 py-3 sm:px-4 sm:py-6">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setShowApplyDialog(false)} />
            <div className="relative z-[101] my-auto flex h-auto min-h-0 w-full max-w-md sm:max-w-lg max-h-[min(84dvh,calc(100dvh-5rem))] sm:max-h-[min(92dvh,calc(100dvh-2rem))] flex-col overflow-hidden rounded-2xl sm:rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-white/20 dark:border-slate-800 shadow-2xl animate-in zoom-in-95 duration-300">
              <div className="shrink-0 space-y-3 sm:space-y-4 border-b border-slate-100/80 px-4 pb-3 pt-4 dark:border-slate-800/80 sm:px-6 sm:pb-4 sm:pt-6">
              {/* Type Toggle */}
              <div className="inline-flex w-full p-1 rounded-xl sm:rounded-2xl bg-slate-100/50 dark:bg-slate-800/50 border border-slate-200/50 dark:border-slate-700/50 mb-0">
                <button
                  type="button"
                  onClick={() => setApplyType('leave')}
                  className={`flex-1 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl font-black text-[10px] sm:text-xs uppercase tracking-wider transition-all ${applyType === 'leave'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm shadow-blue-500/10'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                >
                  <div className="flex items-center justify-center px-1 sm:px-2 gap-1 sm:gap-1.5">
                    <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    Leave
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setApplyType('od')}
                  className={`flex-1 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl font-black text-[10px] sm:text-xs uppercase tracking-wider transition-all ${applyType === 'od'
                    ? 'bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-400 shadow-sm shadow-purple-500/10'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                >
                  <div className="flex items-center justify-center px-1 sm:px-2 gap-1 sm:gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    On Duty
                  </div>
                </button>
              </div>

              <div className="hidden sm:block">
                <h2 className="text-base sm:text-xl font-black bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300">
                  New {applyType === 'leave' ? 'Leave' : 'OD'} Application
                </h2>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5 text-xs">Please fill in the details of your request.</p>
              </div>
              </div>

              <form onSubmit={handleApply} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-3 space-y-3 sm:px-6 sm:py-4 sm:space-y-4">
                {/* Apply For - Employee Selection (Hidden for Employees) */}
                {currentUser?.role !== 'employee' && (
                  <div>
                    <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Apply For Employee *
                    </label>
                    <div className="relative">
                      <EmployeeSelect
                        value={selectedEmployee?._id || selectedEmployee?.emp_no || ''}
                        onChange={(emp) => {
                          if (!emp) {
                            setSelectedEmployee(null);
                            setFormData(prev => ({ ...prev, contactNumber: '' }));
                          } else {
                            handleSelectEmployee(emp);
                          }
                        }}
                        placeholder="Search by name, emp no, or department..."
                      />
                    </div>
                  </div>
                )}

                {/* Type Selection */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {applyType === 'leave' ? 'Leave Type' : 'OD Type'} *
                  </label>
                  {((applyType === 'leave' && leaveTypes.length === 1) || (applyType === 'od' && odTypes.length === 1)) ? (
                    <div className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:px-4 sm:py-2.5 sm:text-sm dark:border-slate-700 dark:bg-slate-700 dark:text-white">
                      <span className="font-medium">
                        {applyType === 'leave'
                          ? leaveOdTypeOptionLabel(leaveTypes[0])
                          : leaveOdTypeOptionLabel(odTypes[0])}
                      </span>
                      <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">(Only type available)</span>
                    </div>
                  ) : (
                    <select
                      value={applyType === 'leave' ? formData.leaveType : formData.odType}
                      onChange={(e) => {
                        if (applyType === 'leave') {
                          setFormData({ ...formData, leaveType: e.target.value });
                        } else {
                          setFormData({ ...formData, odType: e.target.value });
                        }
                      }}
                      required
                      className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="">Select {applyType === 'leave' ? 'leave' : 'OD'} type</option>
                      {(applyType === 'leave' ? leaveTypes : odTypes).map((type) => {
                        const v = leaveOdTypeOptionKey(type);
                        if (!v) return null;
                        return (
                          <option key={v} value={v}>
                            {leaveOdTypeOptionLabel(type)}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                {applyType === 'leave' && isCapTrackedLeave && (
                  <section
                    className="rounded-xl sm:rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900/40 shadow-sm overflow-hidden"
                    aria-label="Monthly leave apply limit for selected leave type"
                  >
                    <div className="px-3.5 py-2.5 sm:px-5 sm:py-3 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-800/80 dark:to-slate-900/40 flex justify-between items-start gap-2 sm:gap-3">
                      <div>
                        <h3 className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-400">
                          Monthly apply limit
                        </h3>
                        <p className="mt-0.5 text-[10px] sm:text-[11px] leading-snug text-slate-500 dark:text-slate-400 max-w-xl">
                          Days still allowed for {selectedLeaveTypeUpper} this payroll period (per-type monthly cap and FY balance).
                        </p>
                      </div>
                      {clBalanceLoading && <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 animate-spin text-blue-500 mt-0.5" />}
                    </div>

                    <div className="p-3 sm:p-4 space-y-3">
                      {!canFetchCLBalance || !hasValidEmployeeId ? (
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 text-center py-2.5">
                          {currentUser?.role === 'employee'
                            ? 'Employee profile is required to load limits.'
                            : 'Pick an employee to load this period’s limits.'}
                        </p>
                      ) : clBalanceLoading ? (
                        <div className="flex flex-col gap-2 py-2">
                          <div className="h-8 w-full bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
                          <div className="h-3 w-2/3 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                        </div>
                      ) : applyPeriodContext && (!applyPeriodContext.hasYearDoc || !applyPeriodContext.hasSlot) ? (
                        <div className="rounded-lg sm:rounded-xl border border-amber-200/80 bg-amber-50/90 dark:border-amber-900/40 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                          No leave register row for this payroll period yet. Limits appear after the financial year register exists.
                        </div>
                      ) : clBalanceForMonth !== null ? (
                        <>
                          {(() => {
                            const remaining = Number(clBalanceForMonth);
                            const st = applyPeriodContext?.selectedType;
                            const capForBar =
                              st?.cap != null && Number(st.cap) > 0 ? Number(st.cap) : Number(clMonthlyCap ?? 0);
                            const ceiling = capForBar;
                            const locked = Number(st?.locked ?? 0);
                            const approved = Number(st?.approved ?? 0);
                            const consumed =
                              st?.consumed != null ? Number(st.consumed) : locked + approved;
                            const pct =
                              ceiling > 0 ? Math.min(100, Math.round((consumed / ceiling) * 100)) : 0;
                            const depleted = remaining <= 0;
                            return (
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                      Can still apply (this period)
                                    </p>
                                    <div className="mt-0.5 flex items-baseline gap-1.5">
                                      <span
                                        className={`text-xl sm:text-2xl font-black tabular-nums tracking-tight ${depleted ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'}`}
                                      >
                                        {remaining}
                                      </span>
                                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                        day{remaining === 1 ? '' : 's'}
                                      </span>
                                    </div>
                                  </div>
                                  <span
                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${depleted ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'}`}
                                  >
                                    {depleted ? 'Cap used' : 'Room left'}
                                  </span>
                                </div>

                                {ceiling > 0 && (
                                  <div>
                                    <div className="flex justify-between text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                      <span>
                                        Used {consumed} of {ceiling} (locked {locked} · approved {approved})
                                      </span>
                                      <span className="tabular-nums font-bold">{pct}%</span>
                                    </div>
                                    <div
                                      className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
                                      role="progressbar"
                                      aria-valuenow={pct}
                                      aria-valuemin={0}
                                      aria-valuemax={100}
                                      aria-label="Share of per-type monthly apply cap used"
                                    >
                                      <div
                                        className={`h-full rounded-full transition-all ${depleted ? 'bg-rose-500' : 'bg-blue-500'} dark:bg-blue-400`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                )}

                                {applyPeriodContext?.payrollLabel && (
                                  <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                    Payroll period:{' '}
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      {applyPeriodContext.payrollLabel}
                                    </span>
                                  </p>
                                )}
                              </div>
                            );
                          })()}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                            <div className="rounded-lg sm:rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/30 p-2.5 sm:p-3 space-y-1.5">
                              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                This period ({selectedLeaveTypeUpper})
                              </p>
                              <dl className="space-y-1 text-[11px] sm:text-xs">
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-500 dark:text-slate-400">Scheduled {selectedLeaveTypeUpper}</dt>
                                  <dd className="font-bold tabular-nums text-slate-900 dark:text-white">
                                    {applyPeriodContext?.selectedType?.scheduled ?? '—'}
                                  </dd>
                                </div>
                                <div className="flex justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700">
                                  <dt className="text-slate-600 dark:text-slate-300 font-semibold">Pool total (credits)</dt>
                                  <dd className="font-black tabular-nums text-slate-900 dark:text-white">
                                    {pooledLimit ?? applyPeriodContext?.monthlyApplyCeiling ?? '—'}
                                  </dd>
                                </div>
                                {(applyPeriodContext?.selectedType?.cap ?? 0) > 0 && (
                                  <div className="flex justify-between gap-2">
                                    <dt className="text-slate-500 dark:text-slate-400">Per-type policy cap</dt>
                                    <dd className="font-bold tabular-nums text-slate-900 dark:text-white">
                                      {applyPeriodContext?.selectedType?.cap}
                                    </dd>
                                  </div>
                                )}
                              </dl>
                            </div>

                            <div className="rounded-lg sm:rounded-xl border border-slate-100 dark:border-slate-800 p-2.5 sm:p-3 space-y-1.5">
                              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                This payroll period
                              </p>
                              <div className="flex justify-between gap-2 text-[11px] sm:text-xs">
                                <span className="text-slate-500 dark:text-slate-400">Pool left</span>
                                <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                                  {applyPeriodContext
                                    ? resolvePooledMonthlyRemaining(applyPeriodContext) ?? '—'
                                    : '—'}
                                </span>
                              </div>
                              <div className="flex justify-between gap-2 text-[11px] sm:text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-slate-600 dark:text-slate-300 font-medium">
                                  {selectedLeaveTypeUpper} balance (FY)
                                </span>
                                <span className="font-bold tabular-nums">
                                  {applyPeriodContext?.selectedType?.balance ??
                                    fyBalanceForCapTrackedType(applyPeriodContext, selectedLeaveTypeUpper) ??
                                    0}
                                </span>
                              </div>
                            </div>
                          </div>

                          {!formData.fromDate && (
                            <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                              Limits shown for today&apos;s payroll period until you choose a from date.
                            </p>
                          )}

                          {(pendingDaysInCycle ?? 0) > 0 && (
                            <div className="flex items-center justify-between gap-2 rounded-lg sm:rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/90 dark:bg-orange-950/25 px-2.5 py-2 text-xs text-orange-900 dark:text-orange-100">
                              <span className="flex items-center gap-1.5 font-semibold">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                Already pending this period
                              </span>
                              <span className="font-black tabular-nums">{pendingDaysInCycle ?? 0} day(s)</span>
                            </div>
                          )}

                          {capLeaveDepleted && (
                            <div className="rounded-lg sm:rounded-xl border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-800 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-200">
                              No {selectedLeaveTypeUpper} days left for this payroll period. Change the from date or pick another leave type.
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="text-xs sm:text-sm text-red-600 dark:text-red-400 text-center py-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/40">
                          Could not load limit information. Please try again.
                        </p>
                      )}
                    </div>
                  </section>
                )}

                {/* OD Type Extended Selector */}
                {applyType === 'od' && (
                  <div>
                    <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Duration Type</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, odType_extended: 'full_day', isHalfDay: false, halfDayType: null as any })}
                        className={`py-1.5 px-2 sm:py-2 sm:px-3 rounded-lg text-xs font-semibold transition-all ${formData.odType_extended !== 'hours'
                          ? 'bg-purple-500 text-white shadow-md'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'
                          }`}
                      >
                        Day OD (auto)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, odType_extended: 'hours', isHalfDay: false })}
                        className={`py-1.5 px-2 sm:py-2 sm:px-3 rounded-lg text-xs font-semibold transition-all ${formData.odType_extended === 'hours'
                          ? 'bg-purple-500 text-white shadow-md'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'
                          }`}
                      >
                        Hours
                      </button>
                    </div>
                    {formData.odType_extended !== 'hours' && (
                      <p className="mt-1 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                        Half day vs full day is set automatically from OD photo times versus your shift.
                      </p>
                    )}
                  </div>
                )}

                {/* Date Selection Logic - min/max from workspace leave/OD settings */}
                {applyType === 'od' ? (
                  /* Single Date Input for Half Day / Specific Hours / Any OD */
                  (() => {
                    const policy = odPolicy;
                    const { maxDate: singleMax } = getPolicyDateBounds(policy);
                    const canUploadFile = canOdUploadFromDevice(currentUser);
                    const todayStr = todayIsoDate();
                    // Persons who have the file upload option for user management can apply OD for past dates.
                    // Employees without file upload option are capped and cannot apply for past dates.
                    const effectiveMin = canUploadFile ? undefined : todayStr;
                    return (
                      <div>
                        <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                        <input
                          type="date"
                          min={effectiveMin}
                          max={singleMax}
                          value={formData.fromDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!canUploadFile && val && val < todayStr) {
                              showOdPastDateAlert(val);
                              return;
                            }
                            setFormData({ ...formData, fromDate: val, toDate: val });
                          }}
                          required
                          className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                        {!canUploadFile ? (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Past dates are restricted. OD applications for past dates require the file upload permission in User Management.
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                            Backdated OD application enabled (File Upload permission granted).
                          </p>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  /* Two Date Inputs for Full Day */
                  (() => {
                    const policy = applyType === 'leave' ? leavePolicy : odPolicy;
                    const { minDate: fromMin, maxDate: policyMax } = getPolicyDateBounds(policy);
                    const isCLFullDay =
                      isCapTrackedLeave &&
                      formData.fromDate &&
                      clBalanceForMonth !== null &&
                      clBalanceForMonth >= 0;
                    const maxToDateISO = isCLFullDay && formData.fromDate
                      ? (() => {
                        const d = new Date(formData.fromDate);
                        d.setDate(d.getDate() + Math.max(0, Math.floor(clBalanceForMonth!) - 1));
                        return d.toISOString().split('T')[0];
                      })()
                      : undefined;
                    const payrollPeriodEnd = applyLeavePayrollPeriod?.to;
                    const toMax = earliestIsoDate(policyMax, payrollPeriodEnd, maxToDateISO);
                    const leaveSameDay =
                      applyType === 'leave' &&
                      formData.fromDate &&
                      (!formData.toDate || formData.fromDate === formData.toDate);
                    const leaveMultiDay = applyType === 'leave' && formData.fromDate && !leaveSameDay;
                    const requestedLeaveDays =
                      applyType === 'leave' && formData.fromDate
                        ? getRequestedDays(leaveBoundaryFromForm(formData))
                        : 0;

                    return (
                      <div className="space-y-1.5 sm:space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">From Date *</label>
                            <input
                              type="date"
                              min={fromMin}
                              max={policyMax}
                              value={formData.fromDate}
                              onChange={(e) => {
                                const fromDate = e.target.value;
                                const capped = capToDateToPayrollPeriod(
                                  fromDate,
                                  formData.toDate || fromDate,
                                  payCycleStartDay,
                                  payCycleEndDay
                                );
                                if (capped.adjusted && capped.periodLabel) {
                                  toast.info(
                                    `To date adjusted — leave must stay within payroll period ${capped.periodLabel}.`
                                  );
                                }
                                setFormData({
                                  ...formData,
                                  fromDate,
                                  toDate: capped.toDate,
                                });
                              }}
                              required
                              className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                            {applyType === 'leave' && formData.fromDate && (
                              <LeaveDayPortionControls
                                variant={leaveSameDay ? 'single' : 'start'}
                                isHalf={leaveSameDay ? Boolean(formData.isHalfDay) : Boolean(formData.fromIsHalfDay)}
                                halfDayType={formData.halfDayType}
                                disabled={capLeaveDepleted}
                                onSelectFull={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    isHalfDay: false,
                                    halfDayType: null,
                                    fromIsHalfDay: false,
                                    toIsHalfDay: false,
                                  }))
                                }
                                onSelectHalf={() =>
                                  setFormData((prev) => {
                                    const sd = !prev.toDate || prev.fromDate === prev.toDate;
                                    if (sd) {
                                      return {
                                        ...prev,
                                        isHalfDay: true,
                                        fromIsHalfDay: false,
                                        halfDayType: prev.halfDayType || 'first_half',
                                        toDate: prev.fromDate,
                                      };
                                    }
                                    return { ...prev, isHalfDay: false, fromIsHalfDay: true };
                                  })
                                }
                                onHalfDayTypeChange={(half) =>
                                  setFormData((prev) => ({ ...prev, halfDayType: half }))
                                }
                              />
                            )}
                            {applyLeavePayrollPeriod && (
                              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                Payroll: {applyLeavePayrollPeriod.from} → {applyLeavePayrollPeriod.to}
                              </p>
                            )}
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">To Date *</label>
                            <input
                              type="date"
                              min={formData.fromDate || fromMin}
                              max={toMax}
                              value={formData.toDate}
                              disabled={capLeaveDepleted}
                              onChange={(e) => {
                                let toDate = e.target.value;
                                if (payrollPeriodEnd && toDate > payrollPeriodEnd) {
                                  toDate = payrollPeriodEnd;
                                  toast.info(
                                    applyLeavePayrollPeriod
                                      ? `To date capped to payroll period end (${applyLeavePayrollPeriod.to}).`
                                      : 'To date capped to payroll period end.'
                                  );
                                }
                                if (maxToDateISO && toDate > maxToDateISO) {
                                  toDate = maxToDateISO;
                                  toast.info(
                                    `${selectedLeaveTypeUpper} allowed: up to ${clBalanceForMonth} days; To date capped.`
                                  );
                                }
                                if (policyMax && toDate > policyMax) toDate = policyMax;
                                const crossErr = buildCrossPayrollPeriodLeaveError(
                                  formData.fromDate,
                                  toDate,
                                  payCycleStartDay,
                                  payCycleEndDay
                                );
                                if (crossErr) {
                                  toast.error(crossErr);
                                  return;
                                }
                                setFormData({ ...formData, toDate });
                              }}
                              required
                              className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                            {leaveMultiDay && (
                              <LeaveDayPortionControls
                                variant="end"
                                isHalf={Boolean(formData.toIsHalfDay)}
                                disabled={capLeaveDepleted}
                                onSelectFull={() => setFormData((prev) => ({ ...prev, toIsHalfDay: false }))}
                                onSelectHalf={() => setFormData((prev) => ({ ...prev, toIsHalfDay: true }))}
                              />
                            )}
                            {isCLFullDay && maxToDateISO && formData.toDate > maxToDateISO && (
                              <p className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                                Max {clBalanceForMonth} days for {selectedLeaveTypeUpper}.
                              </p>
                            )}
                          </div>
                        </div>
                        {applyType === 'leave' && formData.fromDate && (
                          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Total leave: <span className="text-slate-900 dark:text-white">{requestedLeaveDays}</span> day
                            {requestedLeaveDays !== 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    );
                  })()
                )}

                {/* Holiday Indicator for OD */}
                {applyType === 'od' && holidayInfo && holidayInfo.isHolidayOrWeekOff && (
                  <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border border-indigo-200 dark:border-indigo-800/50 animate-in fade-in zoom-in duration-300">
                    <div className="flex items-start gap-2.5 sm:gap-3">
                      <div className="p-1.5 sm:p-2 rounded-lg bg-indigo-500 text-white shadow-md shadow-indigo-500/20 shrink-0">
                        <Star className="w-4 h-4 fill-current" />
                      </div>
                      <div>
                        <p className="text-xs font-black text-indigo-900 dark:text-indigo-100 uppercase tracking-tight">Premium Reward</p>
                        <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 leading-snug font-medium mt-0.5">
                          {holidayInfo.message}. Selected day is a holiday/week-off so this OD contributes to compensatory off.
                        </p>
                        {holidayInfo.hasPunches && holidayInfo.suggestedOdTypeExtended && (
                          <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 font-semibold mt-1">
                            Biometric / attendance: ~{holidayInfo.totalWorkingHours != null ? `${Number(holidayInfo.totalWorkingHours).toFixed(1)}h worked` : 'punches found'}.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {(formData.fromDate === formData.toDate || !formData.toDate) &&
                  (approvedRecordsInfo?.hasLeave ||
                    approvedRecordsInfo?.hasOD ||
                    approvedRecordsInfo?.attendanceInfo?.hasAttendance ||
                    (applyType === 'od' &&
                      formData.odType_extended === 'hours' &&
                      formData.odStartTime &&
                      formData.odEndTime)) && (
                    <LeaveApplyDateCheckBanner
                      info={approvedRecordsInfo}
                      applyType={applyType}
                      isHalfDay={
                        applyType === 'leave'
                          ? Boolean(formData.isHalfDay)
                          : formData.odType_extended === 'half_day' || Boolean(formData.isHalfDay)
                      }
                      halfDayType={formData.halfDayType || null}
                      odType_extended={
                        applyType === 'od'
                          ? (formData.odType_extended as 'full_day' | 'half_day' | 'hours' | null)
                          : undefined
                      }
                      odStartTime={formData.odStartTime || undefined}
                      odEndTime={formData.odEndTime || undefined}
                      onApplyHalfDaySuggestion={applyHalfDaySuggestion}
                      onFocusHalfDayControls={focusHalfDayControls}
                      onApplyHoursOdSuggestion={applyHoursOdSuggestion}
                    />
                  )}

                {/* Hour-Based OD - Time Pickers */}
                {applyType === 'od' && formData.odType_extended === 'hours' && (
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                    <div>
                      <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Start Time *</label>
                      <input
                        type="time"
                        value={formData.odStartTime || ''}
                        onChange={(e) => setFormData({ ...formData, odStartTime: e.target.value })}
                        required
                        className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">End Time *</label>
                      <input
                        type="time"
                        value={formData.odEndTime || ''}
                        onChange={(e) => setFormData({ ...formData, odEndTime: e.target.value })}
                        required
                        className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                    {formData.odStartTime && formData.odEndTime && (
                      <div className="col-span-2 p-2.5 sm:p-3 rounded-lg bg-white dark:bg-slate-800 border border-fuchsia-200 dark:border-fuchsia-700 space-y-1.5 text-xs">
                        {(() => {
                          const [startH, startM] = formData.odStartTime!.split(':').map(Number);
                          const [endH, endM] = formData.odEndTime!.split(':').map(Number);
                          const startMin = startH * 60 + startM;
                          const endMin = endH * 60 + endM;

                          if (startMin >= endMin) {
                            return <p className="text-xs font-medium text-red-600 dark:text-red-400">End time must be after start time</p>;
                          }

                          const durationMin = endMin - startMin;
                          if (durationMin > 480) {
                            return <p className="text-xs font-medium text-red-600 dark:text-red-400">Maximum duration is 8 hours</p>;
                          }

                          const credit = computeHoursOdCredit({
                            odStartTime: formData.odStartTime!,
                            odEndTime: formData.odEndTime!,
                            shiftStartTime: approvedRecordsInfo?.attendanceInfo?.shiftStartTime,
                            shiftEndTime: approvedRecordsInfo?.attendanceInfo?.shiftEndTime,
                            punchInTime: approvedRecordsInfo?.attendanceInfo?.punchInTime,
                            punchOutTime: approvedRecordsInfo?.attendanceInfo?.punchOutTime,
                          });

                          return (
                            <>
                              <p className="text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-300">
                                Requested: {formatMinsAsHm(durationMin)} · Credit: {formatMinsAsHm(credit.creditableMinutes)}
                              </p>
                              {credit.fullyCoveredByPunches && (
                                <p className="text-xs text-red-600 dark:text-red-400">
                                  Fully covered by punches — no gap to credit.
                                </p>
                              )}
                              {credit.suggestedGaps.length > 0 && credit.fullyCoveredByPunches && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  {credit.suggestedGaps.map((gap) => (
                                    <button
                                      key={gap.kind}
                                      type="button"
                                      onClick={() => applyHoursOdSuggestion(gap.startTime, gap.endTime)}
                                      className="text-[11px] font-semibold rounded-md px-2 py-1 bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/40 dark:text-fuchsia-200"
                                    >
                                      Use {gap.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {applyType === 'od' && formData.odType_extended === 'half_day' && (
                  <div
                    ref={halfDayControlsRef}
                    id="leave-apply-half-day-controls"
                    className="flex flex-wrap items-center gap-2.5 rounded-lg sm:rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-700 dark:bg-slate-800/40 text-xs"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Select half</span>
                    <select
                      value={formData.halfDayType || 'first_half'}
                      onChange={(e) => setFormData({ ...formData, halfDayType: e.target.value as any })}
                      className="rounded-lg border-2 border-blue-300 bg-white px-2.5 py-1 text-xs font-semibold dark:border-blue-600 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value="first_half">First Half</option>
                      <option value="second_half">Second Half</option>
                    </select>
                  </div>
                )}

                {/* Purpose */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Purpose *</label>
                  <textarea
                    value={formData.purpose}
                    onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
                    required
                    rows={2}
                    className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    placeholder="Reason..."
                  />
                </div>

                {/* OD Specific - Place & Evidence */}
                {applyType === 'od' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Place to Visit *</label>
                      <input
                        type="text"
                        value={formData.placeVisited}
                        onChange={(e) => setFormData({ ...formData, placeVisited: e.target.value })}
                        required
                        className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        placeholder="Location"
                      />
                    </div>

                    <LocationPhotoCapture
                      required
                      label="Photo Evidence"
                      allowDeviceFileUpload={canOdUploadFromDevice(currentUser)}
                      onCapture={(loc, photo) => {
                        setOdInEvidenceFile(photo.file);
                        setOdInLocationData(loc);
                        setOdInPhotoFromDeviceFile(!!photo.photoFromDeviceFile);
                        (photo.file as any).exifLocation = photo.exifLocation;
                        (photo.file as any).exifDateTime = photo.exifDateTime;
                      }}
                      onClear={() => {
                        setOdInEvidenceFile(null);
                        setOdInLocationData(null);
                        setOdInPhotoFromDeviceFile(false);
                      }}
                    />
                  </div>
                )}

                {/* Contact Number */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Contact Number *</label>
                  <input
                    type="tel"
                    value={formData.contactNumber}
                    onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
                    required
                    className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Remarks */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={formData.remarks}
                    onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                    className="w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {applyDateBlocked && (
                  <div className={`mt-3 rounded-lg sm:rounded-xl border px-3.5 py-2.5 text-xs ${
                    applyDateCheckState?.variant === 'error'
                      ? (canOdUploadFromDevice(currentUser) && applyType === 'od' && !applyDateCheckState?.dateFullyCovered
                          ? 'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200'
                          : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200')
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200'
                  }`}>
                    <div className="font-bold flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5">
                        <span>{canOdUploadFromDevice(currentUser) && applyType === 'od' && !applyDateCheckState?.dateFullyCovered ? 'ℹ️' : '⚠️'}</span>
                        <span>
                          {canOdUploadFromDevice(currentUser) && applyType === 'od' && !applyDateCheckState?.dateFullyCovered
                            ? 'Single Punch (File Upload Permission Granted)'
                            : (applyDateCheckState?.headline || (applyDateCheckState?.dateFullyCovered ? 'Date Fully Covered' : 'Application Not Allowed'))}
                        </span>
                      </div>
                      {applyType === 'od' && !canOdUploadFromDevice(currentUser) && (
                        <button
                          type="button"
                          onClick={() => showOdSinglePunchAlert(formData.fromDate)}
                          className="text-[11px] underline font-semibold text-purple-700 dark:text-purple-300 hover:text-purple-900 cursor-pointer"
                        >
                          View Instructions
                        </button>
                      )}
                    </div>
                    <div className="leading-relaxed text-slate-700 dark:text-slate-300">
                      {canOdUploadFromDevice(currentUser) && applyType === 'od' && !applyDateCheckState?.dateFullyCovered
                        ? 'A single punch is recorded on this date. As an authorized user with file upload permission in User Management, you can proceed to apply OD for this employee.'
                        : (applyDateCheckState?.body || (applyDateCheckState?.dateFullyCovered ? `This date is already complete for both halves. Pick another date if you need to apply ${applyType === 'leave' ? 'leave' : 'OD'}.` : ''))}
                    </div>
                  </div>
                )}
                {capLeaveDepleted && (
                  <div className="mt-3 rounded-lg sm:rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300">
                    No {selectedLeaveTypeUpper} days left for this payroll period. Change the from date or leave type to continue.
                  </div>
                )}
                </div>

                <div className="flex shrink-0 gap-2.5 sm:gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 sm:px-6 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
                  <button
                    type="button"
                    onClick={() => setShowApplyDialog(false)}
                    className="flex-1 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-slate-700 bg-slate-100 rounded-lg sm:rounded-xl hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 active:scale-95 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      loading ||
                      !isFormValid() ||
                      capLeaveDepleted ||
                      (applyDateBlocked && !(canOdUploadFromDevice(currentUser) && applyType === 'od' && !applyDateCheckState?.dateFullyCovered))
                    }
                    className={`flex-1 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white rounded-lg sm:rounded-xl transition-all ${(loading ||
                      !isFormValid() ||
                      capLeaveDepleted ||
                      applyDateBlocked)
                      ? 'opacity-40 cursor-not-allowed grayscale'
                      : 'opacity-100 hover:scale-[1.02] active:scale-95 shadow-lg shadow-blue-500/20'
                      } ${applyType === 'leave' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-purple-600 hover:bg-purple-700 shadow-purple-500/20'}`}
                  >
                    {loading ? (
                      <div className="flex items-center justify-center gap-2">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        <span>{loadingMessage || 'Submitting...'}</span>
                      </div>
                    ) : `Apply ${applyType === 'leave' ? 'Leave' : 'OD'}`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Detail Dialog */}
        {
          showDetailDialog && selectedItem && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overscroll-contain px-2 py-3 sm:px-4 sm:py-6">
              <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setShowDetailDialog(false)} />
              <div className="relative z-[101] my-auto flex h-auto min-h-0 w-full max-w-4xl max-h-[min(84dvh,calc(100dvh-5rem))] sm:max-h-[min(90dvh,calc(100dvh-2rem))] flex-col overflow-hidden rounded-2xl sm:rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-white/20 dark:border-slate-800 shadow-2xl animate-in zoom-in-95 duration-300">
                {/* Header */}
                <div className={`relative shrink-0 w-full min-w-0 overflow-hidden rounded-t-3xl ${
                  detailType === 'leave'
                    ? 'bg-indigo-700 border-b border-white/10'
                    : 'bg-gradient-to-r from-slate-50 to-indigo-50/50 dark:from-slate-850 dark:to-slate-900/40 border-b border-slate-200 dark:border-slate-800'
                  }`}>
                  <div className="absolute inset-0 bg-gradient-to-r from-white/5 via-transparent to-indigo-600/10 pointer-events-none" />

                  <div className="relative z-10 px-6 py-4 sm:px-8 sm:py-5">
                    {detailType === 'leave' ? (
                      <div className="flex items-center justify-between text-white">
                        <div className="flex items-center gap-3.5">
                          <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center backdrop-blur-md text-white shadow-md">
                            <Calendar className="w-5 h-5 text-blue-200" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h2 className="text-base sm:text-lg font-semibold tracking-wide text-white">Leave Application Details</h2>
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider bg-white/15 text-white border border-white/20 backdrop-blur-md">Leave</span>
                            </div>
                            <p className="text-xs text-white/70 font-normal mt-0.5">
                              Employee leave request record &amp; workflow status · Applied by {(selectedItem as LeaveApplication).appliedBy?.name || 'Self'}
                            </p>
                          </div>
                        </div>
                        <button type="button" onClick={() => setShowDetailDialog(false)}
                          className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/25 active:scale-95 flex items-center justify-center transition-all border border-white/20 text-white/90 hover:text-white shadow-sm" aria-label="Close">
                          <X className="w-4.5 h-4.5" />
                        </button>
                      </div>
                    ) : (
                      /* OD Header: employee details */
                      <div className="flex items-center justify-between gap-3 text-slate-900 dark:text-white">
                        {/* Left: Avatar + Employee Info */}
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-850/80 text-indigo-700 dark:text-indigo-300 font-bold text-base shadow-sm">
                            {String(
                              selectedItem!.employeeId?.employee_name ||
                              (selectedItem!.employeeId as any)?.first_name ||
                              selectedItem!.emp_no || 'E'
                            ).charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                              {selectedItem!.employeeId?.employee_name ||
                                `${(selectedItem!.employeeId as any)?.first_name || ''} ${(selectedItem!.employeeId as any)?.last_name || ''}`.trim() ||
                                selectedItem!.emp_no || '—'}
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
                              {[selectedItem!.employeeId?.emp_no ?? selectedItem!.emp_no, getItemDesignationName(selectedItem)].filter(Boolean).join(' · ')}
                              {selectedItem!.department?.name && ` · ${selectedItem!.department.name}`}
                              {(selectedItem!.appliedAt || (selectedItem as any).createdAt) && ` · Applied ${new Date(selectedItem!.appliedAt || (selectedItem as any).createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`}
                              {` · Applied by: ${(selectedItem as any).assignedBy?.name || (selectedItem as any).appliedBy?.name || ((selectedItem as any).appliedBy == null ? 'System' : 'Self')}`}
                            </p>
                          </div>
                        </div>
                        {/* Right: Status badge + OD badge + Edit button */}
                        <div className="flex items-center gap-2.5 shrink-0 self-start">
                          <span className={`inline-flex items-center gap-1.5 px-4.5 py-1.5 rounded-full text-sm font-extrabold border shadow-sm ${getStatusColor(selectedItem!.status)}`}>
                            {formatLeaveLbl(selectedItem!.status)}
                          </span>
                          <span className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-black uppercase tracking-widest bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0 shadow-sm">
                            OD
                          </span>
                          {['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser?.role || '') && !['rejected', 'cancelled'].includes(selectedItem!.status) && (
                            <button
                              type="button"
                              onClick={() => {
                                const item = selectedItem as any;
                                const initialType = item?.odType_extended || (item?.isHalfDay ? 'half_day' : 'full_day');
                                setEditFormData({
                                  ...item,
                                  odType_extended: initialType,
                                  isHalfDay: initialType === 'half_day',
                                  fromDate: formatDateForInput(item?.fromDate),
                                  toDate: formatDateForInput(item?.toDate),
                                });
                                setShowEditDialog(true);
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all hover:scale-105 active:scale-95 shadow-sm flex items-center gap-1.5 shrink-0"
                              title="Edit OD Request"
                            >
                              <Edit className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

              {/* Content */}
              <div className={`min-h-0 flex-1 overflow-y-auto overscroll-y-contain ${detailType === 'od' ? 'p-4 sm:p-5 md:p-6 space-y-4' : 'p-4 sm:p-6 md:p-8 space-y-6 sm:space-y-8'}`}>
                {(() => {
                  const punchDetails = isCoEligibleOdForPunchDisplay(selectedItem as any) ? getOdDisplayPunchTimings(selectedItem as any) : null;
                  // 1. Employee Header
                  const employeeHeader = (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60">
                        <div className="flex items-center gap-3 flex-wrap min-w-0">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-sm">
                            {String(
                              selectedItem!.employeeId?.employee_name ||
                                (selectedItem!.employeeId as any)?.first_name ||
                                selectedItem!.emp_no ||
                                'E'
                            )
                              .charAt(0)
                              .toUpperCase()}
                          </div>
                          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                            <h3 className="font-semibold text-slate-900 dark:text-white text-base truncate">
                              {selectedItem!.employeeId?.employee_name || selectedItem!.emp_no || '—'}
                            </h3>
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                              {[selectedItem!.employeeId?.emp_no ?? selectedItem!.emp_no, getItemDesignationName(selectedItem)].filter(Boolean).join(' · ')}
                            </span>
                            {selectedItem!.department?.name && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
                                {selectedItem!.department.name}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 flex-wrap">
                          <span className={`px-3 py-1 rounded-xl text-xs font-semibold uppercase tracking-wider border ${getStatusColor(selectedItem!.status)}`}>
                            {formatLeaveLbl(selectedItem!.status)}
                          </span>
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium text-xs">
                            <Clock3 className="w-3.5 h-3.5 text-slate-400" />
                            Applied {formatDate((selectedItem! as any).createdAt || selectedItem!.appliedAt)}
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium text-xs bg-slate-100 dark:bg-slate-700/60 px-2.5 py-1 rounded-lg">
                            <span className="text-slate-400 uppercase text-[10px] font-bold">Applied By:</span>
                            <span className="font-semibold">{(selectedItem as LeaveApplication).appliedBy?.name || 'Self'}</span>
                          </div>
                        </div>
                      </div>
                    );

                    // 2. Stats Grid
                    const statsGrid = detailType === 'leave' && (() => {
                      const leave = selectedItem! as LeaveApplication;
                      const ld = getLeaveDetailDisplay({
                        fromDate: leave.fromDate,
                        toDate: leave.toDate,
                        numberOfDays: leave.numberOfDays,
                        isHalfDay: leave.isHalfDay,
                        halfDayType: leave.halfDayType as 'first_half' | 'second_half' | null,
                        fromIsHalfDay: leave.fromIsHalfDay,
                        fromHalfDayType: leave.fromHalfDayType as 'first_half' | 'second_half' | null,
                        toIsHalfDay: leave.toIsHalfDay,
                        toHalfDayType: leave.toHalfDayType as 'first_half' | 'second_half' | null,
                      });
                      return (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 dark:bg-slate-700/30 p-4 sm:p-6 rounded-xl">
                          <div className="space-y-1">
                            <p className="text-[10px] sm:text-xs uppercase font-bold text-slate-400 tracking-wider">Type</p>
                            <p className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white truncate" title={leave.leaveType}>
                              {(leave.leaveType || '').replace('_', ' ')}
                            </p>
                          </div>
                          <div className="space-y-1">
                            <p className="text-[10px] sm:text-xs uppercase font-bold text-slate-400 tracking-wider">Duration</p>
                            <p className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white">{ld.durationText}</p>
                            {ld.durationNote && (
                              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{ld.durationNote}</p>
                            )}
                          </div>
                          <div className="space-y-1">
                            <p className="text-[10px] sm:text-xs uppercase font-bold text-slate-400 tracking-wider">From</p>
                            <p className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white">{formatDate(leave.fromDate)}</p>
                            <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">{ld.fromPortion}</p>
                          </div>
                          <div className="space-y-1">
                            <p className="text-[10px] sm:text-xs uppercase font-bold text-slate-400 tracking-wider">To</p>
                            <p className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white">{formatDate(leave.toDate)}</p>
                            <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">{ld.toPortion}</p>
                          </div>
                        </div>
                      );
                    })();

                    // 3. Purpose Card
                    const purposeCard = detailType === 'leave' && (
                      <div className="space-y-6">
                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 rounded-xl">
                          <p className="text-[10px] sm:text-xs uppercase font-bold text-slate-400 mb-2 tracking-wider">Purpose / Reason</p>
                          <p className="text-[13px] sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                            {selectedItem!.purpose || 'No purpose specified'}
                          </p>
                        </div>

                        {selectedItem!.contactNumber && (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-[13px] sm:text-sm text-slate-700 dark:text-slate-300 px-2 mt-2">
                            <span className="font-bold text-[10px] sm:text-xs uppercase text-slate-400 tracking-wider sm:min-w-20">Contact:</span>
                            <span className="font-medium text-slate-900 dark:text-white break-all">{selectedItem!.contactNumber}</span>
                          </div>
                        )}
                      </div>
                    );

                    // 4. Split Breakdown
                    const splitBreakdown = detailType === 'leave' && (selectedItem as LeaveApplication)?.splits && (selectedItem as LeaveApplication).splits!.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
                        <button
                          onClick={() => setIsBreakdownExpanded(!isBreakdownExpanded)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-700/30 text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest"
                        >
                          <span>Breakdown ({((selectedItem as LeaveApplication).splitSummary as LeaveSplitSummary)?.approvedDays ?? 0}/{(selectedItem as LeaveApplication).numberOfDays} Approved)</span>
                          <svg
                            className={`w-4 h-4 text-slate-500 transition-transform duration-300 ${isBreakdownExpanded ? 'rotate-180' : ''}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                        {isBreakdownExpanded && (
                          <div className="divide-y divide-slate-100 dark:divide-slate-700 max-h-40 overflow-y-auto">
                            {(selectedItem as LeaveApplication).splits!.map((split, idx) => (
                              <div key={idx} className="flex justify-between px-4 py-2.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-700 dark:text-slate-300">{formatDate(split.date)}</span>
                                  {split.isHalfDay && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 uppercase font-black">
                                      {split.halfDayType === 'first_half' ? '1st' : '2nd'}
                                    </span>
                                  )}
                                </div>
                                <span className={`capitalize font-bold ${split.status === 'approved' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{split.status}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );

                    // 5. Split Editor
                    const splitEditor = detailType === 'leave' && currentUser?.role !== 'employee' && !['rejected', 'cancelled'].includes(selectedItem.status) && (
                      <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/50 p-6 border border-slate-200 dark:border-slate-700 space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-black text-slate-400 uppercase tracking-widest">Split & Decision</p>
                            <p className="text-[10px] text-slate-500 font-medium uppercase tracking-tight mt-1">Manage individual day approvals</p>
                          </div>
                          <label className="flex items-center gap-3 cursor-pointer group">
                            <input
                              type="checkbox"
                              checked={splitMode}
                              onChange={(e) => {
                                const enable = e.target.checked;
                                setSplitMode(enable);
                                if (enable && splitDrafts.length === 0 && detailType === 'leave' && selectedItem) {
                                  setSplitDrafts(buildInitialSplits(selectedItem as LeaveApplication));
                                }
                                if (!enable) {
                                  setSplitWarnings([]);
                                  setSplitErrors([]);
                                }
                              }}
                              className="w-5 h-5 rounded-lg border-2 border-slate-300 text-blue-600 focus:ring-blue-500 transition-all group-hover:border-blue-400"
                            />
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">Enable Split</span>
                          </label>
                        </div>

                        {splitMode && (
                          <div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-4">
                            <div className="flex flex-wrap gap-3 p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 shadow-sm">
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-black text-slate-400">Total</span>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{(selectedItem as LeaveApplication).numberOfDays}d</span>
                              </div>
                              <div className="w-px h-6 bg-slate-100 dark:bg-slate-700" />
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-black text-green-500">Approved</span>
                                <span className="text-xs font-bold text-green-600 dark:text-green-400">{splitDrafts.filter(s => s.status === 'approved').reduce((sum, s) => sum + (s.isHalfDay ? 0.5 : 1), 0)}d</span>
                              </div>
                              <div className="w-px h-6 bg-slate-100 dark:bg-slate-700" />
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-black text-red-500">Rejected</span>
                                <span className="text-xs font-bold text-red-600 dark:text-red-400">{splitDrafts.filter(s => s.status === 'rejected').reduce((sum, s) => sum + (s.isHalfDay ? 0.5 : 1), 0)}d</span>
                              </div>
                            </div>

                            {splitErrors.length > 0 && (
                              <div className="rounded-xl border border-red-200 bg-red-50/50 px-4 py-3 text-[11px] font-bold text-red-600 animate-pulse">
                                {splitErrors.map((msg, idx) => (
                                  <div key={idx} className="flex items-center gap-2">
                                    <div className="w-1 h-1 rounded-full bg-red-500" />
                                    {msg}
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700">
                              {splitDrafts.map((split, idx) => (
                                <div key={`${split.date}-${idx}`} className="group flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 bg-white dark:bg-slate-800 hover:border-blue-400/50 transition-all">
                                  <div className="flex items-center gap-3">
                                    <div className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">{formatDate(split.date)}</div>
                                    <label className="flex items-center gap-2 text-[10px] font-black uppercase text-slate-500 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={split.isHalfDay || false}
                                        onChange={(e) => updateSplitDraft(idx, { isHalfDay: e.target.checked })}
                                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      Half
                                    </label>
                                    {split.isHalfDay && (
                                      <select
                                        value={split.halfDayType || 'first_half'}
                                        onChange={(e) => updateSplitDraft(idx, { halfDayType: e.target.value as any })}
                                        className="text-[10px] font-bold h-7 rounded-lg border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white outline-none focus:border-blue-400"
                                      >
                                        <option value="first_half">1st Half</option>
                                        <option value="second_half">2nd Half</option>
                                      </select>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2 ml-auto">
                                    <select
                                      value={split.leaveType}
                                      onChange={(e) => updateSplitDraft(idx, { leaveType: e.target.value })}
                                      className="text-[10px] font-bold h-8 rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white outline-none focus:border-blue-400"
                                    >
                                      <option value="">Select Type</option>
                                      {leaveTypes.map((lt) => {
                                        const v = leaveOdTypeOptionKey(lt);
                                        if (!v) return null;
                                        return (
                                          <option key={v} value={v}>
                                            {leaveOdTypeOptionLabel(lt)}
                                          </option>
                                        );
                                      })}
                                    </select>
                                    <select
                                      value={split.status}
                                      onChange={(e) => updateSplitDraft(idx, { status: e.target.value as 'approved' | 'rejected' })}
                                      className={`text-[10px] font-black h-8 rounded-lg border px-2 outline-none uppercase tracking-wider ${split.status === 'approved'
                                        ? 'border-green-200 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800'
                                        : 'border-red-200 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'
                                        }`}
                                    >
                                      <option value="approved">Approve</option>
                                      <option value="rejected">Reject</option>
                                    </select>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="flex gap-2 pt-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  setSplitSaving(true);
                                  await validateSplitsForLeave();
                                  setSplitSaving(false);
                                }}
                                className="flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 transition-colors"
                              >
                                {splitSaving ? 'Validating...' : 'Validate'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  setSplitSaving(true);
                                  const saved = await saveSplits();
                                  if (saved) {
                                    toast.success('Splits updated');
                                    const res = await api.getLeave((selectedItem as LeaveApplication)._id);
                                    if (res?.success) {
                                      setSelectedItem(res.data);
                                      setSplitDrafts(buildInitialSplits(res.data));
                                    }
                                  }
                                  setSplitSaving(false);
                                }}
                                className="flex-[2] py-2 text-[10px] font-black uppercase tracking-widest rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-500/20 hover:bg-blue-700 transition-all active:scale-[0.98]"
                              >
                                {splitSaving ? 'Saving...' : 'Apply Splits'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );

                    // 6. Attendance Preview
                    const attendancePreview = detailType === 'leave' && (
                      <LeaveDetailAttendancePreview
                        preview={leaveAttendancePreview}
                        loading={leaveAttendancePreviewLoading}
                        error={leaveAttendancePreviewError}
                        className="mb-4"
                      />
                    );

                    // 7. Timeline
                    const timeline = ((selectedItem as any).workflow?.approvalChain?.length > 0) && (
                      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 rounded-xl overflow-hidden scrollbar-hide">
                        <p className="text-xs uppercase font-bold text-slate-400 mb-4 tracking-wider">Approval Timeline</p>
                        <div className="mb-6">
                          <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase mb-1">
                            <span>{((selectedItem as any).workflow.approvalChain as any[]).filter((s: any) => s.status === 'approved').length} of {((selectedItem as any).workflow.approvalChain as any[]).length} approved</span>
                          </div>
                          <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-green-500 to-green-600 transition-all duration-300"
                              style={{ width: `${(((selectedItem as any).workflow.approvalChain as any[]).filter((s: any) => s.status === 'approved').length / ((selectedItem as any).workflow.approvalChain as any[]).length) * 100}%` }}
                            />
                          </div>
                        </div>
                        <div className="relative flex flex-col sm:flex-row items-start justify-between gap-6 sm:gap-4 pt-2">
                          {/* Horizontal line for desktop, vertical line for mobile */}
                          <div className="absolute top-[12px] left-3.5 right-3.5 hidden sm:block h-0.5 bg-slate-200 dark:bg-slate-700 z-0" />
                          <div className="absolute top-[12px] bottom-0 left-[12px] sm:hidden w-0.5 bg-slate-200 dark:bg-slate-700 z-0" />

                          {((selectedItem as any).workflow.approvalChain as any[]).map((step: any, idx: number) => {
                            const stepRole = step.role || step.stepRole || 'step';
                            const label = step.label || `${stepRole.replace('_', ' ')}`;
                            const isApproved = step.status === 'approved';
                            const isRejected = step.status === 'rejected';
                            const isPending = step.status === 'pending';
                            const nextRole = (selectedItem as any).workflow?.nextApproverRole || (selectedItem as any).workflow?.nextApprover;
                            const isCurrent = isPending && (String(nextRole || '').toLowerCase() === String(stepRole).toLowerCase());
                            const nodeColor = isApproved ? 'bg-green-500 ring-4 ring-green-200 dark:ring-green-900/50' : isRejected ? 'bg-red-500 ring-4 ring-red-200 dark:ring-red-900/50' : isCurrent ? 'bg-blue-500 ring-4 ring-blue-200 dark:ring-blue-900/50' : 'bg-slate-300 dark:bg-slate-600';
                            return (
                              <div key={idx} className="relative flex sm:flex-col items-center gap-3 sm:gap-2 flex-1 w-full text-left sm:text-center z-10">
                                {/* Node Dot */}
                                <div className={`relative h-6 w-6 rounded-full flex items-center justify-center ${nodeColor} border-2 border-white dark:border-slate-900 shadow-sm shrink-0`}>
                                  {isApproved ? (
                                    <span className="text-[10px] text-white font-bold">✓</span>
                                  ) : isRejected ? (
                                    <span className="text-[10px] text-white font-bold">✗</span>
                                  ) : isCurrent ? (
                                    <span className="text-[10px] text-white font-bold">⏳</span>
                                  ) : (
                                    <span className="text-[8px] text-white font-bold">{idx + 1}</span>
                                  )}
                                </div>

                                {/* Details container */}
                                <div className="flex flex-col sm:items-center">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white capitalize">{label}</span>
                                  {isApproved && <span className="text-[9px] font-black tracking-wider text-green-600 dark:text-green-400 uppercase mt-0.5">Approved</span>}
                                  {isRejected && <span className="text-[9px] font-black tracking-wider text-red-600 dark:text-red-400 uppercase mt-0.5">Rejected</span>}
                                  {isCurrent && <span className="text-[9px] font-black tracking-wider text-blue-600 dark:text-blue-400 uppercase mt-0.5">Active</span>}
                                  {isPending && !isCurrent && <span className="text-[9px] font-black tracking-wider text-slate-400 uppercase mt-0.5">Pending</span>}

                                  {(isApproved || isRejected) && (
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight sm:max-w-[150px]">
                                      <span className="font-semibold">{step.actionByName || 'Approver'}</span>
                                      {step.updatedAt && (
                                        <span className="block text-[9px] opacity-75">
                                          {new Date(step.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                        </span>
                                      )}
                                    </p>
                                  )}
                                  {(isApproved || isRejected) && step.comments && (
                                    <p className="text-[10px] text-slate-400 italic mt-1 leading-tight sm:max-w-[140px] truncate" title={step.comments}>
                                      "{step.comments}"
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );

                    // 8. Change History
                    const changeHistory = selectedItem.changeHistory && selectedItem.changeHistory.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
                        <button
                          onClick={() => setIsChangeHistoryExpanded(!isChangeHistoryExpanded)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
                        >
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-widest">
                            Edit History ({selectedItem.changeHistory.length})
                          </span>
                          <svg
                            className={`w-4 h-4 text-slate-500 transition-transform duration-300 ${isChangeHistoryExpanded ? 'rotate-180' : ''}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                        {isChangeHistoryExpanded && (
                          <div className="p-4 space-y-4 bg-white dark:bg-slate-900 max-h-[300px] overflow-y-auto">
                            {selectedItem.changeHistory.map((change: any, idx: number) => {
                              const formatValue = (value: any) => {
                                if (value === null || value === undefined) return 'N/A';
                                if (typeof value === 'boolean') return value ? 'Yes' : 'No';
                                if (typeof value === 'object') {
                                  if (value.address) return String(value.address);
                                  if (value.geoLocation?.address) return String(value.geoLocation.address);
                                  if (value.photoEvidence?.url || value.url) return 'Photo evidence';
                                  if (value.latitude != null && value.longitude != null) return `${value.latitude}, ${value.longitude}`;
                                  try {
                                    return JSON.stringify(value);
                                  } catch {
                                    return 'Updated';
                                  }
                                }
                                const str = String(value);
                                if (str.includes('T') || (str.includes('-') && str.length > 10)) {
                                  try {
                                    const date = new Date(str);
                                    if (!isNaN(date.getTime())) {
                                      return date.toLocaleDateString('en-IN', {
                                        day: '2-digit',
                                        month: 'short',
                                        year: 'numeric',
                                      });
                                    }
                                  } catch (e) { }
                                }
                                return str;
                              };

                              const fieldName = change.field.replace(/([A-Z])/g, ' $1').trim().toUpperCase();
                              const oldValue = formatValue(change.originalValue);
                              const newValue = formatValue(change.newValue);

                              return (
                                <div key={idx} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 hover:shadow-sm transition-shadow">
                                  <div className="flex items-start justify-between mb-2">
                                    <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/30 text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
                                      {fieldName}
                                    </span>
                                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      {new Date(change.modifiedAt).toLocaleString('en-IN', {
                                        day: '2-digit',
                                        month: '2-digit',
                                        year: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
                                    <span className="text-slate-400 line-through truncate max-w-[120px]">{oldValue}</span>
                                    <svg className="w-3 h-3 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" /></svg>
                                    <span className="text-green-600 dark:text-green-400 font-bold truncate max-w-[120px]">{newValue}</span>
                                  </div>
                                  {change.modifiedByName && (
                                    <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                                      <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                                      <span>By {change.modifiedByName}</span>
                                      {change.modifiedByRole && <span className="px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[9px] uppercase font-bold">{change.modifiedByRole}</span>}
                                    </div>
                                  )}
                                  {change.reason && (
                                    <p className="mt-2 text-[10px] text-slate-500 italic leading-relaxed border-t border-slate-100 dark:border-slate-700 pt-2">
                                      Reason: {change.reason}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );

                    // 9. Revoke Actions
                    const revokeActions = (
                      <div className="flex flex-col gap-3">
                        {canRevoke && currentUser?.role !== 'employee' && (
                          <div className="flex flex-col gap-3 p-4 bg-orange-50 dark:bg-orange-900/20 border border-orange-100 dark:border-orange-800/50 rounded-xl">
                            <div className="flex items-center gap-2 mb-1">
                              <RotateCw className="w-4 h-4 text-orange-500" />
                              <span className="text-xs font-bold text-orange-700 dark:text-orange-400 uppercase tracking-wider">Revoke Action</span>
                            </div>
                            <p className="text-[10px] text-orange-600 dark:text-orange-500 leading-relaxed mb-1">
                              You can revert the last approval or rejection. This will return the request to its previous state.
                            </p>
                            <div className="flex gap-2">
                              <input
                                value={revokeReason}
                                onChange={(e) => setRevokeReason(e.target.value)}
                                className="flex-1 text-xs border border-orange-200 dark:border-orange-800 rounded-lg px-3 py-2 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 dark:bg-slate-900 dark:text-white"
                                placeholder="Reason for revoking..."
                              />
                              <button
                                onClick={async () => {
                                  if (!revokeReason) return toast.error('Reason required');
                                  try {
                                    const res = detailType === 'leave' ? await api.revokeLeaveApproval(selectedItem._id, revokeReason) : await api.revokeODApproval(selectedItem._id, revokeReason);
                                    if (res.success) {
                                      setShowDetailDialog(false);
                                      loadData();
                                      toast.success('Action revoked and status reverted');
                                    } else {
                                      toast.error(res.error || 'Failed to revoke');
                                    }
                                  } catch (e) { toast.error('An error occurred during revocation'); }
                                }}
                                className="px-4 py-2 bg-orange-500 text-white text-xs font-bold rounded-lg hover:bg-orange-600 transition-colors shadow-sm"
                              >
                                Revoke
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );

                    // Now render layout: 3-col for Leave, single-col for OD
                    return (
                      detailType === 'leave' ? (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                          {/* Left Column - Leave */}
                          <div className="lg:col-span-2 space-y-6">
                            {employeeHeader}
                            {statsGrid}
                            {purposeCard}
                            {splitBreakdown}
                            {splitEditor}
                            {attendancePreview}
                            {revokeActions}
                          </div>
                          {/* Right Column - Leave */}
                          <div className="lg:col-span-1 space-y-6">
                            {timeline}
                            {changeHistory}
                          </div>
                        </div>
                      ) : (
                        /* OD: full-width, timeline at bottom */
                        <div className="space-y-6 max-w-none">
                          <ODDetailCard
                            data={{
                              ...(selectedItem as any),
                              routePolyline: odRoutePolyline,
                              isCOEligible: isCoEligibleOdForPunchDisplay(selectedItem as any),
                              coEligibilityInfo: {
                                isCoEligible: isCoEligibleOdForPunchDisplay(selectedItem as any),
                                punchDetails,
                              },
                              trailPublishMode: odTrailPublishMode,
                            }}
                            onSubmitOutClick={() => setShowOutEvidenceDialog(true)}
                          />
                          {revokeActions}
                          {timeline}
                          {changeHistory}
                        </div>
                      )
                    );
              })()}
            </div>

                <div className="shrink-0 border-t border-slate-200 bg-slate-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] dark:border-slate-700 dark:bg-slate-900 flex flex-col gap-3">
                  {/* Always show recorded consents after approve/reject (and while pending). */}
                  {detailType === 'od' &&
                    Array.isArray((selectedItem as any).authorityConsent) &&
                    (selectedItem as any).authorityConsent.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800/60">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Authority consents recorded
                        </p>
                        {(selectedItem as any)?.durationClassification?.requiresAuthorityDecision && (
                          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                            Shortfall OD
                            {(selectedItem as any).durationClassification.evidenceDurationMinutes != null && (
                              <> · worked {formatOdEvidenceMinutes((selectedItem as any).durationClassification.evidenceDurationMinutes)}</>
                            )}
                            {(selectedItem as any).durationClassification.halfDayMinimumMinutes != null && (
                              <> · half-day min {formatOdEvidenceMinutes((selectedItem as any).durationClassification.halfDayMinimumMinutes)}</>
                            )}
                            {' · final type: '}
                            <span className="font-semibold">
                              {(selectedItem as any).odType_extended === 'full_day'
                                ? 'Full day'
                                : `Half day (${(selectedItem as any).halfDayType === 'second_half' ? '2nd half' : '1st half'})`}
                            </span>
                          </p>
                        )}
                        <ul className="mt-2 space-y-1.5">
                          {(selectedItem as any).authorityConsent.map((c: any, i: number) => (
                            <li key={i} className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
                              <span className="font-semibold">{(c.actionByName || c.actionByRole || 'Approver')}</span>
                              {' '}({String(c.stepRole || c.actionByRole || '').toUpperCase() || 'APPROVER'}) confirmed{' '}
                              <span className="font-bold text-slate-900 dark:text-white">
                                {c.decision === 'full_day' ? 'Full day' : `Half day (${c.halfDayType === 'second_half' ? '2nd half' : '1st half'})`}
                              </span>
                              {c.consented !== false ? ' with consent' : ''}
                              {c.at ? ` · ${new Date(c.at).toLocaleString()}` : ''}
                              {c.comments ? (
                                <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">Note: {c.comments}</div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {detailType === 'od' && (selectedItem as any)?.durationClassification?.requiresAuthorityDecision &&
                    !['approved', 'rejected', 'cancelled'].includes(selectedItem.status) &&
                    canPerformAction(selectedItem, detailType) && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/60 dark:bg-amber-900/20">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                              {(selectedItem as any).isCOEligible || (selectedItem as any).durationClassification?.status === 'authority_required'
                                ? 'Weekly off / Holiday OD — your decision required'
                                : 'Duration shortfall — your decision required'}
                            </p>
                            <p className="mt-1 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                              {(selectedItem as any).durationClassification.employeeMessage ||
                                'This OD did not meet the half-day minimum duration for the assigned shift.'}
                            </p>
                            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                              Worked {formatOdEvidenceMinutes((selectedItem as any).durationClassification.evidenceDurationMinutes)}
                              {(selectedItem as any).durationClassification.halfDayMinimumMinutes != null && (
                                <> · half-day minimum {formatOdEvidenceMinutes((selectedItem as any).durationClassification.halfDayMinimumMinutes)}</>
                              )}
                              {(selectedItem as any).durationClassification.shiftDurationMinutes != null && (
                                <> · shift {formatOdEvidenceMinutes((selectedItem as any).durationClassification.shiftDurationMinutes)}</>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <select
                            value={odAuthorityDecision}
                            onChange={(e) => setOdAuthorityDecision(e.target.value as 'full_day' | 'half_day' | '')}
                            className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium dark:border-amber-700 dark:bg-slate-800 dark:text-white"
                          >
                            <option value="">Select decision…</option>
                            <option value="half_day">Half day OD</option>
                            <option value="full_day">Full day OD</option>
                          </select>
                          {odAuthorityDecision === 'half_day' && (
                            <select
                              value={odAuthorityHalf}
                              onChange={(e) => setOdAuthorityHalf(e.target.value as 'first_half' | 'second_half')}
                              className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium dark:border-amber-700 dark:bg-slate-800 dark:text-white"
                            >
                              <option value="first_half">First half</option>
                              <option value="second_half">Second half</option>
                            </select>
                          )}
                          <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            <input
                              type="checkbox"
                              checked={odAuthorityConsent}
                              onChange={(e) => setOdAuthorityConsent(e.target.checked)}
                            />
                            I consent to this decision
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-amber-700 dark:text-amber-400">
                            <input
                              type="checkbox"
                              checked={odAuthorityAckOverlap}
                              onChange={(e) => setOdAuthorityAckOverlap(e.target.checked)}
                            />
                            Acknowledge attendance overlap (if any)
                          </label>
                        </div>
                      </div>
                    )}

                  <div className="flex flex-col sm:flex-row gap-3 justify-end items-stretch sm:items-center">
                  {selectedItem && isPreviousOrgItem(selectedItem) && (
                    <div className="w-full rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs text-violet-800 dark:border-violet-800/60 dark:bg-violet-950/30 dark:text-violet-200 sm:mr-auto sm:max-w-md">
                      <p className="font-bold uppercase tracking-wide text-[10px] text-violet-600 dark:text-violet-300">
                        Previous org record
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {getPreviousOrgActionHint(selectedItem as unknown as Record<string, unknown>)}
                      </p>
                    </div>
                  )}
                  {!['approved', 'rejected', 'cancelled'].includes(selectedItem.status) && canPerformAction(selectedItem, detailType) && (
                    <>
                      <textarea
                        value={actionComment}
                        onChange={(e) => setActionComment(e.target.value)}
                        placeholder="Add a comment..."
                        rows={1}
                        className="w-full sm:min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-white resize-none"
                      />
                      {['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser?.role || '') && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={
                                isDetailActionBusy() ||
                                (detailType === 'leave' && Boolean(leaveAttendancePreview?.approveBlocked))
                              }
                              title={
                                detailType === 'leave' && leaveAttendancePreview?.approveBlocked
                                  ? 'Approve disabled: attendance is present on every leave day'
                                  : undefined
                              }
                              onClick={() => handleDetailAction('approve')}
                              className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors disabled:opacity-50 disabled:pointer-events-none"
                            >
                              {isDetailActionBusy() ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                              Approve
                            </button>
                            <button type="button" disabled={isDetailActionBusy()} onClick={() => handleDetailAction('reject')} className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors disabled:opacity-50 disabled:pointer-events-none">
                              {isDetailActionBusy() ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                              Reject
                            </button>
                          </div>
                          {detailType === 'leave' && leaveAttendancePreview?.approveBlocked && (
                            <p className="text-[10px] font-medium text-rose-600 dark:text-rose-400">
                              Approve disabled — attendance covers all days. Use Reject.
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {detailType === 'leave' && ['manager', 'hod', 'hr', 'super_admin', 'sub_admin'].includes(currentUser?.role || '') && !['rejected', 'cancelled'].includes(selectedItem.status) && (
                    <button
                      onClick={() => {
                        setEditFormData({
                          ...selectedItem,
                          fromDate: formatDateForInput(selectedItem.fromDate),
                          toDate: formatDateForInput(selectedItem.toDate),
                        });
                        setShowEditDialog(true);
                      }}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors"
                    >
                      Edit
                    </button>
                  )}

                  {((detailType === 'leave' && selectedItem.status === 'pending') ||
                    (detailType === 'od' && ['pending', 'draft'].includes(selectedItem.status))) &&
                    (isSuperAdmin || currentUser?.role === 'sub_admin' ||
                    (selectedItem.employeeId?._id === currentUser?.employeeRef || selectedItem.appliedBy?._id === currentUser?._id || selectedItem.appliedBy === currentUser?._id)) && (
                      <button
                        onClick={() => {
                          handleDeleteRequest(selectedItem._id, detailType);
                        }}
                        className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors"
                      >
                        Delete
                      </button>
                    )}

                  <button
                    onClick={() => {
                      setShowDetailDialog(false);
                      setSelectedItem(null);
                      setIsChangeHistoryExpanded(false);
                    }}
                    className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-lg transition-colors shadow-sm dark:bg-slate-800 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    Close
                  </button>
                  </div>
                </div>
              </div>
            </div>
          )
        }
      </div >


      {
        showOutEvidenceDialog && selectedItem && detailType === 'od' && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto overscroll-contain px-4 py-6 sm:p-4">
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !submittingOutEvidence && setShowOutEvidenceDialog(false)} />
            <div className="relative z-[111] my-auto flex h-auto min-h-0 w-full max-w-lg max-h-[min(92dvh,calc(100dvh-3rem))] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="shrink-0 border-b border-slate-100 px-5 pb-4 pt-5 dark:border-slate-800 sm:px-8 sm:pb-5 sm:pt-8">
                <h3 className="text-lg font-black text-slate-900 dark:text-white sm:text-xl">Submit OD OUT Evidence</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  This will move your OD from Draft to Pending.
                </p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 py-4 sm:px-8 sm:py-5">
                <LocationPhotoCapture
                  required
                  label="OD OUT Photo Evidence"
                  allowDeviceFileUpload={canOdUploadFromDevice(currentUser)}
                  onCapture={(loc, photo) => {
                    setOdOutEvidenceFile(photo.file);
                    setOdOutLocationData(loc);
                    setOdOutPhotoFromDeviceFile(!!photo.photoFromDeviceFile);
                    (photo.file as any).exifLocation = photo.exifLocation;
                    (photo.file as any).exifDateTime = photo.exifDateTime;
                  }}
                  onClear={() => {
                    setOdOutEvidenceFile(null);
                    setOdOutLocationData(null);
                    setOdOutPhotoFromDeviceFile(false);
                  }}
                />
              </div>
              <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-white/95 px-5 py-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-8 sm:py-5 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
                <button
                  type="button"
                  onClick={() => setShowOutEvidenceDialog(false)}
                  disabled={submittingOutEvidence}
                  className="flex-1 rounded-xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitODEndEvidence}
                  disabled={submittingOutEvidence || !odOutEvidenceFile || !odOutLocationData}
                  className="flex-1 rounded-xl bg-purple-600 py-2.5 text-sm font-bold text-white hover:bg-purple-700 disabled:opacity-50"
                >
                  {submittingOutEvidence ? 'Submitting...' : 'Submit OUT'}
                </button>
              </div>
            </div>
          </div>
        )
      }

      {
        showEditDialog && selectedItem && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setShowEditDialog(false)} />
            <div className="relative z-[121] w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-white/20 dark:border-slate-800 shadow-2xl p-6 sm:p-8 animate-in zoom-in-95 duration-300">
              <div className="mb-8">
                <h2 className="text-2xl font-black bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300">
                  Edit {detailType === 'leave' ? 'Leave' : 'OD'} Application
                </h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Modify the existing request details.</p>
              </div>

              <form onSubmit={async (e) => {
                e.preventDefault();
                if (detailType === 'od' && editSinglePunchInfo?.blocked) {
                  showOdSinglePunchAlert(editFormData.fromDate);
                  return;
                }
                try {
                  const user = auth.getUser();

                  if (detailType === 'leave' && editFormData.fromDate) {
                    const crossPeriodErr = buildCrossPayrollPeriodLeaveError(
                      editFormData.fromDate,
                      editFormData.isHalfDay
                        ? editFormData.fromDate
                        : editFormData.toDate || editFormData.fromDate,
                      payCycleStartDay,
                      payCycleEndDay
                    );
                    if (crossPeriodErr) {
                      Swal.fire({ icon: 'error', title: 'Invalid dates', text: crossPeriodErr });
                      return;
                    }
                  }

                  // Clean up data before sending - convert empty strings to null for enum fields
                  const cleanedData: any = {
                    ...editFormData,
                    // Ensure isHalfDay, halfDayType, numberOfDays, and odType_extended are properly synced
                    isHalfDay: detailType === 'od'
                      ? (editFormData.odType_extended === 'half_day')
                      : Boolean(editFormData.isHalfDay),
                    halfDayType: (detailType === 'od' && editFormData.odType_extended === 'half_day') || (detailType === 'leave' && editFormData.isHalfDay)
                      ? (editFormData.halfDayType || 'first_half')
                      : null,
                    odType_extended: detailType === 'od' ? (editFormData.odType_extended || 'full_day') : undefined,
                    numberOfDays: detailType === 'od'
                      ? (editFormData.odType_extended === 'half_day' ? 0.5 : 1)
                      : editFormData.numberOfDays,
                    // For hour-based OD, ensure times are properly set
                    odStartTime: (detailType === 'od' && editFormData.odType_extended === 'hours')
                      ? (editFormData.odStartTime || null)
                      : null,
                    odEndTime: (detailType === 'od' && editFormData.odType_extended === 'hours')
                      ? (editFormData.odEndTime || null)
                      : null,
                    changeReason: `Edited by ${user?.name || 'Admin'}`,
                  };

                  // If Super Admin is changing status, include statusChangeReason
                  if (isSuperAdmin && editFormData.status && editFormData.status !== selectedItem.status) {
                    cleanedData.statusChangeReason = `Status changed from ${selectedItem.status} to ${editFormData.status}`;
                  }

                  const response = detailType === 'leave'
                    ? await api.updateLeave(selectedItem._id, cleanedData)
                    : await api.updateOD(selectedItem._id, cleanedData);

                  if (response.success) {
                    Swal.fire({
                      icon: 'success',
                      title: 'Success!',
                      text: `${detailType === 'leave' ? 'Leave' : 'OD'} updated successfully`,
                      timer: 2000,
                      showConfirmButton: false,
                    });
                    setShowEditDialog(false);
                    setShowDetailDialog(false);
                    setSelectedItem(null);
                    setIsChangeHistoryExpanded(false);
                    loadData();
                  } else {
                    Swal.fire({
                      icon: 'error',
                      title: 'Failed',
                      text: response.error || 'Failed to update',
                    });
                  }
                } catch (err: any) {
                  Swal.fire({
                    icon: 'error',
                    title: 'Error',
                    text: err.message || 'Failed to update',
                  });
                }
              }} className="space-y-4">
                {/* Type */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    {detailType === 'leave' ? 'Leave Type' : 'OD Type'} *
                  </label>
                  <select
                    value={detailType === 'leave' ? editFormData.leaveType : editFormData.odType}
                    onChange={(e) => setEditFormData({
                      ...editFormData,
                      [detailType === 'leave' ? 'leaveType' : 'odType']: e.target.value,
                    })}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Select {detailType === 'leave' ? 'Leave' : 'OD'} Type</option>
                    {(detailType === 'leave' ? leaveTypes : odTypes).map((t: any) => {
                      const v = leaveOdTypeOptionKey(t);
                      if (!v) return null;
                      return (
                        <option key={v} value={v}>
                          {leaveOdTypeOptionLabel(t)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {detailType === 'leave' && isEditCLSelected && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 overflow-hidden">
                    <div className="bg-slate-100/50 dark:bg-slate-800/50 px-4 py-2 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                        Monthly apply cap (this period)
                      </span>
                      {editClCapLoading && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
                    </div>
                    <div className="p-4 space-y-3">
                      {!editFormData.fromDate ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 italic text-center py-2">
                          Set from date to load period limits (same as apply dialog).
                        </p>
                      ) : editClCapLoading ? (
                        <div className="flex flex-col gap-2 py-2">
                          <div className="h-3 w-full bg-slate-200 dark:bg-slate-700 rounded animate-pulse" />
                          <div className="h-3 w-4/5 bg-slate-200 dark:bg-slate-700 rounded animate-pulse" />
                        </div>
                      ) : editClApplyContext && (!editClApplyContext.hasYearDoc || !editClApplyContext.hasSlot) ? (
                        <p className="text-xs text-amber-700 dark:text-amber-300 text-center py-2 bg-amber-50 dark:bg-amber-900/20 rounded-lg">
                          No leave register row for this payroll period yet.
                        </p>
                      ) : editClApplyContext && editClApplyContext.monthlyApplyRemaining != null ? (
                        <>
                          <div className="flex items-center justify-between mb-2 pb-2 border-b border-dashed border-slate-200 dark:border-slate-700">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">
                              Remaining toward cap (after pending + approved)
                            </span>
                            <span className="text-lg font-black text-blue-600 dark:text-blue-400">
                              {Number(editClApplyContext.monthlyApplyRemaining)} days
                            </span>
                          </div>
                          {editClApplyContext.payrollLabel && (
                            <div className="text-[10px] text-slate-500 font-medium">
                              Period: {editClApplyContext.payrollLabel}
                            </div>
                          )}
                          <div className="grid grid-cols-1 gap-2 text-xs">
                            <div className="flex justify-between text-slate-600 dark:text-slate-300">
                              <span>Ceiling (stored)</span>
                              <span className="font-semibold">{editClApplyContext.monthlyApplyCeiling ?? '—'} days</span>
                            </div>
                            {(editClApplyContext.monthlyApplyLocked != null ||
                              editClApplyContext.monthlyApplyApproved != null) && (
                              <div className="flex justify-between text-[10px] text-slate-500 uppercase tracking-tight">
                                <span>
                                  Locked {editClApplyContext.monthlyApplyLocked ?? 0} · approved{' '}
                                  {editClApplyContext.monthlyApplyApproved ?? 0}
                                </span>
                              </div>
                            )}
                            {Number(editClApplyContext.monthlyApplyLocked) > 0 && (
                              <div className="flex items-center gap-1.5 text-[10px] text-orange-600 dark:text-orange-400">
                                <AlertCircle className="w-3 h-3 shrink-0" />
                                <span>Includes in-flight applications in this period.</span>
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 text-center py-2">
                          Could not load apply-period context. Save may still be validated on the server.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Dates */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">From Date *</label>
                    <input
                      type="date"
                      value={editFormData.fromDate}
                      onChange={(e) => {
                        const newFromDate = e.target.value;
                        let newToDate =
                          detailType === 'od' &&
                          (editFormData.odType_extended === 'half_day' || editFormData.odType_extended === 'hours')
                            ? newFromDate
                            : editFormData.toDate;
                        if (detailType === 'leave') {
                          const capped = capToDateToPayrollPeriod(
                            newFromDate,
                            newToDate || newFromDate,
                            payCycleStartDay,
                            payCycleEndDay
                          );
                          newToDate = capped.toDate;
                          if (capped.adjusted && capped.periodLabel) {
                            toast.info(
                              `To date adjusted — leave must stay within payroll period ${capped.periodLabel}.`
                            );
                          }
                        }
                        setEditFormData({ ...editFormData, fromDate: newFromDate, toDate: newToDate });
                      }}
                      required
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 sm:py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    {detailType === 'leave' && editLeavePayrollPeriod && (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Payroll period: {editLeavePayrollPeriod.from} → {editLeavePayrollPeriod.to}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      To Date *
                      {/* Today button for hour-based OD */}
                      {detailType === 'od' && editFormData.odType_extended === 'hours' && (
                        <button
                          type="button"
                          onClick={() => {
                            const today = new Date().toISOString().split('T')[0];
                            setEditFormData({ ...editFormData, fromDate: today, toDate: today });
                          }}
                          className="ml-2 text-xs px-2 py-1 rounded-lg bg-purple-100 text-purple-700 hover:bg-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:hover:bg-purple-900/50 transition-colors"
                        >
                          Today
                        </button>
                      )}
                    </label>
                    <input
                      type="date"
                      value={editFormData.toDate}
                      max={
                        detailType === 'leave' && editLeavePayrollPeriod
                          ? editLeavePayrollPeriod.to
                          : undefined
                      }
                      onChange={(e) => {
                        // For half-day and hour-based OD, prevent changing end date separately
                        if (detailType === 'od' && (editFormData.odType_extended === 'half_day' || editFormData.odType_extended === 'hours')) {
                          setEditFormData({ ...editFormData, toDate: editFormData.fromDate });
                          return;
                        }
                        let toDate = e.target.value;
                        if (detailType === 'leave' && editLeavePayrollPeriod && toDate > editLeavePayrollPeriod.to) {
                          toDate = editLeavePayrollPeriod.to;
                          toast.info(
                            `To date capped to payroll period end (${editLeavePayrollPeriod.to}). Use a separate leave for the next period.`
                          );
                        }
                        if (detailType === 'leave') {
                          const crossErr = buildCrossPayrollPeriodLeaveError(
                            editFormData.fromDate,
                            toDate,
                            payCycleStartDay,
                            payCycleEndDay
                          );
                          if (crossErr) {
                            toast.error(crossErr);
                            return;
                          }
                        }
                        setEditFormData({ ...editFormData, toDate });
                      }}
                      required
                      disabled={detailType === 'od' && (editFormData.odType_extended === 'half_day' || editFormData.odType_extended === 'hours')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-700 disabled:cursor-not-allowed"
                    />
                    {detailType === 'od' && (editFormData.odType_extended === 'half_day' || editFormData.odType_extended === 'hours') && (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        End date is automatically set to start date for {editFormData.odType_extended === 'half_day' ? 'half-day' : 'hour-based'} OD
                      </p>
                    )}
                  </div>
                </div>

                {detailType === 'od' && editSinglePunchInfo && (
                  <div className={`rounded-xl border p-3 text-xs leading-relaxed ${editSinglePunchInfo.blocked
                    ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
                    }`}>
                    <p className="font-semibold">
                      {editSinglePunchInfo.blocked ? 'OD Update Blocked (Single Punch)' : 'Single Punch Recorded on Original Date'}
                    </p>
                    <p className="mt-0.5">{editSinglePunchInfo.message}</p>
                  </div>
                )}

                {/* OD Duration Type (OD only) */}
                {detailType === 'od' && (
                  <div className="space-y-3">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">OD Duration Type *</label>
                    <div className="grid grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, odType_extended: 'full_day', isHalfDay: false, halfDayType: null, odStartTime: null, odEndTime: null })}
                        className={`p-3 rounded-lg border-2 transition-all ${editFormData.odType_extended === 'full_day'
                          ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">Full Day</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const endDate = editFormData.fromDate || editFormData.toDate;
                          setEditFormData({
                            ...editFormData,
                            odType_extended: 'half_day',
                            isHalfDay: true,
                            halfDayType: editFormData.halfDayType || 'first_half',
                            odStartTime: null,
                            odEndTime: null,
                            toDate: endDate || editFormData.fromDate
                          });
                        }}
                        className={`p-3 rounded-lg border-2 transition-all ${editFormData.odType_extended === 'half_day'
                          ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">Half Day</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const endDate = editFormData.fromDate || editFormData.toDate;
                          setEditFormData({
                            ...editFormData,
                            odType_extended: 'hours',
                            isHalfDay: false,
                            halfDayType: null,
                            toDate: endDate || editFormData.fromDate
                          });
                        }}
                        className={`p-3 rounded-lg border-2 transition-all ${editFormData.odType_extended === 'hours'
                          ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">Specific Hours</div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Half Day Session (for half-day OD) */}
                {detailType === 'od' && editFormData.odType_extended === 'half_day' && (
                  <div className="space-y-2 p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg border border-purple-200 dark:border-purple-700">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                      Half Day Session *
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, isHalfDay: true, halfDayType: 'first_half' })}
                        className={`p-2.5 rounded-lg border-2 text-sm font-semibold transition-all ${(editFormData.halfDayType || 'first_half') === 'first_half'
                          ? 'border-purple-500 bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-sm'
                          : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                      >
                        First Half
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, isHalfDay: true, halfDayType: 'second_half' })}
                        className={`p-2.5 rounded-lg border-2 text-sm font-semibold transition-all ${editFormData.halfDayType === 'second_half'
                          ? 'border-purple-500 bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-sm'
                          : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                      >
                        Second Half
                      </button>
                    </div>
                  </div>
                )}

                {/* Hour Input (for hour-based OD) */}
                {detailType === 'od' && editFormData.odType_extended === 'hours' && (
                  <div className="space-y-4 p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg border border-purple-200 dark:border-purple-700">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Start Time *</label>
                        <input
                          type="time"
                          value={editFormData.odStartTime || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, odStartTime: e.target.value })}
                          required={editFormData.odType_extended === 'hours'}
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 sm:py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">End Time *</label>
                        <input
                          type="time"
                          value={editFormData.odEndTime || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, odEndTime: e.target.value })}
                          required={editFormData.odType_extended === 'hours'}
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 sm:py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </div>
                    </div>
                    {editFormData.odStartTime && editFormData.odEndTime && (
                      <div className="p-3 bg-white dark:bg-slate-800 rounded-lg border border-purple-300 dark:border-purple-600">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          {(() => {
                            const [startHour, startMin] = editFormData.odStartTime.split(':').map(Number);
                            const [endHour, endMin] = editFormData.odEndTime.split(':').map(Number);
                            const startMinutes = startHour * 60 + startMin;
                            const endMinutes = endHour * 60 + endMin;
                            const durationMinutes = endMinutes - startMinutes;

                            if (durationMinutes <= 0) {
                              return <span className="text-red-600 dark:text-red-400">❌ End time must be after start time</span>;
                            }

                            const hours = Math.floor(durationMinutes / 60);
                            const mins = durationMinutes % 60;

                            if (durationMinutes > 480) {
                              return <span className="text-red-600 dark:text-red-400">❌ Maximum duration is 8 hours</span>;
                            }

                            return (
                              <span className="text-green-600 dark:text-green-400">
                                ✓ Duration: {hours}h {mins}m
                              </span>
                            );
                          })()}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Half Day (for Leaves) */}
                {detailType === 'leave' && (
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editFormData.isHalfDay}
                        onChange={(e) => setEditFormData({ ...editFormData, isHalfDay: e.target.checked, halfDayType: e.target.checked ? (editFormData.halfDayType || 'first_half') : null })}
                        className="w-4 h-4 rounded border-slate-300"
                      />
                      <span className="text-sm text-slate-700 dark:text-slate-300">Half Day</span>
                    </label>
                    {editFormData.isHalfDay && (
                      <select
                        value={editFormData.halfDayType || ''}
                        onChange={(e) => setEditFormData({ ...editFormData, halfDayType: e.target.value as 'first_half' | 'second_half' | null || null })}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      >
                        <option value="first_half">First Half</option>
                        <option value="second_half">Second Half</option>
                      </select>
                    )}
                  </div>
                )}

                {/* Purpose */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5 sm:mb-2">Purpose *</label>
                  <textarea
                    value={editFormData.purpose}
                    onChange={(e) => setEditFormData({ ...editFormData, purpose: e.target.value })}
                    required
                    rows={3}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Place Visited (OD only) */}
                {detailType === 'od' && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Place Visited *</label>
                    <input
                      type="text"
                      value={editFormData.placeVisited}
                      onChange={(e) => setEditFormData({ ...editFormData, placeVisited: e.target.value })}
                      required
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 sm:py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                )}

                {/* Contact Number */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5 sm:mb-2">Contact Number *</label>
                  <input
                    type="tel"
                    value={editFormData.contactNumber}
                    onChange={(e) => setEditFormData({ ...editFormData, contactNumber: e.target.value })}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Remarks */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5 sm:mb-2">Remarks</label>
                  <input
                    type="text"
                    value={editFormData.remarks}
                    onChange={(e) => setEditFormData({ ...editFormData, remarks: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Status (Super Admin only) */}
                {isSuperAdmin && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Status (Super Admin)
                    </label>
                    <select
                      value={editFormData.status || selectedItem.status}
                      onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2 sm:py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="pending">Pending</option>
                      <option value="hod_approved">HOD Approved</option>
                      <option value="hr_approved">HR Approved</option>
                      <option value="approved">Approved</option>
                      <option value="hod_rejected">HOD Rejected</option>
                      <option value="hr_rejected">HR Rejected</option>
                      <option value="rejected">Rejected</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                )}

                {/* Buttons */}
                <div className="flex gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowEditDialog(false)}
                    className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={detailType === 'od' && Boolean(editSinglePunchInfo?.blocked)}
                    className="flex-1 px-4 py-2.5 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      }
      {showExportPDFDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" 
            onClick={() => setShowExportPDFDialog(false)} 
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden transform transition-all">
            <div className="p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Download className="w-5 h-5 text-blue-500" />
                  Export Report
                </h3>
                <button 
                  onClick={() => setShowExportPDFDialog(false)}
                  className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>

              <div className="space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Select the types of requests you want to include in the report:
                </p>

                <div className="grid grid-cols-1 gap-3">
                  <label className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${exportPDFOptions.includeLeaves ? 'bg-blue-50/50 border-blue-200 dark:bg-blue-900/20 dark:border-blue-800' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}>
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      checked={exportPDFOptions.includeLeaves}
                      onChange={(e) => setExportPDFOptions({ ...exportPDFOptions, includeLeaves: e.target.checked })}
                    />
                    <div className="flex-1">
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white">Leaves</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">Include all leave applications</span>
                    </div>
                  </label>

                  <label className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${exportPDFOptions.includeODs ? 'bg-purple-50/50 border-purple-200 dark:bg-purple-900/20 dark:border-purple-800' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}>
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                      checked={exportPDFOptions.includeODs}
                      onChange={(e) => setExportPDFOptions({ ...exportPDFOptions, includeODs: e.target.checked })}
                    />
                    <div className="flex-1">
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white">On Duty (OD)</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">Include all on-duty requests</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="mt-8 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowExportPDFDialog(false)}
                    className="flex-1 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={!exportPDFOptions.includeLeaves && !exportPDFOptions.includeODs}
                    onClick={() => {
                      setShowExportPDFDialog(false);
                      exportToPDF({ ...exportPDFOptions, includeSummary: true });
                    }}
                    className="flex-1 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 shadow-md shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all inline-flex items-center justify-center gap-2"
                  >
                    <FileText className="w-4 h-4" />
                    PDF
                  </button>
                  <button
                    disabled={!exportPDFOptions.includeLeaves && !exportPDFOptions.includeODs}
                    onClick={() => {
                      setShowExportPDFDialog(false);
                      exportToXLSX({ ...exportPDFOptions, includeSummary: true });
                    }}
                    className="flex-1 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 shadow-md shadow-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all inline-flex items-center justify-center gap-2"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Excel
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Status Breakdown Modal */}
      <StatusBreakdownModal 
        isOpen={breakdownModal.isOpen}
        onClose={() => setBreakdownModal(prev => ({ ...prev, isOpen: false }))}
        title={breakdownModal.title}
        breakdown={breakdownModal.data}
        resolveLabel={(key) =>
          breakdownModal.kind === 'od'
            ? fmtOdStatus(key, odStatusLabelMap)
            : fmtLeaveStatus(key, leaveStatusLabelMap)
        }
      />
    </div >
  );
}

export default function LeavesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      }
    >
      <LeavesPageContent />
    </Suspense>
  );
}


