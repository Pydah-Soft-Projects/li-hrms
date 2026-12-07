"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, ArrowLeft, KeyRound, Search, Shield, Users } from "lucide-react";

type CredentialCategory = "Admin" | "HR & Principal" | "HOD" | "Employee" | "Security";

interface DemoAccount {
  roleLabel: string;
  category: CredentialCategory;
  name: string;
  email: string;
  empNo?: string;
  department?: string;
  division?: string;
  highlights: string;
}

const DEMO_PASSWORD = "Demo@123";

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    roleLabel: "Super Admin",
    category: "Admin",
    name: "Raghavendra Rao",
    email: "superadmin@pydah-demo.edu.in",
    division: "All Campuses",
    department: "Global Access",
    highlights: "Full system access, analytics, settings, payroll approval & workspaces",
  },
  {
    roleLabel: "Sub-Admin",
    category: "Admin",
    name: "Srinivasulu Naidu",
    email: "subadmin@pydah-demo.edu.in",
    division: "All Campuses",
    department: "Campus Director",
    highlights: "Administration workspace, dashboard analytics & cross-department oversight",
  },
  {
    roleLabel: "Principal / Manager",
    category: "HR & Principal",
    name: "Dr. Venkata Ramana Murthy",
    email: "principal@pydah-demo.edu.in",
    empNo: "PYD1001",
    division: "ENG",
    department: "Administration & HR",
    highlights: "Manager dashboard, approvals & institution-wide visibility",
  },
  {
    roleLabel: "HR Manager",
    category: "HR & Principal",
    name: "Anitha Kumari Bollapragada",
    email: "hr@pydah-demo.edu.in",
    empNo: "PYD1002",
    division: "ENG",
    department: "Administration & HR",
    highlights: "Payroll batches, leave/OD/loan approvals, onboarding, assets & reports",
  },
  {
    roleLabel: "HR Executive",
    category: "HR & Principal",
    name: "Kiran Kumar Varma",
    email: "hr.exec@pydah-demo.edu.in",
    empNo: "PYD1003",
    division: "ENG",
    department: "Administration & HR",
    highlights: "Day-to-day HR operations, attendance & employee records",
  },
  {
    roleLabel: "HOD — CSE",
    category: "HOD",
    name: "Dr. Satyanarayana Raju P.",
    email: "hod.cse@pydah-demo.edu.in",
    empNo: "PYD1004",
    division: "ENG",
    department: "Computer Science & Engineering",
    highlights: "Department-scoped HOD workspace, team attendance & first-level approvals",
  },
  {
    roleLabel: "HOD — Pharmacy",
    category: "HOD",
    name: "Dr. Padmavathi Devi S.",
    email: "hod.pharm@pydah-demo.edu.in",
    empNo: "PYD1005",
    division: "PHARM",
    department: "Pharmaceutical Sciences",
    highlights: "Pharmacy division HOD dashboard & leave/OD approvals",
  },
  {
    roleLabel: "HOD — Management",
    category: "HOD",
    name: "Dr. Narasimha Rao G.",
    email: "hod.deg@pydah-demo.edu.in",
    empNo: "PYD1006",
    division: "DEG",
    department: "Management & Commerce",
    highlights: "Degree & PG college HOD dashboard & team tracking",
  },
  {
    roleLabel: "Employee (Faculty)",
    category: "Employee",
    name: "Suresh Babu Polavarapu",
    email: "suresh.cse@pydah-demo.edu.in",
    empNo: "PYD1007",
    division: "ENG",
    department: "Computer Science & Engineering",
    highlights: "Employee portal, active loan EMI, OD, payslips & leave balances",
  },
  {
    roleLabel: "Employee (Faculty)",
    category: "Employee",
    name: "Lakshmi Prasanna Ch.",
    email: "lakshmi.cse@pydah-demo.edu.in",
    empNo: "PYD1008",
    division: "ENG",
    department: "Computer Science & Engineering",
    highlights: "Pending promotion proposal, QR permission & confused shift sample",
  },
  {
    roleLabel: "Employee (Lab Staff)",
    category: "Employee",
    name: "Prakash Rao Vemuri",
    email: "prakash.lab@pydah-demo.edu.in",
    empNo: "PYD1011",
    division: "ENG",
    department: "Computer Science & Engineering",
    highlights: "OT request, CCL, completed loan, asset & attendance complaint",
  },
  {
    roleLabel: "Security Supervisor",
    category: "Security",
    name: "Ramakrishna Reddy S.",
    email: "security.sup@pydah-demo.edu.in",
    empNo: "PYD1024",
    division: "ENG",
    department: "Campus Operations & Security",
    highlights: "Gate pass verification logs & security operations",
  },
];

const CATEGORIES: Array<"All" | CredentialCategory> = [
  "All",
  "Admin",
  "HR & Principal",
  "HOD",
  "Employee",
  "Security",
];

const CATEGORY_BADGE_CLASS: Record<CredentialCategory, string> = {
  Admin: "bg-purple-100 text-purple-800 border-purple-200",
  "HR & Principal": "bg-emerald-100 text-emerald-800 border-emerald-200",
  HOD: "bg-blue-100 text-blue-800 border-blue-200",
  Employee: "bg-slate-100 text-slate-800 border-slate-200",
  Security: "bg-amber-100 text-amber-800 border-amber-200",
};

export default function DemoCredentialsView() {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<"All" | CredentialCategory>("All");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Clipboard fallback ignored if blocked by browser
    }
  };

  const filtered = DEMO_ACCOUNTS.filter((acc) => {
    const matchesCategory = activeCategory === "All" || acc.category === activeCategory;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      acc.name.toLowerCase().includes(q) ||
      acc.email.toLowerCase().includes(q) ||
      acc.roleLabel.toLowerCase().includes(q) ||
      (acc.empNo || "").toLowerCase().includes(q) ||
      (acc.department || "").toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Top bar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Campo HRMS Demo Credentials
              </h1>
              <p className="text-sm text-slate-600">
                One-click copy credentials for Campo Demo Environment
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleCopy(DEMO_PASSWORD, "shared-password")}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
            >
              <KeyRound className="h-4 w-4" />
              <span>Shared Password:</span>
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-900">
                {DEMO_PASSWORD}
              </code>
              {copiedKey === "shared-password" ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Copy className="h-4 w-4 text-emerald-700" />
              )}
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Go to Login
            </Link>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeCategory === cat
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, emp no..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:bg-white"
            />
          </div>
        </div>

        {/* Credentials Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">
            <Users className="mx-auto mb-2 h-8 w-8 text-slate-400" />
            No matching demo accounts found.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((acc) => {
              const emailKey = `email-${acc.email}`;
              const empKey = `emp-${acc.email}`;
              const passKey = `pass-${acc.email}`;

              return (
                <div
                  key={acc.email}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                >
                  <div>
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            CATEGORY_BADGE_CLASS[acc.category]
                          }`}
                        >
                          {acc.roleLabel}
                        </span>
                        <h2 className="mt-2 text-base font-semibold text-slate-900">
                          {acc.name}
                        </h2>
                      </div>
                      {acc.empNo && (
                        <button
                          type="button"
                          onClick={() => handleCopy(acc.empNo!, empKey)}
                          title="Copy Employee ID"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                        >
                          {acc.empNo}
                          {copiedKey === empKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-slate-400" />
                          )}
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-500">
                      {[acc.division, acc.department].filter(Boolean).join(" • ")}
                    </p>
                    <p className="mt-2 text-xs text-slate-600">{acc.highlights}</p>
                  </div>

                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                      <div className="min-w-0">
                        <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">
                          Email / Username
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-800">
                          {acc.email}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(acc.email, emailKey)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        {copiedKey === emailKey ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                      <div>
                        <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">
                          Password
                        </span>
                        <span className="font-mono text-xs text-slate-800">{DEMO_PASSWORD}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(DEMO_PASSWORD, passKey)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        {copiedKey === passKey ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
