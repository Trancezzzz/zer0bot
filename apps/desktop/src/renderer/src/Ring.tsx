/**
 * The "0" ring: logo, loader and thinking indicator.
 *  static – the plain mark
 *  draw   – traces itself in, then breathes (empty states, splash)
 *  orbit  – dim ring with a bright arc circling it (thinking / loading)
 *  pulse  – gentle scale pulse (busy avatars)
 */
export function Ring({
  size = 64,
  variant = 'static',
  pulse = false,
  label,
}: {
  size?: number;
  variant?: 'static' | 'draw' | 'orbit' | 'pulse';
  /** @deprecated use variant="pulse" */
  pulse?: boolean;
  /** Announced to screen readers (e.g. "Loading"); omit for decorative rings. */
  label?: string;
}) {
  const v = pulse ? 'pulse' : variant;
  const r = 24;
  const c = 2 * Math.PI * r;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={v === 'pulse' ? 'z-pulse' : v === 'draw' ? 'z-ring-breathe' : undefined}
    >
      {v === 'orbit' ? (
        <>
          <circle cx="32" cy="32" r={r} fill="none" stroke="var(--z-accent)" strokeOpacity="0.22" strokeWidth="7" />
          <circle
            className="z-ring-orbit"
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="var(--z-accent)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${c * 0.28} ${c}`}
          />
        </>
      ) : (
        <circle
          className={v === 'draw' ? 'z-ring-draw' : undefined}
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="var(--z-accent)"
          strokeWidth="7"
          strokeLinecap="round"
          style={v === 'draw' ? ({ '--z-ring-len': c } as React.CSSProperties) : undefined}
          strokeDasharray={v === 'draw' ? c : undefined}
          transform="rotate(-90 32 32)"
        />
      )}
    </svg>
  );
}

/** Placeholder block shown while content loads (respects reduced motion). */
export function Skeleton({ className = '', round = false }: { className?: string; round?: boolean }) {
  return <span aria-hidden="true" className={`z-skeleton block ${round ? 'rounded-full' : 'rounded-lg'} ${className}`} />;
}

/** Screen-reader announcement + skeleton group. */
export function Loading({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="contents">
      {children}
    </div>
  );
}
