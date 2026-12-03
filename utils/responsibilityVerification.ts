import type { Asset, ResponsibilityVerification } from '../types';

// Comparación canónica: un cambio en cualquier dato de la asignación exige revisarla de nuevo.
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
};

const colombianDate = (value: Date): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(value);

export const nextVerificationDate = (verifiedAt: Date): string => {
  const [year, month, day] = colombianDate(verifiedAt).split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1 + 3, 1));
  const lastDay = new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0)).getUTCDate();
  return `${firstDay.getUTCFullYear()}-${String(firstDay.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
};

export const responsibilityVerificationStatus = (asset: Asset, record?: ResponsibilityVerification, now = new Date()) => {
  if (!record?.verifiedAt || !asset.currentAssignment || record.siteId !== asset.siteId
      || canonical(record.assignment) !== canonical(asset.currentAssignment)) return 'pending';
  const date = record.verifiedAt.toDate();
  if (!Number.isFinite(date.getTime())) return 'pending';
  return colombianDate(now) >= nextVerificationDate(date) ? 'pending' : 'current';
};
