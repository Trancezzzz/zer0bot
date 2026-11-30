/** The "0" orb: logo, spinner, and thinking indicator. */
export function Ring({ size = 64, pulse = false }: { size?: number; pulse?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={pulse ? 'z-pulse' : undefined}
    >
      <circle cx="32" cy="32" r="24" fill="none" stroke="var(--z-accent)" strokeWidth="7" />
    </svg>
  );
}
