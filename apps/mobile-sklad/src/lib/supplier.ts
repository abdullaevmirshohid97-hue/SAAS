import { localDay } from './format';
import type { Supplier } from './types';

/** Shartnoma holati: amalda / tugayapti / muddati o'tgan. */
export function contractState(
  s: Pick<Supplier, 'contract_no' | 'contract_until'>,
  today = localDay(),
): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } | null {
  if (!s.contract_no) return null;
  if (!s.contract_until) return { label: `shartnoma ${s.contract_no}`, tone: 'neutral' };
  if (s.contract_until < today) return { label: 'shartnoma muddati o‘tgan', tone: 'danger' };
  const days = Math.round(
    (Date.parse(`${s.contract_until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  return days <= 30
    ? { label: `shartnoma ${days} kunda tugaydi`, tone: 'warning' }
    : { label: 'shartnoma amalda', tone: 'success' };
}
