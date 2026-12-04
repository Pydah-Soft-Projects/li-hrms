'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api, type Department, type Division, type EmployeeGroup } from '@/lib/api';
import { MultiSelect } from '@/components/MultiSelect';
import { auth } from '@/lib/auth';
import {
  getScopedDepartmentFilterOptions,
  getScopedDivisions,
  type ScopeUser,
} from '@/lib/departmentScopeUtils';
import {
  collectEmployeeGroupIdsFromEmployees,
  getScopedEmployeeGroupsForFilter,
  getUserAllowedEmployeeGroupIds,
} from '@/lib/employeeGroupScopeUtils';
import { useWorkspaceSafe } from '@/contexts/WorkspaceContext';
import { sortByEmpNo } from '@/lib/employeeSort';
import { toast } from 'react-toastify';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  Loader2,
  User,
  Building2,
  Layers,
  Shield,
  Info,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';

type MonthLeaveBucket = {
  credited?: number;
  used?: number;
  locked?: number | null;
  /** Credits from prior payroll / FY folded into this month’s pool (register “Transfer” column). */
  transferIn?: number | null;
  /** Unused pool implied to roll to the next month after this period ends (audit / carry-out). */
  transferOut?: number | null;
  /** @deprecated Prefer transferIn / transferOut; some older API rows only had carry-out here. */
  transfer?: number | null;
  /** Per-type monthly apply cap (days) when policy sets maxDaysByType > 0 for this leave type. */
  typeApplyCap?: number | null;
  /** Days toward that cap (locked + approved native applications) in the payroll period. */
  typeApplyConsumed?: number | null;
  typeApplyRemaining?: number | null;
  usedAudit?: MonthContributionAudit[];
  lockedAudit?: MonthContributionAudit[];
};

type MonthContributionAudit = {
  leaveId?: string;
  leaveType?: string;
  status?: string;
  appliedFrom?: string | Date | null;
  appliedTo?: string | Date | null;
  requestDays?: number;
  contributedDays?: number;
  source?: string;
};

type RegisterMonthLite = {
  payrollMonthIndex?: number;
  label?: string;
  month: number;
  year: number;
  payPeriodStart?: string | null;
  payPeriodEnd?: string | null;
  scheduledCl?: number | null;
  /** Policy-only CL credits for this slot (excludes transfer-in from prior period / FY). */
  policyScheduledCl?: number | null;
  /** Cumulative policy CL credits from period 1 through this period (FY order). */
  scheduledClYtd?: number | null;
  scheduledEl?: number | null;
  policyScheduledEl?: number | null;
  scheduledCco?: number | null;
  policyScheduledCco?: number | null;
  lockedCredits?: number | null;
  clBalance?: number | null;
  elBalance?: number | null;
  cclBalance?: number | null;
  transactionCount?: number;
  /** Scheduled pool size (CL+CCL[+EL when in register pool]) for consumption tracking. */
  monthlyApplyLimit?: number | null;
  /** max(0, pool − days counting toward pooled consumption: in-flight + approved per policy). */
  monthlyApplyRemaining?: number | null;
  /** Days counting toward pooled consumption (approved + in-flight), per policy rules. */
  capConsumedDays?: number | null;
  /** Subtotal: in-flight (locked) days toward the period cap. */
  capLockedDays?: number | null;
  /** Subtotal: final-approved days toward the period cap. */
  capApprovedDays?: number | null;
  monthEditPolicy?: MonthSlotEditPolicy | null;
  cl?: MonthLeaveBucket;
  ccl?: MonthLeaveBucket;
  el?: MonthLeaveBucket;
};

type MonthSlotEditPolicy = {
  allowEditMonth: boolean;
  allowEditClCredits: boolean;
  allowEditCclCredits: boolean;
  allowEditElCredits: boolean;
  allowEditPolicyLock: boolean;
  allowEditUsedCl: boolean;
  allowEditUsedCcl: boolean;
  allowEditUsedEl: boolean;
  allowCarryUnusedToNextMonth: boolean;
};

type MonthSlotEditPolicyConfig = {
  defaults?: Partial<MonthSlotEditPolicy>;
  byPayrollMonthIndex?: Record<string, Partial<MonthSlotEditPolicy>>;
} | null;

type BulkSlotRow = {
  payrollCycleMonth: number;
  payrollCycleYear: number;
  label: string;
  payrollMonthIndex: number;
  policy: MonthSlotEditPolicy;
  clCredits: string;
  compensatoryOffs: string;
  elCredits: string;
  lockedCredits: string;
  clUsed: string;
  compensatoryOffsUsed: string;
  elUsed: string;
};

/** Ledger net credits (includes accrual + in-period movements); Cr column in UI uses scheduled* only. */
function ledgerClCreditedNetFromRaw(m: any): number | undefined {
  const clL = m?.ledger?.casualLeave;
  if (!clL || typeof clL !== 'object') return undefined;
  const clCredited = (Number(clL.accruedThisMonth) || 0) + (Number(clL.earnedCCL) || 0);
  const clReversal = Number(clL.reversalCreditThisMonth) || 0;
  const v = Math.max(0, clCredited - clReversal);
  return Number.isFinite(v) ? v : undefined;
}

function ledgerCclCreditedNetFromRaw(m: any): number | undefined {
  const cclL = m?.ledger?.compensatoryOff;
  if (!cclL || typeof cclL !== 'object') return undefined;
  const v = Math.max(0, (Number(cclL.earned) || 0) - (Number(cclL.reversalCreditThisMonth) || 0));
  return Number.isFinite(v) ? v : undefined;
}

function ledgerElCreditedNetFromRaw(m: any): number | undefined {
  const elL = m?.ledger?.earnedLeave;
  if (!elL || typeof elL !== 'object') return undefined;
  const v = Math.max(0, (Number(elL.accruedThisMonth) || 0) - (Number(elL.reversalCreditThisMonth) || 0));
  return Number.isFinite(v) ? v : undefined;
}

/** Ensure cl.credited / ccl / el for bulk prefill when list row omitted them but ledger is present. */
function enrichRegisterMonthLiteCredits(m: RegisterMonthLite, raw?: any): RegisterMonthLite {
  const src = raw ?? (m as any);
  const pickCred = (direct: unknown, fromLedger: number | undefined): number | undefined => {
    if (direct != null && Number.isFinite(Number(direct))) return Number(direct);
    if (fromLedger !== undefined) return fromLedger;
    return undefined;
  };
  const clN = pickCred(m.cl?.credited, ledgerClCreditedNetFromRaw(src));
  const cclN = pickCred(m.ccl?.credited, ledgerCclCreditedNetFromRaw(src));
  const elN = pickCred(m.el?.credited, ledgerElCreditedNetFromRaw(src));
  const srcAny = src as any;
  return {
    ...m,
    clBalance: m.clBalance ?? srcAny?.clBalance,
    elBalance: m.elBalance ?? srcAny?.elBalance,
    cclBalance: m.cclBalance ?? srcAny?.cclBalance,
    cl: { ...m.cl, ...(Number.isFinite(Number(clN)) ? { credited: Number(clN) } : {}) },
    ccl: {
      ...m.ccl,
      ...(Number.isFinite(Number(cclN)) ? { credited: Number(cclN) } : {}),
      usedAudit:
        m.ccl?.usedAudit ??
        (Array.isArray(srcAny?.audit?.cclUsed) ? srcAny.audit.cclUsed : undefined),
      lockedAudit:
        m.ccl?.lockedAudit ??
        (Array.isArray(srcAny?.audit?.cclLocked) ? srcAny.audit.cclLocked : undefined),
    },
    el: { ...m.el, ...(Number.isFinite(Number(elN)) ? { credited: Number(elN) } : {}) },
  };
}

/** Policy Cr for the month: API policyScheduled* or full slot minus transferIn. */
function policyPoolDays(
  policyField: unknown,
  fullSlot: unknown,
  transferIn: unknown
): number | null {
  if (policyField != null && Number.isFinite(Number(policyField))) return Number(policyField);
  const ti = transferIn != null && Number.isFinite(Number(transferIn)) ? Number(transferIn) : null;
  const fs = fullSlot != null && Number.isFinite(Number(fullSlot)) ? Number(fullSlot) : null;
  if (fs !== null && ti !== null) return Math.max(0, fs - ti);
  if (fs !== null) return fs;
  return null;
}

/** Unused pool carried to the next payroll month (`transferOut`; legacy `transfer` was carry-out only). */
function monthPoolTransferOut(m: RegisterMonthLite, kind: 'cl' | 'ccl' | 'el'): unknown {
  const b = kind === 'cl' ? m.cl : kind === 'ccl' ? m.ccl : m.el;
  if (b?.transferOut != null && Number.isFinite(Number(b.transferOut))) return b.transferOut;
  if (b?.transfer != null && Number.isFinite(Number(b.transfer))) return b.transfer;
  return null;
}

function usedPlusLockedNumeric(used: unknown, locked: unknown): number {
  const u = used != null && Number.isFinite(Number(used)) ? Number(used) : 0;
  const l = locked != null && Number.isFinite(Number(locked)) ? Number(locked) : 0;
  return u + l;
}

/** Bal = Cr (policy) + carried in − (used + pending lock) − transfer out. */
function formatRegisterMonthEquationBal(
  policyCr: number | null,
  transferIn: unknown,
  used: unknown,
  locked: unknown,
  transferOutVal: unknown
): string {
  const crN = policyCr != null && Number.isFinite(policyCr) ? policyCr : null;
  const tin = transferIn != null && Number.isFinite(Number(transferIn)) ? Number(transferIn) : null;
  const tout =
    transferOutVal != null && Number.isFinite(Number(transferOutVal)) ? Number(transferOutVal) : null;
  const ul = usedPlusLockedNumeric(used, locked);
  if (crN === null && tin === null && tout === null && used == null && locked == null) return '—';
  return formatNum((crN ?? 0) + (tin ?? 0) - ul - (tout ?? 0));
}

/** CCL month-end balance: prefer FY register closing (matches ledger); fallback to pool equation. CL unchanged elsewhere. */
function formatRegisterMonthCclBal(
  m: RegisterMonthLite,
  policyCr: number | null,
  transferOutVal: unknown
): string {
  const regBal = m.cclBalance;
  if (regBal != null && Number.isFinite(Number(regBal))) {
    return formatNum(regBal);
  }
  return formatRegisterMonthEquationBal(
    policyCr,
    m.ccl?.transferIn,
    m.ccl?.used,
    m.ccl?.locked,
    transferOutVal
  );
}

/** True when today falls inside the row’s payroll period (open / current month). */
function isCurrentPayrollMonth(m: RegisterMonthLite): boolean {
  const start = m.payPeriodStart ? new Date(m.payPeriodStart as string) : null;
  const end = m.payPeriodEnd ? new Date(m.payPeriodEnd as string) : null;
  if (
    start &&
    end &&
    !Number.isNaN(start.getTime()) &&
    !Number.isNaN(end.getTime())
  ) {
    const now = Date.now();
    return now >= start.getTime() && now <= end.getTime();
  }
  const now = new Date();
  return Number(m.month) === now.getMonth() + 1 && Number(m.year) === now.getFullYear();
}

/** Pool balance for the payroll month: Cr + carried in − used/lock − transfer out (may be negative). */
function formatRegisterMonthPoolEquationBal(
  m: RegisterMonthLite,
  kind: 'cl' | 'ccl' | 'el',
  policyCr: number | null,
  transferOutVal: unknown
): string {
  const bucket = kind === 'cl' ? m.cl : kind === 'ccl' ? m.ccl : m.el;
  return formatRegisterMonthEquationBal(
    policyCr,
    bucket?.transferIn,
    bucket?.used,
    bucket?.locked,
    transferOutVal
  );
}

/**
 * Bal column value: current month uses legacy CCL register closing when set;
 * all months can use pool equation (shows negative when over-used, e.g. −2.50).
 */
function formatRegisterMonthPayPeriodBal(
  m: RegisterMonthLite,
  kind: 'cl' | 'ccl' | 'el',
  policyCr: number | null,
  transferOutVal: unknown,
  isCurrentPeriod: boolean
): string {
  if (kind === 'ccl' && isCurrentPeriod) {
    return formatRegisterMonthCclBal(m, policyCr, transferOutVal);
  }
  return formatRegisterMonthPoolEquationBal(m, kind, policyCr, transferOutVal);
}

function payPeriodBalNumericFromDisplay(display: string): number | null {
  if (display === '—') return null;
  const n = Number(display);
  return Number.isFinite(n) ? n : null;
}

type RegisterBalVariant = 'current' | 'overused' | 'transfer' | 'neutral';

function resolveRegisterBalVariant(
  payPeriodBalance: string,
  isCurrentPeriod: boolean
): RegisterBalVariant {
  const balN = payPeriodBalNumericFromDisplay(payPeriodBalance);
  if (isCurrentPeriod) return 'current';
  if (balN != null && balN < 0) return 'overused';
  return 'transfer';
}

/** Fixed column widths for the expanded FY month grid (table-layout: fixed). */
const REGISTER_MONTH_GRID_COLGROUP = (
  <colgroup>
    <col className="w-[11.5rem]" />
    <col className="w-[2.65rem]" />
    <col className="w-[3.35rem]" />
    <col className="w-[3.15rem]" />
    <col className="w-[3.5rem]" />
    <col className="w-[2.65rem]" />
    <col className="w-[3.35rem]" />
    <col className="w-[3.15rem]" />
    <col className="w-[3.5rem]" />
    <col className="w-[2.65rem]" />
    <col className="w-[3.35rem]" />
    <col className="w-[3.15rem]" />
    <col className="w-[3.5rem]" />
  </colgroup>
);

/**
 * Bal column:
 * - Current payroll month → pay-period pool balance (highlighted).
 * - Closed month with over-use → negative balance (red pill).
 * - Other closed months → transfer-out only (amber pill).
 */
function RegisterMonthBalanceCell({
  transferOut,
  payPeriodBalance,
  isCurrentPeriod,
}: {
  transferOut: unknown;
  payPeriodBalance: string;
  isCurrentPeriod: boolean;
}) {
  const variant = resolveRegisterBalVariant(payPeriodBalance, isCurrentPeriod);
  const display =
    variant === 'transfer' ? formatNullableNum(transferOut) : payPeriodBalance;

  const pillClass =
    variant === 'current'
      ? 'border-emerald-400/70 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-400/25 dark:border-emerald-600/60 dark:bg-emerald-950/55 dark:text-emerald-100 dark:ring-emerald-500/20'
      : variant === 'overused'
        ? 'border-red-400/80 bg-red-50 text-red-800 ring-1 ring-red-400/30 dark:border-red-700/70 dark:bg-red-950/50 dark:text-red-200 dark:ring-red-500/25'
        : 'border-amber-400/60 bg-amber-50/90 text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/35 dark:text-amber-100';

  const title =
    variant === 'current'
      ? 'Current payroll month — unused pool (Cr + carried in − used − transfer out)'
      : variant === 'overused'
        ? 'Over-used this month — used more than credits (Cr + in − out)'
        : 'Closed month — credits transferred to next payroll period';

  return (
    <span
      className={`inline-flex min-w-[2.35rem] max-w-full items-center justify-center rounded-md border px-1.5 py-0.5 text-[13px] font-bold leading-tight tabular-nums ${pillClass}`}
      title={title}
    >
      {display}
    </span>
  );
}

function registerMonthBalTdClass(variant: RegisterBalVariant): string {
  const base =
    'text-center px-1 py-2 border border-slate-300 dark:border-slate-600 align-middle cursor-pointer';
  if (variant === 'current') {
    return `${base} bg-emerald-50/70 dark:bg-emerald-950/25 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/40`;
  }
  if (variant === 'overused') {
    return `${base} bg-red-50/60 dark:bg-red-950/20 hover:bg-red-100/70 dark:hover:bg-red-950/35`;
  }
  return `${base} bg-amber-50/40 dark:bg-amber-950/15 hover:bg-amber-100/60 dark:hover:bg-amber-950/30`;
}

function registerMonthTypeGroupTh(kind: 'cl' | 'ccl' | 'el', sub = false): string {
  const base = sub
    ? 'text-center font-bold px-1 py-1.5 border border-slate-300 dark:border-slate-600 whitespace-nowrap'
    : 'text-center font-bold px-1 py-2 border border-slate-300 dark:border-slate-600 text-[12px] tracking-wide';
  if (kind === 'cl') {
    return `${base} bg-sky-100/90 text-sky-950 dark:bg-sky-950/45 dark:text-sky-100`;
  }
  if (kind === 'ccl') {
    return `${base} bg-amber-100/90 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100`;
  }
  return `${base} bg-violet-100/90 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100`;
}

function sumRegisterCclUsedFy(months: RegisterMonthLite[]): number | null {
  if (!months.length) return null;
  let sum = 0;
  let any = false;
  for (const m of months) {
    const u = m.ccl?.used;
    if (u != null && Number.isFinite(Number(u))) {
      sum += Number(u);
      any = true;
    }
  }
  return any ? sum : null;
}

/** Bulk/slot edit inputs: prefer policy scheduled pool (same as table Cr), then ledger net. */
function poolInputStringCreditsFirst(m: RegisterMonthLite, kind: 'cl' | 'ccl' | 'el'): string {
  const pol =
    kind === 'cl'
      ? policyPoolDays(m.policyScheduledCl, m.scheduledCl, m.cl?.transferIn)
      : kind === 'ccl'
        ? policyPoolDays(m.policyScheduledCco, m.scheduledCco, m.ccl?.transferIn)
        : policyPoolDays(m.policyScheduledEl, m.scheduledEl, m.el?.transferIn);
  if (pol != null && Number.isFinite(pol)) {
    const n = pol;
    return Number.isInteger(n) ? String(n) : String(n);
  }
  const cred = kind === 'cl' ? m.cl?.credited : kind === 'ccl' ? m.ccl?.credited : m.el?.credited;
  if (cred != null && Number.isFinite(Number(cred))) {
    const n = Number(cred);
    return Number.isInteger(n) ? String(n) : String(n);
  }
  return '';
}

/**
 * Employee register detail returns raw `months` (scheduled.*, payrollCycle*). List rows use `registerMonths`
 * (month, scheduledCl, …). Normalize so bulk edit and sorting always see one shape.
 */
function normalizeRegisterMonthForBulk(
  m: any,
  monthSlotEditPolicyConfig: MonthSlotEditPolicyConfig,
  idx: number
): RegisterMonthLite {
  const month = Number(m?.month ?? m?.payrollCycleMonth);
  const year = Number(m?.year ?? m?.payrollCycleYear);
  if (Number.isFinite(month) && Number.isFinite(year)) {
    const sch = m?.scheduled && typeof m.scheduled === 'object' ? m.scheduled : {};
    const pin = sch.poolCarryForwardIn && typeof sch.poolCarryForwardIn === 'object' ? sch.poolCarryForwardIn : {};
    const clTi = Number(pin.cl) || 0;
    const cclTi = Number(pin.ccl) || 0;
    const elTi = Number(pin.el) || 0;
    const base = m as RegisterMonthLite;
    const fullCl = base.scheduledCl ?? sch.clCredits ?? null;
    const fullCco = base.scheduledCco ?? sch.compensatoryOffs ?? null;
    const fullEl = base.scheduledEl ?? sch.elCredits ?? null;
    const withScheduled: RegisterMonthLite = {
      ...base,
      month,
      year,
      scheduledCl: fullCl,
      scheduledCco: fullCco,
      scheduledEl: fullEl,
      policyScheduledCl:
        base.policyScheduledCl != null && Number.isFinite(Number(base.policyScheduledCl))
          ? Number(base.policyScheduledCl)
          : fullCl != null
            ? Math.max(0, Number(fullCl) - clTi)
            : null,
      policyScheduledCco:
        base.policyScheduledCco != null && Number.isFinite(Number(base.policyScheduledCco))
          ? Number(base.policyScheduledCco)
          : fullCco != null
            ? Math.max(0, Number(fullCco) - cclTi)
            : null,
      policyScheduledEl:
        base.policyScheduledEl != null && Number.isFinite(Number(base.policyScheduledEl))
          ? Number(base.policyScheduledEl)
          : fullEl != null
            ? Math.max(0, Number(fullEl) - elTi)
            : null,
      lockedCredits: base.lockedCredits ?? sch.lockedCredits ?? null,
    };
    return enrichRegisterMonthLiteCredits(withScheduled, m);
  }
  const pcm = Number(m?.payrollCycleMonth);
  const pcy = Number(m?.payrollCycleYear);
  const sch = m?.scheduled && typeof m.scheduled === 'object' ? m.scheduled : {};
  const pmi = Number(m?.payrollMonthIndex) || idx + 1;
  const pco = sch.poolCarryForwardOut || {};
  const pin = sch.poolCarryForwardIn && typeof sch.poolCarryForwardIn === 'object' ? sch.poolCarryForwardIn : {};
  const clTi = Number(pin.cl) || 0;
  const cclTi = Number(pin.ccl) || 0;
  const elTi = Number(pin.el) || 0;
  const policy = resolveMonthSlotEditPolicy(monthSlotEditPolicyConfig, pmi);
  const clUsed = Number(m?.ledger?.casualLeave?.usedThisMonth);
  const cclUsed = Number(m?.ledger?.compensatoryOff?.used);
  const elUsed = Number(m?.ledger?.earnedLeave?.usedThisMonth);
  const xferCl =
    m?.cl != null && m.cl.transferOut != null && Number.isFinite(Number(m.cl.transferOut))
      ? Number(m.cl.transferOut)
      : m?.cl != null && m.cl.transfer != null && Number.isFinite(Number(m.cl.transfer))
        ? Number(m.cl.transfer)
        : Number(pco.cl) || 0;
  const xferCcl =
    m?.ccl != null && m.ccl.transferOut != null && Number.isFinite(Number(m.ccl.transferOut))
      ? Number(m.ccl.transferOut)
      : m?.ccl != null && m.ccl.transfer != null && Number.isFinite(Number(m.ccl.transfer))
        ? Number(m.ccl.transfer)
        : Number(pco.ccl) || 0;
  const xferEl =
    m?.el != null && m.el.transferOut != null && Number.isFinite(Number(m.el.transferOut))
      ? Number(m.el.transferOut)
      : m?.el != null && m.el.transfer != null && Number.isFinite(Number(m.el.transfer))
        ? Number(m.el.transfer)
        : Number(pco.el) || 0;
  const clCreditedNet = ledgerClCreditedNetFromRaw(m);
  const cclCreditedNet = ledgerCclCreditedNetFromRaw(m);
  const elCreditedNet = ledgerElCreditedNetFromRaw(m);
  return enrichRegisterMonthLiteCredits(
    {
      payrollMonthIndex: pmi,
      label: m?.label || `${pcm}/${pcy}`,
      month: pcm,
      year: pcy,
      payPeriodStart: m?.payPeriodStart ?? null,
      payPeriodEnd: m?.payPeriodEnd ?? null,
      scheduledCl: sch.clCredits ?? null,
      scheduledCco: sch.compensatoryOffs ?? null,
      scheduledEl: sch.elCredits ?? null,
      policyScheduledCl: sch.clCredits != null ? Math.max(0, Number(sch.clCredits) - clTi) : null,
      policyScheduledCco: sch.compensatoryOffs != null ? Math.max(0, Number(sch.compensatoryOffs) - cclTi) : null,
      policyScheduledEl: sch.elCredits != null ? Math.max(0, Number(sch.elCredits) - elTi) : null,
      lockedCredits: sch.lockedCredits ?? null,
      monthEditPolicy: policy,
      cl: {
        credited: clCreditedNet,
        used: Number.isFinite(clUsed) ? clUsed : undefined,
        transferIn: clTi,
        transferOut: xferCl,
      },
      ccl: {
        credited: cclCreditedNet,
        used: Number.isFinite(cclUsed) ? cclUsed : undefined,
        transferIn: cclTi,
        transferOut: xferCcl,
      },
      el: {
        credited: elCreditedNet,
        used: Number.isFinite(elUsed) ? elUsed : undefined,
        transferIn: elTi,
        transferOut: xferEl,
      },
    },
    m
  );
}

function gateMonthSlotEditPolicy(flags: MonthSlotEditPolicy): MonthSlotEditPolicy {
  if (flags.allowEditMonth === false) {
    return {
      allowEditMonth: false,
      allowEditClCredits: false,
      allowEditCclCredits: false,
      allowEditElCredits: false,
      allowEditPolicyLock: false,
      allowEditUsedCl: false,
      allowEditUsedCcl: false,
      allowEditUsedEl: false,
      allowCarryUnusedToNextMonth: flags.allowCarryUnusedToNextMonth !== false,
    };
  }
  return { ...flags, allowEditMonth: true };
}

function resolveMonthSlotEditPolicy(
  cfg: MonthSlotEditPolicyConfig,
  payrollMonthIndex?: number | null
): MonthSlotEditPolicy {
  const allow = (v: unknown) => v !== false;
  const flat = (cfg || {}) as Partial<MonthSlotEditPolicy>;
  const d = cfg?.defaults || {};
  const merged: MonthSlotEditPolicy = {
    // Backward-compatible: read new `defaults` shape first, then legacy flat flags.
    allowEditMonth: allow(d.allowEditMonth ?? flat.allowEditMonth),
    allowEditClCredits: allow(d.allowEditClCredits ?? flat.allowEditClCredits),
    allowEditCclCredits: allow(d.allowEditCclCredits ?? flat.allowEditCclCredits),
    allowEditElCredits: allow(d.allowEditElCredits ?? flat.allowEditElCredits),
    allowEditPolicyLock: allow(d.allowEditPolicyLock ?? flat.allowEditPolicyLock),
    allowEditUsedCl: allow(d.allowEditUsedCl ?? flat.allowEditUsedCl),
    allowEditUsedCcl: allow(d.allowEditUsedCcl ?? flat.allowEditUsedCcl),
    allowEditUsedEl: allow(d.allowEditUsedEl ?? flat.allowEditUsedEl),
    allowCarryUnusedToNextMonth: allow(
      d.allowCarryUnusedToNextMonth ?? flat.allowCarryUnusedToNextMonth
    ),
  };
  if (!Number.isFinite(Number(payrollMonthIndex))) return gateMonthSlotEditPolicy(merged);
  const k = String(Number(payrollMonthIndex));
  const ov = cfg?.byPayrollMonthIndex?.[k];
  if (!ov || typeof ov !== 'object') return gateMonthSlotEditPolicy(merged);
  const withOv: MonthSlotEditPolicy = {
    ...merged,
    allowEditMonth:
      ov.allowEditMonth == null ? merged.allowEditMonth : allow(ov.allowEditMonth),
    allowEditClCredits:
      ov.allowEditClCredits == null ? merged.allowEditClCredits : allow(ov.allowEditClCredits),
    allowEditCclCredits:
      ov.allowEditCclCredits == null ? merged.allowEditCclCredits : allow(ov.allowEditCclCredits),
    allowEditElCredits:
      ov.allowEditElCredits == null ? merged.allowEditElCredits : allow(ov.allowEditElCredits),
    allowEditPolicyLock:
      ov.allowEditPolicyLock == null ? merged.allowEditPolicyLock : allow(ov.allowEditPolicyLock),
    allowEditUsedCl:
      ov.allowEditUsedCl == null ? merged.allowEditUsedCl : allow(ov.allowEditUsedCl),
    allowEditUsedCcl:
      ov.allowEditUsedCcl == null ? merged.allowEditUsedCcl : allow(ov.allowEditUsedCcl),
    allowEditUsedEl:
      ov.allowEditUsedEl == null ? merged.allowEditUsedEl : allow(ov.allowEditUsedEl),
    allowCarryUnusedToNextMonth:
      ov.allowCarryUnusedToNextMonth == null
        ? merged.allowCarryUnusedToNextMonth
        : allow(ov.allowCarryUnusedToNextMonth),
  };
  return gateMonthSlotEditPolicy(withOv);
}

type ListRow = {
  employee: {
    id?: string;
    _id?: string;
    empNo?: string;
    name?: string;
    designation?: string;
    department?: string;
    division?: string;
    group?: string;
    employeeGroup?: string;
    employee_group?: { name: string };
    status?: string;
  };
  summary: {
    clBalance: number;
    elBalance: number;
    cclBalance: number;
    totalPaidBalance: number;
    monthlyAllowedLimit?: number;
    /** Sum of scheduled CL credits for the FY (experience-based annual pool in days). */
    clAnnualScheduledDays?: number | null;
  };
  yearSnapshot?: {
    financialYear?: string;
    casualBalance?: number;
    compensatoryOffBalance?: number;
    earnedLeaveBalance?: number;
    resetAt?: string;
  } | null;
  registerMonths?: RegisterMonthLite[];
  payrollMonthsCovered: number;
  transactionCount: number;
  firstPeriod: { month: number; year: number } | null;
  lastPeriod: { month: number; year: number } | null;
};

function formatNum(n: unknown): string {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return Number.isInteger(x) ? String(x) : x.toFixed(2);
}

function formatNullableNum(n: unknown): string {
  if (n == null) return '—';
  return formatNum(n);
}

/** Shown in Used column: approved debits + pending lock (same total as detail split in month view). */
function formatDebitsPlusLocked(used: unknown, locked: unknown): string {
  const u = used != null && Number.isFinite(Number(used)) ? Number(used) : null;
  const l = locked != null && Number.isFinite(Number(locked)) ? Number(locked) : null;
  if (u === null && l === null) return '—';
  return formatNum((u ?? 0) + (l ?? 0));
}

type RegisterMonthModalFocus = 'all' | 'cl' | 'ccl' | 'el';
type RegisterMonthTxFocus = 'all' | 'credit' | 'in' | 'used';

function transactionMatchesRegisterFocus(
  tx: any,
  focus: RegisterMonthModalFocus,
  txFocus: RegisterMonthTxFocus = 'all'
): boolean {
  if (focus !== 'all') {
    const lt = String(tx?.leaveType || '')
      .trim()
      .toUpperCase();
    const matchesLeaveType =
      focus === 'cl'
        ? lt === 'CL' || lt.includes('CASUAL')
        : focus === 'ccl'
          ? lt === 'CCL' || lt.includes('COMPENSATORY')
          : focus === 'el'
            ? lt === 'EL' || lt.includes('EARNED')
            : true;
    if (!matchesLeaveType) return false;
  }

  if (txFocus === 'all') return true;
  const tt = String(tx?.transactionType || '')
    .trim()
    .toUpperCase();
  const autoType = String(tx?.autoGeneratedType || '')
    .trim()
    .toUpperCase();
  const reason = String(tx?.reason || '')
    .trim()
    .toLowerCase();
  const isTransferIn =
    tt === 'CARRY_FORWARD' ||
    (tt === 'CREDIT' && (autoType.includes('TRANSFER_IN') || reason.startsWith('transfer in')));
  const isTransferOut =
    tt === 'DEBIT' && (autoType.includes('TRANSFER_OUT') || reason.startsWith('transfer out'));

  if (txFocus === 'credit') return tt === 'CREDIT' && !isTransferIn;
  if (txFocus === 'in') return isTransferIn;
  if (txFocus === 'used') return tt === 'DEBIT' && !isTransferOut;
  return true;
}

function TypeApplyCapHint({ bucket }: { bucket?: MonthLeaveBucket | null }) {
  if (bucket?.typeApplyCap == null || bucket.typeApplyRemaining == null) return null;
  const consumed = bucket.typeApplyConsumed ?? 0;
  return (
    <div
      className="text-[9px] text-slate-400 dark:text-slate-500 font-normal mt-0.5 leading-tight"
      title="Policy apply limit for this leave type in this payroll period (pending + approved days for that type only)."
    >
      Limit {formatNum(consumed)}/{formatNum(bucket.typeApplyCap)} · left {formatNum(bucket.typeApplyRemaining)}
    </div>
  );
}

function formatDateShort(v: unknown): string {
  if (!v) return '—';
  const d = new Date(v as any);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN');
}

function formatTransactionPeriod(tx: { startDate?: unknown; endDate?: unknown }): string {
  const start = formatDateShort(tx.startDate);
  const end = formatDateShort(tx.endDate);
  if (start === '—' && end === '—') return '—';
  if (start === end || end === '—') return start;
  if (start === '—') return end;
  return `${start} – ${end}`;
}

function computeFinancialYearNameFromPolicy(settings: any, date: Date): string {
  const fy = settings?.financialYear || {};
  const useCalendarYear = !!fy?.useCalendarYear;

  if (useCalendarYear) {
    return `${date.getFullYear()}`;
  }

  const startMonth = Number.isFinite(Number(fy?.startMonth)) ? Number(fy.startMonth) : 4; // April
  const startDay = Number.isFinite(Number(fy?.startDay)) ? Number(fy.startDay) : 1;
  const month1Based = date.getMonth() + 1;
  const day = date.getDate();

  // Matches backend DateCycleService.getFinancialYearForDate.
  const fyStartYear =
    month1Based > startMonth || (month1Based === startMonth && day >= startDay)
      ? date.getFullYear()
      : date.getFullYear() - 1;

  return `${fyStartYear}-${fyStartYear + 1}`;
}

function buildFinancialYearOptions(settings: any, date: Date): string[] {
  const fy = settings?.financialYear || {};
  const useCalendarYear = !!fy?.useCalendarYear;
  const current = computeFinancialYearNameFromPolicy(settings, date);

  if (useCalendarYear) {
    const currentYear = Number(current) || date.getFullYear();
    return [
      currentYear - 5,
      currentYear - 4,
      currentYear - 3,
      currentYear - 2,
      currentYear - 1,
      currentYear,
      currentYear + 1,
    ]
      .map((y) => String(y))
      .filter((v, i, arr) => arr.indexOf(v) === i);
  }

  const currentStartYear = Number(String(current).split('-')[0]) || date.getFullYear();
  return [
    currentStartYear - 5,
    currentStartYear - 4,
    currentStartYear - 3,
    currentStartYear - 2,
    currentStartYear - 1,
    currentStartYear,
    currentStartYear + 1,
  ]
    .map((y) => `${y}-${y + 1}`)
    .filter((v, i, arr) => arr.indexOf(v) === i);
}

export type LeaveRegisterPageVariant = 'default' | 'superadmin';

export type LeaveRegisterPageProps = {
  /** Superadmin gets grouped filters, results toolbar, and stronger visual hierarchy. */
  variant?: LeaveRegisterPageVariant;
  /** HR / sub-admin / super-admin: edit FY month scheduled pool (requires financial year filter). Default: superadmin variant only. */
  allowAdminMonthEdits?: boolean;
};

export default function LeaveRegisterPage({
  variant = 'default',
  allowAdminMonthEdits,
}: LeaveRegisterPageProps) {
  const isSuperadmin = variant === 'superadmin';
  const workspaceContext = useWorkspaceSafe();
  const activeWorkspace = workspaceContext?.activeWorkspace ?? null;
  const currentUser = useMemo(() => auth.getUser() as ScopeUser | null, []);
  const hasMonthEditPrivilege = useMemo(() => {
    if (!currentUser) return false;
    const adminRoles = ['super_admin', 'sub_admin', 'manager', 'hr', 'hod'];
    const role = currentUser.role ?? '';
    if (role && adminRoles.includes(role)) return true;
    const fc = Array.isArray(currentUser.featureControl) ? currentUser.featureControl : [];
    return fc.includes('LEAVE_REGISTER_MONTH_EDIT:write') || fc.includes('LEAVE_REGISTER_MONTH_EDIT');
  }, [currentUser]);
  const canEditMonths = (allowAdminMonthEdits ?? isSuperadmin) && hasMonthEditPrivilege;
  const now = useMemo(() => new Date(), []);
  const fallbackFinancialYear = useMemo(
    () =>
      computeFinancialYearNameFromPolicy(
        { financialYear: { useCalendarYear: false, startMonth: 4, startDay: 1 } },
        now
      ),
    [now]
  );
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [financialYear, setFinancialYear] = useState(fallbackFinancialYear);
  const [financialYearOptions, setFinancialYearOptions] = useState<string[]>([fallbackFinancialYear]);
  const [divisionId, setDivisionId] = useState<string[]>([]);
  const [departmentId, setDepartmentId] = useState<string[]>([]);
  const [designationId, setDesignationId] = useState<string[]>([]);
  const [employeeGroupId, setEmployeeGroupId] = useState<string[]>([]);
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<{ _id: string; name: string }[]>([]);
  const [employeeGroups, setEmployeeGroups] = useState<EmployeeGroup[]>([]);
  const [customGroupingEnabled, setCustomGroupingEnabled] = useState(false);
  const [orgScopeGroupIds, setOrgScopeGroupIds] = useState<Set<string> | null>(null);
  const PAGE_SIZE = 25;
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ListRow[]>([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, pages: 1 });
  const [exportingPdf, setExportingPdf] = useState(false);
  const [registerExportModalOpen, setRegisterExportModalOpen] = useState(false);
  const [registerExportFormat, setRegisterExportFormat] = useState<'pdf' | 'xlsx'>('pdf');
  const [pdfIncludeCasual, setPdfIncludeCasual] = useState(true);
  const [pdfIncludeCompensatory, setPdfIncludeCompensatory] = useState(true);
  const [pdfIncludeEarned, setPdfIncludeEarned] = useState(true);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [rowDetailLoading, setRowDetailLoading] = useState<Record<string, boolean>>({});
  const detailCacheRef = useRef<Map<string, unknown>>(new Map());
  const detailInflightRef = useRef<Map<string, Promise<void>>>(new Map());
  const [monthModal, setMonthModal] = useState<{
    open: boolean;
    employeeId: string;
    employeeName: string;
    month: number;
    year: number;
    label: string;
    registerFocus: RegisterMonthModalFocus;
    txFocus: RegisterMonthTxFocus;
    monthRow: RegisterMonthLite | null;
    transactions: any[];
    clUsedAudit: MonthContributionAudit[];
    clLockedAudit: MonthContributionAudit[];
    cclUsedAudit: MonthContributionAudit[];
    cclLockedAudit: MonthContributionAudit[];
    auditView: 'none' | 'used' | 'locked';
    loading: boolean;
  } | null>(null);

  const [registerListRefresh, setRegisterListRefresh] = useState(0);
  const [monthSlotEditPolicyConfig, setMonthSlotEditPolicyConfig] = useState<MonthSlotEditPolicyConfig>(null);
  const [slotEditModal, setSlotEditModal] = useState<{
    open: boolean;
    employeeId: string;
    employeeName: string;
    /** FY string sent to API (from filter and/or row year snapshot). */
    financialYearForApi: string;
    payrollCycleMonth: number;
    payrollCycleYear: number;
    label: string;
    payrollMonthIndex: number;
    monthEditPolicy?: MonthSlotEditPolicy | null;
    clCredits: string;
    compensatoryOffs: string;
    elCredits: string;
    lockedCredits: string;
    validateWithRecords: boolean;
    carryUnusedToNextMonth: boolean;
    clUsed: string;
    compensatoryOffsUsed: string;
    elUsed: string;
    reason: string;
    saving: boolean;
  } | null>(null);

  const [bulkSlotModal, setBulkSlotModal] = useState<{
    open: boolean;
    employeeId: string;
    employeeName: string;
    financialYearForApi: string;
    rows: BulkSlotRow[];
    rowsInitial: BulkSlotRow[] | null;
    validateWithRecords: boolean;
    carryForwardUnused: boolean;
    reason: string;
    saving: boolean;
    loading: boolean;
  } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const scopedDivisions = useMemo(
    () => getScopedDivisions(divisions, currentUser, activeWorkspace?.scopeConfig ?? null),
    [divisions, currentUser, activeWorkspace?.scopeConfig]
  );

  const filteredDepartments = useMemo(() => {
    if (divisionId.length === 0) {
      return getScopedDepartmentFilterOptions(
        '',
        scopedDivisions,
        divisions,
        departments,
        currentUser,
        activeWorkspace?.scopeConfig ?? null
      );
    }
    const map = new Map<string, Department>();
    divisionId.forEach((div) => {
      getScopedDepartmentFilterOptions(
        div,
        scopedDivisions,
        divisions,
        departments,
        currentUser,
        activeWorkspace?.scopeConfig ?? null
      ).forEach((d) => map.set(String(d._id), d));
    });
    return Array.from(map.values());
  }, [divisionId, scopedDivisions, divisions, departments, currentUser, activeWorkspace?.scopeConfig]);

  const userAllowedGroupIds = useMemo(
    () => getUserAllowedEmployeeGroupIds(currentUser),
    [currentUser]
  );

  const scopedEmployeeGroups = useMemo(
    () =>
      getScopedEmployeeGroupsForFilter(employeeGroups, {
        divisionId: divisionId.length === 1 ? divisionId[0] : undefined,
        departmentId: departmentId.length === 1 ? departmentId[0] : undefined,
        userAllowedGroupIds,
        orgScopeGroupIds,
      }),
    [employeeGroups, divisionId, departmentId, userAllowedGroupIds, orgScopeGroupIds]
  );

  useEffect(() => {
    (async () => {
      try {
        const [divRes, deptRes, groupRes, groupingSettingRes] = await Promise.all([
          api.getDivisions(true),
          api.getDepartments(true),
          api.getEmployeeGroups(true),
          api.getSetting('custom_employee_grouping_enabled'),
        ]);
        if (divRes.success && Array.isArray(divRes.data)) {
          setDivisions(divRes.data);
        }
        if (deptRes.success && Array.isArray(deptRes.data)) {
          setDepartments(deptRes.data);
        }
        if (groupRes.success && Array.isArray(groupRes.data)) {
          setEmployeeGroups(groupRes.data);
        }
        const groupingOn = !!(
          groupingSettingRes.success &&
          groupingSettingRes.data &&
          groupingSettingRes.data.value
        );
        setCustomGroupingEnabled(groupingOn);
        if (!groupingOn) setEmployeeGroupId([]);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  useEffect(() => {
    if (divisionId.length === 0 && departmentId.length === 0) {
      setOrgScopeGroupIds(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getEmployees({
          is_active: true,
          division_id: divisionId.length > 0 ? divisionId.join(',') : undefined,
          department_id: departmentId.length > 0 ? departmentId.join(',') : undefined,
          limit: 5000,
          page: 1,
        });
        if (cancelled) return;
        const list = res?.data?.employees ?? res?.data ?? [];
        const arr = Array.isArray(list) ? list : [];
        setOrgScopeGroupIds(collectEmployeeGroupIdsFromEmployees(arr));
      } catch {
        if (!cancelled) setOrgScopeGroupIds(new Set());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [divisionId, departmentId]);

  useEffect(() => {
    if (!customGroupingEnabled || employeeGroupId.length === 0) return;
    const validIds = new Set(scopedEmployeeGroups.map((g) => String(g._id)));
    const next = employeeGroupId.filter((id) => validIds.has(String(id)));
    if (next.length !== employeeGroupId.length) setEmployeeGroupId(next);
  }, [customGroupingEnabled, scopedEmployeeGroups, employeeGroupId]);

  useEffect(() => {
    if (departmentId.length === 0) return;
    const validIds = new Set(filteredDepartments.map((d) => String(d._id)));
    const next = departmentId.filter((id) => validIds.has(String(id)));
    if (next.length !== departmentId.length) setDepartmentId(next);
  }, [filteredDepartments, departmentId]);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.getDesignations(departmentId.length === 1 ? departmentId[0] : undefined);
        if (res.success && Array.isArray(res.data)) {
          setDesignations(res.data.map((d: any) => ({ _id: d._id, name: d.name })));
        } else {
          setDesignations([]);
        }
      } catch {
        /* ignore */
      }
    })();
    // When department changes, reset designation selection
    setDesignationId([]);
  }, [departmentId]);

  useEffect(() => {
    // Auto-select current financial year from backend policy settings.
    // If the user already changed FY away from the fallback, we won't overwrite.
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getLeavePolicySettings();
        if (cancelled || !res?.success) return;
        const computed = computeFinancialYearNameFromPolicy(res.data, now);
        const options = buildFinancialYearOptions(res.data, now);
        const editCfg = (res.data?.leaveRegisterMonthSlotEdit || null) as MonthSlotEditPolicyConfig;
        setMonthSlotEditPolicyConfig(editCfg);
        setFinancialYearOptions(options.length > 0 ? options : [computed]);
        setFinancialYear((prev) => {
          const t = prev.trim();
          if (options.includes(t)) return t;
          return computed;
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fallbackFinancialYear, now]);

  const effectiveMonthSlotEditPolicy = useMemo(
    () =>
      (slotEditModal?.monthEditPolicy || null) ??
      resolveMonthSlotEditPolicy(
        monthSlotEditPolicyConfig,
        slotEditModal?.payrollMonthIndex ?? null
      ),
    [monthSlotEditPolicyConfig, slotEditModal?.payrollMonthIndex, slotEditModal?.monthEditPolicy]
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, financialYear, departmentId, divisionId, designationId, employeeGroupId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await api.listLeaveRegister({
          financialYear: financialYear.trim() || undefined,
          departmentId: departmentId.length > 0 ? departmentId.join(',') : undefined,
          divisionId: divisionId.length > 0 ? divisionId.join(',') : undefined,
          designationId: designationId.length > 0 ? designationId.join(',') : undefined,
          employee_group_id: employeeGroupId.length > 0 ? employeeGroupId.join(',') : undefined,
          search: debouncedSearch || undefined,
          page,
          limit: PAGE_SIZE,
        });
        if (cancelled) return;
        if (!res.success) {
          toast.error(res.message || 'Failed to load leave register');
          setRows([]);
          return;
        }
        const data = res.data;
        setRows(
          sortByEmpNo(data?.employees || [], (row) => row.employee?.empNo)
        );
        if (data?.pagination) {
          setPagination({
            page: data.pagination.page,
            limit: data.pagination.limit,
            total: data.pagination.total,
            pages: data.pagination.pages,
          });
        }
      } catch (e: any) {
        if (!cancelled) {
          toast.error(e?.message || 'Failed to load leave register');
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, financialYear, departmentId, divisionId, designationId, employeeGroupId, page, registerListRefresh]);

  const openRegisterExportModal = (format: 'pdf' | 'xlsx') => {
    const fy = financialYear.trim();
    if (!fy) {
      toast.info('Choose a financial year first.');
      return;
    }
    setPdfIncludeCasual(true);
    setPdfIncludeCompensatory(true);
    setPdfIncludeEarned(true);
    setRegisterExportFormat(format);
    setRegisterExportModalOpen(true);
  };

  const confirmLeaveRegisterExport = async () => {
    const format = registerExportFormat;
    if (!pdfIncludeCasual && !pdfIncludeCompensatory && !pdfIncludeEarned) {
      toast.info('Pick at least one leave type to include.');
      return;
    }
    const fy = financialYear.trim();
    if (!fy) {
      toast.info('Choose a financial year first.');
      return;
    }
    setExportingPdf(true);
    try {
      const common = {
        financialYear: fy,
        departmentId: departmentId.length > 0 ? departmentId.join(',') : undefined,
        divisionId: divisionId.length > 0 ? divisionId.join(',') : undefined,
        designationId: designationId.length > 0 ? designationId.join(',') : undefined,
        employee_group_id: employeeGroupId.length > 0 ? employeeGroupId.join(',') : undefined,
        search: debouncedSearch || undefined,
        includeCL: pdfIncludeCasual,
        includeCCL: pdfIncludeCompensatory,
        includeEL: pdfIncludeEarned,
      };
      const blob =
        format === 'pdf'
          ? await api.downloadLeaveRegisterPdf(common)
          : await api.downloadLeaveRegisterXlsx(common);
      setRegisterExportModalOpen(false);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ext = format === 'pdf' ? 'pdf' : 'xlsx';
      a.download = `leave_register_${fy.replace(/\s+/g, '_')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      toast.success(format === 'pdf' ? 'Leave register PDF downloaded.' : 'Leave register Excel downloaded.');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Download failed';
      toast.error(msg);
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    detailCacheRef.current = new Map();
    detailInflightRef.current = new Map();
    setExpandedIds([]);
  }, [debouncedSearch, financialYear, departmentId, divisionId, designationId, employeeGroupId]);

  const prefetchRowDetail = async (employeeId: string) => {
    if (detailCacheRef.current.has(employeeId)) return;
    const existing = detailInflightRef.current.get(employeeId);
    if (existing) return existing;
    const p = (async () => {
      setRowDetailLoading((r) => ({ ...r, [employeeId]: true }));
      try {
        const res = await api.getEmployeeLeaveRegisterDetail(employeeId, {
          financialYear: financialYear.trim() || undefined,
        });
        if (res.success && res.data) {
          detailCacheRef.current.set(employeeId, res.data);
        } else {
          toast.error(res.message || 'Failed to load register detail');
        }
      } catch (e: any) {
        toast.error(e?.message || 'Failed to load register detail');
      } finally {
        setRowDetailLoading((r) => ({ ...r, [employeeId]: false }));
        detailInflightRef.current.delete(employeeId);
      }
    })();
    detailInflightRef.current.set(employeeId, p);
    return p;
  };

  /** Invalidate caches, refetch list, and warm detail for this employee so expanded UI shows fresh data. */
  const refreshRegisterAfterSave = (employeeId: string) => {
    detailCacheRef.current.delete(employeeId);
    setRegisterListRefresh((x) => x + 1);
    void prefetchRowDetail(employeeId);
  };

  const toggleRowExpand = (employeeId: string) => {
    setExpandedIds((prev) => {
      const on = prev.includes(employeeId);
      const next = on ? prev.filter((id) => id !== employeeId) : [...prev, employeeId];
      if (!on) {
        void prefetchRowDetail(employeeId);
      }
      return next;
    });
  };

  const openMonthTransactions = async (
    employeeId: string,
    employeeName: string,
    m: RegisterMonthLite,
    registerFocus: RegisterMonthModalFocus = 'all',
    monthIdx = 0,
    txFocus: RegisterMonthTxFocus = 'all'
  ) => {
    const label = m.label || `${m.month}/${m.year}`;
    const mNorm = normalizeRegisterMonthForBulk(m, monthSlotEditPolicyConfig, monthIdx);
    setMonthModal({
      open: true,
      employeeId,
      employeeName,
      month: mNorm.month,
      year: mNorm.year,
      label,
      registerFocus,
      txFocus,
      monthRow: mNorm,
      transactions: [],
      clUsedAudit: [],
      clLockedAudit: [],
      cclUsedAudit: [],
      cclLockedAudit: [],
      auditView: 'none',
      loading: true,
    });
    await prefetchRowDetail(employeeId);
    const data = detailCacheRef.current.get(employeeId) as any;
    const canonical = Array.isArray(data?.months)
      ? data.months.find(
          (row: any) =>
            Number(row.payrollCycleMonth) === Number(mNorm.month) &&
            Number(row.payrollCycleYear) === Number(mNorm.year)
        )
      : null;
    const ledger = data?.ledger;
    const sub = ledger?.monthlySubLedgers?.find(
      (s: any) => Number(s.month) === Number(mNorm.month) && Number(s.year) === Number(mNorm.year)
    );
    const txs =
      canonical && Array.isArray(canonical.transactions) && canonical.transactions.length > 0
        ? canonical.transactions
        : Array.isArray(sub?.transactions)
          ? sub.transactions
          : [];
    const usedAudit = Array.isArray(canonical?.audit?.clUsed)
      ? canonical.audit.clUsed
      : Array.isArray(mNorm?.cl?.usedAudit)
        ? mNorm.cl.usedAudit
        : [];
    const lockedAudit = Array.isArray(canonical?.audit?.clLocked)
      ? canonical.audit.clLocked
      : Array.isArray(mNorm?.cl?.lockedAudit)
        ? mNorm.cl.lockedAudit
        : [];
    const cclUsedAudit = Array.isArray(canonical?.audit?.cclUsed)
      ? canonical.audit.cclUsed
      : Array.isArray(mNorm?.ccl?.usedAudit)
        ? mNorm.ccl.usedAudit
        : [];
    const cclLockedAudit = Array.isArray(canonical?.audit?.cclLocked)
      ? canonical.audit.cclLocked
      : Array.isArray(mNorm?.ccl?.lockedAudit)
        ? mNorm.ccl.lockedAudit
        : [];
    setMonthModal((prev) => {
      if (!prev) return null;
      const rowBase = normalizeRegisterMonthForBulk(
        canonical || mNorm,
        monthSlotEditPolicyConfig,
        monthIdx
      );
      const rowWithAudit: RegisterMonthLite = {
        ...rowBase,
        cl: {
          ...rowBase.cl,
          usedAudit,
          lockedAudit,
        },
        ccl: {
          ...rowBase.ccl,
          usedAudit: cclUsedAudit,
          lockedAudit: cclLockedAudit,
        },
      };
      return {
        ...prev,
        monthRow: rowWithAudit,
        transactions: txs,
        clUsedAudit: usedAudit,
        clLockedAudit: lockedAudit,
        cclUsedAudit,
        cclLockedAudit,
        auditView: 'none',
        loading: false,
      };
    });
  };

  const saveSlotEdit = async () => {
    if (!slotEditModal) return;
    if (!effectiveMonthSlotEditPolicy.allowEditMonth) {
      toast.error('Month slot editing is disabled for this payroll period (leave policy).');
      return;
    }
    const fy = slotEditModal.financialYearForApi.trim();
    if (!fy) {
      toast.error('Could not resolve financial year. Enter it in filters (e.g. 2025-2026).');
      return;
    }
    const reason = slotEditModal.reason.trim();
    if (!reason) {
      toast.error('Reason is required for audit.');
      return;
    }
    const body: {
      financialYear: string;
      payrollCycleMonth: number;
      payrollCycleYear: number;
      reason: string;
      clCredits?: number;
      compensatoryOffs?: number;
      elCredits?: number;
      lockedCredits?: number;
      validateWithRecords?: boolean;
      carryUnusedToNextMonth?: boolean;
      usedCl?: number;
      usedCcl?: number;
      usedEl?: number;
    } = {
      financialYear: fy,
      payrollCycleMonth: slotEditModal.payrollCycleMonth,
      payrollCycleYear: slotEditModal.payrollCycleYear,
      reason,
      validateWithRecords: !!slotEditModal.validateWithRecords,
    };
    if (effectiveMonthSlotEditPolicy.allowCarryUnusedToNextMonth) {
      body.carryUnusedToNextMonth = !!slotEditModal.carryUnusedToNextMonth;
    }
    const push = (key: 'clCredits' | 'compensatoryOffs' | 'elCredits' | 'lockedCredits', raw: string) => {
      const t = raw.trim();
      if (t === '') return;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Invalid number for ${key}`);
      }
      body[key] = n;
    };

    const pushUsed = (key: 'usedCl' | 'usedCcl' | 'usedEl', raw: string) => {
      const t = raw.trim();
      if (t === '') return;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Invalid number for ${key}`);
      }
      body[key] = n;
    };
    try {
      if (effectiveMonthSlotEditPolicy.allowEditClCredits) push('clCredits', slotEditModal.clCredits);
      if (effectiveMonthSlotEditPolicy.allowEditCclCredits) push('compensatoryOffs', slotEditModal.compensatoryOffs);
      if (effectiveMonthSlotEditPolicy.allowEditElCredits) push('elCredits', slotEditModal.elCredits);
      if (effectiveMonthSlotEditPolicy.allowEditPolicyLock) push('lockedCredits', slotEditModal.lockedCredits);
      if (effectiveMonthSlotEditPolicy.allowEditUsedCl) pushUsed('usedCl', slotEditModal.clUsed);
      if (effectiveMonthSlotEditPolicy.allowEditUsedCcl) pushUsed('usedCcl', slotEditModal.compensatoryOffsUsed);
      if (effectiveMonthSlotEditPolicy.allowEditUsedEl) pushUsed('usedEl', slotEditModal.elUsed);
    } catch (e: any) {
      toast.error(e?.message || 'Invalid input');
      return;
    }
    if (
      body.clCredits === undefined &&
      body.compensatoryOffs === undefined &&
      body.elCredits === undefined &&
      body.lockedCredits === undefined &&
      body.usedCl === undefined &&
      body.usedCcl === undefined &&
      body.usedEl === undefined &&
      body.carryUnusedToNextMonth !== true
    ) {
      toast.error('Enter at least one value to update in allowed fields.');
      return;
    }
    setSlotEditModal((m) => (m ? { ...m, saving: true } : null));
    const empId = slotEditModal.employeeId;
    try {
      const res = await api.patchLeaveRegisterYearMonthSlot(empId, body);
      if (!res.success) throw new Error(res.message || 'Update failed');
      toast.success('Month slot saved; apply ceiling refreshed from leaves.');
      setSlotEditModal(null);
      refreshRegisterAfterSave(empId);
    } catch (e: any) {
      toast.error(e?.message || 'Update failed');
      setSlotEditModal((m) => (m ? { ...m, saving: false } : null));
    }
  };

  const syncSlotApplyOnly = async () => {
    if (!slotEditModal) return;
    const fy = slotEditModal.financialYearForApi.trim();
    if (!fy) {
      toast.error('Could not resolve financial year. Enter it in filters (e.g. 2025-2026).');
      return;
    }
    setSlotEditModal((m) => (m ? { ...m, saving: true } : null));
    const empId = slotEditModal.employeeId;
    try {
      const res = await api.syncLeaveRegisterYearMonthApply(empId, {
        financialYear: fy,
        payrollCycleMonth: slotEditModal.payrollCycleMonth,
        payrollCycleYear: slotEditModal.payrollCycleYear,
      });
      if (!res.success) throw new Error(res.message || 'Sync failed');
      toast.success('Monthly apply fields synced from leave applications.');
      setSlotEditModal(null);
      refreshRegisterAfterSave(empId);
    } catch (e: any) {
      toast.error(e?.message || 'Sync failed');
      setSlotEditModal((m) => (m ? { ...m, saving: false } : null));
    }
  };

  const openBulkSlotEdit = async (
    employeeId: string,
    employeeName: string,
    financialYearForApi: string,
    registerMonths: RegisterMonthLite[]
  ) => {
    if (!financialYearForApi.trim()) {
      toast.info('Set Financial year in filters (e.g. 2025-2026).');
      return;
    }
    setBulkSlotModal({
      open: true,
      employeeId,
      employeeName,
      financialYearForApi: financialYearForApi.trim(),
      rows: [],
      rowsInitial: null,
      validateWithRecords: false,
      carryForwardUnused: true,
      reason: '',
      saving: false,
      loading: true,
    });
    detailCacheRef.current.delete(employeeId);
    await prefetchRowDetail(employeeId);
    const data = detailCacheRef.current.get(employeeId) as any;
    const rawMonths =
      Array.isArray(data?.registerMonths) && data.registerMonths.length > 0
        ? data.registerMonths
        : Array.isArray(data?.months) && data.months.length > 0
          ? data.months
          : registerMonths;
    const sortedRaw = [...rawMonths].sort((a, b) => {
      const ta = a.payPeriodStart ? new Date(a.payPeriodStart as string).getTime() : 0;
      const tb = b.payPeriodStart ? new Date(b.payPeriodStart as string).getTime() : 0;
      if (ta !== tb) return ta - tb;
      const ya = Number(a.year) || 0;
      const yb = Number(b.year) || 0;
      if (ya !== yb) return ya - yb;
      const ma = Number(a.month ?? a.payrollCycleMonth) || 0;
      const mb = Number(b.month ?? b.payrollCycleMonth) || 0;
      return ma - mb;
    });
    const sorted = sortedRaw.map((m, i) => normalizeRegisterMonthForBulk(m, monthSlotEditPolicyConfig, i));
    const rows: BulkSlotRow[] = sorted.map((m, idx) => {
      const pmi = Number(m.payrollMonthIndex) || idx + 1;
      const policy =
        m.monthEditPolicy || resolveMonthSlotEditPolicy(monthSlotEditPolicyConfig, pmi);
      return {
        payrollCycleMonth: m.month,
        payrollCycleYear: m.year,
        label: m.label || `${m.month}/${m.year}`,
        payrollMonthIndex: pmi,
        policy,
        clCredits: poolInputStringCreditsFirst(m, 'cl'),
        compensatoryOffs: poolInputStringCreditsFirst(m, 'ccl'),
        elCredits: poolInputStringCreditsFirst(m, 'el'),
        lockedCredits: m.lockedCredits != null ? String(m.lockedCredits) : '',
        clUsed: m.cl?.used != null ? String(m.cl.used) : '',
        compensatoryOffsUsed: m.ccl?.used != null ? String(m.ccl.used) : '',
        elUsed: m.el?.used != null ? String(m.el.used) : '',
      };
    });
    const rowsInitial = rows.map((r) => ({
      ...r,
      policy: { ...r.policy },
    }));
    setBulkSlotModal((prev) =>
      prev
        ? {
            ...prev,
            rows,
            rowsInitial,
            loading: false,
          }
        : null
    );
  };

  const saveBulkSlotEdit = async () => {
    if (!bulkSlotModal) return;
    const fy = bulkSlotModal.financialYearForApi.trim();
    if (!fy) {
      toast.error('Financial year is required.');
      return;
    }
    const reason = bulkSlotModal.reason.trim();
    if (!reason) {
      toast.error('Reason is required for audit.');
      return;
    }
    const parseNum = (raw: string, label: string) => {
      const t = raw.trim();
      if (t === '') return undefined;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid number: ${label}`);
      return n;
    };
    const slots: Array<{
      payrollCycleMonth: number;
      payrollCycleYear: number;
      clCredits?: number;
      compensatoryOffs?: number;
      elCredits?: number;
      lockedCredits?: number;
      usedCl?: number;
      usedCcl?: number;
      usedEl?: number;
    }> = [];
    const initials = bulkSlotModal.rowsInitial;
    try {
      for (let ri = 0; ri < bulkSlotModal.rows.length; ri++) {
        const row = bulkSlotModal.rows[ri];
        const init = initials?.[ri];
        if (!row.policy.allowEditMonth) continue;
        const slot: (typeof slots)[0] = {
          payrollCycleMonth: row.payrollCycleMonth,
          payrollCycleYear: row.payrollCycleYear,
        };
        let anyField = false;
        const changed = (cur: string, was: string | undefined) => cur.trim() !== (was ?? '').trim();
        if (row.policy.allowEditClCredits && (!init || changed(row.clCredits, init.clCredits))) {
          const v = parseNum(row.clCredits, `CL ${row.label}`);
          if (v !== undefined) {
            slot.clCredits = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditCclCredits && (!init || changed(row.compensatoryOffs, init.compensatoryOffs))) {
          const v = parseNum(row.compensatoryOffs, `CCL ${row.label}`);
          if (v !== undefined) {
            slot.compensatoryOffs = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditElCredits && (!init || changed(row.elCredits, init.elCredits))) {
          const v = parseNum(row.elCredits, `EL ${row.label}`);
          if (v !== undefined) {
            slot.elCredits = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditPolicyLock && (!init || changed(row.lockedCredits, init.lockedCredits))) {
          const v = parseNum(row.lockedCredits, `Lock ${row.label}`);
          if (v !== undefined) {
            slot.lockedCredits = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditUsedCl && (!init || changed(row.clUsed, init.clUsed))) {
          const v = parseNum(row.clUsed, `Used CL ${row.label}`);
          if (v !== undefined) {
            slot.usedCl = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditUsedCcl && (!init || changed(row.compensatoryOffsUsed, init.compensatoryOffsUsed))) {
          const v = parseNum(row.compensatoryOffsUsed, `Used CCL ${row.label}`);
          if (v !== undefined) {
            slot.usedCcl = v;
            anyField = true;
          }
        }
        if (row.policy.allowEditUsedEl && (!init || changed(row.elUsed, init.elUsed))) {
          const v = parseNum(row.elUsed, `Used EL ${row.label}`);
          if (v !== undefined) {
            slot.usedEl = v;
            anyField = true;
          }
        }
        if (anyField) slots.push(slot);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Invalid input');
      return;
    }
    if (slots.length === 0 && !bulkSlotModal.carryForwardUnused) {
      toast.error('Change at least one allowed field, or enable carry forward unused.');
      return;
    }
    setBulkSlotModal((m) => (m ? { ...m, saving: true } : null));
    const empId = bulkSlotModal.employeeId;
    try {
      const res = await api.patchLeaveRegisterYearBulkMonthSlots(empId, {
        financialYear: fy,
        slots,
        validateWithRecords: !!bulkSlotModal.validateWithRecords,
        carryForwardUnused: !!bulkSlotModal.carryForwardUnused,
        reason,
      });
      if (!res.success) throw new Error(res.message || 'Bulk update failed');
      const edges = res.data?.carryEdgesApplied;
      toast.success(
        edges != null && edges > 0
          ? `Saved ${res.data?.slotsUpdated ?? slots.length} slot(s); ${edges} carry edge(s) applied.`
          : `Saved ${res.data?.slotsUpdated ?? slots.length} slot(s).`
      );
      setBulkSlotModal(null);
      refreshRegisterAfterSave(empId);
    } catch (e: any) {
      toast.error(e?.message || 'Bulk update failed');
      setBulkSlotModal((m) => (m ? { ...m, saving: false } : null));
    }
  };

  function rowDisplayBalances(row: ListRow) {
    const ys = row.yearSnapshot;
    const sum = row.summary;
    const months = row.registerMonths || [];
    const lastMonth = months.length > 0 ? months[months.length - 1] : null;
    /** When a FY row is loaded, `yearSnapshot` is set — header should show FY balances, not “today’s payroll month” only. */
    const fyRegisterRow = Boolean(ys?.financialYear);
    /**
     * FY register: prefer LeaveRegisterYear snapshot, then last month’s register columns (matches grid foot),
     * then summary. Without FY: keep summary first (current payroll period sub-ledger).
     */
    const pick = (
      summaryVal: unknown,
      snapshotVal: unknown,
      registerMonthVal: unknown
    ): number | null => {
      if (fyRegisterRow) {
        if (snapshotVal != null && Number.isFinite(Number(snapshotVal))) return Number(snapshotVal);
        if (registerMonthVal != null && Number.isFinite(Number(registerMonthVal))) return Number(registerMonthVal);
      }
      if (summaryVal != null && Number.isFinite(Number(summaryVal))) return Number(summaryVal);
      if (snapshotVal != null && Number.isFinite(Number(snapshotVal))) return Number(snapshotVal);
      if (registerMonthVal != null && Number.isFinite(Number(registerMonthVal))) return Number(registerMonthVal);
      return null;
    };
    const cl = pick(sum?.clBalance, ys?.casualBalance, lastMonth?.clBalance);
    const ccl = pick(sum?.cclBalance, ys?.compensatoryOffBalance, lastMonth?.cclBalance);
    const el = pick(sum?.elBalance, ys?.earnedLeaveBalance, lastMonth?.elBalance);
    const nCl = Number(cl) || 0;
    const nEl = Number(el) || 0;
    const nCcl = Number(ccl) || 0;
    const normMonths = (row.registerMonths || []).map((m, i) =>
      normalizeRegisterMonthForBulk(m, monthSlotEditPolicyConfig, i)
    );
    const cclUsedFy = fyRegisterRow ? sumRegisterCclUsedFy(normMonths) : null;
    return {
      cl,
      el,
      ccl,
      cclUsedFy,
      /** Must match CL + EL + CCL above (same basis). Previously used period-only totalPaidBalance, which broke when CL/EL/CCL came from FY snapshot. */
      total: nCl + nEl + nCcl,
      clPoolDays:
        row.summary?.clAnnualScheduledDays != null &&
        Number.isFinite(Number(row.summary.clAnnualScheduledDays))
          ? Number(row.summary.clAnnualScheduledDays)
          : null,
    };
  }

  const inputClass =
    'w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 dark:focus:border-blue-400';

  const filterChipWrapClass =
    'flex flex-nowrap items-center gap-1.5 p-1 shrink-0 bg-slate-100/50 dark:bg-slate-800/40 rounded-xl border border-slate-200/60 dark:border-slate-700/60 backdrop-blur-sm';

  const compactSelectClass = isSuperadmin
    ? 'h-8 pl-2 pr-6 text-[11px] font-semibold bg-white dark:bg-slate-800 border-0 rounded-lg focus:ring-2 focus:ring-emerald-500/20 text-slate-700 dark:text-slate-300 shadow-sm min-w-[5.25rem]'
    : 'h-8 pl-2 pr-6 text-[11px] font-semibold bg-white dark:bg-slate-800 border-0 rounded-lg focus:ring-2 focus:ring-indigo-500/25 text-slate-700 dark:text-slate-300 shadow-sm min-w-[5.25rem]';

  return (
    <div
      className={
        isSuperadmin
          ? 'relative min-h-screen bg-slate-50 dark:bg-slate-950 pb-8'
          : 'min-h-screen bg-slate-50 dark:bg-slate-950 pb-10'
      }
    >
      <div className="mx-auto max-w-[1920px] px-3 sm:px-4 lg:px-6 pt-3 sm:pt-4">
        <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between sm:gap-3 overflow-x-auto pb-1 scrollbar-hide">
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center sm:gap-3">
            <div className="flex shrink-0 flex-nowrap items-center gap-2">
              <h1 className="whitespace-nowrap text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
                Leave register
              </h1>
              {isSuperadmin && (
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-blue-50/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200">
                  <Shield className="h-3 w-3 shrink-0" />
                  Super admin
                </span>
              )}
              <button
                type="button"
                title="FY balances and payroll-month credits (CL / CCL / EL). Expand a row for months; click a month for transactions. Exports use current list filters (PDF A4 landscape; Excel one sheet per leave type)."
                className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 sm:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-300"
                aria-label="Page help"
              >
                <Info className="h-4 w-4" />
              </button>
            </div>

            <div className="hidden h-6 w-px shrink-0 bg-slate-200 dark:bg-slate-700 md:block" />

            <div className="relative w-full min-w-[8rem] shrink-0 sm:w-40">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Name or number…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={
                  isSuperadmin
                    ? 'h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs text-slate-900 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-emerald-500'
                    : 'h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                }
              />
            </div>

            <div className={filterChipWrapClass}>
              <select
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
                title="Financial year"
                className={`${compactSelectClass} max-w-[10rem]`}
              >
                {financialYearOptions.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </select>
              <MultiSelect
                options={scopedDivisions.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={divisionId}
                onChange={(vals) => {
                  setDivisionId(vals);
                  setDesignationId([]);
                  setEmployeeGroupId([]);
                }}
                placeholder="All divisions"
                compact
                className="min-w-[120px] max-w-[160px]"
              />
              <MultiSelect
                options={filteredDepartments.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={departmentId}
                onChange={(vals) => {
                  setDepartmentId(vals);
                  setEmployeeGroupId([]);
                }}
                placeholder="All departments"
                compact
                className="min-w-[125px] max-w-[165px]"
              />
              <MultiSelect
                options={designations.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={designationId}
                onChange={setDesignationId}
                placeholder="All designations"
                compact
                className="min-w-[125px] max-w-[165px]"
              />
              {customGroupingEnabled && (
                <MultiSelect
                  options={scopedEmployeeGroups.map((g) => ({ id: g._id, name: g.name }))}
                  selectedIds={employeeGroupId}
                  onChange={setEmployeeGroupId}
                  placeholder="All groups"
                  compact
                  className="min-w-[115px] max-w-[155px]"
                />
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => openRegisterExportModal('pdf')}
              disabled={exportingPdf || !financialYear.trim()}
              title="Export PDF — filtered list, all matching employees, A4 landscape"
              className={
                isSuperadmin
                  ? 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-100 dark:hover:bg-blue-950/70'
                  : 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
              }
            >
              {exportingPdf && registerExportFormat === 'pdf' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5 shrink-0" />
              )}
              PDF
            </button>
            <button
              type="button"
              onClick={() => openRegisterExportModal('xlsx')}
              disabled={exportingPdf || !financialYear.trim()}
              title="Export Excel — filtered list, one sheet per leave type"
              className={
                isSuperadmin
                  ? 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-100 dark:hover:bg-emerald-950/70'
                  : 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/50 dark:bg-emerald-950/30 dark:text-emerald-100'
              }
            >
              {exportingPdf && registerExportFormat === 'xlsx' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              )}
              Excel
            </button>
          </div>
        </div>

        <div
          className={
            isSuperadmin
              ? 'rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none overflow-hidden'
              : 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden'
          }
        >
          {isSuperadmin && (
            <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">Employees</span>
                <button
                  type="button"
                  title="Balances use FY snapshot. Expand a row for monthly credits, used, and apply limits."
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/80 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-300"
                  aria-label="Register help"
                >
                  <Info className="h-3.5 w-3.5" />
                </button>
              </div>
              {!loading && (
                <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded bg-blue-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-blue-900 dark:bg-blue-950/60 dark:text-blue-100">
                    {pagination.total} employee{pagination.total === 1 ? '' : 's'}
                  </span>
                  {pagination.pages > 1 && (
                    <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {page}/{pagination.pages}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className={`w-full ${isSuperadmin ? 'text-xs' : 'text-sm'}`}>
              <thead>
                <tr
                  className={
                    isSuperadmin
                      ? 'bg-slate-100/95 dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700'
                      : 'bg-slate-50 dark:bg-slate-800/80 border-b border-slate-300 dark:border-slate-700'
                  }
                >
                  <th className={`w-9 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`} aria-label="Expand" />
                  <th
                    className={`text-left font-bold text-slate-800 dark:text-slate-200 ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Employee
                  </th>
                  <th
                    className={`text-left font-bold text-slate-800 dark:text-slate-200 hidden md:table-cell border-l border-slate-300 dark:border-slate-700 w-[180px] ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Division
                  </th>
                  <th
                    className={`text-left font-bold text-slate-800 dark:text-slate-200 hidden md:table-cell border-l border-slate-300 dark:border-slate-700 w-[150px] ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Department
                  </th>
                  <th
                    className={`text-left font-bold text-slate-800 dark:text-slate-200 hidden lg:table-cell border-l border-slate-300 dark:border-slate-700 w-[150px] ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Designation
                  </th>
                  <th
                    className={`text-left font-bold text-slate-800 dark:text-slate-200 hidden xl:table-cell border-l border-slate-300 dark:border-slate-700 w-[120px] ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Group
                  </th>
                  <th
                    className={`text-right font-bold text-slate-800 dark:text-slate-200 border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                    title="CL balance (FY register when financial year is set). Second line: FY scheduled pool (sum of policy monthly CL credits for your experience tier, e.g. 12 or 15 days/year)."
                  >
                    CL
                  </th>
                  <th
                    className={`text-right font-bold text-slate-800 dark:text-slate-200 border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                    title="Earned leave balance"
                  >
                    EL
                  </th>
                  <th
                    className={`text-right font-bold text-slate-800 dark:text-slate-200 border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                    title="CCL balance (FY register when financial year is set). Second line: FY used (sum of monthly Used in the expanded grid)."
                  >
                    CCL
                  </th>
                  <th
                    className={`text-right font-bold text-slate-800 dark:text-slate-200 hidden sm:table-cell border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                    title="CL + EL + CCL using the same balances shown in those columns (not a separate payroll-period-only sum)."
                  >
                    Total
                  </th>
                  <th
                    className={`text-right font-medium text-slate-600 dark:text-slate-300 hidden lg:table-cell ${isSuperadmin ? 'py-2 px-2' : 'py-3 px-3'}`}
                  >
                    Txns
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-500">
                      <Loader2 className="h-7 w-7 animate-spin mx-auto text-indigo-500" />
                      <p className="mt-2 text-xs">Loading register…</p>
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs">
                      No employees match your filters.
                    </td>
                  </tr>
                ) : (
                  rows.flatMap((row) => {
                    const id = row.employee?.id || row.employee?._id;
                    const idStr = id ? String(id) : '';
                    const expanded = idStr ? expandedIds.includes(idStr) : false;
                    const bal = rowDisplayBalances(row);
                    const months = (row.registerMonths?.length ? row.registerMonths : []).map((m, i) =>
                      normalizeRegisterMonthForBulk(m, monthSlotEditPolicyConfig, i)
                    );
                    const mainRow = (
                      <tr
                        key={idStr || row.employee?.empNo}
                        role="button"
                        tabIndex={0}
                        onClick={() => idStr && toggleRowExpand(idStr)}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && idStr) {
                            e.preventDefault();
                            toggleRowExpand(idStr);
                          }
                        }}
                        className={
                          isSuperadmin
                            ? 'border-b border-slate-300 dark:border-slate-800/90 hover:bg-blue-50/40 dark:hover:bg-slate-800/50 cursor-pointer transition-colors'
                            : 'border-b border-slate-300 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                        }
                      >
                        <td
                          className={`text-slate-400 align-middle ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          {idStr ? (
                            <ChevronRight
                              className={`${isSuperadmin ? 'h-3.5 w-3.5' : 'h-4 w-4'} transition-transform ${expanded ? 'rotate-90' : ''}`}
                            />
                          ) : null}
                        </td>
                        <td className={isSuperadmin ? 'py-2 px-3' : 'py-3 px-4'}>
                          <div className="flex items-center gap-2">
                            <div
                              className={
                                isSuperadmin
                                  ? 'h-8 w-8 rounded-lg bg-blue-100 dark:bg-blue-950/50 flex items-center justify-center text-blue-700 dark:text-blue-300'
                                  : 'h-9 w-9 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center text-indigo-700 dark:text-indigo-300'
                              }
                            >
                              <User className={isSuperadmin ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                            </div>
                            <div className="min-w-0">
                            <div className="min-w-0" title={[String(row.employee?.name || '—'), String(row.employee?.designation || ''), String(row.employee?.empNo || '')].filter(Boolean).join(' · ')}>
                              <div className="font-semibold truncate text-slate-900 dark:text-white text-sm">
                                {row.employee?.name || '—'}
                              </div>
                              {row.employee?.designation ? (
                                <div className="mt-1 truncate text-[9px] font-medium italic text-slate-600 dark:text-slate-400">
                                  {row.employee.designation}
                                </div>
                              ) : null}
                              {row.employee?.empNo ? (
                                <div className="mt-1 truncate text-[9px] text-slate-500 dark:text-slate-400">{row.employee.empNo}</div>
                              ) : null}
                            </div>
                              {row.yearSnapshot?.financialYear ? (
                                <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                                  FY {row.yearSnapshot.financialYear} · year register
                                </p>
                              ) : !financialYear.trim() ? (
                                <p className="text-[10px] text-amber-600/90 dark:text-amber-400/90 mt-0.5 leading-snug">
                                  Set FY for year snapshot
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td
                          className={`hidden md:table-cell text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 w-[180px] ${isSuperadmin ? 'py-2 px-2 text-[12px]' : 'py-3 px-3 text-sm'}`}
                        >
                          <div className="truncate" title={row.employee?.division}>{row.employee?.division || '—'}</div>
                        </td>
                        <td
                          className={`hidden md:table-cell text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 w-[150px] ${isSuperadmin ? 'py-2 px-2 text-[12px]' : 'py-3 px-3 text-sm'}`}
                        >
                          <div className="truncate" title={row.employee?.department}>{row.employee?.department || '—'}</div>
                        </td>
                        <td
                          className={`hidden lg:table-cell text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 w-[150px] ${isSuperadmin ? 'py-2 px-2 text-[12px]' : 'py-3 px-3 text-sm'}`}
                        >
                          <div className="truncate" title={row.employee?.designation}>{row.employee?.designation || '—'}</div>
                        </td>
                        <td
                          className={`hidden xl:table-cell text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 w-[120px] ${isSuperadmin ? 'py-2 px-2 text-[12px]' : 'py-3 px-3 text-sm'}`}
                        >
                          <div className="truncate" title={row.employee?.group || row.employee?.employeeGroup || row.employee?.employee_group?.name}>
                            {row.employee?.group || row.employee?.employeeGroup || row.employee?.employee_group?.name || '—'}
                          </div>
                        </td>
                        <td
                          className={`text-right font-mono tabular-nums border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          <div>{formatNum(bal.cl)}</div>
                          {bal.clPoolDays != null ? (
                            <div
                              className="text-[10px] font-normal text-slate-500 dark:text-slate-400 mt-0.5 leading-tight"
                              title="FY scheduled CL pool: total days credited across the year from policy (experience tier monthly schedule)."
                            >
                              pool {formatNum(bal.clPoolDays)}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className={`text-right font-mono tabular-nums border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          {formatNum(bal.el)}
                        </td>
                        <td
                          className={`text-right font-mono tabular-nums border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          <div>{formatNum(bal.ccl)}</div>
                          {bal.cclUsedFy != null ? (
                            <div
                              className="text-[10px] font-normal text-slate-500 dark:text-slate-400 mt-0.5 leading-tight"
                              title="FY total CCL used (approved + pending lock per month, summed across payroll months in this view)."
                            >
                              used {formatNum(bal.cclUsedFy)}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className={`text-right font-mono tabular-nums hidden sm:table-cell font-bold text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          {formatNum(bal.total)}
                        </td>
                        <td
                          className={`text-right text-slate-900 dark:text-slate-100 border-l border-slate-300 dark:border-slate-700 hidden lg:table-cell ${isSuperadmin ? 'py-2 px-1.5' : 'py-3 px-2'}`}
                        >
                          {row.transactionCount ?? 0}
                        </td>
                      </tr>
                    );
                    const expandRow =
                      expanded && idStr ? (
                        <tr
                          key={`${idStr}-expand`}
                          className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/50"
                        >
                          <td colSpan={11} className={isSuperadmin ? 'px-3 py-3' : 'px-4 py-4'}>
                            {rowDetailLoading[idStr] && !detailCacheRef.current.has(idStr) ? (
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                                Loading months…
                              </div>
                            ) : months.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                No payroll months in this view. Adjust filters or financial year.
                              </p>
                            ) : (
                              <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    Payroll months · click a month for transactions
                                  </p>
                                  {canEditMonths ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const fyResolved =
                                          financialYear.trim() ||
                                          String(row.yearSnapshot?.financialYear || '').trim();
                                        void openBulkSlotEdit(
                                          idStr,
                                          row.employee?.name || row.employee?.empNo || 'Employee',
                                          fyResolved,
                                          months
                                        );
                                      }}
                                      className="shrink-0 text-left text-[10px] font-semibold text-violet-600 dark:text-violet-400 hover:underline inline-flex items-center gap-1"
                                    >
                                      <Layers className="h-3 w-3" />
                                      Bulk edit FY slots…
                                    </button>
                                  ) : null}
                                </div>
                                <div className="overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800/60 shadow-sm">
                                  <table
                                    className={`w-full min-w-[1080px] table-fixed border-collapse border border-slate-300 dark:border-slate-600 ${isSuperadmin ? 'text-[11px]' : 'text-[13px]'}`}
                                  >
                                    {REGISTER_MONTH_GRID_COLGROUP}
                                    <thead>
                                      <tr className="border-b border-slate-300 dark:border-slate-600">
                                        <th
                                          rowSpan={2}
                                          className="sticky left-0 z-10 text-left font-semibold px-2.5 py-2 align-bottom border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                                        >
                                          Month
                                        </th>
                                        <th colSpan={4} className={registerMonthTypeGroupTh('cl')}>
                                          CL
                                        </th>
                                        <th colSpan={4} className={registerMonthTypeGroupTh('ccl')}>
                                          CCL
                                        </th>
                                        <th colSpan={4} className={registerMonthTypeGroupTh('el')}>
                                          EL
                                        </th>
                                      </tr>
                                      <tr className="border-b-2 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200">
                                        <th className={`${registerMonthTypeGroupTh('cl', true)} w-[2.65rem]`} title="Policy credits this month">
                                          Cr
                                        </th>
                                        <th
                                          className={`${registerMonthTypeGroupTh('cl', true)} text-[11px]`}
                                          title="From prior payroll / FY"
                                        >
                                          In
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('cl', true)} bg-sky-50/50 dark:bg-sky-950/20`} title="Used + pending lock">
                                          Used
                                        </th>
                                        <th
                                          className={`${registerMonthTypeGroupTh('cl', true)} font-extrabold ring-1 ring-inset ring-sky-300/40 dark:ring-sky-600/40`}
                                          title="Current = balance · Closed = transfer out · Red = over-used"
                                        >
                                          Bal
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('ccl', true)}`} title="Policy credits">
                                          Cr
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('ccl', true)} text-[11px]`} title="Carried in">
                                          In
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('ccl', true)} bg-amber-50/50 dark:bg-amber-950/20`} title="Used + lock">
                                          Used
                                        </th>
                                        <th
                                          className={`${registerMonthTypeGroupTh('ccl', true)} font-extrabold ring-1 ring-inset ring-amber-400/40 dark:ring-amber-600/35`}
                                          title="Current = balance · Closed = transfer out · Red = over-used"
                                        >
                                          Bal
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('el', true)}`} title="Policy credits">
                                          Cr
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('el', true)} text-[11px]`} title="Carried in">
                                          In
                                        </th>
                                        <th className={`${registerMonthTypeGroupTh('el', true)} bg-violet-50/50 dark:bg-violet-950/20`} title="Used + lock">
                                          Used
                                        </th>
                                        <th
                                          className={`${registerMonthTypeGroupTh('el', true)} font-extrabold ring-1 ring-inset ring-violet-400/40 dark:ring-violet-600/35`}
                                          title="Current = balance · Closed = transfer out · Red = over-used"
                                        >
                                          Bal
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {months.map((m, idx) => {
                                        const empLabel = row.employee?.name || row.employee?.empNo || 'Employee';
                                        const clCr = policyPoolDays(m.policyScheduledCl, m.scheduledCl, m.cl?.transferIn);
                                        const cclCr = policyPoolDays(
                                          m.policyScheduledCco,
                                          m.scheduledCco,
                                          m.ccl?.transferIn
                                        );
                                        const elCr = policyPoolDays(m.policyScheduledEl, m.scheduledEl, m.el?.transferIn);
                                        const clTout = monthPoolTransferOut(m, 'cl');
                                        const cclTout = monthPoolTransferOut(m, 'ccl');
                                        const elTout = monthPoolTransferOut(m, 'el');
                                        const isCurrentPeriod = isCurrentPayrollMonth(m);
                                        const clPayPeriodBal = formatRegisterMonthPayPeriodBal(
                                          m,
                                          'cl',
                                          clCr,
                                          clTout,
                                          isCurrentPeriod
                                        );
                                        const cclPayPeriodBal = formatRegisterMonthPayPeriodBal(
                                          m,
                                          'ccl',
                                          cclCr,
                                          cclTout,
                                          isCurrentPeriod
                                        );
                                        const elPayPeriodBal = formatRegisterMonthPayPeriodBal(
                                          m,
                                          'el',
                                          elCr,
                                          elTout,
                                          isCurrentPeriod
                                        );
                                        const openMonth = (
                                          f: RegisterMonthModalFocus,
                                          txFocus: RegisterMonthTxFocus = 'all'
                                        ) => void openMonthTransactions(idStr, empLabel, m, f, idx, txFocus);
                                        const monthTypeKeyDown =
                                          (f: RegisterMonthModalFocus, txFocus: RegisterMonthTxFocus = 'all') =>
                                          (e: KeyboardEvent) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                              e.preventDefault();
                                              openMonth(f, txFocus);
                                            }
                                          };
                                        const clBalVariant = resolveRegisterBalVariant(
                                          clPayPeriodBal,
                                          isCurrentPeriod
                                        );
                                        const cclBalVariant = resolveRegisterBalVariant(
                                          cclPayPeriodBal,
                                          isCurrentPeriod
                                        );
                                        const elBalVariant = resolveRegisterBalVariant(
                                          elPayPeriodBal,
                                          isCurrentPeriod
                                        );
                                        const typeCellClass =
                                          'text-center px-1.5 py-2 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 align-middle text-[13px] cursor-pointer hover:bg-indigo-100/55 dark:hover:bg-slate-700/45';
                                        const carryInCellClass =
                                          'text-center px-1 py-2 text-slate-600 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-900/40 border border-slate-300 dark:border-slate-600 align-middle text-[12px] cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/60';
                                        const usedCellClass = (used: unknown, locked: unknown) => {
                                          const total = usedPlusLockedNumeric(used, locked);
                                          const hot = total > 0;
                                          return `${typeCellClass}${hot ? ' font-semibold text-orange-900 dark:text-orange-200 bg-orange-50/30 dark:bg-orange-950/15' : ''}`;
                                        };
                                        const rowClass = isCurrentPeriod
                                          ? 'border-b border-indigo-200/80 dark:border-indigo-800/50 bg-indigo-50/35 dark:bg-indigo-950/20 hover:bg-indigo-50/55 dark:hover:bg-indigo-950/30 font-mono tabular-nums ring-1 ring-inset ring-indigo-300/30 dark:ring-indigo-700/35'
                                          : 'border-b border-slate-100 dark:border-slate-700/80 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 font-mono tabular-nums';
                                        return (
                                        <tr key={`${m.year}-${m.month}-${idx}`} className={rowClass}>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('all')}
                                            onKeyDown={monthTypeKeyDown('all')}
                                            className={`sticky left-0 z-[1] text-left px-2.5 py-2 align-middle border border-slate-300 dark:border-slate-600 cursor-pointer ${
                                              isCurrentPeriod
                                                ? 'bg-indigo-50/90 dark:bg-indigo-950/40 font-semibold'
                                                : 'bg-white dark:bg-slate-800/80'
                                            }`}
                                          >
                                            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
                                              <div className="flex items-center gap-2 whitespace-nowrap">
                                                <span className="font-bold text-slate-900 dark:text-slate-100 text-[13px]">
                                                  {m.label && !m.label.includes('/')
                                                    ? m.label
                                                    : new Date(m.year, m.month - 1).toLocaleString('default', {
                                                        month: 'short',
                                                        year: 'numeric',
                                                      })}
                                                </span>
                                                {isCurrentPeriod ? (
                                                  <span className="inline-flex shrink-0 rounded-full bg-indigo-600 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-white dark:bg-indigo-500">
                                                    Now
                                                  </span>
                                                ) : null}
                                              </div>

                                              {canEditMonths && m.monthEditPolicy?.allowEditMonth ? (
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    const fyResolved =
                                                      financialYear.trim() ||
                                                      String(row.yearSnapshot?.financialYear || '').trim();
                                                    if (!fyResolved) {
                                                      toast.info(
                                                        'Enter Financial year in filters (e.g. 2025-2026), or open row when FY snapshot loads.'
                                                      );
                                                      return;
                                                    }
                                                    const mSlot = enrichRegisterMonthLiteCredits(
                                                      m as RegisterMonthLite,
                                                      m as any
                                                    );
                                                    setSlotEditModal({
                                                      open: true,
                                                      employeeId: idStr,
                                                      employeeName:
                                                        row.employee?.name || row.employee?.empNo || 'Employee',
                                                      financialYearForApi: fyResolved,
                                                      payrollCycleMonth: m.month,
                                                      payrollCycleYear: m.year,
                                                      label: m.label || new Date(m.year, m.month - 1).toLocaleString('default', { month: 'long', year: 'numeric' }),
                                                      payrollMonthIndex:
                                                        Number(m.payrollMonthIndex) || (idx + 1),
                                                      monthEditPolicy: m.monthEditPolicy || null,
                                                      clCredits: poolInputStringCreditsFirst(mSlot, 'cl'),
                                                      compensatoryOffs: poolInputStringCreditsFirst(
                                                        mSlot,
                                                        'ccl'
                                                      ),
                                                      elCredits: poolInputStringCreditsFirst(
                                                        mSlot,
                                                        'el'
                                                      ),
                                                      lockedCredits:
                                                        m.lockedCredits != null ? String(m.lockedCredits) : '',
                                                      validateWithRecords: true,
                                                      carryUnusedToNextMonth: false,
                                                      clUsed: '',
                                                      compensatoryOffsUsed: '',
                                                      elUsed: '',
                                                      reason: '',
                                                      saving: false,
                                                    });
                                                  }}
                                                  className="text-left text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                                >
                                                  Edit month credits…
                                                </button>
                                              ) : canEditMonths ? (
                                                <p className="text-[10px] text-slate-400 dark:text-slate-500">
                                                  Slot edit off for this period (policy).
                                                </p>
                                              ) : null}
                                            </div>
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('cl', 'credit')}
                                            onKeyDown={monthTypeKeyDown('cl', 'credit')}
                                            className={typeCellClass}
                                          >
                                            {formatNullableNum(clCr)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('cl', 'in')}
                                            onKeyDown={monthTypeKeyDown('cl', 'in')}
                                            className={carryInCellClass}
                                          >
                                            {formatNullableNum(m.cl?.transferIn)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('cl', 'used')}
                                            onKeyDown={monthTypeKeyDown('cl', 'used')}
                                            className={usedCellClass(m.cl?.used, m.cl?.locked)}
                                          >
                                            {formatDebitsPlusLocked(m.cl?.used, m.cl?.locked)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('cl', 'all')}
                                            onKeyDown={monthTypeKeyDown('cl', 'all')}
                                            className={registerMonthBalTdClass(clBalVariant)}
                                          >
                                            <RegisterMonthBalanceCell
                                              transferOut={clTout}
                                              payPeriodBalance={clPayPeriodBal}
                                              isCurrentPeriod={isCurrentPeriod}
                                            />
                                            <TypeApplyCapHint bucket={m.cl} />
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('ccl', 'credit')}
                                            onKeyDown={monthTypeKeyDown('ccl', 'credit')}
                                            className={typeCellClass}
                                          >
                                            {formatNullableNum(cclCr)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('ccl', 'in')}
                                            onKeyDown={monthTypeKeyDown('ccl', 'in')}
                                            className={carryInCellClass}
                                          >
                                            {formatNullableNum(m.ccl?.transferIn)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('ccl', 'used')}
                                            onKeyDown={monthTypeKeyDown('ccl', 'used')}
                                            className={usedCellClass(m.ccl?.used, m.ccl?.locked)}
                                          >
                                            {formatDebitsPlusLocked(m.ccl?.used, m.ccl?.locked)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('ccl', 'all')}
                                            onKeyDown={monthTypeKeyDown('ccl', 'all')}
                                            className={registerMonthBalTdClass(cclBalVariant)}
                                          >
                                            <RegisterMonthBalanceCell
                                              transferOut={cclTout}
                                              payPeriodBalance={cclPayPeriodBal}
                                              isCurrentPeriod={isCurrentPeriod}
                                            />
                                            <TypeApplyCapHint bucket={m.ccl} />
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('el', 'credit')}
                                            onKeyDown={monthTypeKeyDown('el', 'credit')}
                                            className={typeCellClass}
                                          >
                                            {formatNullableNum(elCr)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('el', 'in')}
                                            onKeyDown={monthTypeKeyDown('el', 'in')}
                                            className={carryInCellClass}
                                          >
                                            {formatNullableNum(m.el?.transferIn)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('el', 'used')}
                                            onKeyDown={monthTypeKeyDown('el', 'used')}
                                            className={usedCellClass(m.el?.used, m.el?.locked)}
                                          >
                                            {formatDebitsPlusLocked(m.el?.used, m.el?.locked)}
                                          </td>
                                          <td
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => openMonth('el', 'all')}
                                            onKeyDown={monthTypeKeyDown('el', 'all')}
                                            className={registerMonthBalTdClass(elBalVariant)}
                                          >
                                            <RegisterMonthBalanceCell
                                              transferOut={elTout}
                                              payPeriodBalance={elPayPeriodBal}
                                              isCurrentPeriod={isCurrentPeriod}
                                            />
                                            <TypeApplyCapHint bucket={m.el} />
                                          </td>
                                        </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : null;
                    return expandRow ? [mainRow, expandRow] : [mainRow];
                  })
                )}
              </tbody>
            </table>
          </div>

          {!loading && pagination.pages > 1 && (
            <div
              className={
                isSuperadmin
                  ? 'flex items-center justify-between px-3 sm:px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40'
                  : 'flex items-center justify-between px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
              }
            >
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Page {page} of {pagination.pages} · {pagination.total} employees
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={
                    isSuperadmin
                      ? 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 text-xs font-medium disabled:opacity-40'
                  }
                >
                  <ChevronLeft className={isSuperadmin ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= pagination.pages}
                  onClick={() => setPage((p) => p + 1)}
                  className={
                    isSuperadmin
                      ? 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-600 dark:border-blue-500 bg-blue-600 text-white text-[11px] font-medium disabled:opacity-40 hover:bg-blue-700 dark:hover:bg-blue-600'
                      : 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 text-xs font-medium disabled:opacity-40'
                  }
                >
                  Next
                  <ChevronRight className={isSuperadmin ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {monthModal?.open && (
        <div
          className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="month-modal-title"
          onClick={() => setMonthModal(null)}
        >
          <div
            className={`bg-white dark:bg-slate-900 w-full sm:max-w-4xl lg:max-w-5xl sm:rounded-xl shadow-2xl max-h-[88vh] overflow-hidden flex flex-col border ${
              isSuperadmin
                ? 'border-slate-200/80 dark:border-slate-600'
                : 'border-slate-200 dark:border-slate-700'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={
                isSuperadmin
                  ? 'flex items-center justify-between px-3 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/50'
                  : 'flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800'
              }
            >
              <div className="min-w-0 pr-2">
                {isSuperadmin && (
                  <p className="text-[10px] font-medium uppercase tracking-wide text-blue-600 dark:text-blue-400 mb-0.5">
                    Month transactions
                  </p>
                )}
                <h2
                  id="month-modal-title"
                  className={`font-semibold text-slate-900 dark:text-white ${isSuperadmin ? 'text-base' : 'text-lg font-bold'}`}
                >
                  {monthModal.label}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {monthModal.employeeName} · {monthModal.month}/{monthModal.year}
                </p>
                <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 mt-1">
                  {monthModal.registerFocus === 'all' && monthModal.txFocus === 'all' && 'View: all leave types'}
                  {monthModal.registerFocus !== 'all' && monthModal.txFocus === 'credit' &&
                    `View: ${monthModal.registerFocus.toUpperCase()} — Credits only`}
                  {monthModal.registerFocus !== 'all' && monthModal.txFocus === 'in' &&
                    `View: ${monthModal.registerFocus.toUpperCase()} — Carried in only`}
                  {monthModal.registerFocus !== 'all' && monthModal.txFocus === 'used' &&
                    `View: ${monthModal.registerFocus.toUpperCase()} — Used & locked only`}
                  {monthModal.registerFocus === 'cl' && monthModal.txFocus === 'all' &&
                    'View: CL — used vs locked split below'}
                  {monthModal.registerFocus === 'ccl' && monthModal.txFocus === 'all' &&
                    'View: CCL — used vs locked split below'}
                  {monthModal.registerFocus === 'el' && monthModal.txFocus === 'all' &&
                    'View: EL — split summary below'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMonthModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className={`overflow-y-auto flex-1 ${isSuperadmin ? 'p-3 sm:p-4' : 'p-4 sm:p-5'}`}>
              {monthModal.loading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className={`animate-spin ${isSuperadmin ? 'h-8 w-8 text-blue-600' : 'h-10 w-10 text-indigo-500'}`} />
                </div>
              ) : (
                <div className="space-y-3">
                  {(monthModal.txFocus === 'all' || monthModal.txFocus === 'used') &&
                    (monthModal.registerFocus === 'all' || monthModal.registerFocus === 'cl') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMonthModal((prev) =>
                          prev ? { ...prev, auditView: prev.auditView === 'used' ? 'none' : 'used' } : null
                        )
                      }
                      className={`text-left rounded-lg border px-3 py-2 ${
                        monthModal.auditView === 'used'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <p className="text-[11px] text-slate-500">Used (approved) audit</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatNum(monthModal.clUsedAudit.reduce((s, a) => s + (Number(a?.contributedDays) || 0), 0))}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMonthModal((prev) =>
                          prev ? { ...prev, auditView: prev.auditView === 'locked' ? 'none' : 'locked' } : null
                        )
                      }
                      className={`text-left rounded-lg border px-3 py-2 ${
                        monthModal.auditView === 'locked'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <p className="text-[11px] text-slate-500">Locked (in-flight) audit</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatNum(monthModal.clLockedAudit.reduce((s, a) => s + (Number(a?.contributedDays) || 0), 0))}
                      </p>
                    </button>
                  </div>
                  )}

                  {(monthModal.txFocus === 'all' || monthModal.txFocus === 'used') &&
                    monthModal.registerFocus === 'ccl' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMonthModal((prev) =>
                          prev ? { ...prev, auditView: prev.auditView === 'used' ? 'none' : 'used' } : null
                        )
                      }
                      className={`text-left rounded-lg border px-3 py-2 ${
                        monthModal.auditView === 'used'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <p className="text-[11px] text-slate-500">Used (approved) audit</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatNum(monthModal.cclUsedAudit.reduce((s, a) => s + (Number(a?.contributedDays) || 0), 0))}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMonthModal((prev) =>
                          prev ? { ...prev, auditView: prev.auditView === 'locked' ? 'none' : 'locked' } : null
                        )
                      }
                      className={`text-left rounded-lg border px-3 py-2 ${
                        monthModal.auditView === 'locked'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <p className="text-[11px] text-slate-500">Locked (in-flight) audit</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatNum(monthModal.cclLockedAudit.reduce((s, a) => s + (Number(a?.contributedDays) || 0), 0))}
                      </p>
                    </button>
                  </div>
                  )}

                  {(monthModal.txFocus === 'all' || monthModal.txFocus === 'used') &&
                    monthModal.registerFocus === 'el' &&
                    monthModal.monthRow && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">EL — table “Used” = approved + pending</p>
                      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 font-mono tabular-nums">
                        <dt className="text-slate-500">Approved (used)</dt>
                        <dd>{formatNullableNum(monthModal.monthRow.el?.used)}</dd>
                        <dt className="text-slate-500">Pending lock</dt>
                        <dd>{formatNullableNum(monthModal.monthRow.el?.locked)}</dd>
                        <dt className="text-slate-500 font-semibold">Combined</dt>
                        <dd className="font-semibold">
                          {formatDebitsPlusLocked(monthModal.monthRow.el?.used, monthModal.monthRow.el?.locked)}
                        </dd>
                      </dl>
                      <p className="text-[10px] text-slate-500 mt-2 leading-snug">
                        Line-level pending vs approved for EL is not in the register audit API yet; use the transaction list below for ledger movements.
                      </p>
                    </div>
                  )}

                  {(monthModal.txFocus === 'all' || monthModal.txFocus === 'used') &&
                    (monthModal.registerFocus === 'all' ||
                      monthModal.registerFocus === 'cl' ||
                      monthModal.registerFocus === 'ccl') &&
                    monthModal.auditView !== 'none' && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <table className={`w-full ${isSuperadmin ? 'text-xs' : 'text-sm'}`}>
                        <thead>
                          <tr className="text-left bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                            <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>Leave</th>
                            <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>Applied</th>
                            <th className={`font-medium text-right ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>Req</th>
                            <th className={`font-medium text-right ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>Contrib</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(monthModal.auditView === 'used'
                            ? monthModal.registerFocus === 'ccl'
                              ? monthModal.cclUsedAudit
                              : monthModal.clUsedAudit
                            : monthModal.registerFocus === 'ccl'
                              ? monthModal.cclLockedAudit
                              : monthModal.clLockedAudit
                          ).map((a, idx) => (
                            <tr key={`${a.leaveId || 'leave'}-${idx}`} className="border-b border-slate-100 dark:border-slate-800/80">
                              <td className={isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}>
                                <div className="font-medium">{a.leaveType || (monthModal.registerFocus === 'ccl' ? 'CCL' : 'CL')}</div>
                                <div className="text-[10px] text-slate-500">{a.leaveId || '—'}</div>
                              </td>
                              <td className={isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}>
                                {formatDateShort(a.appliedFrom)} - {formatDateShort(a.appliedTo)}
                              </td>
                              <td className={`text-right font-mono tabular-nums ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}>{formatNum(a.requestDays)}</td>
                              <td className={`text-right font-mono tabular-nums font-semibold ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}>{formatNum(a.contributedDays)}</td>
                            </tr>
                          ))}
                          {(monthModal.auditView === 'used'
                            ? (monthModal.registerFocus === 'ccl'
                                ? monthModal.cclUsedAudit
                                : monthModal.clUsedAudit
                              ).length === 0
                            : (monthModal.registerFocus === 'ccl'
                                ? monthModal.cclLockedAudit
                                : monthModal.clLockedAudit
                              ).length === 0) && (
                            <tr>
                              <td colSpan={4} className="py-4 text-center text-xs text-slate-500">
                                No leave requests contributed in this bucket.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {monthModal.transactions.filter((tx) =>
                    transactionMatchesRegisterFocus(tx, monthModal.registerFocus, monthModal.txFocus)
                  ).length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-3">
                      No{' '}
                      {monthModal.txFocus === 'credit'
                        ? 'credit '
                        : monthModal.txFocus === 'in'
                          ? 'carried-in '
                          : monthModal.txFocus === 'used'
                            ? 'used/debit '
                            : ''}
                      transactions for this month
                      {monthModal.registerFocus !== 'all' ? ` (${monthModal.registerFocus.toUpperCase()} filter).` : '.'}
                    </p>
                  ) : (
                    <div
                      className={
                        isSuperadmin ? 'rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden' : ''
                      }
                    >
                      <table className={`w-full table-fixed ${isSuperadmin ? 'text-xs' : 'text-sm'}`}>
                    <colgroup>
                      <col className="w-[14%]" />
                      <col className="w-[9%]" />
                      <col className="w-[8%]" />
                      <col className="w-[17%]" />
                      <col />
                    </colgroup>
                    <thead>
                      <tr
                        className={
                          isSuperadmin
                            ? 'text-left bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700'
                            : 'text-slate-500 text-left border-b border-slate-200 dark:border-slate-700'
                        }
                      >
                        <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>
                          Type
                        </th>
                        <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>
                          Leave
                        </th>
                        <th
                          className={`font-medium text-right ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}
                        >
                          Days
                        </th>
                        <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>
                          Period
                        </th>
                        <th className={`font-medium ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3 font-semibold'}`}>
                          Remarks
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthModal.transactions
                        .filter((tx) =>
                          transactionMatchesRegisterFocus(tx, monthModal.registerFocus, monthModal.txFocus)
                        )
                        .map((tx: any, idx: number) => (
                        <tr
                          key={tx._id || `${tx.createdAt}-${tx.days}-${tx.transactionType}`}
                          className={
                            isSuperadmin
                              ? idx % 2 === 0
                                ? 'border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900'
                                : 'border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-800/20'
                              : 'border-b border-slate-100 dark:border-slate-800/80'
                          }
                        >
                          <td className={`align-top ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}>{tx.transactionType}</td>
                          <td className={`align-top ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}>{tx.leaveType}</td>
                          <td
                            className={`align-top text-right font-mono tabular-nums ${isSuperadmin ? 'py-1.5 px-2 font-medium' : 'py-2.5 px-3 font-medium'}`}
                          >
                            {formatNum(tx.days)}
                          </td>
                          <td
                            className={`align-top text-slate-600 dark:text-slate-300 whitespace-nowrap ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}
                          >
                            {formatTransactionPeriod(tx)}
                          </td>
                          <td
                            className={`align-top text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words leading-snug ${isSuperadmin ? 'py-1.5 px-2' : 'py-2.5 px-3'}`}
                          >
                            {tx.reason?.trim() ? tx.reason.trim() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {slotEditModal?.open && (
        <div
          className="fixed inset-0 z-[201] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="slot-edit-title"
          onClick={() => !slotEditModal.saving && setSlotEditModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-md sm:rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 id="slot-edit-title" className="text-sm font-semibold text-slate-900 dark:text-white">
                  Edit month credits
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {slotEditModal.employeeName} · {slotEditModal.label} · FY{' '}
                  {slotEditModal.financialYearForApi.trim() || '—'}
                </p>
              </div>
              <button
                type="button"
                disabled={slotEditModal.saving}
                onClick={() => setSlotEditModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-sm">
              {!effectiveMonthSlotEditPolicy.allowEditMonth ? (
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/90 dark:border-amber-900/40 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-100">
                  Editing is turned off for this payroll period in leave policy (master “Edit month”).
                </div>
              ) : null}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Values shown match the register table <strong>Cr</strong> column (ledger credits). Saving still updates
                the FY <strong>scheduled</strong> slot. Apply-cap consumption is refreshed from leave rows after save;
                use <strong>Sync apply only</strong> if you only fixed applications.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  CL credits (Cr)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.clCredits}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditClCredits}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, clCredits: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  CCL credits (Cr)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.compensatoryOffs}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditCclCredits}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, compensatoryOffs: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  EL credits (Cr)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.elCredits}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditElCredits}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, elCredits: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Policy lock (optional)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.lockedCredits}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditPolicyLock}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, lockedCredits: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Used CL (override)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.clUsed}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditUsedCl}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, clUsed: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Used CCL (override)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.compensatoryOffsUsed}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditUsedCcl}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, compensatoryOffsUsed: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
                <label className="col-span-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Used EL (override)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={slotEditModal.elUsed}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditUsedEl}
                    onChange={(e) =>
                      setSlotEditModal((m) => (m ? { ...m, elUsed: e.target.value } : null))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Reason (audit) *
                <textarea
                  value={slotEditModal.reason}
                  disabled={!effectiveMonthSlotEditPolicy.allowEditMonth}
                  onChange={(e) =>
                    setSlotEditModal((m) => (m ? { ...m, reason: e.target.value } : null))
                  }
                  rows={2}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  placeholder="Why are you changing this month?"
                />
              </label>
              <div className="space-y-1">
                <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
                    checked={slotEditModal.validateWithRecords}
                    disabled={!effectiveMonthSlotEditPolicy.allowEditMonth}
                    onChange={(e) =>
                      setSlotEditModal((m) =>
                        m ? { ...m, validateWithRecords: e.target.checked } : null
                      )
                    }
                  />
                  <span>
                    Validate with records
                    <span className="block text-[10px] text-slate-500">
                      Prevent save if scheduled values are less than already used days.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
                    checked={slotEditModal.carryUnusedToNextMonth}
                    disabled={!effectiveMonthSlotEditPolicy.allowCarryUnusedToNextMonth}
                    onChange={(e) =>
                      setSlotEditModal((m) =>
                        m ? { ...m, carryUnusedToNextMonth: e.target.checked } : null
                      )
                    }
                  />
                  <span>
                    Carry unused to next month
                    <span className="block text-[10px] text-slate-500">
                      Moves this month&apos;s unused edited pool to the immediate next slot.
                    </span>
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={
                    slotEditModal.saving || !effectiveMonthSlotEditPolicy.allowEditMonth
                  }
                  onClick={() => void saveSlotEdit()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 py-2 text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
                >
                  {slotEditModal.saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Save slot
                </button>
                <button
                  type="button"
                  disabled={
                    slotEditModal.saving || !effectiveMonthSlotEditPolicy.allowEditMonth
                  }
                  onClick={() => void syncSlotApplyOnly()}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Sync apply only
                </button>
                <button
                  type="button"
                  disabled={slotEditModal.saving}
                  onClick={() => setSlotEditModal(null)}
                  className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-xs text-slate-500"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {registerExportModalOpen && (
        <div
          className="fixed inset-0 z-[201] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-export-title"
          onClick={() => !exportingPdf && setRegisterExportModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl ring-1 ring-slate-200 dark:ring-slate-700 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={
                registerExportFormat === 'xlsx'
                  ? 'px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white'
                  : 'px-5 py-4 bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
              }
            >
              <h2 id="register-export-title" className="text-base font-semibold">
                {registerExportFormat === 'xlsx' ? 'Export Excel' : 'Export PDF'}
              </h2>
              <p className="text-xs text-white/90 mt-1 leading-snug">
                {registerExportFormat === 'xlsx' ? (
                  <>
                    Choose leave types for separate worksheets (one sheet per type), plus an &quot;About export&quot;
                    sheet. On-screen grid per month: Cr, Carried in, Used, Bal (closed = transfer-out, or red negative if over-used; current = pool balance). Excel: policy credited, taken, closing balance.
                  </>
                ) : (
                  <>
                    Choose leave types for the landscape PDF. Each type uses a different colour band across the month
                    columns.
                  </>
                )}
              </p>
            </div>
            <div className="p-5 space-y-4">
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-600 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 has-[:checked]:ring-2 has-[:checked]:ring-blue-500/40 has-[:checked]:bg-blue-50/60 dark:has-[:checked]:bg-blue-950/30">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  checked={pdfIncludeCasual}
                  disabled={exportingPdf}
                  onChange={(e) => setPdfIncludeCasual(e.target.checked)}
                />
                <span>
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-500" aria-hidden />
                    Casual leave
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Short-term / monthly casual days (three columns per month).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-600 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 has-[:checked]:ring-2 has-[:checked]:ring-emerald-500/40 has-[:checked]:bg-emerald-50/60 dark:has-[:checked]:bg-emerald-950/30">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                  checked={pdfIncludeCompensatory}
                  disabled={exportingPdf}
                  onChange={(e) => setPdfIncludeCompensatory(e.target.checked)}
                />
                <span>
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden />
                    Compensatory leave
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Extra hours / comp-off bank (three columns per month).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-600 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 has-[:checked]:ring-2 has-[:checked]:ring-violet-500/40 has-[:checked]:bg-violet-50/60 dark:has-[:checked]:bg-violet-950/30">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                  checked={pdfIncludeEarned}
                  disabled={exportingPdf}
                  onChange={(e) => setPdfIncludeEarned(e.target.checked)}
                />
                <span>
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span className="h-2.5 w-2.5 rounded-full bg-violet-500" aria-hidden />
                    Earned leave
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Longer-term accrued leave (three columns per month).
                  </span>
                </span>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40">
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => setRegisterExportModalOpen(false)}
                className="rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              {registerExportFormat === 'xlsx' ? (
                <button
                  type="button"
                  disabled={exportingPdf || (!pdfIncludeCasual && !pdfIncludeCompensatory && !pdfIncludeEarned)}
                  onClick={() => void confirmLeaveRegisterExport()}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {exportingPdf ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                  )}
                  Download Excel
                </button>
              ) : (
                <button
                  type="button"
                  disabled={exportingPdf || (!pdfIncludeCasual && !pdfIncludeCompensatory && !pdfIncludeEarned)}
                  onClick={() => void confirmLeaveRegisterExport()}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 text-white px-4 py-2 text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {exportingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                  Download PDF
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {bulkSlotModal?.open && (
        <div
          className="fixed inset-0 z-[202] flex items-end sm:items-center justify-center p-2 sm:p-6 bg-slate-900/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-slot-edit-title"
          onClick={() => !bulkSlotModal.saving && !bulkSlotModal.loading && setBulkSlotModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-[min(96vw,1680px)] max-h-[94vh] rounded-2xl shadow-2xl ring-1 ring-slate-200/80 dark:ring-slate-700/80 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 shrink-0 bg-gradient-to-r from-violet-600 to-indigo-600 text-white">
              <div className="min-w-0">
                <h2 id="bulk-slot-edit-title" className="text-base font-semibold tracking-tight">
                  Bulk edit scheduled pools
                </h2>
                <p className="text-xs text-violet-100 mt-1 leading-snug">
                  {bulkSlotModal.employeeName}
                  <span className="text-violet-200/90"> · </span>
                  FY {bulkSlotModal.financialYearForApi || '—'}
                </p>
              </div>
              <button
                type="button"
                disabled={bulkSlotModal.saving || bulkSlotModal.loading}
                onClick={() => setBulkSlotModal(null)}
                className="shrink-0 p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white disabled:opacity-50 transition-colors"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 flex-1 min-h-0 flex flex-col gap-4 text-sm bg-slate-50/80 dark:bg-slate-950/40">
              {bulkSlotModal.loading ? (
                <div className="flex flex-col items-center gap-2 text-sm text-slate-500 py-16 justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
                  Loading payroll periods…
                </div>
              ) : bulkSlotModal.rows.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-10">
                  No payroll months loaded. Set the financial year in filters and expand this row again.
                </p>
              ) : (
                <>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-4xl">
                    <strong>Cr</strong> (CL / CCL / EL) matches the register table <strong>Cr</strong> column — ledger
                    credits for that payroll month. Editing these values updates the FY <strong>scheduled</strong> slot on
                    save (same as before). With <strong>Carry forward unused</strong> checked, the server re-chains
                    closed months using global roll toggles. Saving refreshes the list and detail cache.
                  </p>
                  <div className="overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm flex-1 min-h-[240px] max-h-[min(58vh,720px)]">
                    <table className="w-full min-w-[720px] text-xs sm:text-[13px] border-collapse">
                      <thead className="sticky top-0 z-[1] shadow-sm">
                        <tr className="bg-slate-100 dark:bg-slate-800/95 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-600">
                          <th
                            rowSpan={2}
                            className="text-left font-semibold px-3 py-2.5 align-bottom whitespace-nowrap sticky left-0 z-[2] bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-600"
                          >
                            Period
                          </th>
                          <th
                            className="text-center font-semibold px-1 py-2 border-l border-slate-200 dark:border-slate-600"
                          >
                            CL
                          </th>
                          <th
                            className="text-center font-semibold px-1 py-2 border-l border-slate-200 dark:border-slate-600"
                          >
                            CCL
                          </th>
                          <th
                            className="text-center font-semibold px-1 py-2 border-l border-slate-200 dark:border-slate-600"
                          >
                            EL
                          </th>
                          <th
                            rowSpan={2}
                            className="text-center font-semibold px-2 py-2 border-l border-slate-200 dark:border-slate-600 align-bottom"
                          >
                            Policy lock
                          </th>
                          <th
                            colSpan={3}
                            className="text-center font-semibold px-1 py-2 border-l border-slate-200 dark:border-slate-600"
                          >
                            Used (override)
                          </th>
                        </tr>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 text-[10px] sm:text-xs border-b border-slate-200 dark:border-slate-600">
                          <th
                            className="text-center font-medium px-2 py-1.5 border-l border-slate-200 dark:border-slate-600"
                            title="Ledger credits this payroll month (same as register table Cr). Save writes FY scheduled slot."
                          >
                            Cr
                          </th>
                          <th
                            className="text-center font-medium px-2 py-1.5 border-l border-slate-200 dark:border-slate-600"
                            title="Ledger credits this payroll month (same as register table Cr). Save writes FY scheduled slot."
                          >
                            Cr
                          </th>
                          <th
                            className="text-center font-medium px-2 py-1.5 border-l border-slate-200 dark:border-slate-600"
                            title="Ledger credits this payroll month (same as register table Cr). Save writes FY scheduled slot."
                          >
                            Cr
                          </th>
                          <th className="text-center font-medium px-2 py-1.5 border-l border-slate-200 dark:border-slate-600">
                            CL
                          </th>
                          <th className="text-center font-medium px-2 py-1.5">CCL</th>
                          <th className="text-center font-medium px-2 py-1.5">EL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bulkSlotModal.rows.map((r, i) => {
                          const dis =
                            bulkSlotModal.saving ||
                            bulkSlotModal.loading ||
                            !r.policy.allowEditMonth;
                          const cell =
                            (enabled: boolean, value: string, field: keyof BulkSlotRow) => (
                              <td key={String(field)} className="px-1.5 py-1 align-middle">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={value}
                                  disabled={dis || !enabled}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setBulkSlotModal((m) => {
                                      if (!m) return null;
                                      const next = [...m.rows];
                                      next[i] = { ...next[i], [field]: v };
                                      return { ...m, rows: next };
                                    });
                                  }}
                                  className="w-full min-w-[3.25rem] max-w-[6rem] h-8 rounded-md border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 text-xs sm:text-sm tabular-nums disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 dark:focus:border-violet-400"
                                />
                              </td>
                            );
                          return (
                            <tr
                              key={`${r.payrollCycleYear}-${r.payrollCycleMonth}`}
                              className={`border-b border-slate-100 dark:border-slate-800/90 align-top ${
                                i % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-slate-50/60 dark:bg-slate-900/70'
                              }`}
                            >
                              <td className="px-3 py-2 sticky left-0 z-[1] bg-inherit border-r border-slate-100 dark:border-slate-800">
                                <div className="font-medium text-slate-900 dark:text-slate-100">{r.label}</div>
                                {!r.policy.allowEditMonth ? (
                                  <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                                    Locked (policy)
                                  </span>
                                ) : null}
                              </td>
                              {cell(r.policy.allowEditClCredits, r.clCredits, 'clCredits')}
                              {cell(r.policy.allowEditCclCredits, r.compensatoryOffs, 'compensatoryOffs')}
                              {cell(r.policy.allowEditElCredits, r.elCredits, 'elCredits')}
                              {cell(r.policy.allowEditPolicyLock, r.lockedCredits, 'lockedCredits')}
                              {cell(r.policy.allowEditUsedCl, r.clUsed, 'clUsed')}
                              {cell(r.policy.allowEditUsedCcl, r.compensatoryOffsUsed, 'compensatoryOffsUsed')}
                              {cell(r.policy.allowEditUsedEl, r.elUsed, 'elUsed')}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <label className="block text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                    Reason (audit) *
                    <textarea
                      value={bulkSlotModal.reason}
                      disabled={bulkSlotModal.saving}
                      onChange={(e) =>
                        setBulkSlotModal((m) => (m ? { ...m, reason: e.target.value } : null))
                      }
                      rows={2}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-violet-500/25"
                      placeholder="Why are you changing these slots?"
                    />
                  </label>
                  <div className="grid sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-4">
                    <label className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                        checked={bulkSlotModal.carryForwardUnused}
                        disabled={bulkSlotModal.saving}
                        onChange={(e) =>
                          setBulkSlotModal((m) => (m ? { ...m, carryForwardUnused: e.target.checked } : null))
                        }
                      />
                      <span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">Carry forward unused</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          After your edits, rebuild the FY transfer chain for every closed payroll period through today
                          (IST), up to the current open period. Uses global leave policy roll toggles for CL / CCL / EL;
                          per-month slot edit or carry flags are not used for this rebuild.
                        </span>
                      </span>
                    </label>
                    <label className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                        checked={bulkSlotModal.validateWithRecords}
                        disabled={bulkSlotModal.saving}
                        onChange={(e) =>
                          setBulkSlotModal((m) => (m ? { ...m, validateWithRecords: e.target.checked } : null))
                        }
                      />
                      <span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">Validate against records</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          Reject save if scheduled pool is below already-used days for any updated row.
                        </span>
                      </span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1 shrink-0">
                    <button
                      type="button"
                      disabled={bulkSlotModal.saving || bulkSlotModal.loading}
                      onClick={() => void saveBulkSlotEdit()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 text-white px-5 py-2.5 text-sm font-semibold hover:bg-violet-700 disabled:opacity-50 shadow-sm"
                    >
                      {bulkSlotModal.saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Save all changes
                    </button>
                    <button
                      type="button"
                      disabled={bulkSlotModal.saving || bulkSlotModal.loading}
                      onClick={() => setBulkSlotModal(null)}
                      className="inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-600 px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
