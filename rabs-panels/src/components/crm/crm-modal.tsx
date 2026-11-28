'use client';

import type { ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';

/** Shared CRM/HR create/edit modal — Zaam elevation + RABS crimson accent icon chip. */
export function CrmModal({
  open,
  onClose,
  title,
  icon: Icon,
  children,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: LucideIcon;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/45 backdrop-blur-[2px] animate-fade-in">
      <div
        className={`w-full ${wide ? 'max-w-xl' : 'max-w-lg'} overflow-hidden max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-border bg-popover shadow-elev-3 animate-scale-in`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="sticky top-0 z-10 px-4 sm:px-6 py-4 border-b border-border flex items-center justify-between bg-popover/95 backdrop-blur-sm">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2.5 tracking-tight">
            {Icon ? (
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-zaam-50 text-primary ring-1 ring-primary/20 dark:bg-zaam-100">
                <Icon size={16} />
              </span>
            ) : null}
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 sm:p-6 space-y-4 min-w-0">{children}</div>
      </div>
    </div>
  );
}

export function CrmField({
  label,
  children,
  hint
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.12em]">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Rounded elevated input used in CRM/HR modals. */
export const crmInputClass =
  'flex h-10 w-full rounded-[10px] border border-input bg-card px-3 py-2 text-sm text-foreground shadow-xs placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 transition-[border-color,box-shadow] duration-150';

export const crmTextareaClass = `${crmInputClass} min-h-[100px] h-auto py-2.5 resize-none`;

export function CrmModalActions({
  onCancel,
  submitLabel,
  submitting,
  submitIcon
}: {
  onCancel: () => void;
  submitLabel: string;
  submitting?: boolean;
  submitIcon?: ReactNode;
}) {
  return (
    <div className="pt-2 flex items-center gap-3">
      <button type="button" onClick={onCancel} className="btn btn-outline flex-1 h-10">
        Cancel
      </button>
      <button type="submit" disabled={submitting} className="btn btn-primary flex-1 h-10 gap-2">
        <span>{submitting ? 'Saving…' : submitLabel}</span>
        {!submitting && submitIcon ? submitIcon : null}
      </button>
    </div>
  );
}
