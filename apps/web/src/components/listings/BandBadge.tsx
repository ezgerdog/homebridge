import { getTranslations } from 'next-intl/server';
import type { MatchView } from './types';

/** Match band as text plus a five-step meter, so meaning never depends on colour alone. */
export async function BandBadge({ band }: { band: NonNullable<MatchView['band']> }) {
  const t = await getTranslations('search.band');
  const level = { STRONG: 4, GOOD: 3, MODERATE: 2, LIMITED: 1, INSUFFICIENT_INFORMATION: 0 }[band];
  return (
    <span className="band" data-band={band}>
      <span className="band-meter" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} data-on={n <= level ? '' : undefined} />
        ))}
      </span>
      {t(band)}
    </span>
  );
}
