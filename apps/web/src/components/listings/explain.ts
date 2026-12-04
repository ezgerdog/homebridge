import type { Explanation } from './types';
import { money } from './format';

type T = (key: string, values?: Record<string, string | number>) => string;

const MONEY_PARAMS = new Set(['headroom', 'difference']);

/** Turns an engine explanation code + params into a sentence in the current language. */
export function explain(e: Explanation, t: T, locale: string): string {
  if (e.code === 'BUDGET_WITHIN' && e.params?.['headroom'] === 0) return t('reason.BUDGET_EXACT');
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(e.params ?? {})) {
    if (MONEY_PARAMS.has(key) && typeof value === 'number') values[key] = money(value, locale);
    else if (key === 'item' && typeof value === 'string') values[key] = t(`item.${value}`);
    else values[key] = value;
  }
  return t(`reason.${e.code}`, values);
}
