import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

/** Native <dialog>: focus trapping, Esc to close, and inertness come from the platform. */
export function Dialog({
  title,
  onClose,
  children,
  wide = false,
  xl = false,
  bare = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  /** Extra wide (Settings). */
  xl?: boolean;
  /** Children manage their own layout and scrolling. */
  bare?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId(); // unique, so a dialog opened over another keeps its own name
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-labelledby={titleId}
      className={`m-auto max-h-[85vh] w-full ${xl ? 'h-[85vh] max-w-4xl' : wide ? 'max-w-2xl' : 'max-w-lg'} overflow-hidden rounded-2xl border border-border bg-surface p-0 text-fg backdrop:bg-black/60`}
    >
      <div className={`flex max-h-[85vh] flex-col ${xl ? 'h-full' : ''}`}>
        <header className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id={titleId} className="text-base font-semibold">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-fg">
            <X size={16} />
          </button>
        </header>
        {bare ? <div className="flex min-h-0 flex-1">{children}</div> : <div className="overflow-y-auto px-5 py-4">{children}</div>}
      </div>
    </dialog>
  );
}

export const inputClass =
  'w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm outline-none transition-colors duration-150 placeholder:text-muted focus:border-accent';

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Labelled on/off switch. */
export function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="h-6 w-11 rounded-full bg-border transition-colors duration-200 peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-fg shadow transition-transform duration-200 [transition-timing-function:var(--z-ease)] peer-checked:translate-x-5 peer-checked:bg-[#0A0A0B]" />
      </span>
    </label>
  );
}
