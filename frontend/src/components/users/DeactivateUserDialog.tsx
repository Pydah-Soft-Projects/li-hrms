'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, UserMinus, UserX, X } from 'lucide-react';
import { User } from '@/lib/api';

interface DeactivateUserDialogProps {
  open: boolean;
  user: User | null;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (deactivateEmployee: boolean) => void;
}

/**
 * Confirmation modal shown when deactivating an active user in User Management.
 * Lets the admin choose between deactivating only the user account or also
 * deactivating the linked employee record completely.
 */
export function DeactivateUserDialog({
  open,
  user,
  submitting = false,
  onClose,
  onConfirm,
}: DeactivateUserDialogProps) {
  const [mode, setMode] = useState<'user_only' | 'complete'>('user_only');

  useEffect(() => {
    if (open) {
      setMode('user_only');
    }
  }, [open, user?._id]);

  if (!open || !user) return null;

  const empNo =
    user.employeeId ||
    (typeof user.employeeRef === 'object' ? user.employeeRef?.emp_no : undefined);
  const hasLinkedEmployee = Boolean(empNo || user.employeeRef);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={() => !submitting && onClose()}
      />
      <div className="relative z-50 flex w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-900">
        <div className="relative bg-gradient-to-r from-rose-600 to-red-600 px-6 py-5 text-white">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="absolute right-4 top-4 rounded-xl p-2 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20">
              <UserX className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">Deactivate User</h2>
              <p className="text-xs text-rose-100">
                {user.name} {empNo ? `(${empNo})` : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          {hasLinkedEmployee ? (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                This user is linked to an employee record. Choose how you want to deactivate:
              </p>

              <div className="space-y-3">
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-all ${
                    mode === 'user_only'
                      ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="deactivateMode"
                    value="user_only"
                    checked={mode === 'user_only'}
                    onChange={() => setMode('user_only')}
                    disabled={submitting}
                    className="mt-1 h-4 w-4 accent-blue-600"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <UserMinus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      Deactivate Only User Account
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Revokes login and portal access only. The employee record remains active in attendance, payroll, and employee lists.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-all ${
                    mode === 'complete'
                      ? 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/20 dark:border-rose-500 dark:bg-rose-950/30'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="deactivateMode"
                    value="complete"
                    checked={mode === 'complete'}
                    onChange={() => setMode('complete')}
                    disabled={submitting}
                    className="mt-1 h-4 w-4 accent-rose-600"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      Deactivate Employee Record Completely
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Deactivates both the user account and the linked employee record (<code className="font-mono">is_active = false</code>).
                    </p>
                  </div>
                </label>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Are you sure you want to deactivate user <span className="font-semibold text-slate-900 dark:text-white">{user.name}</span>? They will no longer be able to log in.
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => onConfirm(hasLinkedEmployee && mode === 'complete')}
              className={`rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50 ${
                hasLinkedEmployee && mode === 'complete'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {submitting
                ? 'Deactivating...'
                : hasLinkedEmployee && mode === 'complete'
                  ? 'Deactivate Completely'
                  : 'Deactivate User Only'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
