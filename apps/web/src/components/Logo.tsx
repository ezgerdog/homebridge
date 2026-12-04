/**
 * The Porchlight mark: a doorway with a lit porch lamp (design/brand/mark.svg).
 * Decorative: the wordmark next to it carries the name.
 */
export function Logo() {
  return (
    <svg viewBox="6 10 52 48" width="40" height="37" aria-hidden="true" focusable="false">
      <circle cx="22" cy="37" r="9.5" fill="#F4A94E" />
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 53V29a18 18 0 0 1 36 0v24" strokeWidth="5" />
        <path d="M8 55h48" strokeWidth="5" />
        <path d="M14 30.5c2.5-3 5.5-4 8-3.2V31" strokeWidth="2.6" />
        <path d="M18 31.8h8" strokeWidth="2.6" />
        <path d="M18.9 33.6h6.2l-1.2 6.4h-3.8z" strokeWidth="2.2" />
      </g>
      <circle cx="22" cy="41.6" r="1.3" fill="currentColor" />
      <path d="M33 54V40.5a6 6 0 0 1 12 0V54z" fill="currentColor" />
      <circle cx="41.6" cy="46.5" r="1.4" fill="var(--color-surface, #fff)" />
    </svg>
  );
}
