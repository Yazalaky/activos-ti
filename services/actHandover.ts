import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebaseFunctions';
import type { Act } from '../types';

const callable = httpsCallable<{ actId: string; recipient: Act['recipient']; handoverDate?: string; expectedAssetUpdatedAt: number | null; expectedSiteUpdatedAt: number | null }, { actId: string }>(
  functions, 'changeActResponsibility', { timeout: 60_000 },
);

export const changeActResponsibility = async (actId: string, recipient: Act['recipient'], expectedAssetUpdatedAt: number | null,
  expectedSiteUpdatedAt: number | null, handoverDate?: string) =>
  (await callable({ actId, recipient, expectedAssetUpdatedAt, expectedSiteUpdatedAt, handoverDate: handoverDate || '' })).data;
