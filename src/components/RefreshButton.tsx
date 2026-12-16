import React from 'react';
import { RefreshCw } from 'lucide-react';

interface RefreshButtonProps {
  label: string;
  onRefresh: () => void;
  busy?: boolean;
  disabled?: boolean;
  describedBy?: string;
  iconOnly?: boolean;
  text?: string;
}

export default function RefreshButton({
  label, onRefresh, busy = false, disabled, describedBy, iconOnly, text = 'รีเฟรช',
}: RefreshButtonProps) {
  return (
    <button
      type="button"
      onClick={() => onRefresh()}
      aria-label={label}
      aria-describedby={describedBy}
      aria-busy={busy}
      title={label}
      disabled={busy || disabled}
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-sm transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 ${iconOnly ? 'p-2.5' : 'px-3'}`}
    >
      <RefreshCw aria-hidden="true" size={16} className={busy ? 'animate-spin' : undefined} />
      {!iconOnly && text}
    </button>
  );
}
