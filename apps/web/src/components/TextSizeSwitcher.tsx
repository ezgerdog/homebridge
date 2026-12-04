'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

export type TextSize = 'normal' | 'large';

/**
 * Standard / Larger text. Stored in a first-party cookie (no account needed) and applied to
 * <html data-text-size>, which scales the whole type ramp (design/tokens/tokens.css).
 */
export function TextSizeSwitcher({
  initial,
  labelled = false,
}: {
  initial: TextSize;
  labelled?: boolean;
}) {
  const t = useTranslations('textSize');
  const [size, setSize] = useState<TextSize>(initial);

  const choose = (next: TextSize) => {
    setSize(next);
    document.documentElement.dataset['textSize'] = next;
    document.cookie = `hb_text=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  };

  return (
    <div className="seg" role="group" aria-label={t('label')}>
      {(['normal', 'large'] as const).map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={size === s}
          onClick={() => choose(s)}
          className={`text-size-${s}`}
        >
          {labelled ? (
            t(s)
          ) : (
            <>
              <span aria-hidden="true">{s === 'normal' ? 'A' : 'A+'}</span>
              <span className="visually-hidden">{t(s)}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
