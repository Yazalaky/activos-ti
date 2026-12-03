import type { Act, Asset } from '../types';

export const currentActsForAsset = (acts: readonly Act[], assetId: string): Act[] => {
  const active = acts.filter((act) => !act.isDeleted && act.assetId === assetId && act.status !== 'void');
  const superseded = new Set(active.map((act) => act.previousActId).filter(Boolean));
  return active.filter((act) => !superseded.has(act.id));
};

export const assetActIndicator = (asset: Asset, acts: readonly Act[]): string => {
  const current = currentActsForAsset(acts, asset.id);
  if (!current.length) return 'Sin acta vigente';
  if (current.length > 1) return 'Revisar actas duplicadas';
  const act = current[0];
  const normalize = (text: string | undefined) => String(text || '').trim().toLocaleLowerCase('es-CO');
  if ((act.documentDetails?.discountSignatureCount ?? 1) === 1 && asset.currentAssignment
      && normalize(act.recipient?.fullName) !== normalize(asset.currentAssignment.assignedToName)) return 'Revisar responsable del acta';
  return act.status === 'signed' ? 'Acta firmada' : 'Acta pendiente de firma';
};

// Coincide con la comprobación existente al guardar: solo las actas anuladas no bloquean.
export const assetIdsWithActiveActs = (acts: readonly Act[]): Set<string> =>
  new Set(acts.filter((act) => !act.isDeleted && act.status !== 'void' && Boolean(act.assetId))
    .map((act) => act.assetId));

export const assetAvailableForAct = (asset: Asset, occupiedIds: ReadonlySet<string>): boolean =>
  !occupiedIds.has(asset.id) && asset.status === 'asignado'
  && Boolean(asset.currentAssignment?.assignedToName && asset.currentAssignment?.assignedToPosition
    && asset.currentAssignment?.assignedToResponsible);

export const assetsForActSite = (
  assets: readonly Asset[], occupiedIds: ReadonlySet<string>, siteId: string, editingAssetId?: string,
): Asset[] => assets.filter((asset) => (!siteId || asset.siteId === siteId)
  && (asset.id === editingAssetId || assetAvailableForAct(asset, occupiedIds)));
