'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { toast } from 'react-toastify';
import { SettingsSkeleton } from './SettingsSkeleton';
import {
  SettingsPanel,
  SettingsPanelHeader,
  SettingsSaveBar,
  SettingsSectionCard,
  SettingsToggleRow,
} from './SettingsPageShell';
import {
  settingsFieldHelpClass,
  settingsInputClass,
  settingsInputStyle,
  settingsLedgerBorder,
} from '@/lib/settingsUi';

interface PresenceThresholdsState {
  enabled: boolean;
  presentMinPercentage: number;
  halfDayMinPercentage: number;
}

const DEFAULT_THRESHOLDS: PresenceThresholdsState = {
  enabled: false,
  presentMinPercentage: 90,
  halfDayMinPercentage: 50,
};

const AttendanceThresholdSettings = () => {
  const [thresholds, setThresholds] = useState<PresenceThresholdsState>(DEFAULT_THRESHOLDS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const res = await api.getAttendanceSettings();
      if (res.success && res.data) {
        const pt = res.data.presenceThresholds || {};
        setThresholds({
          enabled: pt.enabled === true,
          presentMinPercentage:
            typeof pt.presentMinPercentage === 'number' && Number.isFinite(pt.presentMinPercentage)
              ? pt.presentMinPercentage
              : 90,
          halfDayMinPercentage:
            typeof pt.halfDayMinPercentage === 'number' && Number.isFinite(pt.halfDayMinPercentage)
              ? pt.halfDayMinPercentage
              : 50,
        });
      }
    } catch (err) {
      console.error('Error loading attendance threshold settings:', err);
      toast.error('Failed to load attendance threshold settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async () => {
    const presentPct = Number(thresholds.presentMinPercentage);
    const halfDayPct = Number(thresholds.halfDayMinPercentage);

    if (thresholds.enabled) {
      if (!Number.isFinite(presentPct) || presentPct < 1 || presentPct > 100) {
        toast.error('Full Day minimum percentage must be between 1 and 100');
        return;
      }
      if (!Number.isFinite(halfDayPct) || halfDayPct < 1 || halfDayPct > 99) {
        toast.error('Half Day minimum percentage must be between 1 and 99');
        return;
      }
      if (halfDayPct >= presentPct) {
        toast.error('Half Day minimum percentage must be less than Full Day minimum percentage');
        return;
      }
    }

    try {
      setSaving(true);
      const res = await api.updateAttendanceSettings({
        presenceThresholds: {
          enabled: thresholds.enabled,
          presentMinPercentage: Number.isFinite(presentPct) ? presentPct : 90,
          halfDayMinPercentage: Number.isFinite(halfDayPct) ? halfDayPct : 50,
        },
      });
      if (res.success) {
        toast.success('Attendance threshold configuration saved');
      } else {
        toast.error(res.message || 'Failed to save attendance threshold configuration');
      }
    } catch (err) {
      toast.error('An error occurred while saving');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SettingsSkeleton />;

  const inputCls = settingsInputClass();
  const inputStyle = settingsInputStyle();
  const presentPct = Number.isFinite(Number(thresholds.presentMinPercentage))
    ? Number(thresholds.presentMinPercentage)
    : 90;
  const halfDayPct = Number.isFinite(Number(thresholds.halfDayMinPercentage))
    ? Number(thresholds.halfDayMinPercentage)
    : 50;

  return (
    <SettingsPanel>
      <SettingsPanelHeader
        section="Operations"
        title="Attendance Threshold Configuration"
        subtitle="Configure custom shift-duration percentage slabs for Full Day, Half Day, and Absent statuses."
      />

      <div className="space-y-8">
        <SettingsSectionCard
          title="Threshold Mode"
          description={
            thresholds.enabled
              ? `Custom Slabs Active (${presentPct}% Full Day / ${halfDayPct}% Half Day)`
              : 'Default (75% Present / Legacy Half-Day & Segment Rules)'
          }
        >
          <SettingsToggleRow
            id="attendance-thresholds-enabled"
            label="Enable Custom Attendance Thresholds"
            description="When disabled, the system uses default rules (75% Present and legacy Half-Day / segment rules). Enable to update attendance using the three percentage slabs below."
            checked={thresholds.enabled}
            onChange={(next) => setThresholds((prev) => ({ ...prev, enabled: next }))}
          />
        </SettingsSectionCard>

        {thresholds.enabled && (
          <SettingsSectionCard
            title="Attendance Status Slabs"
            description="Three slabs determine each shift's attendance status based on worked hours % of expected shift duration."
          >
            <div className="space-y-4">
              {/* Slab 1: Full Day */}
              <div
                className="grid grid-cols-1 items-center gap-4 border p-4 sm:grid-cols-12"
                style={settingsLedgerBorder}
              >
                <div className="sm:col-span-4 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Full Day
                    </span>
                    <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      PRESENT
                    </span>
                  </div>
                  <p className={settingsFieldHelpClass}>1.0 payable shift</p>
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                    Minimum Worked (%)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={thresholds.presentMinPercentage}
                    onChange={(e) =>
                      setThresholds((prev) => ({
                        ...prev,
                        presentMinPercentage: Number(e.target.value),
                      }))
                    }
                    className={inputCls}
                    style={inputStyle}
                  />
                </div>

                <div className="sm:col-span-4">
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                    Worked hours &ge; <span className="font-semibold text-stone-900 dark:text-stone-100">{presentPct}%</span> (up to 100%)
                  </p>
                </div>
              </div>

              {/* Slab 2: Half Day */}
              <div
                className="grid grid-cols-1 items-center gap-4 border p-4 sm:grid-cols-12"
                style={settingsLedgerBorder}
              >
                <div className="sm:col-span-4 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Half Day
                    </span>
                    <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      HALF_DAY
                    </span>
                  </div>
                  <p className={settingsFieldHelpClass}>0.5 payable shift</p>
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                    Minimum Worked (%)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={thresholds.halfDayMinPercentage}
                    onChange={(e) =>
                      setThresholds((prev) => ({
                        ...prev,
                        halfDayMinPercentage: Number(e.target.value),
                      }))
                    }
                    className={inputCls}
                    style={inputStyle}
                  />
                </div>

                <div className="sm:col-span-4">
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                    <span className="font-semibold text-stone-900 dark:text-stone-100">{halfDayPct}%</span> to &lt;{' '}
                    <span className="font-semibold text-stone-900 dark:text-stone-100">{presentPct}%</span> of shift
                  </p>
                </div>
              </div>

              {/* Slab 3: Absent */}
              <div
                className="grid grid-cols-1 items-center gap-4 border p-4 sm:grid-cols-12"
                style={settingsLedgerBorder}
              >
                <div className="sm:col-span-4 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Absent
                    </span>
                    <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                      ABSENT
                    </span>
                  </div>
                  <p className={settingsFieldHelpClass}>0.0 payable shift</p>
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                    Threshold Range
                  </label>
                  <div
                    className="flex h-9 items-center border px-3 text-xs font-medium text-stone-600 dark:text-stone-400"
                    style={settingsLedgerBorder}
                  >
                    0% to &lt; {halfDayPct}% (Auto)
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                    Worked hours &lt; <span className="font-semibold text-stone-900 dark:text-stone-100">{halfDayPct}%</span> of shift
                  </p>
                </div>
              </div>
            </div>
          </SettingsSectionCard>
        )}

        <SettingsSaveBar onSave={handleSave} saving={saving} />
      </div>
    </SettingsPanel>
  );
};

export default AttendanceThresholdSettings;
