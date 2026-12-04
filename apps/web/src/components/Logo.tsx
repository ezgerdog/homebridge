/** The bridge-arc mark from the design system. Decorative: the wordmark carries the name. */
export function Logo() {
  return (
    <svg viewBox="0 0 64 32" width="44" height="22" aria-hidden="true" focusable="false">
      <path d="M2 8h60" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path
        d="M8 30V18a24 14 0 0148 0v12"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="32" cy="8" r="4.5" fill="#F4A94E" />
    </svg>
  );
}
