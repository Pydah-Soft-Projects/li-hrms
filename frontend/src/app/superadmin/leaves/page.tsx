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
import dynamic from 'next/dynamic';
import { api, Department, Division, Designation } from '@/lib/api';
import { auth } from '@/lib/auth';
import { toast } from 'react-toastify';
import Swal from 'sweetalert2';
import Spinner from '@/components/Spinner';
import LocationPhotoCapture from '@/components/LocationPhotoCapture';
import EmployeeSelect from '@/components/EmployeeSelect';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Loader2, Calendar, Briefcase, X, Clock as Clock3, Star, FileText, FileSpreadsheet, CheckCircle2, AlertCircle, Plus, Download, ChevronLeft, ChevronRight, Edit } from 'lucide-react';
import { MultiSelect } from '@/components/MultiSelect';
import {
  buildDivisionToDepartmentIdsMap,
  getDepartmentsForDivision,
} from '@/lib/divisionDepartmentUtils';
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
import { canOdUploadFromDevice } from '@/lib/permissions';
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
import ODDetailCard from '@/components/od/ODDetailCard';
import type { LeaveAttendancePreview } from '@/lib/leaveDetailAttendancePreview';
import {
  calculateLeaveNumberOfDays,
  checkDayHalfCoverageConflict,
  expandLeaveToDailySegments,
  isSameCalendarDay,
  getLeaveDetailDisplay,
  normalizeLeaveBoundaries,
  type LeaveBoundaryInput,
} from '@/lib/leaveDayRange';
import LeaveDayPortionControls from '@/components/leave/LeaveDayPortionControls';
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

const DualLocationMap = dynamic(() => import('@/components/DualLocationMap'), { ssr: false });
const ODRequestsMap = dynamic(() => import('@/components/ODRequestsMap'), { ssr: false });


// Status Breakdown Modal Component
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

// Detailed Stat Card Component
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

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {breakdown.map((item, idx) => (
          <div 
            key={idx} 
            onClick={item.onClick}
            className={`relative p-4 rounded-3xl bg-slate-50/50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/50 transition-all ${item.clickable ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 hover:scale-[1.02] hover:border-blue-500/30' : 'hover:scale-[1.02]'}`}
          >
            <div className="flex items-center justify-between mb-1">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">{item.label}</p>
              {item.clickable && <Plus className="w-2.5 h-2.5 text-slate-400" />}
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
  <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 transition-all hover:shadow-xl dark:border-slate-800 dark:bg-slate-900 group">
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-400 dark:text-slate-500 truncate group-hover:text-blue-500 transition-colors">{title}</p>
        <div className="mt-2 flex items-baseline gap-2">
          {loading ? (
            <div className="h-8 w-20 bg-slate-200 dark:bg-slate-700 rounded-lg animate-pulse" />
          ) : (
            <h3 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">{value}</h3>
          )}
        </div>
      </div>
      <div className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl shadow-lg shrink-0 transition-transform group-hover:scale-110 ${bgClass} ${iconClass}`}>
        <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
      </div>
    </div>
    {dekorClass && <div className={`absolute -right-6 -bottom-6 h-24 w-24 sm:h-32 sm:w-32 rounded-full opacity-10 group-hover:opacity-20 transition-opacity ${dekorClass}`} />}
  </div>
);

// Icons
const PlusIcon = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
  </svg>
);

const CalendarIcon = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
);

const BriefcaseIcon = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const CheckIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
  </svg>
);

const XIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const ClockIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

const SearchIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
  </svg>
);

const UserIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);

const SettingsIcon = () => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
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

// Helper: get department name from item (top-level or nested on employeeId)
const getItemDepartmentName = (item: any) => {
  const populated = item?.department?.name || (item?.employeeId as any)?.department?.name;
  const fallback = item?.department_name;
  const val = populated || fallback || '';
  return val === 'N/A' || val === 'undefined' ? '' : val;
};

// Helper: get division name from item (top-level or nested)
const getItemDivisionName = (item: any) => {
  const populated = (item?.employeeId as any)?.division?.name || (item?.employeeId as any)?.department?.division?.name || (item?.division_id as any)?.name;
  const fallback = item?.division_name;
  const val = populated || fallback || '';
  return val === 'N/A' || val === 'undefined' ? '' : val;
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

const formatEmpNoWithDesignation = (item: any) => {
  const no = item?.employeeId?.emp_no || item?.emp_no || '';
  const des = getItemDesignationName(item);
  if (no && des) return `${no} · ${des}`;
  return no || des || '';
};

/** Mirrors backend `isOdApplicantOwner` (auth user may use `id` instead of `_id`). */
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

const hasOdInEvidenceSubmitted = (od: any) => {
  if (!od) return false;
  const start = od.startEvidence || {};
  const photoUrl = start?.photoEvidence?.url || od.photoEvidence?.url;
  const geo = start?.geoLocation || od.geoLocation;
  const lat = geo != null && typeof geo === 'object' ? Number(geo.latitude) : NaN;
  const lng = geo != null && typeof geo === 'object' ? Number(geo.longitude) : NaN;
  return Boolean(photoUrl && Number.isFinite(lat) && Number.isFinite(lng));
};

const canRecordOdLocationTrail = (od: any, user: any) => {
  if (!od || !user) return false;
  if (od.status !== 'draft' || od?.endEvidence?.submittedAt) return false;
  if (!hasOdInEvidenceSubmitted(od)) return false;
  return isOdApplicantOwnerClient(od, user);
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
    leftDate?: string;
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
    leftDate?: string;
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

const formatDate = (dateStr: string) => {
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatTime = (timeStr?: string | null) => {
  if (!timeStr) return null;
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const d = new Date();
  d.setHours(h, m, 0);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
};

const formatHoursMins = (hoursNum?: number | null) => {
  if (hoursNum == null || hoursNum <= 0) return null;
  const h = Math.floor(hoursNum);
  const m = Math.round((hoursNum % 1) * 60);
  if (h === 0) return `${m} mins`;
  if (m === 0) return `${h} hrs`;
  return `${h} hrs ${m} mins`;
};

const calculateTimeDuration = (startTime?: string | null, endTime?: string | null) => {
  if (!startTime || !endTime) return null;

  const parseTimeToMinutes = (timeStr?: string | null) => {
    if (!timeStr) return null;
    const cleanStr = timeStr.trim().toLowerCase();
    
    const isPM = cleanStr.includes('pm');
    const isAM = cleanStr.includes('am');
    
    const numbersOnly = cleanStr.replace(/[ap]m/g, '').trim();
    
    let h = 0;
    let m = 0;
    
    if (numbersOnly.includes(':')) {
      const parts = numbersOnly.split(':');
      h = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
    } else {
      h = parseInt(numbersOnly, 10);
      m = 0;
    }
    
    if (isNaN(h) || isNaN(m)) return null;

    if (isPM || isAM) {
      if (isPM && h !== 12) h += 12;
      if (isAM && h === 12) h = 0;
    }
    
    return h * 60 + m;
  };

  const startMins = parseTimeToMinutes(startTime);
  const endMins = parseTimeToMinutes(endTime);
  if (startMins == null || endMins == null) return null;

  let diffMinutes = endMins - startMins;
  if (diffMinutes < 0) {
    diffMinutes += 24 * 60; // Cross midnight
  }
  return diffMinutes / 60;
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

const findActiveHalfDayConflict = (
  existingRequests: Array<{
    fromDate?: string;
    toDate?: string;
    isHalfDay?: boolean;
    halfDayType?: string | null;
    status?: string;
    odType_extended?: string | null;
    odStartTime?: string | null;
    odEndTime?: string | null;
  }>,
  requested: {
    fromDate: string;
    toDate: string;
    isHalfDay: boolean;
    halfDayType?: string | null;
    requestLabel: 'leave' | 'od';
    odType_extended?: string | null;
    odStartTime?: string | null;
    odEndTime?: string | null;
  }
) => {
  const requestedFrom = normalizeRequestDate(requested.fromDate);
  const requestedTo = normalizeRequestDate(requested.toDate || requested.fromDate);
  const reqIsHours = requested.odType_extended === 'hours';

  if (reqIsHours && requestedFrom) {
    for (const item of existingRequests) {
      if (!ACTIVE_REQUEST_STATUSES.has(String(item?.status || ''))) continue;
      const existingFrom = normalizeRequestDate(item?.fromDate);
      const existingTo = normalizeRequestDate(item?.toDate || item?.fromDate);
      if (!existingFrom || requestedFrom < existingFrom || requestedFrom > existingTo) continue;

      const ext = String(item?.odType_extended || '');
      const isHoursExisting = ext === 'hours';
      const isHalfExisting = Boolean(item?.isHalfDay || ext === 'half_day');
      const isFullExisting = !isHoursExisting && !isHalfExisting;

      if (isFullExisting) {
        return `An active full-day OD conflicts on ${requestedFrom} with hour-based OD.`;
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
        return `An active hour-based OD (${item.odStartTime}–${item.odEndTime}) overlaps your window on ${requestedFrom}.`;
      }
    }
    return null;
  }

  const requestedHalf = requested.isHalfDay ? (requested.halfDayType || 'first_half') : null;

  for (const item of existingRequests) {
    if (!ACTIVE_REQUEST_STATUSES.has(String(item?.status || ''))) continue;

    const existingFrom = normalizeRequestDate(item?.fromDate);
    const existingTo = normalizeRequestDate(item?.toDate || item?.fromDate);
    if (!existingFrom || !existingTo) continue;

    const overlaps = existingFrom <= requestedTo && requestedFrom <= existingTo;
    if (!overlaps) continue;

    const existingIsHalfDay = Boolean(item?.isHalfDay);
    const existingHalf = existingIsHalfDay ? (item?.halfDayType || 'first_half') : null;

    if (!requested.isHalfDay) {
      if (existingIsHalfDay) {
        return `Cannot create full-day ${requested.requestLabel.toUpperCase()} because an active ${existingHalf === 'first_half' ? 'first-half' : 'second-half'} request already exists on this date.`;
      }
      return `An active request already exists for the selected date(s).`;
    }

    if (!existingIsHalfDay) {
      return `A full-day active request already exists on this date, so ${requested.requestLabel.toUpperCase()} cannot be applied for a half day.`;
    }

    if (existingFrom === requestedFrom && existingTo === requestedTo) {
      if (existingHalf === requestedHalf) {
        return `An active ${requestedHalf === 'first_half' ? 'first-half' : 'second-half'} request already exists on this date.`;
      }
      continue;
    }

    return `An active request already exists for the selected date(s).`;
  }

  return null;
};

type AttendancePresenceInfo = {
  hasAttendance: boolean;
  status: string | null;
  firstHalfPresent: boolean;
  secondHalfPresent: boolean;
  fullDayPresent: boolean;
  label: string | null;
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
  const [activeTab, setActiveTab] = useState<'leaves' | 'od' | 'pending'>(
    (initialUrl.tab === 'in_progress' ? 'leaves' : initialUrl.tab) || 'leaves'
  );

  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [ods, setODs] = useState<ODApplication[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState<LeaveApplication[]>([]);
  const [pendingODs, setPendingODs] = useState<ODApplication[]>([]);
  const [pendingLeavesTotal, setPendingLeavesTotal] = useState(0);
  const [pendingODsTotal, setPendingODsTotal] = useState(0);
  const [pendingLeavesPage, setPendingLeavesPage] = useState(1);
  const [pendingODsPage, setPendingODsPage] = useState(1);
  const [pendingLimit, setPendingLimit] = useState(1000);
  const [loadingPending, setLoadingPending] = useState(false);
  const [loading, setLoading] = useState(true);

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
    const format = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: format(startDate), to: format(now) };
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

  const shiftMonth = (direction: 'prev' | 'next') => {
    const shiftDateStr = (dateStr: string, dir: 'prev' | 'next') => {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      
      d.setMonth(d.getMonth() + (dir === 'next' ? 1 : -1));
      
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    setDateRange((prev) => ({
      from: shiftDateStr(prev.from, direction),
      to: shiftDateStr(prev.to, direction),
    }));
  };

  const [dateRange, setDateRange] = useState(() =>
    initialUrl.from && initialUrl.to
      ? { from: initialUrl.from, to: initialUrl.to }
      : getDefaultDateRange(1)
  );
  const [pendingTab, setPendingTab] = useState<'leaves' | 'od'>(initialUrl.pending || 'leaves');

  const payPeriodOptions = useMemo(
    () =>
      buildLeaveODPayPeriodOptions({
        payrollCycleStartDay: payCycleStartDay,
        payrollCycleEndDay: payCycleEndDay,
        monthsBack: 18,
        getDefaultRange: () => getDefaultDateRange(payCycleStartDay),
        defaultLabel: 'Current period (default)',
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

  // Pagination for Leaves and OD tabs (all requests list)
  const PER_PAGE_OPTIONS = [10, 20, 50, 100];
  const [leavesLimit, setLeavesLimit] = useState(20);
  const [odsLimit, setODsLimit] = useState(20);
  const [leavesPage, setLeavesPage] = useState(1);
  const [leavesTotal, setLeavesTotal] = useState(0);
  const [odsPage, setODsPage] = useState(1);
  const [odsTotal, setODsTotal] = useState(0);

  // Dashboard stats (global when no filter, filtered when filter present)
  const [dashboardStats, setDashboardStats] = useState({ 
    totalLeaves: 0, totalODs: 0, totalPending: 0, totalApproved: 0, 
    totalApprovedLeaves: 0, totalApprovedODs: 0, 
    totalPendingLeaves: 0, totalPendingODs: 0,
    totalRejectedLeaves: 0, totalRejectedODs: 0,
    leavesBreakdown: {} as Record<string, number>,
    odsBreakdown: {} as Record<string, number>
  });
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
  const [loadingStats, setLoadingStats] = useState(true);

  // Dialog states
  const [showApplyDialog, setShowApplyDialog] = useState(false);
  const [showExportPDFDialog, setShowExportPDFDialog] = useState(false);
  const [exportPDFOptions, setExportPDFOptions] = useState({ includeLeaves: true, includeODs: true });
  const [applyType, setApplyType] = useState<'leave' | 'od'>('leave');
  const [showDetailDialog, setShowDetailDialog] = useState(false);
  const [isChangeHistoryExpanded, setIsChangeHistoryExpanded] = useState(false);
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
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [showEmployeeDropdown, setShowEmployeeDropdown] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);

  const [loadingMessage, setLoadingMessage] = useState<string>('');

  // OD Holiday Info
  const [checkingHoliday, setCheckingHoliday] = useState(false);
  const [holidayInfo, setHolidayInfo] = useState<{
    isHolidayOrWeekOff: boolean;
    message: string;
    hasPunches?: boolean;
    suggestedOdTypeExtended?: 'half_day' | 'full_day' | null;
    totalWorkingHours?: number | null;
  } | null>(null);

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
  const [applyPeriodContext, setApplyPeriodContext] = useState<any | null>(null);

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

  // OD IN Evidence & Location State
  const [odInEvidenceFile, setOdInEvidenceFile] = useState<File | null>(null);
  const [odInLocationData, setOdInLocationData] = useState<{
    latitude: number;
    longitude: number;
    address?: string;
    capturedAt: Date;
  } | null>(null);
  // OD OUT Evidence (Draft -> Pending)
  const [showOutEvidenceDialog, setShowOutEvidenceDialog] = useState(false);
  const [odOutEvidenceFile, setOdOutEvidenceFile] = useState<File | null>(null);
  const [odInPhotoFromDeviceFile, setOdInPhotoFromDeviceFile] = useState(false);
  const [odOutPhotoFromDeviceFile, setOdOutPhotoFromDeviceFile] = useState(false);
  const [odOutLocationData, setOdOutLocationData] = useState<{
    latitude: number;
    longitude: number;
    address?: string;
    capturedAt: Date;
  } | null>(null);
  const [submittingOutEvidence, setSubmittingOutEvidence] = useState(false);
  const [odTrailPublishMode, setOdTrailPublishMode] = useState<'idle' | 'socket' | 'http' | 'error'>('idle');

  // Filter Dropdown States
  const [searchTerm, setSearchTerm] = useState(initialUrl.q || '');
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);

  const [leaveFilters, setLeaveFilters] = useState({
    division: splitUrlIdList(initialUrl.division),
    department: splitUrlIdList(initialUrl.dept),
    designation: splitUrlIdList(initialUrl.designation),
    /** Status filter for leave lists and leave stats. */
    leaveStatus: initialUrl.leaveStatus || '',
    /** Status filter for OD lists and OD stats. */
    odStatus: initialUrl.odStatus || '',
    odPlace: initialUrl.odPlace || '',
  });
  const [showODMap, setShowODMap] = useState(false);
  const [odMapRequests, setODMapRequests] = useState<ODApplication[]>([]);
  const [odMapLoading, setODMapLoading] = useState(false);
  const statsRequestRef = useRef(0);
  const dataRequestRef = useRef(0);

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
        search: searchTerm,
        leaveStatus: leaveFilters.leaveStatus,
        odStatus: leaveFilters.odStatus,
        odPlace: leaveFilters.odPlace,
      }),
    [activeTab, pendingTab, dateRange, leaveFilters, searchTerm]
  );

  useSyncLeavesUrlFilters(leavesUrlFilters, true);

  const odStatusFilterOptions = useMemo(() => odStatusFilterFromDefs(odStatusDefs, 'Status'), [odStatusDefs]);

  const leaveStatusFilterOptions = useMemo(() => {
    const fromDefs = leaveStatusFilterFromDefs(leaveStatusDefs, 'Status');
    if (fromDefs.length > 1) return fromDefs;
    return [
      { value: '', label: 'Status' },
      { value: 'pending', label: 'Pending' },
      { value: 'approved', label: 'Approved' },
      { value: 'rejected', label: 'Rejected' },
      { value: 'cancelled', label: 'Cancelled' },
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
    if (leaveFilters.odPlace) parts.push(`Place: ${leaveFilters.odPlace}`);
    if (searchTerm?.trim()) parts.push(`Search: ${searchTerm.trim()}`);
    if (leaveFilters.division.length > 0) parts.push(`Divisions: ${leaveFilters.division.length}`);
    if (leaveFilters.department.length > 0) parts.push(`Departments: ${leaveFilters.department.length}`);
    if (leaveFilters.designation.length > 0) parts.push(`Designations: ${leaveFilters.designation.length}`);
    return parts.length > 0 ? parts.join(' | ') : 'All filters';
  }, [leaveFilters, searchTerm, activeTab, formatOdLbl, formatLeaveLbl]);

  // Form validation for Apply button
  const isFormValid = () => {
    // 1. Common required fields
    if (!formData.fromDate || !formData.toDate || !formData.purpose || !formData.contactNumber) {
      return false;
    }

    // 2. Employee selection (required for admin)
    if (!selectedEmployee) {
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

      // Photo Evidence & Location required for OD
      if (!odInEvidenceFile || !odInLocationData) return false;
    }

    return true;
  };

  const loadFilterData = async () => {
    try {
      const [divRes, deptRes, desigRes] = await Promise.all([
        api.getDivisions(true),
        api.getDepartments(true),
        api.getAllDesignations()
      ]);

      if (divRes.success && divRes.data) setDivisions(divRes.data);
      if (deptRes.success && deptRes.data) setDepartments(deptRes.data as any[]);
      if (desigRes.success && desigRes.data) setDesignations(desigRes.data);
    } catch (err) {
      console.error('Failed to load filter options:', err);
    }
  };

  const divisionDeptMap = useMemo(
    () => buildDivisionToDepartmentIdsMap(divisions, departments),
    [divisions, departments]
  );

  // Filtered departments based on selected divisions (both link directions)
  const filteredDepartments = useMemo(() => {
    if (leaveFilters.division.length === 0) return departments;

    const pool: Department[] = [];
    for (const divId of leaveFilters.division) {
      pool.push(...getDepartmentsForDivision(divId, divisions, departments, divisionDeptMap));
    }
    return Array.from(new Map(pool.map((d) => [String(d._id), d])).values());
  }, [leaveFilters.division, divisions, departments, divisionDeptMap]);

  useEffect(() => {
    loadDashboardStats();
    loadFilterData();
    loadTypes();
    loadEmployees();
  }, []);

  // Load leave/OD type settings for apply dialogs (same source as workspace leaves page)
  useEffect(() => {
    loadTypes();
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

  // Unified refresh for leaves/OD + stats when filters/date/search change.
  // Keeping this as one effect avoids duplicate API calls.
  useEffect(() => {
    loadData();
    loadDashboardStats();
  }, [searchTerm, leaveFilters, dateRange.from, dateRange.to]);

  useEffect(() => {
    if (activeTab !== 'pending') return;
    setPendingLeavesPage(1);
    setPendingODsPage(1);
    loadPendingData(1, 1);
  }, [activeTab, leaveFilters, searchTerm, dateRange.from, dateRange.to]);

  // Shared filters for Leaves and OD tabs (used for API calls) — includes backend date range
  const getLeavesODFilters = () => ({
    search: searchTerm?.trim() || undefined,
    placeVisited: activeTab === 'od' ? (leaveFilters.odPlace || undefined) : undefined,
    department: leaveFilters.department.length > 0 ? leaveFilters.department : undefined,
    division: leaveFilters.division.length > 0 ? leaveFilters.division : undefined,
    designation: leaveFilters.designation.length > 0 ? leaveFilters.designation : undefined,
    fromDate: dateRange.from || undefined,
    toDate: dateRange.to || undefined,
  });

  const getLeaveFilters = () => ({
    ...getLeavesODFilters(),
    status: leaveFilters.leaveStatus || undefined,
    placeVisited: undefined,
  });

  const getOdFilters = () => ({
    ...getLeavesODFilters(),
    status: leaveFilters.odStatus || undefined,
    placeVisited: leaveFilters.odPlace || undefined,
  });

  const fetchAllODMapRequests = async () => {
    if (activeTab !== 'od') return;
    setODMapLoading(true);
    try {
      const baseFilters = getOdFilters();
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
    searchTerm,
    leaveFilters.odStatus,
    leaveFilters.odPlace,
    leaveFilters.division,
    leaveFilters.department,
    leaveFilters.designation,
    dateRange.from,
    dateRange.to,
  ]);

  const hasActiveFilter = !!(
    searchTerm?.trim() || 
    leaveFilters.division.length > 0 || 
    leaveFilters.department.length > 0 || 
    leaveFilters.designation.length > 0
  );

  const loadDashboardStats = async () => {
    const requestId = ++statsRequestRef.current;
    setLoadingStats(true);
    try {
      // Always pass filters to ensure stats respect date range + search/dept/div
      const filters = {
        ...getLeavesODFilters(),
        leaveStatus: leaveFilters.leaveStatus || undefined,
        odStatus: leaveFilters.odStatus || undefined,
      };
      const res = await api.getLeaveDashboardStats(filters);
      const data = (res as any)?.data;
      if (requestId === statsRequestRef.current && (res as any)?.success && data) {
        setDashboardStats({
          totalLeaves: data.totalLeaves ?? 0,
          totalODs: data.totalODs ?? 0,
          totalPendingLeaves: data.totalPendingLeaves ?? 0,
          totalPendingODs: data.totalPendingODs ?? 0,
          totalApprovedLeaves: data.totalApprovedLeaves ?? 0,
          totalApprovedODs: data.totalApprovedODs ?? 0,
          totalRejectedLeaves: data.totalRejectedLeaves ?? 0,
          totalRejectedODs: data.totalRejectedODs ?? 0,
          totalPending: data.totalPending ?? 0,
          totalApproved: data.totalApproved ?? 0,
          leavesBreakdown: data.leavesBreakdown || {},
          odsBreakdown: data.odsBreakdown || {},
        });
      }
    } catch {
      // non-blocking
    } finally {
      if (requestId === statsRequestRef.current) {
        setLoadingStats(false);
      }
    }
  };

  const loadData = async () => {
    const requestId = ++dataRequestRef.current;
    setLoading(true);
    const leaveFiltersForApi = getLeaveFilters();
    const odFiltersForApi = getOdFilters();
    try {
      const [leavesRes, odsRes] = await Promise.all([
        api.getLeaves({ ...leaveFiltersForApi, page: 1, limit: leavesLimit }),
        api.getODs({ ...odFiltersForApi, page: 1, limit: odsLimit }),
      ]);
      if (requestId === dataRequestRef.current && leavesRes.success) {
        setLeaves(leavesRes.data || []);
        setLeavesTotal((leavesRes as any).total ?? 0);
        setLeavesPage(1);
      }
      if (requestId === dataRequestRef.current && odsRes.success) {
        setODs(odsRes.data || []);
        setODsTotal((odsRes as any).total ?? 0);
        setODsPage(1);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load data');
    } finally {
      if (requestId === dataRequestRef.current) {
        setLoading(false);
      }
    }
  };

  const loadLeavesData = async (page: number, limitOverride?: number) => {
    const limit = limitOverride ?? leavesLimit;
    setLoading(true);
    try {
      const res = await api.getLeaves({ ...getLeaveFilters(), page, limit });
      if (res.success) {
        setLeaves(res.data || []);
        setLeavesTotal((res as any).total ?? 0);
        setLeavesPage(page);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load leaves');
    } finally {
      setLoading(false);
    }
  };

  const loadODsData = async (page: number, limitOverride?: number) => {
    const limit = limitOverride ?? odsLimit;
    setLoading(true);
    try {
      const res = await api.getODs({ ...getOdFilters(), page, limit });
      if (res.success) {
        setODs(res.data || []);
        setODsTotal((res as any).total ?? 0);
        setODsPage(page);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load OD requests');
    } finally {
      setLoading(false);
    }
  };

  const getPendingFilters = () => ({
    search: searchTerm?.trim() || undefined,
    department: leaveFilters.department.length > 0 ? leaveFilters.department : undefined,
    division: leaveFilters.division.length > 0 ? leaveFilters.division : undefined,
    designation: leaveFilters.designation.length > 0 ? leaveFilters.designation : undefined,
    fromDate: dateRange.from || undefined,
    toDate: dateRange.to || undefined,
  });

  const loadPendingData = async (leavePage = pendingLeavesPage, odPage = pendingODsPage, limitOverride?: number) => {
    if (activeTab !== 'pending') return;
    const limit = limitOverride ?? pendingLimit;
    if (limitOverride != null) setPendingLimit(limitOverride);
    setLoadingPending(true);
    const filters = getPendingFilters();
    try {
      const [leavesRes, odsRes] = await Promise.all([
        api.getPendingLeaveApprovals({ ...filters, page: leavePage, limit }),
        api.getPendingODApprovals({ ...filters, page: odPage, limit }),
      ]);
      if (leavesRes.success) {
        setPendingLeaves(leavesRes.data || []);
        setPendingLeavesTotal((leavesRes as any).total ?? (leavesRes.data?.length ?? 0));
      }
      if (odsRes.success) {
        setPendingODs(odsRes.data || []);
        setPendingODsTotal((odsRes as any).total ?? (odsRes.data?.length ?? 0));
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load pending approvals');
    } finally {
      setLoadingPending(false);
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
        fetchedLeaveTypes = leaveSettingsRes.data.types.filter((t: any) => t.isActive !== false);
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
        fetchedODTypes = odSettingsRes.data.types.filter((t: any) => t.isActive !== false);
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

  const loadEmployees = async () => {
    try {
      const response = await api.getEmployeesSummary({ is_active: true, limit: 500, page: 1 });
      if (response.success) {
        setEmployees(response.data || []);
      }
    } catch (err) {
      console.error('Failed to load employees:', err);
    }
  };

  // Filter employees based on search
  const filteredEmployees = employees.filter((emp) => {
    const searchLower = employeeSearch.toLowerCase();
    const fullName = getEmployeeName(emp).toLowerCase();
    return (
      fullName.includes(searchLower) ||
      emp.emp_no?.toLowerCase().includes(searchLower) ||
      emp.department?.name?.toLowerCase().includes(searchLower)
    );
  });

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLoadingMessage('Initializing...');

    // Validate employee selection
    if (!selectedEmployee) {
      toast.error('Please select an employee');
      return;
    }

    const isSingleDayRequestEarly =
      formData.fromDate === formData.toDate || !formData.toDate;

    // Check if there's a full-day approved record that conflicts
    if (approvedRecordsInfo) {
      if (
        isSingleDayRequestEarly &&
        formData.odType_extended !== 'hours' &&
        isDayFullyCovered(resolveDayHalfCoverage(approvedRecordsInfo))
      ) {
        toast.error(
          'This date is already fully covered (attendance and approved record). No new application is needed.'
        );
        setLoading(false);
        return;
      }

      const hasFullDayLeave = approvedRecordsInfo.hasLeave && !approvedRecordsInfo.leaveInfo?.isHalfDay;
      const hasFullDayOD =
        approvedRecordsInfo.hasOD &&
        approvedRecordsInfo.odInfo?.odType_extended !== 'hours' &&
        !approvedRecordsInfo.odInfo?.isHalfDay;

      if (hasFullDayLeave || hasFullDayOD) {
        toast.error('Cannot create request - Employee has an approved full-day record on this date');
        setLoading(false);
        return;
      }

      if (formData.isHalfDay && formData.odType_extended !== 'hours') {
        const approvedHalf = approvedRecordsInfo.hasLeave
          ? approvedRecordsInfo.leaveInfo?.halfDayType
          : approvedRecordsInfo.odInfo?.halfDayType;

        if (approvedHalf === formData.halfDayType) {
          toast.error(`Cannot create request - Employee already has ${approvedHalf === 'first_half' ? 'First Half' : 'Second Half'} approved on this date`);
          setLoading(false);
          return;
        }
      }

      const isSingleDayRequest =
        formData.fromDate === formData.toDate || !formData.toDate;
      const isHoursOdRequest =
        applyType === 'od' && formData.odType_extended === 'hours';
      if (
        approvedRecordsInfo.attendanceInfo &&
        isSingleDayRequest &&
        (applyType === 'leave' || (applyType === 'od' && !isHoursOdRequest))
      ) {
        const isHalfDayOdRequest =
          applyType === 'od' &&
          (formData.odType_extended === 'half_day' || Boolean(formData.isHalfDay));
        const attendanceGuidance = getLeaveAttendanceSuggestion(approvedRecordsInfo.attendanceInfo, {
          isHalfDay:
            applyType === 'leave' ? Boolean(formData.isHalfDay) : isHalfDayOdRequest,
          halfDayType: formData.halfDayType || null,
        });
        if (attendanceGuidance.blocked) {
          const requestLabel = applyType === 'leave' ? 'leave' : 'OD';
          toast.error(
            attendanceGuidance.suggestion ||
              `Attendance already exists for this date. Attendance is preferred over ${requestLabel}.`
          );
          setLoading(false);
          return;
        }
      }

      if (
        isHoursOdRequest &&
        isSingleDayRequestEarly &&
        formData.odStartTime &&
        formData.odEndTime
      ) {
        const hoursGuidance = getHoursOdAttendanceSuggestion(
          approvedRecordsInfo.attendanceInfo,
          formData.odStartTime,
          formData.odEndTime
        );
        if (hoursGuidance.blocked) {
          toast.error(hoursGuidance.suggestion || 'Hour-based OD conflicts with attendance punches.');
          setLoading(false);
          return;
        }
        for (const h of approvedRecordsInfo.hoursOdsOnDate || []) {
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
    }

    // Active-request conflict rules:
    // - opposite half on the same day is allowed
    // - same half is blocked
    // - any active half-day blocks a new full-day request on that date
    // - any active full-day blocks any additional request on that date
    if (formData.fromDate && selectedEmployee) {
      const requestedIsHalfDay = Boolean(formData.isHalfDay);
      const requestedFrom = normalizeRequestDate(formData.fromDate);
      const requestedTo = normalizeRequestDate(formData.toDate || formData.fromDate);
      const targetEmpId = String((selectedEmployee as any)._id || '').trim();

      try {
        const [leaveRes, odRes] = await Promise.all([
          api.getLeaves({ employeeId: targetEmpId, fromDate: requestedFrom, toDate: requestedTo, page: 1, limit: 100 }),
          api.getODs({ employeeId: targetEmpId, fromDate: requestedFrom, toDate: requestedTo, page: 1, limit: 100 }),
        ]);

        const activeLeaves = leaveRes?.success && Array.isArray(leaveRes.data) ? (leaveRes.data as LeaveApplication[]) : [];
        const activeOds = odRes?.success && Array.isArray(odRes.data) ? (odRes.data as ODApplication[]) : [];

        const conflictMessage = findActiveHalfDayConflict(
          [...activeLeaves, ...activeOds],
          {
            fromDate: requestedFrom,
            toDate: requestedTo,
            isHalfDay: requestedIsHalfDay,
            halfDayType: requestedIsHalfDay ? formData.halfDayType : null,
            requestLabel: applyType,
            odType_extended: formData.odType_extended || null,
            odStartTime: formData.odStartTime || null,
            odEndTime: formData.odEndTime || null,
          }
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

    try {
      setLoadingMessage('Preparing application...');

      // Validate hour-based OD
      if (applyType === 'od' && formData.odType_extended === 'hours') {
        if (!formData.odStartTime || !formData.odEndTime) {
          toast.error('Please provide start and end times for hour-based OD');
          return;
        }
      }

      // Check Photo Evidence for OD
      let uploadedEvidence = undefined;
      let geoData = undefined;

      if (applyType === 'od') {
        if (!odInEvidenceFile) {
          toast.error('Photo evidence is required for OD applications');
          return;
        }

        // Lazy Upload
        try {
          setLoadingMessage('Uploading photo');
          const uploadRes = await api.uploadEvidence(odInEvidenceFile) as any;
          if (!uploadRes.success) throw new Error('Upload failed');

          uploadedEvidence = {
            url: uploadRes.url,
            key: uploadRes.key,
            filename: uploadRes.filename,
            exifLocation: (odInEvidenceFile as any).exifLocation
          };

          if (odInLocationData) {
            geoData = {
              latitude: odInLocationData.latitude,
              longitude: odInLocationData.longitude,
              capturedAt: odInLocationData.capturedAt,
              address: odInLocationData.address || ''
            };
          }
        } catch (uploadError) {
          console.error("Evidence upload failed:", uploadError);
          toast.error("Failed to upload photo evidence");
          return;
        }
      }

      if (applyType === 'leave' && formData.fromDate) {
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
      }

      setLoadingMessage('Saving application to database...');
      let response;
      const contactNum = formData.contactNumber || selectedEmployee.phone_number || '';

      if (applyType === 'leave') {
        const norm = normalizeLeaveBoundaries(leaveBoundaryFromForm(formData));
        response = await api.applyLeave({
          empNo: selectedEmployee.emp_no,
          leaveType: formData.leaveType,
          fromDate: formData.fromDate,
          toDate: formData.toDate,
          purpose: formData.purpose,
          contactNumber: contactNum,
          isHalfDay: norm.isHalfDay,
          halfDayType: norm.halfDayType,
          fromIsHalfDay: norm.fromIsHalfDay,
          fromHalfDayType: norm.fromHalfDayType,
          toIsHalfDay: norm.toIsHalfDay,
          toHalfDayType: norm.toHalfDayType,
          remarks: formData.remarks,
        });
      } else {
        const canUploadFile = canOdUploadFromDevice(auth.getUser() as any);
        const todayStr = new Date().toISOString().split('T')[0];
        const isPastDate = (formData.fromDate && formData.fromDate < todayStr) || (formData.toDate && formData.toDate < todayStr);
        if (isPastDate && !canUploadFile) {
          showOdPastDateAlert(formData.fromDate);
          setLoading(false);
          return;
        }

        if (!canUploadFile && approvedRecordsInfo?.attendanceInfo?.hasAttendance) {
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

        response = await api.applyOD({
          empNo: selectedEmployee.emp_no, // Use emp_no as primary identifier
          odType: formData.odType,
          odType_extended: formData.odType_extended,
          odStartTime: formData.odType_extended === 'hours' ? formData.odStartTime : null,
          odEndTime: formData.odType_extended === 'hours' ? formData.odEndTime : null,
          fromDate: formData.fromDate,
          toDate: formData.toDate,
          purpose: formData.purpose,
          placeVisited: formData.placeVisited,
          contactNumber: contactNum,
          isHalfDay: formData.isHalfDay,
          halfDayType: formData.isHalfDay ? formData.halfDayType : null,
          remarks: formData.remarks,
          isAssigned: true, // Mark as assigned by admin
          startEvidence: {
            photoEvidence: uploadedEvidence,
            geoLocation: geoData,
            submittedAt: new Date().toISOString(),
            exifDateTime: (odInEvidenceFile as any)?.exifDateTime || undefined,
            photoFromDeviceFile: odInPhotoFromDeviceFile,
          },
          // backward compatibility
          photoEvidence: uploadedEvidence,
          geoLocation: geoData,
        });
      }

      if (response.success) {
        const empName = getEmployeeName(selectedEmployee);
        // Show warnings if any (non-approved conflicts)
        if (response.warnings && response.warnings.length > 0) {
          response.warnings.forEach((warning: string) => {
            toast.warning(warning);
          });
        }
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: `${applyType === 'leave' ? 'Leave' : 'OD'} applied successfully for ${empName}`,
          timer: 2000,
          showConfirmButton: false,
        });
        setShowApplyDialog(false);
        resetForm();
        loadData();
      } else {
        const errMsg = response.error || 'Failed to apply';
        if (applyType === 'od' && /single punch|null punches/i.test(errMsg)) {
          showOdSinglePunchAlert(formData.fromDate);
        } else if (applyType === 'od' && /past dates|file upload permission/i.test(errMsg)) {
          showOdPastDateAlert();
        } else {
          toast.error(errMsg);
        }
        // Show warnings even on error (for non-approved conflicts)
        if (response.warnings && response.warnings.length > 0) {
          response.warnings.forEach((warning: string) => {
            toast.warning(warning);
          });
        }
      }
    } catch (err: any) {
      const errMsg = err.message || 'Failed to apply';
      if (applyType === 'od' && /single punch|null punches/i.test(errMsg)) {
        showOdSinglePunchAlert(formData.fromDate);
      } else if (applyType === 'od' && /past dates|file upload permission/i.test(errMsg)) {
        showOdPastDateAlert();
      } else {
        toast.error(errMsg);
      }
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };
  const exportToPDF = async (options = { includeLeaves: true, includeODs: true, includeSummary: true }) => {
    const filters = getLeavesODFilters();
    const toastId = toast.loading('Generating PDF report...');

    try {
      const blob = await api.downloadLeaveODReportPDF({
        ...filters,
        status: activeTab === 'pending' ? ACTION_REQUIRED_EXPORT_STATUS : undefined,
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
    const filters = getLeavesODFilters();
    const toastId = toast.loading('Generating Excel report...');

    try {
      const blob = await api.downloadLeaveODReportXLSX({
        ...filters,
        status: activeTab === 'pending' ? ACTION_REQUIRED_EXPORT_STATUS : undefined,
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
        loadDashboardStats();
        if (activeTab === 'pending') loadPendingData(pendingLeavesPage, pendingODsPage);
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

      const uploadRes = await api.uploadEvidence(odOutEvidenceFile) as any;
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
        const movedToPending = response?.data?.status === 'pending';
        setShowOutEvidenceDialog(false);
        setOdOutEvidenceFile(null);
        setOdOutLocationData(null);
        setOdOutPhotoFromDeviceFile(false);
        setShowDetailDialog(false);
        setSelectedItem(null);
        await loadData();
        if (activeTab === 'pending') {
          await loadPendingData();
        }
        const classMsg =
          (response.data as any)?.durationClassification?.employeeMessage;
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
              ? `OD OUT submitted as ${typeLabel}. ${movedToPending ? 'Request moved to pending.' : ''}`
              : movedToPending
                ? 'OD OUT submitted. Request moved to pending.'
                : 'OD OUT evidence submitted.'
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

  const odLocationTrailWatchKey = useMemo(() => {
    if (typeof window === 'undefined') return 'ssr';
    const si = selectedItem as any;
    const au = auth.getUser() as any;
    if (!showDetailDialog || detailType !== 'od' || !si?._id || showOutEvidenceDialog) return 'off';
    if (!canRecordOdLocationTrail(si, au)) return 'off';
    return [
      'on',
      String(si._id),
      String(si.status ?? ''),
      si?.endEvidence?.submittedAt ? '1' : '0',
      hasOdInEvidenceSubmitted(si) ? '1' : '0',
      String(au?._id ?? ''),
      String(au?.id ?? ''),
      String(au?.employeeRef ?? ''),
      String(au?.emp_no ?? ''),
      String(au?.employeeId ?? ''),
      String(au?.role ?? ''),
    ].join('|');
  }, [showDetailDialog, detailType, selectedItem, showOutEvidenceDialog]);

  useEffect(() => {
    if (typeof window === 'undefined' || !navigator?.geolocation) return undefined;
    if (!odLocationTrailWatchKey.startsWith('on|')) return undefined;
    const au = auth.getUser() as any;
    const od = selectedItem as any;
    if (!canRecordOdLocationTrail(od, au) || !od?._id) return undefined;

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
    setLoadingMessage('');
    setOdInLocationData(null);
    setOdInPhotoFromDeviceFile(false);
    setOdOutEvidenceFile(null);
    setOdOutLocationData(null);
    setOdOutPhotoFromDeviceFile(false);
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
  };

  const handleSelectEmployee = (employee: Employee) => {
    setSelectedEmployee(employee);
    setEmployeeSearch('');
    setShowEmployeeDropdown(false);
    // Pre-fill contact number if available
    const phone = employee.phone_number || (employee as any).phone || '';
    if (phone) {
      setFormData(prev => ({ ...prev, contactNumber: phone }));
    }
    // Reset approved records info when employee changes
    setApprovedRecordsInfo(null);
  };

  // Check approved records when employee and date are selected
  useEffect(() => {
    const checkApprovedRecords = async () => {
      if (!selectedEmployee || !formData.fromDate) {
        setApprovedRecordsInfo(null);
        return;
      }

      // Only check if it's a single day (same fromDate and toDate)
      if (formData.fromDate === formData.toDate || !formData.toDate) {
        setCheckingApprovedRecords(true);
        try {
          const response = await api.getApprovedRecordsForDate(
            selectedEmployee._id,
            selectedEmployee.emp_no,
            formData.fromDate
          );

          if (response.success && response.data) {
            setApprovedRecordsInfo(response.data);

            // Trigger single-punch alert immediately when selecting a single-punch date for OD apply
            if (applyType === 'od' && !canOdUploadFromDevice(auth.getUser() as any) && response.data.attendanceInfo?.hasAttendance) {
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
  }, [selectedEmployee, formData.fromDate, formData.toDate]);

  const targetEmployeeId = selectedEmployee?._id;
  const hasValidEmployeeId = targetEmployeeId && String(targetEmployeeId).length === 24 && !String(targetEmployeeId).startsWith('current');

  const selectedLeaveTypeUpper = String(formData.leaveType || '').toUpperCase();
  const isCapTrackedLeave =
    applyType === 'leave' && ['CL', 'CCL', 'EL'].includes(selectedLeaveTypeUpper);
  const canFetchCLBalance = !!hasValidEmployeeId;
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
    if (!canFetchCLBalance) {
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
    targetEmployeeId,
  ]);

  // Check holiday status for OD
  useEffect(() => {
    const checkHolidayStatus = async () => {
      const currentUser = auth.getUser();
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
  }, [applyType, formData.fromDate, selectedEmployee]);

  const openApplyDialog = (type: 'leave' | 'od') => {
    setApplyType(type);

    // Reset form first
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

    // Auto-select if only one type available
    if (type === 'leave' && leaveTypes.length === 1) {
      setFormData(prev => ({ ...prev, leaveType: leaveTypes[0].code }));
    } else if (type === 'od' && odTypes.length === 1) {
      setFormData(prev => ({ ...prev, odType: odTypes[0].code }));
    }

    setShowApplyDialog(true);
  };

  const openExportPDFDialog = () => {
    setExportPDFOptions({
      includeLeaves: true,
      includeODs: true
    });
    setShowExportPDFDialog(true);
  };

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
  const [canRevoke, setCanRevoke] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isSubAdmin, setIsSubAdmin] = useState(false);
  const [isHR, setIsHR] = useState(false);
  const [isManager, setIsManager] = useState(false);
  const [isHOD, setIsHOD] = useState(false);

  useEffect(() => {
    const user = auth.getUser();
    if (user) {
      setIsSuperAdmin(user.role === 'super_admin');
      setIsSubAdmin(user.role === 'sub_admin');
      setIsHR(user.role === 'hr');
      setIsManager(user.role === 'manager');
      setIsHOD(user.role === 'hod');
    }
  }, []);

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
          numberOfDays: s.numberOfDays ?? (s.isHalfDay ? 0.5 : 1),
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

      let enrichedItem: LeaveApplication | ODApplication = item;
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

      // Check if revocation is possible:
      // - Backend allows revocation by the original actor OR higher authority (HR/Super Admin) within a time window.
      const wf = (enrichedItem as any).workflow;
      const chain = wf?.approvalChain || [];
      const approvedSteps = chain.filter((s: any) => s.status === 'approved');
      const lastApproved = approvedSteps[approvedSteps.length - 1];
      const user = auth.getUser() as any;
      // `auth.getUser()` stores the user id under `id` (not `_id`) in this codebase.
      const userId = user?._id || user?.id || user?.userId;
      const userRole = user?.role;

      if (lastApproved) {
        const approverId =
          (lastApproved.actionBy?._id || lastApproved.actionBy)?.toString?.() ||
          String(lastApproved.actionBy || '');
        const approvedAt =
          lastApproved.updatedAt ||
          (enrichedItem as any).approvals?.[lastApproved.role || lastApproved.stepRole]?.approvedAt;
        const hoursSince = approvedAt ? (Date.now() - new Date(approvedAt).getTime()) / (1000 * 60 * 60) : 999;

        const isHigherAuthority = ['super_admin', 'hr'].includes(userRole || '');
        const isOriginalActor = userId ? approverId === String(userId) : false;

        // Keep aligned with backend `revocationWindow = 48` hours.
        setCanRevoke((isHigherAuthority || isOriginalActor) && hoursSince <= 48);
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

  const totalPending = pendingLeavesTotal + pendingODsTotal;

  const applyFilters = (item: LeaveApplication | ODApplication) => {
    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase();
      const empName = item.employeeId?.employee_name || item.employeeId?.first_name || '';
      const empNo = item.emp_no || item.employeeId?.emp_no || '';
      const desig = getItemDesignationName(item);
      if (
        !empName.toLowerCase().includes(lowerSearch) &&
        !empNo.toLowerCase().includes(lowerSearch) &&
        !(desig && desig.toLowerCase().includes(lowerSearch))
      ) {
        return false;
      }
    }

    const emp = item.employeeId as any;
    if (leaveFilters.division.length > 0) {
      const divId = typeof emp?.division === 'object' ? String(emp?.division?._id) : String(emp?.division_id || emp?.division);
      if (!leaveFilters.division.includes(divId)) return false;
    }
    if (leaveFilters.department.length > 0) {
      const deptId = typeof emp?.department === 'object' ? String(emp?.department?._id) : String(emp?.department_id || emp?.department);
      if (!leaveFilters.department.includes(deptId)) return false;
    }
    if (leaveFilters.designation.length > 0) {
      const desigId = typeof emp?.designation === 'object' ? String(emp?.designation?._id) : String(emp?.designation_id || emp?.designation);
      if (!leaveFilters.designation.includes(desigId)) return false;
    }

    return true;
  };

  const getRoleOrderFromItem = (item: LeaveApplication | ODApplication): string[] => {
    const chain = (item as any).workflow?.approvalChain;
    if (!chain || !Array.isArray(chain) || chain.length === 0) return [];
    const sorted = chain.slice().sort((a: any, b: any) => (a.stepOrder ?? 999) - (b.stepOrder ?? 999));
    return sorted.map((s: any) => String(s.role || s.stepRole || '').toLowerCase()).filter(Boolean);
  };

  const canPerformAction = (item: LeaveApplication | ODApplication, source?: 'leave' | 'od') => {
    const user = auth.getUser() as any;
    if (!user || user.role === 'employee') return false;
    if (['super_admin', 'sub_admin'].includes(user.role)) return !['approved', 'rejected', 'cancelled'].includes(item.status);
    const isOD = source === 'od' || ((item as any).odType !== undefined);
    const allowHigher = isOD ? odWorkflowAllowHigherAuthority : leaveWorkflowAllowHigherAuthority;
    const itemRoleOrder = getRoleOrderFromItem(item);
    const globalRoleOrder = isOD ? odWorkflowRoleOrder : leaveWorkflowRoleOrder;
    const roleOrder = itemRoleOrder.length > 0 ? itemRoleOrder : globalRoleOrder;
    const next = String((item as any).workflow?.nextApproverRole || (item as any).workflow?.nextApprover || '').toLowerCase();
    const role = String(user.role || '').toLowerCase();

    if (allowHigher && item.status.endsWith('_rejected') && item.status !== 'rejected') {
      const rejectingRole = item.status.replace('_rejected', '');
      if (roleOrder.length > 0) {
        const rejectIdx = roleOrder.indexOf(rejectingRole);
        let userIdx = roleOrder.indexOf(role);
        if (userIdx === -1 && (role === 'hr' || role === 'super_admin' || role === 'sub_admin')) userIdx = roleOrder.length;
        if (userIdx === -1 && role === 'manager') {
          const reportingIdx = roleOrder.indexOf('reporting_manager');
          const hrIdx = roleOrder.indexOf('hr');
          userIdx = reportingIdx >= 0 ? reportingIdx : (hrIdx >= 0 ? hrIdx : roleOrder.length);
        }
        if (rejectIdx >= 0 && userIdx > rejectIdx) return true;
      }
    }

    if (!next) return false;
    if (role === next || (next === 'final_authority' && role === 'hr') || (next === 'reporting_manager' && ['manager', 'hod'].includes(role))) return true;
    if (allowHigher && roleOrder.length > 0) {
      const nextIdx = roleOrder.indexOf(next);
      let userIdx = roleOrder.indexOf(role);
      if (userIdx === -1 && (role === 'hr' || role === 'super_admin' || role === 'sub_admin')) userIdx = roleOrder.length;
      if (userIdx === -1 && role === 'manager') {
        const reportingIdx = roleOrder.indexOf('reporting_manager');
        const hrIdx = roleOrder.indexOf('hr');
        userIdx = reportingIdx >= 0 ? reportingIdx : (hrIdx >= 0 ? hrIdx : roleOrder.length);
      }
      if (nextIdx >= 0 && userIdx >= 0 && userIdx >= nextIdx) return true;
    }
    return false;
  };

  // Skeleton for table rows (used when loading)
  const TableSkeletonRows = ({ rows = 8, cols = 7 }: { rows?: number; cols?: number }) => (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} className="animate-pulse">
          {Array.from({ length: cols }).map((_, j) => (
            <td key={j} className="px-4 py-3">
              <div className="h-4 bg-slate-200 dark:bg-slate-600 rounded w-full max-w-[120px]" style={{ width: j === 0 ? '80%' : j === cols - 1 ? '60%' : undefined }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );

  return (
    <div className="max-w-[1920px] mx-auto">
      {/* Header */}
      <div className="mb-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Leave & OD Management</h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Manage leave applications and on-duty requests
            </p>
          </div>
          <div className="flex items-center gap-3 overflow-x-auto hide-scrollbar">
            {/* Pay Period / Date Range — Desktop Only */}
            <div className="hidden lg:flex items-center gap-2 border-r border-slate-200 dark:border-slate-700 pr-4 mr-2 shrink-0">
              <button
                type="button"
                onClick={() => shiftMonth('prev')}
                className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-colors shrink-0"
                title="Previous Month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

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
                className="h-8 w-32 rounded-lg border border-slate-200 bg-white py-0 px-2 text-[9px] font-black uppercase tracking-wider text-slate-800 shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 cursor-pointer appearance-none text-center"
              >
                <option value="__custom__">Custom range…</option>
                {payPeriodOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => shiftMonth('next')}
                className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-colors shrink-0"
                title="Next Month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 px-2 h-9 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm shrink-0">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                  className="bg-transparent border-0 text-[10px] font-bold text-slate-900 dark:text-white focus:ring-0 p-0 cursor-pointer w-20"
                />
                <span className="text-slate-400 text-[10px] px-0.5">→</span>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                  className="bg-transparent border-0 text-[10px] font-bold text-slate-900 dark:text-white focus:ring-0 p-0 cursor-pointer w-20 text-right"
                />
                {loading && (
                    <div className="w-3 h-3 border-2 border-blue-500 border-t-transparent rounded-full animate-spin shrink-0" />
                )}
              </div>
            </div>

            <button
              onClick={openExportPDFDialog}
              className="group flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all active:scale-[0.98] shrink-0"
              title="Download PDF report"
            >
              <Download className="w-4 h-4 text-slate-500 dark:text-slate-400 group-hover:scale-110 transition-transform" />
              <span className="hidden sm:inline">PDF</span>
            </button>
            <button
              onClick={() =>
                exportToXLSX({
                  includeLeaves: activeTab !== 'od',
                  includeODs: activeTab !== 'leaves',
                  includeSummary: true,
                })
              }
              className="group flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold shadow-sm hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 transition-all active:scale-[0.98] shrink-0"
              title="Download Excel report"
            >
              <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
              <span className="hidden sm:inline">Excel</span>
            </button>
            <button
              onClick={() => openApplyDialog('leave')}
              className="flex items-center gap-2 h-9 px-3 rounded-lg bg-gradient-to-r from-green-500 to-green-600 text-white text-xs font-semibold shadow-sm hover:shadow-md transition-all active:scale-[0.98] shrink-0"
            >
              <PlusIcon />
              <span className="hidden sm:inline">Apply Leave / OD</span>
            </button>
          </div>
        </div>
      </div>

      {/* Date Filter — Mobile Only */}
      <div className="lg:hidden mb-6">
        <div className="flex flex-col gap-3 p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider shrink-0">Pay Period</span>
            <div className="flex items-center gap-1.5 flex-1 justify-end">
              <button
                type="button"
                onClick={() => shiftMonth('prev')}
                className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-colors shrink-0"
                title="Previous Month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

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
                className="h-8 min-w-0 flex-1 max-w-[12rem] rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-900 px-2 text-[9px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 appearance-none text-center"
              >
                <option value="__custom__">Custom range…</option>
                {payPeriodOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => shiftMonth('next')}
                className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-colors shrink-0"
                title="Next Month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <div className="flex flex-1 items-center justify-between">
              <input
                type="date"
                value={dateRange.from}
                onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                className="bg-transparent border-0 text-[11px] font-bold text-slate-900 dark:text-white focus:ring-0 p-0 cursor-pointer w-full"
              />
              <span className="text-slate-400 px-2">→</span>
              <input
                type="date"
                value={dateRange.to}
                onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                className="bg-transparent border-0 text-[11px] font-bold text-slate-900 dark:text-white focus:ring-0 p-0 cursor-pointer text-right w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <DetailedStatCard
          title="Leave Statistics"
          total={dashboardStats.totalLeaves}
          icon={Calendar}
          colorClass="bg-gradient-to-br from-blue-500 to-blue-600"
          loading={loadingStats}
          breakdown={[
            { label: 'Approved', value: dashboardStats.totalApprovedLeaves, color: 'bg-emerald-500' },
            { 
              label: 'Pending', 
              value: dashboardStats.totalPendingLeaves, 
              color: 'bg-amber-500', 
              clickable: true,
              onClick: () => setBreakdownModal({ isOpen: true, title: 'Leave Status', data: dashboardStats.leavesBreakdown, kind: 'leave' })
            },
            { label: 'Rejected', value: dashboardStats.totalRejectedLeaves, color: 'bg-rose-600' },
          ]}
        />
        <DetailedStatCard
          title="OD Statistics"
          total={dashboardStats.totalODs}
          icon={Briefcase}
          colorClass="bg-gradient-to-br from-purple-500 to-purple-600"
          loading={loadingStats}
          breakdown={[
            { label: 'Approved', value: dashboardStats.totalApprovedODs, color: 'bg-emerald-500' },
            { 
              label: 'Pending', 
              value: dashboardStats.totalPendingODs, 
              color: 'bg-amber-500', 
              clickable: true,
              onClick: () => setBreakdownModal({ isOpen: true, title: 'OD Status', data: dashboardStats.odsBreakdown, kind: 'od' })
            },
            { label: 'Rejected', value: dashboardStats.totalRejectedODs, color: 'bg-rose-600' },
          ]}
        />
      </div>

      {/* Tabs and Filters Unified Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700 pb-1 relative z-40">
        <div className="flex gap-2 -mb-px">
          <button
            onClick={() => setActiveTab('leaves')}
            className={`px-4 py-2.5 font-medium text-sm transition-all border-b-2 ${activeTab === 'leaves'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
          >
            <span className="flex items-center gap-2">
              <CalendarIcon />
              Leaves ({loadingStats ? '…' : dashboardStats.totalLeaves})
            </span>
          </button>
          <button
            onClick={() => setActiveTab('od')}
            className={`px-4 py-2.5 font-medium text-sm transition-all border-b-2 ${activeTab === 'od'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
          >
            <span className="flex items-center gap-2">
              <BriefcaseIcon />
              On Duty ({loadingStats ? '…' : dashboardStats.totalODs})
            </span>
          </button>
          <button
            onClick={() => setActiveTab('pending')}
            className={`px-4 py-2.5 font-medium text-sm transition-all border-b-2 ${activeTab === 'pending'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
          >
            <span className="flex items-center gap-2">
              <ClockIcon />
              Actions Required ({loadingStats ? '…' : dashboardStats.totalPending})
            </span>
          </button>
        </div>

        {/* Global Filters Aligned Right */}
        <div className="flex flex-nowrap items-center gap-2 pb-1.5">
          <MultiSelect
            options={divisions.map(d => ({ name: d?.name || 'Unknown', id: String(d?._id || '') }))}
            selectedIds={leaveFilters.division}
            onChange={(vals) => setLeaveFilters(prev => ({ ...prev, division: vals, department: [] }))}
            placeholder="Divisions"
            className="min-w-[130px]"
          />

          <MultiSelect
            options={filteredDepartments.map(d => ({ name: d?.name || 'Unknown', id: String(d?._id || '') }))}
            selectedIds={leaveFilters.department}
            onChange={(vals) => setLeaveFilters(prev => ({ ...prev, department: vals }))}
            placeholder="Departments"
            className="min-w-[130px]"
          />

          <MultiSelect
            options={designations.map(d => ({ name: d?.name || 'Unknown', id: String(d?._id || '') }))}
            selectedIds={leaveFilters.designation}
            onChange={(vals) => setLeaveFilters(prev => ({ ...prev, designation: vals }))}
            placeholder="Designations"
            className="min-w-[130px]"
          />

          <select
            value={activeTab === 'od' ? leaveFilters.odStatus : leaveFilters.leaveStatus}
            onChange={(e) =>
              setLeaveFilters(prev => (
                activeTab === 'od'
                  ? { ...prev, odStatus: e.target.value }
                  : { ...prev, leaveStatus: e.target.value }
              ))
            }
            className="h-9 pl-3 pr-8 text-[11px] font-bold uppercase tracking-wider bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 shadow-sm"
          >
            {(activeTab === 'od' ? odStatusFilterOptions : leaveStatusFilterOptions).map((opt) => (
              <option key={opt.value || 'all'} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          {activeTab === 'od' && (
            <select
              value={leaveFilters.odPlace}
              onChange={(e) => setLeaveFilters(prev => ({ ...prev, odPlace: e.target.value }))}
              className="h-9 pl-3 pr-8 text-[11px] font-bold uppercase tracking-wider bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 shadow-sm min-w-[170px]"
            >
              <option value="">Place</option>
              <option value="Organization Campus (Auto)">Organization Campus (Auto)</option>
            </select>
          )}

          <div className="relative min-w-[150px]">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <SearchIcon />
            </div>
            <input
              type="text"
              placeholder="Search..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="block w-full h-9 rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-1 text-[11px] font-bold shadow-sm focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          {activeTab === 'od' && (
            <button
              onClick={() => setShowODMap(true)}
              className="h-9 px-3 inline-flex items-center justify-center gap-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-black uppercase tracking-wider shadow-sm"
            >
              <Briefcase className="w-3.5 h-3.5" />
              Open OD Map
            </button>
          )}

        </div>
      </div>

      {/* Content */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 overflow-hidden">
        {activeTab === 'leaves' && (
          <>
            {/* Pagination at top for Leaves */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50">
              <span className="text-sm text-slate-600 dark:text-slate-400">
                {!loading && leavesTotal > 0 ? `${leavesTotal} total` : loading ? 'Loading…' : 'No records'}
                {!loading && leavesTotal > 0 && ` · Page ${leavesPage} of ${Math.ceil(leavesTotal / leavesLimit) || 1}`}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">Per page</span>
                <select
                  value={leavesLimit}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setLeavesLimit(val);
                    loadLeavesData(1, val);
                  }}
                  disabled={loading}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm text-slate-700 dark:text-slate-300 disabled:opacity-50"
                >
                  {PER_PAGE_OPTIONS.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
                {leavesTotal > leavesLimit && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={leavesPage <= 1 || loading}
                      onClick={() => loadLeavesData(leavesPage - 1)}
                      className="px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={leavesPage >= Math.ceil(leavesTotal / leavesLimit) || loading}
                      onClick={() => loadLeavesData(leavesPage + 1)}
                      className="px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Employee</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Division</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Department</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Duration</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Days</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Applied By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {loading ? <TableSkeletonRows rows={10} cols={9} /> : leaves.map((leave) => (
                  <tr
                    key={leave._id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer transition-colors"
                    onClick={() => openDetailDialog(leave, 'leave')}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {leave.employeeId?.employee_name || `${leave.employeeId?.first_name || ''} ${leave.employeeId?.last_name || ''}`.trim() || leave.emp_no}
                      </div>
                      <div className="text-xs text-slate-500">{formatEmpNoWithDesignation(leave)}</div>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {getItemDivisionName(leave)}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {getItemDepartmentName(leave)}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300 capitalize">
                      {leave.leaveType?.replace('_', ' ') || '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {formatDate(leave.fromDate)} - {formatDate(leave.toDate)}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-slate-900 dark:text-white">
                      {leave.numberOfDays}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-lg capitalize ${getStatusColor(leave.status)}`}>
                        {leave.status?.replace('_', ' ') || '-'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {leave.appliedBy?.name || 'Self'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500">
                      {formatDate(leave.appliedAt)}
                    </td>
                  </tr>
                ))}
                {!loading && leaves.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No leave applications found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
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

            {/* Pagination at top for OD */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50">
              <span className="text-sm text-slate-600 dark:text-slate-400">
                {!loading && odsTotal > 0 ? `${odsTotal} total` : loading ? 'Loading…' : 'No records'}
                {!loading && odsTotal > 0 && ` · Page ${odsPage} of ${Math.ceil(odsTotal / odsLimit) || 1}`}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">Per page</span>
                <select
                  value={odsLimit}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setODsLimit(val);
                    loadODsData(1, val);
                  }}
                  disabled={loading}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm text-slate-700 dark:text-slate-300 disabled:opacity-50"
                >
                  {PER_PAGE_OPTIONS.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
                {odsTotal > odsLimit && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={odsPage <= 1 || loading}
                      onClick={() => loadODsData(odsPage - 1)}
                      className="px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={odsPage >= Math.ceil(odsTotal / odsLimit) || loading}
                      onClick={() => loadODsData(odsPage + 1)}
                      className="px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Employee</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Division</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Department</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Place</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Duration</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Applied By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {loading ? <TableSkeletonRows rows={10} cols={9} /> : ods.map((od) => (
                  <tr
                    key={od._id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer transition-colors"
                    onClick={() => openDetailDialog(od, 'od')}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {od.employeeId?.employee_name || `${od.employeeId?.first_name || ''} ${od.employeeId?.last_name || ''}`.trim() || od.emp_no}
                      </div>
                      <div className="text-xs text-slate-500">{formatEmpNoWithDesignation(od)}</div>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {getItemDivisionName(od)}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {getItemDepartmentName(od)}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300 capitalize">
                      {od.odType?.replace('_', ' ') || '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300 max-w-[200px] truncate">
                      {od.placeVisited || '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {od.odType_extended === 'hours' ? (
                        <div>
                          <div className="font-semibold">{formatDate(od.fromDate)}</div>
                          <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                            {formatTime(od.odStartTime)} – {formatTime(od.odEndTime)} ({formatHoursMins(calculateTimeDuration(od.odStartTime, od.odEndTime))})
                          </div>
                        </div>
                      ) : (
                        `${formatDate(od.fromDate)}${formatDate(od.fromDate) !== formatDate(od.toDate) ? ` – ${formatDate(od.toDate)}` : ''}`
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-lg capitalize ${getStatusColor(od.status)}`}>
                        {od.status?.replace('_', ' ') || '-'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {od.assignedBy?.name || od.appliedBy?.name || (od.appliedBy == null ? 'System' : 'Self')}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500">
                      {formatDate(od.appliedAt)}
                    </td>
                  </tr>
                ))}
                {!loading && ods.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No OD applications found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
        )}

        {activeTab === 'pending' && (
          <div className="p-4 space-y-6">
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
                <CalendarIcon />
                Pending Leaves ({loadingPending ? '…' : pendingLeavesTotal})
              </button>
              <button
                onClick={() => setPendingTab('od')}
                className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all border ${
                  pendingTab === 'od'
                    ? 'bg-purple-600 text-white border-purple-600 shadow-lg shadow-purple-500/20'
                    : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800 hover:border-purple-400'
                }`}
              >
                <BriefcaseIcon />
                Pending ODs ({loadingPending ? '…' : pendingODsTotal})
              </button>
            </div>
            {/* Pending: Per page & summary */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-600 dark:text-slate-400">
                {!loadingPending ? `${pendingLeavesTotal + pendingODsTotal} total pending` : 'Loading…'}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Per page</span>
                <select
                  value={pendingLimit}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setPendingLimit(val);
                    setPendingLeavesPage(1);
                    setPendingODsPage(1);
                    loadPendingData(1, 1, val);
                  }}
                  disabled={loadingPending}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50"
                >
                  {PER_PAGE_OPTIONS.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Pending Leaves */}
            {pendingTab === 'leaves' && (
              <div>
              <h3 className="inline-flex items-center gap-2 rounded-xl bg-blue-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-blue-700 dark:bg-blue-400/20 dark:text-blue-300 mb-3 border border-blue-200/60 dark:border-blue-500/30">
                <CalendarIcon />
                Pending Leaves ({loadingPending ? '…' : pendingLeavesTotal})
              </h3>

              {/* Desktop: Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Employee</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Division</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Department</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Type</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Dates</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Days</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Status</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {loadingPending ? <TableSkeletonRows rows={6} cols={8} /> : (
                      <>
                    {pendingLeaves.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No pending leaves</td></tr>
                    )}
                    {pendingLeaves.map((leave) => (
                      <tr
                        key={leave._id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer"
                        onClick={() => openDetailDialog(leave, 'leave')}
                      >
                        <td className="px-4 py-3">
                          <div className="min-w-0" title={[String(getEmployeeName({ employee_name: leave.employeeId?.employee_name ?? '', first_name: leave.employeeId?.first_name, last_name: leave.employeeId?.last_name, emp_no: leave.employeeId?.emp_no ?? leave.emp_no ?? '' } as Employee) || '—'), getItemDesignationName(leave), String(leave.employeeId?.emp_no ?? leave.emp_no ?? '')].filter(Boolean).join(' · ')}>
  <div className={`font-semibold truncate text-slate-900 dark:text-white text-sm`}>
    {getEmployeeName({ employee_name: leave.employeeId?.employee_name ?? '', first_name: leave.employeeId?.first_name, last_name: leave.employeeId?.last_name, emp_no: leave.employeeId?.emp_no ?? leave.emp_no ?? '' } as Employee) || '—'}
  </div>
  {getItemDesignationName(leave) ? (
    <div className="mt-1 truncate text-[9px] font-medium italic text-slate-600 dark:text-slate-400">
      {getItemDesignationName(leave)}
    </div>
  ) : null}
  {leave.employeeId?.emp_no ?? leave.emp_no ? (
    <div className="mt-1 truncate text-[9px] text-slate-500 dark:text-slate-400">{leave.employeeId?.emp_no ?? leave.emp_no}</div>
  ) : null}
  {leave.employeeId?.leftDate ? (
    <div className="mt-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400">
      Left{' '}
      {new Date(leave.employeeId.leftDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
    </div>
  ) : null}
</div>
                        </td>
                        <td className="px-4 py-3">{getItemDivisionName(leave)}</td>
                        <td className="px-4 py-3">{getItemDepartmentName(leave)}</td>
                        <td className="px-4 py-3">{leave.leaveType}</td>
                        <td className="px-4 py-3">{formatDate(leave.fromDate)} – {formatDate(leave.toDate)}</td>
                        <td className="px-4 py-3">{leave.numberOfDays}</td>
                        <td className="px-4 py-3"><span className={`px-2 py-0.5 text-xs font-medium rounded ${getStatusColor(leave.status)}`}>{formatLeaveLbl(leave.status)}</span></td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={isRequestActionBusy('leave', leave._id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAction(leave._id, 'leave', 'approve');
                            }}
                            className="px-2 py-1 text-xs font-medium text-green-700 bg-green-100 rounded hover:bg-green-200 mr-1 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isRequestActionBusy('leave', leave._id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAction(leave._id, 'leave', 'reject');
                            }}
                            className="px-2 py-1 text-xs font-medium text-red-700 bg-red-100 rounded hover:bg-red-200 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Reject'}
                          </button>
                        </td>
                      </tr>
                    ))}
                      </>
                    )}
                  </tbody>
                </table>
                {pendingLeavesTotal > pendingLimit && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50">
                    <span className="text-xs text-slate-600 dark:text-slate-400">Page {pendingLeavesPage} of {Math.ceil(pendingLeavesTotal / pendingLimit) || 1}</span>
                    <div className="flex gap-2">
                      <button disabled={pendingLeavesPage <= 1} onClick={() => { const prev = pendingLeavesPage - 1; setPendingLeavesPage(prev); loadPendingData(prev, pendingODsPage); }} className="px-3 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-600 disabled:opacity-50">Prev</button>
                      <button disabled={pendingLeavesPage >= Math.ceil(pendingLeavesTotal / pendingLimit)} onClick={() => { const next = pendingLeavesPage + 1; setPendingLeavesPage(next); loadPendingData(next, pendingODsPage); }} className="px-3 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-600 disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile: Cards */}
              <div className="md:hidden space-y-3">
                {loadingPending && (
                  <>
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-700 dark:bg-slate-900/50 animate-pulse">
                        <div className="h-4 bg-slate-200 dark:bg-slate-600 rounded w-3/4 mb-2" />
                        <div className="h-3 bg-slate-200 dark:bg-slate-600 rounded w-1/2 mb-2" />
                        <div className="h-3 bg-slate-200 dark:bg-slate-600 rounded w-1/3" />
                      </div>
                    ))}
                  </>
                )}
                {!loadingPending && pendingLeaves.length === 0 && <div className="text-center py-6 text-slate-500 text-sm">No pending leaves</div>}
                {!loadingPending && pendingLeaves.map((leave) => (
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
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-700 dark:bg-slate-900/50 cursor-pointer hover:border-blue-300 dark:hover:border-blue-600 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white">{getEmployeeName({ employee_name: leave.employeeId?.employee_name ?? '', first_name: leave.employeeId?.first_name, last_name: leave.employeeId?.last_name, emp_no: leave.employeeId?.emp_no ?? leave.emp_no ?? '' } as Employee)}</div>
                        <div className="text-xs text-slate-500">({formatEmpNoWithDesignation(leave)}) · {leave.leaveType} · {leave.numberOfDays}d</div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{formatDate(leave.fromDate)} – {formatDate(leave.toDate)}</div>
                        <span className={`inline-block mt-2 px-2 py-0.5 text-xs font-medium rounded ${getStatusColor(leave.status)}`}>{leave.status?.replace('_', ' ') ?? 'pending'}</span>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isRequestActionBusy('leave', leave._id)}
                          onClick={() => handleAction(leave._id, 'leave', 'approve')}
                          className="px-2 py-1 text-xs font-medium text-green-700 bg-green-100 rounded disabled:opacity-50 disabled:pointer-events-none"
                        >
                          {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={isRequestActionBusy('leave', leave._id)}
                          onClick={() => handleAction(leave._id, 'leave', 'reject')}
                          className="px-2 py-1 text-xs font-medium text-red-700 bg-red-100 rounded disabled:opacity-50 disabled:pointer-events-none"
                        >
                          {isRequestActionBusy('leave', leave._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Reject'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {!loadingPending && pendingLeavesTotal > pendingLimit && (
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-slate-500">Page {pendingLeavesPage} of {Math.ceil(pendingLeavesTotal / pendingLimit) || 1}</span>
                    <div className="flex gap-2">
                      <button disabled={pendingLeavesPage <= 1} onClick={() => { const prev = pendingLeavesPage - 1; setPendingLeavesPage(prev); loadPendingData(prev, pendingODsPage); }} className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-50">Prev</button>
                      <button disabled={pendingLeavesPage >= Math.ceil(pendingLeavesTotal / pendingLimit)} onClick={() => { const next = pendingLeavesPage + 1; setPendingLeavesPage(next); loadPendingData(next, pendingODsPage); }} className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>
              </div>
            )}

            {/* Pending ODs */}
            {pendingTab === 'od' && (
              <div>
              <h3 className="inline-flex items-center gap-2 rounded-xl bg-purple-500/15 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-purple-700 dark:bg-purple-400/20 dark:text-purple-300 mb-3 border border-purple-200/60 dark:border-purple-500/30">
                <BriefcaseIcon />
                Pending ODs ({loadingPending ? '…' : pendingODsTotal})
              </h3>

              {/* Desktop: Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Employee</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Division</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Department</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Type</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Place</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Dates</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Days</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">Status</th>
                      <th className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {loadingPending ? <TableSkeletonRows rows={6} cols={9} /> : (
                      <>
                    {pendingODs.length === 0 && (
                      <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">No pending ODs</td></tr>
                    )}
                    {pendingODs.map((od) => (
                      <tr
                        key={od._id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer"
                        onClick={() => openDetailDialog(od, 'od')}
                      >
                        <td className="px-4 py-3">
                          <div className="min-w-0" title={[String(getEmployeeName({ employee_name: od.employeeId?.employee_name ?? '', first_name: od.employeeId?.first_name, last_name: od.employeeId?.last_name, emp_no: od.employeeId?.emp_no ?? od.emp_no ?? '' } as Employee) || '—'), getItemDesignationName(od), String(od.employeeId?.emp_no ?? od.emp_no ?? '')].filter(Boolean).join(' · ')}>
  <div className={`font-semibold truncate text-slate-900 dark:text-white text-sm`}>
    {getEmployeeName({ employee_name: od.employeeId?.employee_name ?? '', first_name: od.employeeId?.first_name, last_name: od.employeeId?.last_name, emp_no: od.employeeId?.emp_no ?? od.emp_no ?? '' } as Employee) || '—'}
  </div>
  {getItemDesignationName(od) ? (
    <div className="mt-1 truncate text-[9px] font-medium italic text-slate-600 dark:text-slate-400">
      {getItemDesignationName(od)}
    </div>
  ) : null}
  {od.employeeId?.emp_no ?? od.emp_no ? (
    <div className="mt-1 truncate text-[9px] text-slate-500 dark:text-slate-400">{od.employeeId?.emp_no ?? od.emp_no}</div>
  ) : null}
  {od.employeeId?.leftDate ? (
    <div className="mt-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400">
      Left{' '}
      {new Date(od.employeeId.leftDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
    </div>
  ) : null}
</div>
                        </td>
                        <td className="px-4 py-3">{getItemDivisionName(od)}</td>
                        <td className="px-4 py-3">{getItemDepartmentName(od)}</td>
                        <td className="px-4 py-3">{od.odType}</td>
                        <td className="px-4 py-3 max-w-[120px] truncate" title={od.placeVisited}>{od.placeVisited || '–'}</td>
                        <td className="px-4 py-3">
                          {od.odType_extended === 'hours' ? (
                            <div>
                              <div className="font-semibold">{formatDate(od.fromDate)}</div>
                              <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                                {formatTime(od.odStartTime)} – {formatTime(od.odEndTime)}
                              </div>
                            </div>
                          ) : (
                            `${formatDate(od.fromDate)}${formatDate(od.fromDate) !== formatDate(od.toDate) ? ` – ${formatDate(od.toDate)}` : ''}`
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {od.odType_extended === 'hours' ? (
                            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                              {formatHoursMins(calculateTimeDuration(od.odStartTime, od.odEndTime)) || '—'}
                            </span>
                          ) : (
                            od.numberOfDays
                          )}
                        </td>
                        <td className="px-4 py-3"><span className={`px-2 py-0.5 text-xs font-medium rounded ${getStatusColor(od.status)}`}>{formatOdLbl(od.status)}</span></td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={isRequestActionBusy('od', od._id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAction(od._id, 'od', 'approve');
                            }}
                            className="px-2 py-1 text-xs font-medium text-green-700 bg-green-100 rounded hover:bg-green-200 mr-1 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isRequestActionBusy('od', od._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isRequestActionBusy('od', od._id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAction(od._id, 'od', 'reject');
                            }}
                            className="px-2 py-1 text-xs font-medium text-red-700 bg-red-100 rounded hover:bg-red-200 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isRequestActionBusy('od', od._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Reject'}
                          </button>
                        </td>
                      </tr>
                    ))}
                      </>
                    )}
                  </tbody>
                </table>
                {pendingODsTotal > pendingLimit && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50">
                    <span className="text-xs text-slate-600 dark:text-slate-400">Page {pendingODsPage} of {Math.ceil(pendingODsTotal / pendingLimit) || 1}</span>
                    <div className="flex gap-2">
                      <button disabled={pendingODsPage <= 1} onClick={() => { const prev = pendingODsPage - 1; setPendingODsPage(prev); loadPendingData(pendingLeavesPage, prev); }} className="px-3 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-600 disabled:opacity-50">Prev</button>
                      <button disabled={pendingODsPage >= Math.ceil(pendingODsTotal / pendingLimit)} onClick={() => { const next = pendingODsPage + 1; setPendingODsPage(next); loadPendingData(pendingLeavesPage, next); }} className="px-3 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-600 disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile: Cards */}
              <div className="md:hidden space-y-3">
                {!loadingPending && pendingODs.length === 0 && <div className="text-center py-6 text-slate-500 text-sm">No pending ODs</div>}
                {pendingODs.map((od) => (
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
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-700 dark:bg-slate-900/50 cursor-pointer hover:border-purple-300 dark:hover:border-purple-600 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white">{getEmployeeName({ employee_name: od.employeeId?.employee_name ?? '', first_name: od.employeeId?.first_name, last_name: od.employeeId?.last_name, emp_no: od.employeeId?.emp_no ?? od.emp_no ?? '' } as Employee)}</div>
                        <div className="text-xs text-slate-500">
                          ({formatEmpNoWithDesignation(od)}) · {od.odType_extended === 'hours' ? 'Hours' : od.odType} · {od.odType_extended === 'hours' ? (formatHoursMins(calculateTimeDuration(od.odStartTime, od.odEndTime)) || '—') : `${od.numberOfDays}d`}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                          {od.odType_extended === 'hours' ? (
                            `${formatDate(od.fromDate)} (${formatTime(od.odStartTime)} – ${formatTime(od.odEndTime)})`
                          ) : (
                            `${formatDate(od.fromDate)}${formatDate(od.fromDate) !== formatDate(od.toDate) ? ` – ${formatDate(od.toDate)}` : ''}`
                          )}
                        </div>
                        {od.placeVisited && <div className="text-xs text-slate-500 mt-0.5 truncate">{od.placeVisited}</div>}
                        <span className={`inline-block mt-2 px-2 py-0.5 text-xs font-medium rounded ${getStatusColor(od.status)}`}>{formatOdLbl(od.status)}</span>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isRequestActionBusy('od', od._id)}
                          onClick={() => handleAction(od._id, 'od', 'approve')}
                          className="px-2 py-1 text-xs font-medium text-green-700 bg-green-100 rounded disabled:opacity-50 disabled:pointer-events-none"
                        >
                          {isRequestActionBusy('od', od._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={isRequestActionBusy('od', od._id)}
                          onClick={() => handleAction(od._id, 'od', 'reject')}
                          className="px-2 py-1 text-xs font-medium text-red-700 bg-red-100 rounded disabled:opacity-50 disabled:pointer-events-none"
                        >
                          {isRequestActionBusy('od', od._id) ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Reject'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {pendingODsTotal > pendingLimit && (
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-slate-500">Page {pendingODsPage} of {Math.ceil(pendingODsTotal / pendingLimit) || 1}</span>
                    <div className="flex gap-2">
                      <button disabled={pendingODsPage <= 1} onClick={() => { const prev = pendingODsPage - 1; setPendingODsPage(prev); loadPendingData(pendingLeavesPage, prev); }} className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-50">Prev</button>
                      <button disabled={pendingODsPage >= Math.ceil(pendingODsTotal / pendingLimit)} onClick={() => { const next = pendingODsPage + 1; setPendingODsPage(next); loadPendingData(pendingLeavesPage, next); }} className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>
              </div>
            )}
          </div>
        )}


      </div>

      {/* Apply Leave/OD Dialog */}
      {showApplyDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overscroll-contain px-2 py-3 sm:px-4 sm:py-6">
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowApplyDialog(false)} />
          <div className="relative z-[101] my-auto flex h-auto min-h-0 w-full max-w-md sm:max-w-lg max-h-[min(84dvh,calc(100dvh-5rem))] sm:max-h-[min(92dvh,calc(100dvh-2rem))] flex-col overflow-hidden rounded-2xl sm:rounded-3xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="shrink-0 space-y-3 sm:space-y-4 border-b border-slate-100 px-4 pb-3 pt-4 sm:px-6 sm:pb-4 sm:pt-6 dark:border-slate-800">
            {/* Type Toggle */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setApplyType('leave')}
                className={`flex-1 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl font-bold text-xs sm:text-sm transition-all ${applyType === 'leave'
                  ? 'bg-blue-500 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
              >
                <span className="flex items-center justify-center gap-1.5">
                  <CalendarIcon />
                  Leave
                </span>
              </button>
              <button
                type="button"
                onClick={() => setApplyType('od')}
                className={`flex-1 py-1.5 sm:py-2.5 rounded-lg sm:rounded-xl font-bold text-xs sm:text-sm transition-all ${applyType === 'od'
                  ? 'bg-purple-500 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
              >
                <span className="flex items-center justify-center gap-1.5">
                  <BriefcaseIcon />
                  On Duty
                </span>
              </button>
            </div>

            <h2 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white">
              Apply for {applyType === 'leave' ? 'Leave' : 'On Duty'}
            </h2>
            </div>

            <form onSubmit={handleApply} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain space-y-4 px-6 py-4">
              {/* Apply For - Employee Selection */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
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

              {/* Type Selection */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  {applyType === 'leave' ? 'Leave Type' : 'OD Type'} *
                </label>
                {/* Show as non-editable text if only one type exists */}
                {((applyType === 'leave' && leaveTypes.length === 1) || (applyType === 'od' && odTypes.length === 1)) ? (
                  <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-700 dark:text-white">
                    <span className="font-medium">
                      {applyType === 'leave'
                        ? leaveTypes[0]?.name || leaveTypes[0]?.code
                        : odTypes[0]?.name || odTypes[0]?.code}
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">(Only type available)</span>
                  </div>
                ) : (
                <MultiSelect
                  options={(applyType === 'leave' ? leaveTypes : odTypes).map(t => ({ id: t.code, name: t.name }))}
                  selectedIds={applyType === 'leave' ? (formData.leaveType ? [formData.leaveType] : []) : (formData.odType ? [formData.odType] : [])}
                  onChange={(ids) => {
                    const val = ids[0] || '';
                    if (applyType === 'leave') {
                      setFormData({ ...formData, leaveType: val });
                    } else {
                      setFormData({ ...formData, odType: val });
                    }
                  }}
                  placeholder={`Select ${applyType === 'leave' ? 'leave' : 'OD'} type`}
                  className="w-full"
                  single={true}
                />
                )}
              </div>

              {applyType === 'leave' && isCapTrackedLeave && (
                <section
                  className="rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900/40 shadow-sm overflow-hidden"
                  aria-label="Monthly leave apply limit for selected leave type"
                >
                  <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-800/80 dark:to-slate-900/40 flex justify-between items-start gap-3">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-slate-600 dark:text-slate-400">
                        Monthly apply limit
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400 max-w-xl">
                        Days still allowed for {selectedLeaveTypeUpper} this payroll period (per-type monthly cap and FY
                        balance). Pending and approved requests count.
                      </p>
                    </div>
                    {clBalanceLoading && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-blue-500 mt-0.5" />}
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {!formData.fromDate || !canFetchCLBalance ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">
                        Pick employee and from date to load this period&apos;s limits.
                      </p>
                    ) : clBalanceLoading ? (
                      <div className="flex flex-col gap-2 py-2">
                        <div className="h-10 w-full bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
                        <div className="h-3 w-2/3 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                      </div>
                    ) : applyPeriodContext && (!applyPeriodContext.hasYearDoc || !applyPeriodContext.hasSlot) ? (
                      <div className="rounded-xl border border-amber-200/80 bg-amber-50/90 dark:border-amber-900/40 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                        No leave register row for this payroll period yet. Limits appear after the financial year register
                        exists.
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
                          const pct = ceiling > 0 ? Math.min(100, Math.round((consumed / ceiling) * 100)) : 0;
                          const depleted = remaining <= 0;
                          return (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-end justify-between gap-3">
                                <div>
                                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                    Can still apply (this period)
                                  </p>
                                  <div className="mt-1 flex items-baseline gap-2">
                                    <span
                                      className={`text-3xl font-black tabular-nums tracking-tight ${depleted ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'}`}
                                    >
                                      {remaining}
                                    </span>
                                    <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                                      day{remaining === 1 ? '' : 's'}
                                    </span>
                                  </div>
                                </div>
                                <span
                                  className={`inline-flex items-center rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-wider ${depleted ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'}`}
                                >
                                  {depleted ? 'Cap used' : 'Room left'}
                                </span>
                              </div>

                              {ceiling > 0 && (
                                <div>
                                  <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                    <span>
                                      Used {consumed} of {ceiling} (locked {locked} · approved {approved})
                                    </span>
                                    <span className="tabular-nums">{pct}%</span>
                                  </div>
                                  <div
                                    className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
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
                                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                  Payroll period:{' '}
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {applyPeriodContext.payrollLabel}
                                  </span>
                                </p>
                              )}
                            </div>
                          );
                        })()}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/30 p-3 space-y-2">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                              This period ({selectedLeaveTypeUpper})
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              Type-specific scheduled credit and cap for selected leave type.
                            </p>
                            <dl className="space-y-2 text-xs">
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

                          <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-3 space-y-2">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                              This payroll period
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              Pool credits left after pending/approved use (CL + CCL
                              {applyPeriodContext?.includeELInMonthlyPool ? ' + EL' : ''}).
                            </p>
                            <div className="flex justify-between gap-2 text-xs">
                              <span className="text-slate-500 dark:text-slate-400">Pool left</span>
                              <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                                {applyPeriodContext
                                  ? resolvePooledMonthlyRemaining(applyPeriodContext) ?? '—'
                                  : '—'}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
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
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Limits shown for today&apos;s payroll period until you choose a from date.
                          </p>
                        )}

                        {(pendingDaysInCycle ?? 0) > 0 && (
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/90 dark:bg-orange-950/25 px-3 py-2.5 text-sm text-orange-900 dark:text-orange-100">
                            <span className="flex items-center gap-2 font-semibold">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              Already pending this period
                            </span>
                            <span className="font-black tabular-nums">{pendingDaysInCycle ?? 0} day(s)</span>
                          </div>
                        )}

                        {capLeaveDepleted && (
                          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-200">
                            No {selectedLeaveTypeUpper} days left for this payroll period. Change the from date to
                            another period or pick a different leave type.
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-red-600 dark:text-red-400 text-center py-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/40">
                        Could not load limit information. Please try again.
                      </p>
                    )}
                  </div>
                </section>
              )}

              {/* OD Type Extended - Full Day / Half Day / Hours Selector */}
              {applyType === 'od' && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-3">Duration Type</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, odType_extended: 'full_day', isHalfDay: false })}
                      className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${formData.odType_extended === 'full_day'
                        ? 'bg-purple-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                    >
                      Full Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, odType_extended: 'half_day', isHalfDay: true, halfDayType: formData.halfDayType || 'first_half', odStartTime: null, odEndTime: null, toDate: formData.fromDate })}
                      className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${formData.odType_extended === 'half_day'
                        ? 'bg-purple-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                    >
                      Half Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, odType_extended: 'hours', isHalfDay: false, halfDayType: null, toDate: formData.fromDate })}
                      className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${formData.odType_extended === 'hours'
                        ? 'bg-fuchsia-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                    >
                      Specific Hours
                    </button>
                  </div>
                  {formData.odType_extended !== 'hours' && (
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      You can still pick Full / Half day here as usual. After OD OUT, duration is also auto-checked against the shift
                      (75% / 40% or half segments). If it falls short, approvers must confirm half/full with consent.
                    </p>
                  )}
                </div>
              )}

              {/* Hour-Based OD - Time Pickers */}
              {applyType === 'od' && formData.odType_extended === 'hours' && (
                <div className="space-y-4 p-4 rounded-lg bg-fuchsia-50 dark:bg-fuchsia-900/20 border border-fuchsia-200 dark:border-fuchsia-800">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Start Time (HH:MM) *</label>
                      <input
                        type="time"
                        value={formData.odStartTime || ''}
                        onChange={(e) => setFormData({ ...formData, odStartTime: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        placeholder="HH:MM"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">End Time (HH:MM) *</label>
                      <input
                        type="time"
                        value={formData.odEndTime || ''}
                        onChange={(e) => setFormData({ ...formData, odEndTime: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        placeholder="HH:MM"
                      />
                    </div>
                  </div>
                  {formData.odStartTime && formData.odEndTime && (
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-800 border border-fuchsia-200 dark:border-fuchsia-700 space-y-2">
                      {(() => {
                        const [startH, startM] = (formData.odStartTime || '00:00').split(':').map(Number);
                        const [endH, endM] = (formData.odEndTime || '00:00').split(':').map(Number);
                        const startMin = startH * 60 + startM;
                        const endMin = endH * 60 + endM;

                        if (startMin >= endMin) {
                          return <p className="text-sm text-red-600 dark:text-red-400">End time must be after start time</p>;
                        }

                        const durationMin = endMin - startMin;
                        if (durationMin > 480) {
                          return <p className="text-sm text-red-600 dark:text-red-400">Maximum duration is 8 hours</p>;
                        }

                        const credit = computeHoursOdCredit({
                          odStartTime: formData.odStartTime!,
                          odEndTime: formData.odEndTime!,
                          shiftStartTime: approvedRecordsInfo?.attendanceInfo?.shiftStartTime,
                          shiftEndTime: approvedRecordsInfo?.attendanceInfo?.shiftEndTime,
                          punchInTime: approvedRecordsInfo?.attendanceInfo?.punchInTime,
                          punchOutTime: approvedRecordsInfo?.attendanceInfo?.punchOutTime,
                        });

                        const att = approvedRecordsInfo?.attendanceInfo;
                        return (
                          <>
                            <p className="text-sm font-medium text-fuchsia-700 dark:text-fuchsia-300">
                              Requested: {formatMinsAsHm(durationMin)} · Estimated credit:{' '}
                              {formatMinsAsHm(credit.creditableMinutes)}
                            </p>
                            {(att?.shiftStartTime || att?.punchInTime) && (
                              <p className="text-xs text-slate-600 dark:text-slate-400">
                                {[
                                  att?.shiftStartTime && att?.shiftEndTime
                                    ? `Shift ${att.shiftStartTime}–${att.shiftEndTime}`
                                    : null,
                                  att?.punchInTime || att?.punchOutTime
                                    ? `Punches ${att.punchInTime || '—'}–${att.punchOutTime || '—'}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                            {credit.fullyCoveredByPunches && (
                              <p className="text-sm text-red-600 dark:text-red-400">
                                Fully covered by punches — no gap to credit.
                              </p>
                            )}
                            {credit.suggestedGaps.length > 0 && credit.fullyCoveredByPunches && (
                              <div className="flex flex-wrap gap-2">
                                {credit.suggestedGaps.map((gap) => (
                                  <button
                                    key={gap.kind}
                                    type="button"
                                    onClick={() => applyHoursOdSuggestion(gap.startTime, gap.endTime)}
                                    className="text-xs font-semibold rounded-lg px-2.5 py-1.5 bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/40 dark:text-fuchsia-200"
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

              {/* Removed redundant OD Half Day Selector as it's now handled in the composite section below */}
              {/* Date Selection Logic */}
              {(() => {
                const policy = applyType === 'od' ? odPolicy : leavePolicy;
                const canUploadFile = canOdUploadFromDevice(auth.getUser() as any);
                const todayStr = new Date().toISOString().split('T')[0];
                const minDate = applyType === 'od'
                  ? (canUploadFile ? undefined : todayStr)
                  : (policy.allowBackdated && policy.maxBackdatedDays > 0
                    ? new Date(Date.now() - policy.maxBackdatedDays * 86400000).toISOString().split('T')[0]
                    : todayStr);
                const maxDate = policy.allowFutureDated && policy.maxAdvanceDays > 0
                  ? new Date(Date.now() + policy.maxAdvanceDays * 86400000).toISOString().split('T')[0]
                  : undefined;
                const hint = applyType === 'od'
                  ? (canUploadFile
                    ? 'Backdated OD application enabled (File Upload permission granted)'
                    : 'Past dates are restricted. OD applications for past dates require the file upload permission in User Management.')
                  : (policy.allowBackdated && policy.maxBackdatedDays > 0
                    ? `Backdating allowed up to ${policy.maxBackdatedDays} day(s)`
                    : policy.allowFutureDated && policy.maxAdvanceDays > 0
                      ? `Up to ${policy.maxAdvanceDays} day(s) in advance`
                      : null);
                return (
                  <>
                    {applyType === 'od' ? (
                      /* Single Date Input for Half Day / Specific Hours / Any OD */
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Date *</label>
                        <input
                          type="date"
                          min={minDate}
                          max={maxDate}
                          value={formData.fromDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (applyType === 'od' && !canUploadFile && val && val < todayStr) {
                              showOdPastDateAlert(val);
                              return;
                            }
                            setFormData({ ...formData, fromDate: val, toDate: val });
                          }}
                          required
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                        {hint && (
                          <p className={`mt-1 text-xs ${applyType === 'od' && canUploadFile ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-indigo-500 dark:text-indigo-400'}`}>
                            {hint}
                          </p>
                        )}
                      </div>
                    ) : (
                      /* Two Date Inputs for Full Day */
                      (() => {
                        const isCLFullDay =
                          isCapTrackedLeave &&
                          applyType === 'leave' &&
                          !!formData.fromDate &&
                          clBalanceForMonth !== null &&
                          clBalanceForMonth >= 0;
                        const maxToDateISO =
                          isCLFullDay && formData.fromDate
                            ? (() => {
                                const d = new Date(formData.fromDate);
                                d.setDate(d.getDate() + Math.max(0, Math.floor(clBalanceForMonth!) - 1));
                                return d.toISOString().split('T')[0];
                              })()
                            : undefined;
                        const payrollPeriodEnd = applyLeavePayrollPeriod?.to;
                        const toMax = earliestIsoDate(maxDate, payrollPeriodEnd, maxToDateISO);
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
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">From Date *</label>
                                <input
                                  type="date"
                                  min={minDate}
                                  max={maxDate}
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
                                    setFormData({ ...formData, fromDate, toDate: capped.toDate });
                                  }}
                                  required
                                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                    Payroll period (IST): {applyLeavePayrollPeriod.from} → {applyLeavePayrollPeriod.to}. Cannot cross into the next period in one request.
                                  </p>
                                )}
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">To Date *</label>
                                <input
                                  type="date"
                                  min={formData.fromDate || minDate}
                                  max={toMax}
                                  value={formData.toDate}
                                  disabled={capLeaveDepleted}
                                  onChange={(e) => {
                                    let toDate = e.target.value;
                                    if (payrollPeriodEnd && toDate > payrollPeriodEnd) {
                                      toDate = payrollPeriodEnd;
                                      toast.info(
                                        applyLeavePayrollPeriod
                                          ? `To date capped to ${applyLeavePayrollPeriod.to}. Submit a separate leave for the next payroll period.`
                                          : 'To date capped to payroll period end.'
                                      );
                                    }
                                    if (maxToDateISO && toDate > maxToDateISO) {
                                      toDate = maxToDateISO;
                                      toast.info(
                                        `${selectedLeaveTypeUpper} allowed for this period: up to ${clBalanceForMonth} days; To date capped.`,
                                      );
                                    }
                                    if (maxDate && toDate > maxDate) toDate = maxDate;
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
                                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                                    Max {clBalanceForMonth} days for {selectedLeaveTypeUpper} in this pay period.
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
                            {hint && <p className="text-xs text-indigo-500 dark:text-indigo-400">{hint}</p>}
                          </div>
                        );
                      })()
                    )}
                  </>
                );
              })()}

              {(approvedRecordsInfo?.hasLeave ||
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

              {/* Holiday Indicator for OD */}
              {applyType === 'od' && holidayInfo && holidayInfo.isHolidayOrWeekOff && (
                <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border border-indigo-200 dark:border-indigo-800/50 animate-in fade-in zoom-in duration-500 mb-4 mt-2">
                  <div className="flex items-start gap-4">
                    <div className="p-2.5 rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/20 shrink-0">
                      <Star className="w-5 h-5 fill-current" />
                    </div>
                    <div>
                      <p className="text-sm font-black text-indigo-900 dark:text-indigo-100 uppercase tracking-tight">Premium Reward</p>
                      <p className="text-xs text-indigo-700/80 dark:text-indigo-300/80 leading-relaxed font-medium mt-1">
                        {holidayInfo?.message}. Selected day is holiday so this OD contributes to your compensatory off not on the working day.
                      </p>
                      {holidayInfo.hasPunches && holidayInfo.suggestedOdTypeExtended && (
                        <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90 font-semibold mt-2">
                          Attendance: ~{holidayInfo.totalWorkingHours != null ? `${Number(holidayInfo.totalWorkingHours).toFixed(1)}h` : 'punches'}.
                          Suggested: {holidayInfo.suggestedOdTypeExtended === 'full_day' ? 'Full day' : 'Half day'} (change type below if needed).
                        </p>
                      )}
                      {holidayInfo.isHolidayOrWeekOff && holidayInfo.hasPunches === false && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-2">
                          No qualifying punches for this day yet — choose full day, half day, or hours as usual.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {applyType === 'od' && formData.odType_extended === 'half_day' && (
                <div
                  ref={halfDayControlsRef}
                  id="leave-apply-half-day-controls"
                  className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-800/40"
                >
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Select half</span>
                  <select
                    value={formData.halfDayType || 'first_half'}
                    onChange={(e) => setFormData({ ...formData, halfDayType: e.target.value as 'first_half' | 'second_half' })}
                    className="rounded-lg border-2 border-blue-300 bg-white px-3 py-1.5 text-sm font-semibold dark:border-blue-600 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="first_half">First Half</option>
                    <option value="second_half">Second Half</option>
                  </select>
                </div>
              )}

              {/* Purpose */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Purpose *</label>
                <textarea
                  value={formData.purpose}
                  onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
                  required
                  rows={3}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  placeholder={`Reason for ${applyType === 'leave' ? 'leave' : 'OD'}...`}
                />
              </div>

              {/* Place Visited (OD only) */}
              {applyType === 'od' && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Place to Visit *</label>
                  <input
                    type="text"
                    value={formData.placeVisited}
                    onChange={(e) => setFormData({ ...formData, placeVisited: e.target.value })}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    placeholder="Location/Place name"
                  />
                </div>
              )}

              {/* Contact Number */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Contact Number *</label>
                <input
                  type="tel"
                  value={formData.contactNumber}
                  onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  placeholder="Contact number during leave/OD"
                />
              </div>

              {/* Remarks */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Remarks (Optional)</label>
                <input
                  type="text"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  placeholder="Any additional remarks"
                />
              </div>

              {/* Photo Evidence (OD Only - mandatory) */}
              {applyType === 'od' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                  <LocationPhotoCapture
                    required
                    label="Live Photo Evidence"
                    allowDeviceFileUpload={canOdUploadFromDevice(auth.getUser() as any)}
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

              {applyDateBlocked && applyDateCheckState?.dateFullyCovered && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200">
                  This date is already complete for both halves. Pick another date if you need to apply{' '}
                  {applyType === 'leave' ? 'leave' : 'OD'}.
                </div>
              )}
              {capLeaveDepleted && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300">
                  No {selectedLeaveTypeUpper} days left for this payroll period. Change the from date or leave type to
                  continue.
                </div>
              )}
              </div>

              <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
                <button
                  type="button"
                  onClick={() => setShowApplyDialog(false)}
                  className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    loading ||
                    !isFormValid() ||
                    capLeaveDepleted ||
                    applyDateBlocked
                  }
                  className={`flex-1 px-4 py-2.5 text-sm font-semibold text-white rounded-xl transition-all ${(loading ||
                    !isFormValid() ||
                    capLeaveDepleted ||
                    applyDateBlocked)
                    ? 'opacity-40 cursor-not-allowed grayscale'
                    : 'opacity-100 hover:scale-[1.02] active:scale-95'
                    } ${applyType === 'leave'
                      ? 'bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600'
                      : 'bg-gradient-to-r from-purple-500 to-red-500 hover:from-purple-600 hover:to-red-600'
                    }`}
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

      {/* Detail Dialog - styled like workspace */}
      {showDetailDialog && selectedItem && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overscroll-contain px-4 py-6 sm:p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => {
            setShowDetailDialog(false);
            setSelectedItem(null);
            setIsChangeHistoryExpanded(false);
          }} />
          <div className="relative z-[101] my-auto flex h-auto min-h-0 w-full max-w-4xl max-h-[min(90dvh,calc(100dvh-2rem))] flex-col overflow-hidden rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-white/20 dark:border-slate-800 shadow-2xl animate-in zoom-in-95 duration-300">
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
                        <p className="text-xs text-white/70 font-normal mt-0.5">Employee leave request record &amp; workflow status</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => { setShowDetailDialog(false); setSelectedItem(null); setIsChangeHistoryExpanded(false); }}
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
                          selectedItem.employeeId?.employee_name ||
                          (selectedItem.employeeId as any)?.first_name ||
                          selectedItem.emp_no || 'E'
                        ).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                          {selectedItem.employeeId?.employee_name ||
                            `${(selectedItem.employeeId as any)?.first_name || ''} ${(selectedItem.employeeId as any)?.last_name || ''}`.trim() ||
                            selectedItem.emp_no || '—'}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
                          {formatEmpNoWithDesignation(selectedItem)}
                          {selectedItem.department?.name && ` · ${selectedItem.department.name}`}
                          {(selectedItem.appliedAt || (selectedItem as any).createdAt) && ` · Applied ${new Date(selectedItem.appliedAt || (selectedItem as any).createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`}
                        </p>
                      </div>
                    </div>
                    {/* Right: Status badge + OD badge + Edit button */}
                    <div className="flex items-center gap-2.5 shrink-0 self-start">
                      <span className={`inline-flex items-center gap-1.5 px-4.5 py-1.5 rounded-full text-sm font-extrabold border shadow-sm ${getStatusColor(selectedItem.status)}`}>
                        {formatLeaveLbl(selectedItem.status)}
                      </span>
                      <span className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-black uppercase tracking-widest bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0 shadow-sm">
                        OD
                      </span>
                      {(selectedItem.status !== 'approved' || isSuperAdmin || isSubAdmin || isHR || isManager || isHOD) && (
                        <button
                          type="button"
                          onClick={() => {
                            const odItem = selectedItem as any;
                            setEditFormData({
                              leaveType: (selectedItem as LeaveApplication).leaveType || '',
                              odType: (selectedItem as ODApplication).odType || '',
                              fromDate: formatDateForInput(selectedItem.fromDate),
                              toDate: formatDateForInput(selectedItem.toDate),
                              purpose: selectedItem.purpose,
                              contactNumber: selectedItem.contactNumber || '',
                              placeVisited: (selectedItem as ODApplication).placeVisited || '',
                              isHalfDay: selectedItem.isHalfDay || false,
                              halfDayType: selectedItem.halfDayType || null,
                              remarks: (selectedItem as any).remarks || '',
                              status: selectedItem.status,
                              odType_extended: odItem.odType_extended || 'full_day',
                              odStartTime: odItem.odStartTime || odItem.od_start_time || '',
                              odEndTime: odItem.odEndTime || odItem.od_end_time || '',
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
                // Pre-calculate display data to avoid IIFE parser ambiguity
                const leave = selectedItem as LeaveApplication;
                const leaveDisplay = detailType === 'leave' ? getLeaveDetailDisplay({
                  fromDate: leave.fromDate,
                  toDate: leave.toDate,
                  numberOfDays: leave.numberOfDays,
                  isHalfDay: leave.isHalfDay,
                  halfDayType: leave.halfDayType as 'first_half' | 'second_half' | null,
                  fromIsHalfDay: leave.fromIsHalfDay,
                  fromHalfDayType: leave.fromHalfDayType as 'first_half' | 'second_half' | null,
                  toIsHalfDay: leave.toIsHalfDay,
                  toHalfDayType: leave.toHalfDayType as 'first_half' | 'second_half' | null,
                }) : null;

                const wf = (selectedItem as any).workflow;
                const chain = wf?.approvalChain;
                const approvedCount = (chain && Array.isArray(chain)) ? chain.filter((s: any) => s.status === 'approved').length : 0;

                const getFormattedTime = (timeStr: string) => {
                  if (!timeStr) return 'N/A';
                  const [h, m] = timeStr.split(':');
                  if (!h) return 'N/A';
                  const d = new Date(); d.setHours(parseInt(h), parseInt(m));
                  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
                };

                const punchDetails = isCoEligibleOdForPunchDisplay(selectedItem as any) ? getOdDisplayPunchTimings(selectedItem as any) : null;
                const hasPunchInfo = punchDetails ? Boolean(punchDetails.start || punchDetails.end || punchDetails.duration !== null) : false;

                // JSX Sections defined as variables to prevent parser ambiguity
                const employeeHeader = (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60">
                    <div className="flex items-center gap-3 flex-wrap min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-sm">
                        {String(
                          selectedItem.employeeId?.employee_name ||
                            (selectedItem.employeeId as any)?.first_name ||
                            selectedItem.emp_no ||
                            'E'
                        )
                          .charAt(0)
                          .toUpperCase()}
                      </div>
                      <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                        <h3 className="font-semibold text-slate-900 dark:text-white text-base truncate">
                          {selectedItem.employeeId?.employee_name || `${(selectedItem.employeeId as any)?.first_name || ''} ${(selectedItem.employeeId as any)?.last_name || ''}`.trim() || selectedItem.emp_no}
                        </h3>
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                          {formatEmpNoWithDesignation(selectedItem)}
                        </span>
                        {selectedItem.department?.name && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
                            {selectedItem.department.name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 flex-wrap">
                      <span className={`px-3 py-1 rounded-xl text-xs font-semibold uppercase tracking-wider border ${getStatusColor(selectedItem.status)}`}>
                        {formatLeaveLbl(selectedItem.status)}
                      </span>
                      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium text-xs">
                        <Clock3 className="w-3.5 h-3.5 text-slate-400" />
                        Applied {formatDate((selectedItem as any).createdAt || selectedItem.appliedAt)}
                      </div>
                    </div>
                  </div>
                );

                const statsGrid = detailType === 'leave' && leaveDisplay && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 dark:bg-slate-700/30 p-4 sm:p-6 rounded-xl">
                    <div className="space-y-1">
                      <p className="text-xs uppercase font-bold text-slate-400 tracking-wider">Type</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate" title={leave.leaveType}>
                        {(leave.leaveType || '-').replace('_', ' ')}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs uppercase font-bold text-slate-400 tracking-wider">Duration</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{leaveDisplay.durationText}</p>
                      {leaveDisplay.durationNote && (
                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{leaveDisplay.durationNote}</p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs uppercase font-bold text-slate-400 tracking-wider">From</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{formatDate(leave.fromDate)}</p>
                      <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">{leaveDisplay.fromPortion}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs uppercase font-bold text-slate-400 tracking-wider">To</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{formatDate(leave.toDate)}</p>
                      <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">{leaveDisplay.toPortion}</p>
                    </div>
                  </div>
                );

                const purposeCard = detailType === 'leave' && (
                  <div className="space-y-6">
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 rounded-xl">
                      <p className="text-xs uppercase font-bold text-slate-400 mb-2 tracking-wider">Purpose / Reason</p>
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {selectedItem.purpose || 'No purpose specified'}
                      </p>
                    </div>
                    {selectedItem.contactNumber && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-sm text-slate-700 dark:text-slate-300 px-2 mt-2">
                        <span className="font-bold text-xs uppercase text-slate-400 tracking-wider sm:min-w-20">Contact:</span>
                        <span className="font-medium text-slate-900 dark:text-white break-all">{selectedItem.contactNumber}</span>
                      </div>
                    )}
                  </div>
                );

                const splitBreakdown = detailType === 'leave' && (selectedItem as LeaveApplication)?.splits && (selectedItem as LeaveApplication).splits!.length > 0 && (
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-700">
                    <p className="text-xs uppercase font-bold text-slate-400 mb-4 tracking-wider">Approved Breakdown</p>
                    {(selectedItem as LeaveApplication).splitSummary && (
                      <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">
                        Approved {((selectedItem as LeaveApplication).splitSummary as LeaveSplitSummary)?.approvedDays ?? 0} / {(selectedItem as LeaveApplication).numberOfDays}
                      </p>
                    )}
                    <div className="space-y-2">
                      {(selectedItem as LeaveApplication).splits!.map((split, idx) => (
                        <div key={split._id || `${split.date}-${idx}`} className="flex items-center justify-between text-sm px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">{formatDate(split.date)}</span>
                            {split.isHalfDay && (
                              <span className="text-xs px-2 py-1 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                                {split.halfDayType === 'first_half' ? 'First Half' : 'Second Half'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs px-2 py-1 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                              {split.leaveType}
                            </span>
                            <span className={`text-xs px-2 py-1 rounded-full ${split.status === 'approved' ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300' : 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'}`}>
                              {split.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );

                const splitEditor = detailType === 'leave' && !['approved', 'rejected', 'cancelled'].includes(selectedItem.status) && (
                  <div className="rounded-2xl bg-white dark:bg-slate-800 p-6 shadow-md border border-slate-200 dark:border-slate-700 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Split & Approve</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Split days/half-days and assign leave types before approving.</p>
                      </div>
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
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
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        Enable split
                      </label>
                    </div>

                    {splitMode && (
                      <>
                        <div className="flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>Applied: {(selectedItem as LeaveApplication).numberOfDays} day(s)</span>
                          <span>|</span>
                          <span>
                            Approved in splits: {splitDrafts.filter(s => s.status === 'approved').reduce((sum, s) => sum + (s.isHalfDay ? 0.5 : 1), 0)}
                          </span>
                          <span>|</span>
                          <span>
                            Rejected in splits: {splitDrafts.filter(s => s.status === 'rejected').reduce((sum, s) => sum + (s.isHalfDay ? 0.5 : 1), 0)}
                          </span>
                        </div>

                        {splitErrors.length > 0 && (
                          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/40 dark:text-red-200">
                            {splitErrors.map((msg, idx) => (
                              <div key={idx}>• {msg}</div>
                            ))}
                          </div>
                        )}
                        {splitWarnings.length > 0 && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:border-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                            {splitWarnings.map((msg, idx) => (
                              <div key={idx}>• {msg}</div>
                            ))}
                          </div>
                        )}

                        <div className="space-y-3">
                          {splitDrafts.map((split, idx) => (
                            <div key={`${split.date}-${idx}`} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 bg-slate-50/70 dark:bg-slate-900/40">
                              <div className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-semibold text-slate-900 dark:text-white">{formatDate(split.date)}</span>
                                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                    <input
                                      type="checkbox"
                                      checked={split.isHalfDay || false}
                                      onChange={(e) => updateSplitDraft(idx, { isHalfDay: e.target.checked })}
                                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    Half-day
                                  </label>
                                  {split.isHalfDay && (
                                    <select
                                      value={split.halfDayType || 'first_half'}
                                      onChange={(e) => updateSplitDraft(idx, { halfDayType: e.target.value as any })}
                                      className="text-xs rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                    >
                                      <option value="first_half">First Half</option>
                                      <option value="second_half">Second Half</option>
                                    </select>
                                  )}
                                </div>

                                <div className="flex items-center gap-2">
                                  <select
                                    value={split.leaveType}
                                    onChange={(e) => updateSplitDraft(idx, { leaveType: e.target.value })}
                                    className="text-sm rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                  >
                                    <option value="">Select Leave Type</option>
                                    {leaveTypes.map((lt) => (
                                      <option key={lt.code} value={lt.code}>
                                        {lt.name || lt.code}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={split.status}
                                    onChange={(e) => updateSplitDraft(idx, { status: e.target.value as 'approved' | 'rejected' })}
                                    className="text-sm rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                  >
                                    <option value="approved">Approve</option>
                                    <option value="rejected">Reject</option>
                                  </select>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              setSplitSaving(true);
                              await validateSplitsForLeave();
                              setSplitSaving(false);
                            }}
                            className="px-3 py-2 text-sm font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            {splitSaving ? 'Validating...' : 'Validate splits'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSplitDrafts(buildInitialSplits(selectedItem as LeaveApplication))}
                            className="px-3 py-2 text-sm font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            Reset to original
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setSplitSaving(true);
                              const saved = await saveSplits();
                              if (saved) {
                                toast.success('Splits saved');
                                const refreshed = await api.getLeave((selectedItem as LeaveApplication)._id);
                                if (refreshed?.success && refreshed.data) {
                                  setSelectedItem(refreshed.data);
                                  setSplitDrafts(buildInitialSplits(refreshed.data));
                                }
                              }
                              setSplitSaving(false);
                            }}
                            className="px-3 py-2 text-sm font-semibold text-white rounded-lg bg-indigo-600 hover:bg-indigo-700"
                          >
                            {splitSaving ? 'Saving...' : 'Save splits'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );

                const attendancePreview = detailType === 'leave' && (
                  <LeaveDetailAttendancePreview
                    preview={leaveAttendancePreview}
                    loading={leaveAttendancePreviewLoading}
                    error={leaveAttendancePreviewError}
                  />
                );

                const timeline = chain && Array.isArray(chain) && chain.length > 0 && (
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-700">
                    <p className="text-xs uppercase font-bold text-slate-400 mb-4 tracking-wider">Approval Timeline</p>
                    <div className="mb-6">
                      <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase mb-1">
                        <span>{approvedCount} of {chain.length} approved</span>
                      </div>
                      <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-green-500 to-green-600 transition-all duration-300"
                          style={{ width: `${(approvedCount / chain.length) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div className="relative flex flex-col sm:flex-row items-start justify-between gap-6 sm:gap-4 pt-2">
                      {/* Horizontal line for desktop, vertical line for mobile */}
                      <div className="absolute top-[12px] left-3.5 right-3.5 hidden sm:block h-0.5 bg-slate-200 dark:bg-slate-700 z-0" />
                      <div className="absolute top-[12px] bottom-0 left-[12px] sm:hidden w-0.5 bg-slate-200 dark:bg-slate-700 z-0" />

                      {chain.map((step: any, idx: number) => {
                        const stepRole = step.role || step.stepRole || 'step';
                        const label = step.label || `${stepRole.replace('_', ' ')}`;
                        const isApproved = step.status === 'approved';
                        const isRejected = step.status === 'rejected';
                        const isPending = step.status === 'pending';
                        const nextRole = wf?.nextApproverRole || wf?.nextApprover;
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

                const changeHistory = selectedItem.changeHistory && selectedItem.changeHistory.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <button
                      onClick={() => setIsChangeHistoryExpanded(!isChangeHistoryExpanded)}
                      className="w-full px-4 py-3 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
                    >
                      <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Change History ({selectedItem.changeHistory.length})
                      </span>
                      <svg
                        className={`w-5 h-5 text-slate-500 transition-transform ${isChangeHistoryExpanded ? 'rotate-180' : ''}`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    {isChangeHistoryExpanded && (
                      <div className="p-4 space-y-3">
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
                            if (str.includes('T') || str.includes('-') && str.length > 10) {
                              try {
                                const date = new Date(str);
                                if (!isNaN(date.getTime())) {
                                  return date.toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                  });
                                }
                              } catch (e) {}
                            }
                            return str;
                          };

                          const fieldName = change.field.replace(/([A-Z])/g, ' $1').trim().toUpperCase();
                          const oldValue = formatValue(change.originalValue);
                          const newValue = formatValue(change.newValue);

                          return (
                            <div key={idx} className="p-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                              <div className="flex items-start justify-between mb-2">
                                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wide">
                                  {fieldName}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {new Date(change.modifiedAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                  })}
                                </span>
                              </div>
                              <div className="space-y-2">
                                <div className="text-sm text-slate-700 dark:text-slate-300">
                                  <span className="text-slate-400 dark:text-slate-500 line-through mr-2">
                                    {oldValue}
                                  </span>
                                  <span className="text-green-600 dark:text-green-400 font-semibold">
                                    → {newValue}
                                  </span>
                                </div>
                                {change.modifiedByName && (
                                  <div className="text-xs text-slate-600 dark:text-slate-400">
                                    Modified by <span className="font-medium">{change.modifiedByName}</span>
                                    {change.modifiedByRole && (
                                      <span className="text-slate-500"> ({change.modifiedByRole})</span>
                                    )}
                                  </div>
                                )}
                                {change.reason && (
                                  <div className="text-xs text-slate-600 dark:text-slate-400 italic pt-1 border-t border-slate-200 dark:border-slate-700">
                                    Reason: {change.reason}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );

                const actionSection = (
                  <div className="space-y-4">
                    {/* Revoke Button */}
                    {canRevoke && (selectedItem.status === 'approved' || selectedItem.status === 'hod_approved' || selectedItem.status === 'manager_approved' || selectedItem.status === 'hr_approved') && (
                      <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800">
                        <p className="text-xs font-semibold text-orange-800 dark:text-orange-300 mb-2">
                          ⏰ Revoke Approval (Within 3 hours)
                        </p>
                        <textarea
                          value={revokeReason}
                          onChange={(e) => setRevokeReason(e.target.value)}
                          placeholder="Reason for revocation (optional)..."
                          rows={2}
                          className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-xs dark:border-orange-700 dark:bg-slate-800 dark:text-white mb-2"
                        />
                        <button
                          onClick={async () => {
                            try {
                              const response = detailType === 'leave'
                                ? await api.revokeLeaveApproval(selectedItem._id, revokeReason)
                                : await api.revokeODApproval(selectedItem._id, revokeReason);

                              if (response.success) {
                                Swal.fire({
                                  icon: 'success',
                                  title: 'Success!',
                                  text: `${detailType === 'leave' ? 'Leave' : 'OD'} approval revoked successfully`,
                                  timer: 2000,
                                  showConfirmButton: false,
                                });
                                setShowDetailDialog(false);
                                setSelectedItem(null);
                                setIsChangeHistoryExpanded(false);
                                loadData();
                              } else {
                                Swal.fire({
                                  icon: 'error',
                                  title: 'Failed',
                                  text: response.error || 'Failed to revoke approval',
                                });
                              }
                            } catch (err: any) {
                              Swal.fire({
                                icon: 'error',
                                title: 'Error',
                                text: err.message || 'Failed to revoke approval',
                              });
                            }
                          }}
                          className="px-4 py-2.5 text-xs font-semibold text-white bg-orange-500 rounded-xl hover:bg-orange-600 transition-colors"
                        >
                          Revoke Approval
                        </button>
                      </div>
                    )}

                    {/* Edit Button */}
                    {detailType === 'leave' && (selectedItem.status !== 'approved' || isSuperAdmin || isSubAdmin || isHR || isManager || isHOD) && (
                      <button
                        onClick={() => {
                          const odItem = selectedItem as any;
                          setEditFormData({
                            leaveType: (selectedItem as LeaveApplication).leaveType || '',
                            odType: (selectedItem as ODApplication).odType || '',
                            fromDate: formatDateForInput(selectedItem.fromDate),
                            toDate: formatDateForInput(selectedItem.toDate),
                            purpose: selectedItem.purpose,
                            contactNumber: selectedItem.contactNumber || '',
                            placeVisited: (selectedItem as ODApplication).placeVisited || '',
                            isHalfDay: selectedItem.isHalfDay || false,
                            halfDayType: selectedItem.halfDayType || null,
                            remarks: (selectedItem as any).remarks || '',
                            status: selectedItem.status,
                            odType_extended: odItem.odType_extended || 'full_day',
                            odStartTime: odItem.odStartTime || odItem.od_start_time || '',
                            odEndTime: odItem.odEndTime || odItem.od_end_time || '',
                          });
                          setShowEditDialog(true);
                        }}
                        className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-blue-500 rounded-xl hover:bg-blue-600 transition-colors"
                      >
                        Edit Leave
                      </button>
                    )}

                    {/* Submit OD OUT */}
                    {detailType === 'od' &&
                      selectedItem.status === 'draft' &&
                      !(selectedItem as any).endEvidence?.submittedAt &&
                      (
                        isSuperAdmin ||
                        isSubAdmin ||
                        isHR ||
                        isManager ||
                        isHOD ||
                        selectedItem.appliedBy?._id === (auth.getUser() as any)?._id ||
                        (selectedItem as any).appliedBy === (auth.getUser() as any)?._id
                      ) && (
                        <button
                          onClick={() => setShowOutEvidenceDialog(true)}
                          className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-purple-600 rounded-xl hover:bg-purple-700 transition-colors"
                        >
                          Submit OD OUT
                        </button>
                      )}

                    {/* Consents recorded (OD only) */}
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

                    {/* Take Action */}
                    {!['approved', 'rejected', 'cancelled'].includes(selectedItem.status) && canPerformAction(selectedItem, detailType) && (
                      <>
                        <p className="text-xs text-slate-500 uppercase font-semibold">Take Action</p>

                        {detailType === 'od' && (selectedItem as any)?.durationClassification?.requiresAuthorityDecision && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/60 dark:bg-amber-950/20">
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

                        <textarea
                          value={actionComment}
                          onChange={(e) => setActionComment(e.target.value)}
                          placeholder="Add a comment (optional)..."
                          rows={2}
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />

                        <div className="flex flex-wrap gap-2">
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
                            className="px-4 py-2.5 text-sm font-semibold text-white bg-green-500 rounded-xl hover:bg-green-600 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isDetailActionBusy() ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckIcon />} Approve
                          </button>
                          <button
                            type="button"
                            disabled={isDetailActionBusy()}
                            onClick={() => handleDetailAction('reject')}
                            className="px-4 py-2.5 text-sm font-semibold text-white bg-red-500 rounded-xl hover:bg-red-600 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isDetailActionBusy() ? <Loader2 className="w-4 h-4 animate-spin" /> : <XIcon />} Reject
                          </button>
                        </div>
                        {detailType === 'leave' && leaveAttendancePreview?.approveBlocked && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            Approve is disabled because attendance covers all days. Use Reject.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                );

                const coEligibilityIndicator = isCoEligibleOdForPunchDisplay(selectedItem as any) && punchDetails && (
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border border-indigo-200 dark:border-indigo-800/50 animate-in fade-in zoom-in duration-500 mb-4">
                    <div className="flex items-start gap-4">
                      <div className="p-2.5 rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/20 shrink-0">
                        <Star className="w-5 h-5 fill-current" />
                      </div>
                      <div>
                        <p className="text-sm font-black text-indigo-900 dark:text-indigo-100 uppercase tracking-tight">Premium Reward</p>
                        <p className="text-xs text-indigo-700/80 dark:text-indigo-300/80 leading-relaxed font-medium mt-1">
                          This OD contributes to compensatory off as it was applied on a holiday or week-off.
                        </p>
                        {hasPunchInfo && (
                          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-emerald-300/70 bg-emerald-50/90 px-3 py-2 text-center shadow-sm dark:border-emerald-700/60 dark:bg-emerald-900/30">
                            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-300">
                              Attendance
                            </span>
                            <span className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
                              {punchDetails.start && punchDetails.end ? `${punchDetails.start} - ${punchDetails.end}` : 'Captured from attendance'}
                            </span>
                            {punchDetails.duration != null && (
                              <span className="rounded-full bg-emerald-600/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                {(() => {
                                  const totalMinutes = Math.round(Number(punchDetails.duration) * 60);
                                  const hours = Math.floor(totalMinutes / 60);
                                  const minutes = totalMinutes % 60;
                                  return `${hours}:${minutes.toString().padStart(2, '0')}`;
                                })()}
                              </span>
                            )}
                            {punchDetails.fromAttendance && (
                              <span className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80">
                                from attendance
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );

                // Now render 2-column layout for both Leave and OD
                return (
                  <>
                   {detailType === 'leave' ? (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                      {/* Left Column - Leave */}
                      <div className="lg:col-span-2 space-y-6">
                        {employeeHeader}
                        {statsGrid}
                        {purposeCard}
                        {splitBreakdown}
                        {splitEditor}
                        {attendancePreview}
                        {actionSection}
                      </div>
                      {/* Right Column - Leave */}
                      <div className="lg:col-span-1 space-y-6">
                        {timeline}
                        {changeHistory}
                      </div>
                    </div>
                  ) : (
                    /* OD: full-width single column, timeline at bottom */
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
                      {actionSection}
                      {timeline}
                      {changeHistory}
                    </div>
                  )}
                  </>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="shrink-0 border-t border-slate-200 bg-slate-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] dark:border-slate-700 dark:bg-slate-900 flex flex-col sm:flex-row gap-3 justify-end items-stretch sm:items-center">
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
      )}

      {/* OD OUT Evidence Dialog */}
      {showOutEvidenceDialog && selectedItem && detailType === 'od' && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto overscroll-contain px-4 py-6 sm:p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !submittingOutEvidence && setShowOutEvidenceDialog(false)} />
          <div className="relative z-[111] my-auto flex h-auto min-h-0 w-full max-w-lg max-h-[min(92dvh,calc(100dvh-3rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="shrink-0 border-b border-slate-100 px-6 pb-4 pt-6 dark:border-slate-800">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Submit OD OUT Evidence</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                This will move the OD request from Draft to Pending.
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-6 py-4">
              <LocationPhotoCapture
                required
                label="OD OUT Photo Evidence"
                allowDeviceFileUpload={canOdUploadFromDevice(auth.getUser() as any)}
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
            <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
              <button
                type="button"
                onClick={() => setShowOutEvidenceDialog(false)}
                disabled={submittingOutEvidence}
                className="flex-1 rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitODEndEvidence}
                disabled={submittingOutEvidence || !odOutEvidenceFile || !odOutLocationData}
                className="flex-1 rounded-xl bg-purple-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
              >
                {submittingOutEvidence ? 'Submitting...' : 'Submit OUT'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Dialog */}
      {
        showEditDialog && selectedItem && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowEditDialog(false)} />
            <div className="relative z-[121] w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-6">
                Edit {detailType === 'leave' ? 'Leave' : 'OD'}
              </h2>

              <form onSubmit={async (e) => {
                e.preventDefault();
                if (detailType === 'od' && editSinglePunchInfo?.blocked) {
                  showOdSinglePunchAlert(editFormData.fromDate);
                  return;
                }
                try {
                  const user = auth.getUser();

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
                    {(detailType === 'leave' ? leaveTypes : odTypes).map((t: any) => (
                      <option key={t.code} value={t.code}>{t.name}</option>
                    ))}
                  </select>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Date *</label>
                    <input
                      type="date"
                      value={editFormData.fromDate}
                      onChange={(e) => {
                        const newFromDate = e.target.value;
                        // For OD, always set end date = start date
                        const newToDate = (detailType === 'od')
                          ? newFromDate
                          : editFormData.toDate;
                        setEditFormData({ ...editFormData, fromDate: newFromDate, toDate: newToDate });
                      }}
                      required
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      {detailType === 'od' ? 'To Date' : 'To Date *'}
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
                      onChange={(e) => {
                        // For OD, prevent changing end date separately
                        if (detailType === 'od') {
                          // Auto-set to start date
                          setEditFormData({ ...editFormData, toDate: editFormData.fromDate });
                        } else {
                          setEditFormData({ ...editFormData, toDate: e.target.value });
                        }
                      }}
                      required={detailType === 'leave'}
                      disabled={detailType === 'od'}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-700 disabled:cursor-not-allowed"
                    />
                    {detailType === 'od' && (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        End date is automatically set to start date for OD applications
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
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">End Time *</label>
                        <input
                          type="time"
                          value={editFormData.odEndTime || ''}
                          onChange={(e) => setEditFormData({ ...editFormData, odEndTime: e.target.value })}
                          required={editFormData.odType_extended === 'hours'}
                          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Purpose *</label>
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
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                )}

                {/* Contact Number */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Contact Number *</label>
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
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Remarks</label>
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
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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

              <div className="mt-8 flex items-center gap-3">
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
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>}>
      <LeavesPageContent />
    </Suspense>
  );
}

