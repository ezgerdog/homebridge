import { Link } from '@/i18n/navigation';

/** Links between views of one list; the current one is marked for assistive tech. */
export function ViewTabs({
  label,
  base,
  current,
  views,
}: {
  label: string;
  base: string;
  current: string;
  views: { key: string; label: string; count?: number }[];
}) {
  return (
    <nav className="view-tabs" aria-label={label}>
      {views.map((v) => (
        <Link
          key={v.key}
          href={`${base}?view=${v.key}`}
          aria-current={v.key === current ? 'page' : undefined}
        >
          {v.label}
          {v.count !== undefined && v.count > 0 && <span className="item-count">{v.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
