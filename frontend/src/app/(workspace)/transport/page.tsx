'use client';

import { useEffect, useState } from 'react';
import { Bus, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import TransportReportsTab from '@/app/(workspace)/reports/transport-reports-tab';

export default function TransportPage() {
  const [loading, setLoading] = useState(true);
  const [transportEnabled, setTransportEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getPermissionDeductionSettings()
      .then((res) => {
        if (active && res?.success && res?.data) {
          setTransportEnabled(Boolean(res.data.transportValidation?.isEnabled));
        }
      })
      .catch(() => {
        if (active) setTransportEnabled(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!transportEnabled) {
    return (
      <div className="mx-auto mt-16 max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <Bus className="mx-auto text-slate-400" size={32} />
        <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">Transport is disabled</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Enable Transport Pass Validation in Settings → Permissions to access the Transport page.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1600px] mx-auto">
      <TransportReportsTab />
    </div>
  );
}
