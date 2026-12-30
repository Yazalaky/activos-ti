import {
  addDoc,
  collection,
  deleteField,
  documentId,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth } from '../firebaseAuth';
import { db } from '../firebaseDb';
import { getInvoicePaymentReceipts } from './invoicePayments';
import { activityUpdateData } from '../utils/activityUpdate';
import type { Act, ActTemplate, Activity, Asset, Assignment, GoogleOneAccount, Invoice, Quote, Site, Supplier, SupplierContract, SupplierContractDocument, Maintenance, ResponsibilityVerification } from '../types';

export interface QueryFilters {
  siteId?: string;
  startDate?: string;
  endDate?: string;
  supplierId?: string;
  assetId?: string;
  status?: string;
}

type SiteScope = 'none' | 'documentId' | 'siteId';

type AccessContext = {
  active: boolean;
  global: boolean;
  siteIds: string[];
};

const resolveActorUid = (providedUid?: string) => {
  const authenticatedUid = auth.currentUser?.uid;
  if (!authenticatedUid) {
    throw new Error('No hay una sesión autenticada para realizar esta operación.');
  }
  if (providedUid && providedUid !== authenticatedUid) {
    throw new Error('El usuario de auditoría no coincide con la sesión activa.');
  }
  return authenticatedUid;
};

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const getAccessContext = async (): Promise<AccessContext> => {
  const uid = auth.currentUser?.uid;
  if (!uid) return { active: false, global: false, siteIds: [] };

  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return { active: false, global: false, siteIds: [] };

    const data = snap.data();
    const active = data.active !== false;
    const siteIds = Array.isArray(data.siteIds)
      ? data.siteIds.filter((value): value is string => typeof value === 'string' && value.length > 0)
      : [];

    return {
      active,
      global: active && data.accessScope !== 'sites',
      siteIds: active ? siteIds : [],
    };
  } catch (error) {
    console.error('Error obteniendo el alcance del usuario:', error);
    return { active: false, global: false, siteIds: [] };
  }
};

const fetchCollection = async <T extends { isDeleted?: boolean }>(
  collectionName: string,
  siteScope: SiteScope = 'none',
): Promise<T[]> => {
  try {
    const access = await getAccessContext();
    if (!access.active) return [];
    if (!access.global && siteScope !== 'none' && access.siteIds.length === 0) return [];

    const constraints = [];
    if (!access.global && siteScope !== 'none') {
      constraints.push(where(siteScope === 'documentId' ? documentId() : 'siteId', 'in', access.siteIds));
    }

    const q = query(collection(db, collectionName), ...constraints);
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs
      .map((snap) => ({ id: snap.id, ...snap.data() } as unknown as T))
      .filter((item) => !item.isDeleted);
  } catch (error) {
    console.error(`Error fetching ${collectionName}:`, error);
    return [];
  }
};

// SITES
export const getSites = () => fetchCollection<Site>('sites', 'documentId');
export const addSite = (data: Omit<Site, 'id'>, actorUid?: string) => addDoc(collection(db, 'sites'), { ...data, createdAt: Date.now(), createdByUid: actorUid });
export const deleteSite = (id: string, actorUid?: string) => {
  const now = Date.now();
  return updateDoc(doc(db, 'sites', id), {
    isDeleted: true,
    deletedAt: now,
    deletedByUid: actorUid,
    updatedAt: now,
    updatedByUid: actorUid,
  });
};
export const updateSite = (id: string, data: Partial<Site>, actorUid?: string) => updateDoc(doc(db, 'sites', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });

// ASSETS
export const getAssets = () => fetchCollection<Asset>('assets', 'siteId');

export const getResponsibilityVerifications = async (): Promise<ResponsibilityVerification[]> => {
  const access = await getAccessContext();
  if (!access.active || (!access.global && !access.siteIds.length)) throw new Error('No se pudo verificar el acceso a las sedes.');
  const constraints = access.global ? [] : [where('siteId', 'in', access.siteIds)];
  const snapshot = await getDocsFromServer(query(collection(db, 'responsibilityVerifications'), ...constraints));
  return snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as ResponsibilityVerification));
};

export const confirmResponsibility = async (asset: Asset, actorUid?: string) => {
  const uid = resolveActorUid(actorUid);
  const assetRef = doc(db, 'assets', asset.id);
  const verificationRef = doc(db, 'responsibilityVerifications', asset.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(assetRef);
    if (!snapshot.exists()) throw new Error('El equipo ya no existe.');
    const current = snapshot.data() as Asset;
    if (current.isDeleted || current.status !== 'asignado' || current.siteId !== asset.siteId || !current.currentAssignment
        || stableJson(current.currentAssignment) !== stableJson(asset.currentAssignment)) {
      throw new Error('La asignación cambió; actualiza el listado y verifica de nuevo.');
    }
    transaction.set(verificationRef, { siteId: current.siteId, assignment: current.currentAssignment,
      verifiedAt: serverTimestamp(), verifiedByUid: uid });
  });
};

export const addAsset = async (data: Omit<Asset, 'id' | 'fixedAssetId'>, actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  const siteRef = doc(db, 'sites', data.siteId);
  const assetRef = doc(collection(db, 'assets'));

  return runTransaction(db, async (tx) => {
    const siteSnap = await tx.get(siteRef);
    if (!siteSnap.exists()) {
      throw new Error('Sede no encontrada.');
    }

    const site = siteSnap.data() as Partial<Site> & { assetSeq?: number };
    const prefix = site.prefix || 'GEN';
    // El consecutivo y el activo se guardan juntos para evitar saltos si una escritura falla.
    const nextSeq = (site.assetSeq ?? 0) + 1;
    const fixedAssetId = `${prefix}-${String(nextSeq).padStart(3, '0')}`;
    const now = Date.now();

    tx.update(siteRef, {
      assetSeq: nextSeq,
      updatedAt: now,
      updatedByUid: resolvedActorUid,
    });
    tx.set(assetRef, {
      ...data,
      fixedAssetId,
      createdAt: now,
      createdByUid: resolvedActorUid,
    });

    return assetRef;
  });
};

export const updateAsset = (id: string, data: Partial<Asset>, actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  return updateDoc(doc(db, 'assets', id), { ...data, updatedAt: Date.now(), updatedByUid: resolvedActorUid });
};

export const updateAssetAssignment = (id: string, assignment: Assignment, actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  return updateDoc(doc(db, 'assets', id), {
    currentAssignment: assignment,
    updatedAt: Date.now(),
    updatedByUid: resolvedActorUid,
  });
};

export const decommissionAsset = async (id: string, reason: string, actorUid?: string) => {
  const normalizedReason = reason.trim();
  if (!normalizedReason) {
    throw new Error('El motivo de baja es obligatorio.');
  }

  const now = Date.now();
  const resolvedActorUid = resolveActorUid(actorUid);

  return updateDoc(doc(db, 'assets', id), {
    status: 'baja',
    currentAssignment: null,
    decommissionReason: normalizedReason,
    decommissionedAt: now,
    decommissionedByUid: resolvedActorUid,
    updatedAt: now,
    updatedByUid: resolvedActorUid,
  });
};

export const moveAssetToSite = async (assetId: string, newSiteId: string, actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  const assetRef = doc(db, 'assets', assetId);
  const siteRef = doc(db, 'sites', newSiteId);

  return runTransaction(db, async (tx) => {
    const assetSnap = await tx.get(assetRef);
    if (!assetSnap.exists()) {
      throw new Error('Activo no encontrado.');
    }
    const asset = assetSnap.data() as Partial<Asset>;
    const currentSiteId = String(asset.siteId || '');
    if (!newSiteId || newSiteId === currentSiteId) {
      return { changed: false, fixedAssetId: String(asset.fixedAssetId || ''), siteId: currentSiteId };
    }

    const siteSnap = await tx.get(siteRef);
    if (!siteSnap.exists()) {
      throw new Error('Sede no encontrada.');
    }
    const site = siteSnap.data() as Partial<Site> & { assetSeq?: number };
    const prefix = String(site.prefix || 'GEN');
    
    const nextSeq = (site.assetSeq ?? 0) + 1;
    const now = Date.now();
    tx.update(siteRef, {
      assetSeq: nextSeq,
      updatedAt: now,
      updatedByUid: resolvedActorUid,
    });

    const newFixedAssetId = `${prefix}-${String(nextSeq).padStart(3, '0')}`;
    const prevFixedAssetId = String(asset.fixedAssetId || '').trim();
    const prevList = Array.isArray((asset as any).previousFixedAssetIds) ? ((asset as any).previousFixedAssetIds as string[]) : [];
    const nextPrevList = prevFixedAssetId
      ? [...prevList.filter((x) => x !== prevFixedAssetId), prevFixedAssetId].slice(-10)
      : prevList;

    tx.update(assetRef, {
      siteId: newSiteId,
      fixedAssetId: newFixedAssetId,
      previousFixedAssetIds: nextPrevList,
      movedAt: now,
      movedFromSiteId: currentSiteId || null,
      updatedAt: now,
      updatedByUid: resolvedActorUid,
    } as any);

    return { changed: true, fixedAssetId: newFixedAssetId, siteId: newSiteId };
  });
};

// ACTIVITIES
export const getActivities = async (filters?: QueryFilters) => {
  try {
    const access = await getAccessContext();
    if (!access.active || (!access.global && access.siteIds.length === 0)) return [];

    const constraints = access.global
      ? [orderBy('date', 'desc')]
      : [where('siteId', 'in', access.siteIds)];
    const q = query(collection(db, 'activities'), ...constraints);
    const snap = await getDocs(q);
    const result = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Activity))
      .filter((item) => !item.isDeleted)
      .filter((item) => {
        if (filters?.siteId && item.siteId !== filters.siteId) return false;
        if (filters?.startDate && item.date < filters.startDate) return false;
        if (filters?.endDate && item.date > filters.endDate) return false;
        if (filters?.assetId && item.assetId !== filters.assetId) return false;
        return true;
      });
    return result.sort((a, b) => b.date.localeCompare(a.date));
  } catch (error) {
    console.error('Error fetching activities:', error);
    return [];
  }
};

export const addActivity = (data: Omit<Activity, 'id'>, actorUid?: string) => addDoc(collection(db, 'activities'), { ...data, createdAt: Date.now(), createdByUid: actorUid });
export const updateActivity = (id: string, data: Partial<Activity>, actorUid?: string) => updateDoc(doc(db, 'activities', id), { ...activityUpdateData(data), updatedAt: Date.now(), updatedByUid: actorUid });

// SUPPLIERS
export const getSuppliers = () => fetchCollection<Supplier>('suppliers');
export const addSupplier = (data: Omit<Supplier, 'id'>, actorUid?: string) => addDoc(collection(db, 'suppliers'), { ...data, createdAt: Date.now(), createdByUid: actorUid });
export const updateSupplier = (id: string, data: Partial<Supplier>, actorUid?: string) => updateDoc(doc(db, 'suppliers', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });

// Google One: un documento por correo normalizado evita duplicar cuentas.
export const getGoogleOneAccounts = async () => (await fetchCollection<GoogleOneAccount>('googleOneAccounts'))
  .sort((a, b) => a.accountEmail.localeCompare(b.accountEmail));

export const addGoogleOneAccount = async (
  data: Omit<GoogleOneAccount, 'id' | 'createdAt' | 'createdByUid' | 'updatedAt' | 'updatedByUid' | 'monthlyPrice'> & { monthlyPrice: number },
  actorUid?: string,
) => {
  const uid = resolveActorUid(actorUid);
  const accountEmail = data.accountEmail.trim().toLowerCase();
  const accountRef = doc(db, 'googleOneAccounts', accountEmail);
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(accountRef);
    if (existing.exists()) throw new Error('Ya existe un registro para esa cuenta de Google.');
    transaction.set(accountRef, { ...data, accountEmail, createdAt: Date.now(), createdByUid: uid });
  });
  return { id: accountEmail };
};

export const updateGoogleOneAccount = async (
  id: string,
  data: Partial<Omit<GoogleOneAccount, 'id' | 'accountEmail' | 'createdAt' | 'createdByUid' | 'updatedAt' | 'updatedByUid'>>,
  actorUid?: string,
) => {
  const uid = resolveActorUid(actorUid);
  return updateDoc(doc(db, 'googleOneAccounts', id), { ...data, updatedAt: Date.now(), updatedByUid: uid });
};

// Contratos de proveedores: los datos y cada PDF se guardan en documentos separados.
export const getSupplierContracts = () => fetchCollection<SupplierContract>('contracts');

export const getSupplierContractDocuments = async (contractId: string): Promise<SupplierContractDocument[]> => {
  const snapshot = await getDocs(collection(db, 'contracts', contractId, 'documents'));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() } as SupplierContractDocument))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
};

export const addSupplierContract = async (
  data: Omit<SupplierContract, 'id' | 'createdAt' | 'createdByUid' | 'updatedAt' | 'updatedByUid'>,
  actorUid?: string,
) => {
  const uid = resolveActorUid(actorUid);
  return addDoc(collection(db, 'contracts'), { ...data, createdAt: Date.now(), createdByUid: uid });
};

export const updateSupplierContract = async (id: string, data: Partial<SupplierContract>, actorUid?: string) => {
  const uid = resolveActorUid(actorUid);
  const { id: _id, createdAt: _createdAt, createdByUid: _createdByUid, ...changes } = data;
  return updateDoc(doc(db, 'contracts', id), { ...changes, updatedAt: Date.now(), updatedByUid: uid });
};

export const createSupplierContractDocumentId = (contractId: string) =>
  `${doc(collection(db, 'contracts', contractId, 'documents')).id}.pdf`;

export const addSupplierContractDocument = async (
  contractId: string,
  documentId: string,
  data: Omit<SupplierContractDocument, 'id' | 'contractId' | 'createdAt' | 'createdByUid'>,
  makeCurrentSignedContract = false,
  actorUid?: string,
) => {
  const uid = resolveActorUid(actorUid);
  if (data.kind === 'renewal'
    && (!data.renewalStartDate || !data.renewalEndDate || data.renewalEndDate < data.renewalStartDate)) {
    throw new Error('Indica un período de vigencia válido para la renovación.');
  }
  const contractRef = doc(db, 'contracts', contractId);
  const documentRef = doc(db, 'contracts', contractId, 'documents', documentId);
  const now = Date.now();

  return runTransaction(db, async (transaction) => {
    const contractSnapshot = await transaction.get(contractRef);
    if (!contractSnapshot.exists()) throw new Error('El contrato ya no existe. Actualiza la lista e inténtalo de nuevo.');
    transaction.set(documentRef, {
      ...data,
      contractId,
      createdAt: now,
      createdByUid: uid,
    });
    const contractData = contractSnapshot.data();
    const contractChanges: Record<string, unknown> = {};
    if (makeCurrentSignedContract) {
      contractChanges.currentSignedDocumentId = documentId;
    }
    if (data.kind === 'renewal' && data.renewalStartDate && data.renewalEndDate) {
      const currentRenewalId = contractData.currentRenewalDocumentId || '';
      const currentStartDate = contractData.renewalStartDate || '';
      const currentEndDate = contractData.renewalEndDate || '';
      const isLaterRenewal = !currentRenewalId
        || data.renewalStartDate > currentStartDate
        || (data.renewalStartDate === currentStartDate && data.renewalEndDate >= currentEndDate);
      if (isLaterRenewal) {
        contractChanges.currentRenewalDocumentId = documentId;
        contractChanges.renewalStartDate = data.renewalStartDate;
        contractChanges.renewalEndDate = data.renewalEndDate;
      }
    }
    if (Object.keys(contractChanges).length > 0) {
      transaction.update(contractRef, {
        ...contractChanges,
        updatedAt: now,
        updatedByUid: uid,
      });
    }
  });
};

export const updateSupplierContractRenewalPeriod = async (
  contractId: string,
  documentId: string,
  renewalStartDate: string,
  renewalEndDate: string,
  actorUid?: string,
) => {
  const uid = resolveActorUid(actorUid);
  if (!renewalStartDate || !renewalEndDate || renewalEndDate < renewalStartDate) {
    throw new Error('Indica un período de vigencia válido para la renovación.');
  }
  const contractRef = doc(db, 'contracts', contractId);
  const documentRef = doc(db, 'contracts', contractId, 'documents', documentId);
  const now = Date.now();

  return runTransaction(db, async (transaction) => {
    const [contractSnapshot, documentSnapshot] = await Promise.all([
      transaction.get(contractRef),
      transaction.get(documentRef),
    ]);
    if (!contractSnapshot.exists() || !documentSnapshot.exists()) {
      throw new Error('No se encontró el contrato o el documento de renovación. Actualiza la página e inténtalo de nuevo.');
    }
    if (documentSnapshot.data().kind !== 'renewal') {
      throw new Error('Solo se puede asignar vigencia a un documento de tipo renovación.');
    }

    transaction.update(documentRef, {
      renewalStartDate,
      renewalEndDate,
      updatedAt: now,
      updatedByUid: uid,
    });

    const contractData = contractSnapshot.data();
    const currentRenewalId = contractData.currentRenewalDocumentId || '';
    const currentStartDate = contractData.renewalStartDate || '';
    const currentEndDate = contractData.renewalEndDate || '';
    const isCurrentRenewal = currentRenewalId === documentId;
    const isLaterRenewal = !currentRenewalId
      || renewalStartDate > currentStartDate
      || (renewalStartDate === currentStartDate && renewalEndDate >= currentEndDate);
    if (isCurrentRenewal || isLaterRenewal) {
      transaction.update(contractRef, {
        currentRenewalDocumentId: documentId,
        renewalStartDate,
        renewalEndDate,
        updatedAt: now,
        updatedByUid: uid,
      });
    }
  });
};

// INVOICES
export const getInvoices = async (filters?: QueryFilters) => {
  const all = await fetchCollection<Invoice>('invoices', 'siteId');
  return all.map((item) => ({
    ...item,
    // A partir de este flujo, un pago se considera verificado solo si tiene comprobante.
    // Los registros previos sin soporte se presentan como pendientes para revisión.
    status: getInvoicePaymentReceipts(item).some((receipt) => receipt.url) ? 'paid' as const : 'pending' as const,
  })).filter((item) => {
    if (filters?.siteId && item.siteId !== filters.siteId) return false;
    if (filters?.startDate && item.date < filters.startDate) return false;
    if (filters?.endDate && item.date > filters.endDate) return false;
    if (filters?.supplierId && item.supplierId !== filters.supplierId) return false;
    if (filters?.status && item.status !== filters.status) return false;
    return true;
  });
};
export const addInvoice = async (data: Omit<Invoice, 'id'>, actorUid?: string) => {
  const finalData = { ...data, status: data.status ?? 'pending', createdAt: Date.now(), createdByUid: actorUid };
  return addDoc(collection(db, 'invoices'), finalData);
};

export const updateInvoice = (id: string, data: Partial<Invoice>, actorUid?: string) =>
  updateDoc(doc(db, 'invoices', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });
export const deleteInvoice = (id: string, actorUid?: string) => {
  const now = Date.now();
  return updateDoc(doc(db, 'invoices', id), {
    isDeleted: true,
    deletedAt: now,
    deletedByUid: actorUid,
    updatedAt: now,
    updatedByUid: actorUid,
  });
};

export const bulkDecommissionAssetsForSite = async (siteId: string, assetIds: string[], actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  const now = Date.now();
  const reason = 'Baja masiva de equipos en bodega';

  return runTransaction(db, async (tx) => {
    const refs = assetIds.map((id) => doc(db, 'assets', id));
    const snapshots = [];

    for (const ref of refs) {
      snapshots.push(await tx.get(ref));
    }

    snapshots.forEach((snap, index) => {
      if (!snap.exists()) {
        throw new Error('Uno de los activos seleccionados no existe.');
      }

      const asset = snap.data() as Partial<Asset>;
      if (asset.siteId !== siteId || asset.status !== 'bodega') {
        throw new Error('Solo se pueden dar de baja activos en bodega de la sede seleccionada.');
      }

      tx.update(refs[index], {
        status: 'baja',
        currentAssignment: null,
        decommissionReason: reason,
        decommissionedAt: now,
        decommissionedByUid: resolvedActorUid,
        updatedByUid: resolvedActorUid,
        updatedAt: now,
      });
    });
  });
};

// QUOTES (Cotizaciones)
export const getQuotes = async () => {
  try {
    const access = await getAccessContext();
    if (!access.active || (!access.global && access.siteIds.length === 0)) return [];
    const constraints = access.global
      ? [orderBy('date', 'desc')]
      : [where('siteId', 'in', access.siteIds)];
    const q = query(collection(db, 'quotes'), ...constraints);
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Quote))
      .filter(x => !x.isDeleted)
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (error) {
    console.error('Error fetching quotes:', error);
    return [];
  }
};

export const addQuote = (data: Omit<Quote, 'id'>, actorUid?: string) => addDoc(collection(db, 'quotes'), { ...data, createdAt: Date.now(), createdByUid: actorUid });
export const updateQuote = (id: string, data: Partial<Quote>, actorUid?: string) => updateDoc(doc(db, 'quotes', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });
export const deleteQuote = (id: string, actorUid?: string) => {
  const now = Date.now();
  return updateDoc(doc(db, 'quotes', id), {
    isDeleted: true,
    deletedAt: now,
    deletedByUid: actorUid,
    updatedAt: now,
    updatedByUid: actorUid,
  });
};

// ACTS (Actas)
export const getActTemplates = async () => {
  try {
    const access = await getAccessContext();
    if (!access.active) return [];
    const snap = await getDocs(collection(db, 'actTemplates'));
    return snap.docs
      .map((item) => ({ id: item.id, ...item.data() } as ActTemplate))
      .sort((a, b) => a.companyName.localeCompare(b.companyName));
  } catch (error) {
    console.error('Error fetching act templates:', error);
    return [];
  }
};

export const upsertActTemplate = async (id: string, data: Partial<ActTemplate>, actorUid?: string) => {
  const resolvedActorUid = resolveActorUid(actorUid);
  const now = Date.now();
  const reference = doc(db, 'actTemplates', id);
  const existing = await getDoc(reference);
  const payload = {
    ...data,
    id,
    updatedAt: now,
    updatedByUid: resolvedActorUid,
    ...(existing.exists() ? {} : { createdAt: now, createdByUid: resolvedActorUid }),
  };
  await setDoc(reference, payload, { merge: true });
};

export const getActs = async (options: { requireServer?: boolean } = {}) => {
  try {
    const access = await getAccessContext();
    if (!access.active || (!access.global && access.siteIds.length === 0)) {
      if (options.requireServer) throw new Error('No se pudo verificar el acceso a las actas.');
      return [];
    }
    const constraints = access.global
      ? (options.requireServer ? [] : [orderBy('createdAt', 'desc')])
      : [where('siteId', 'in', access.siteIds)];
    const q = query(collection(db, 'acts'), ...constraints);
    const snap = options.requireServer ? await getDocsFromServer(q) : await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Act))
      .filter(x => !x.isDeleted)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  } catch (error) {
    console.error('Error fetching acts:', error);
    if (options.requireServer) throw error;
    return [];
  }
};

export const addAct = (data: Omit<Act, 'id'>, actorUid?: string) => {
  const uid = resolveActorUid(actorUid);
  return addDoc(collection(db, 'acts'), { ...data, createdAt: Date.now(), createdByUid: uid });
};
export const updateAct = (id: string, data: Partial<Act>, actorUid?: string) => updateDoc(doc(db, 'acts', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });

export const voidAct = async (act: Act, reason: string, actorUid?: string) => {
  const uid = resolveActorUid(actorUid);
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 5 || trimmedReason.length > 500) {
    throw new Error('Indica un motivo de entre 5 y 500 caracteres.');
  }
  const ref = doc(db, 'acts', act.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('El acta ya no existe. Actualiza la lista.');
    const current = snapshot.data() as Act;
    if (!['draft', 'issued'].includes(current.status) || current.signedPdf || current.signatureMethod || current.isDeleted) {
      throw new Error('El acta ya no se puede anular. Actualiza la lista.');
    }
    if (current.status !== act.status || current.siteId !== act.siteId || current.assetId !== act.assetId
        || (current.contentRevision ?? 1) !== (act.contentRevision ?? 1)) {
      throw new Error('El acta cambió desde que abriste la anulación. Actualiza la lista y vuelve a intentarlo.');
    }
    transaction.update(ref, { status: 'void', voidReason: trimmedReason, voidedAt: serverTimestamp(),
      voidedByUid: uid, updatedAt: Date.now(), updatedByUid: uid });
  });
};
export type ActSerialChange = { before: string; after: string; expectedStatus: 'draft' | 'issued'; expectedRevision: number };

export const compareActSerialWithInventory = async (act: Act): Promise<ActSerialChange> => {
  const currentSnapshot = await getDocFromServer(doc(db, 'acts', act.id));
  if (!currentSnapshot.exists()) throw new Error('El acta ya no existe. Actualiza la lista.');
  const current = currentSnapshot.data() as Act;
  if (!['draft', 'issued'].includes(current.status) || current.signedPdf || current.signatureMethod) {
    throw new Error('El acta ya no se puede corregir. Actualiza la lista.');
  }
  if (current.assetId !== act.assetId || current.siteId !== act.siteId || current.status !== act.status
      || (current.contentRevision ?? 1) !== (act.contentRevision ?? 1) || current.assetSnapshot?.serial !== act.assetSnapshot?.serial) {
    throw new Error('El acta cambió desde que se abrió. Cierra el formulario y vuelve a abrirla.');
  }
  const assetSnapshot = await getDocFromServer(doc(db, 'assets', current.assetId));
  if (!assetSnapshot.exists()) throw new Error('No se encontró el equipo vinculado en Inventario.');
  const asset = assetSnapshot.data() as Asset;
  if (asset.isDeleted || asset.siteId !== current.siteId) throw new Error('El equipo ya no está disponible en la sede de esta acta.');
  if (typeof asset.serial !== 'string' || !asset.serial.trim() || asset.serial.length > 150) {
    throw new Error('El serial en Inventario no es válido. Corrígelo antes de continuar.');
  }
  if (typeof current.assetSnapshot?.serial !== 'string') throw new Error('El acta no tiene un serial anterior válido; requiere revisión.');
  return { before: current.assetSnapshot.serial, after: asset.serial,
    expectedStatus: current.status as 'draft' | 'issued', expectedRevision: current.contentRevision ?? 1 };
};

export const updateActContent = async (
  id: string,
  data: Pick<Act, 'recipient' | 'observations' | 'documentDetails'> | null,
  reason: string,
  actorUid?: string,
  serialChange?: ActSerialChange,
) => {
  if ((serialChange && data) || (!serialChange && !data)) throw new Error('La corrección de serial debe guardarse por separado.');
  const resolvedActorUid = resolveActorUid(actorUid);
  const actRef = doc(db, 'acts', id);
  const revisionRef = doc(collection(db, 'acts', id, 'revisions'));
  const editReason = reason.trim() || 'Edición de borrador';

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(actRef);
    if (!snapshot.exists()) throw new Error('El acta ya no existe. Actualiza la lista e inténtalo de nuevo.');

    const current = { id, ...snapshot.data() } as Act;
    if (!['draft', 'issued'].includes(current.status)) {
      throw new Error('Solo se pueden editar actas en borrador o emitidas que aún no estén firmadas.');
    }
    if (current.signedPdf || current.signatureMethod) {
      throw new Error('El acta ya tiene una firma y no se puede modificar.');
    }
    if (current.status === 'issued' && editReason.length < 5) {
      throw new Error('Indique un motivo de al menos 5 caracteres para corregir el acta emitida.');
    }
    if (serialChange) {
      if (current.status !== serialChange.expectedStatus || (current.contentRevision ?? 1) !== serialChange.expectedRevision
          || current.assetSnapshot?.serial !== serialChange.before || serialChange.before === serialChange.after) {
        throw new Error('El acta cambió. Cierra y vuelve a abrir el formulario antes de comparar el serial.');
      }
      const assetSnapshot = await transaction.get(doc(db, 'assets', current.assetId));
      const asset = assetSnapshot.exists() ? assetSnapshot.data() as Asset : null;
      if (!asset || asset.isDeleted || asset.siteId !== current.siteId || typeof asset.serial !== 'string'
          || !asset.serial.trim() || asset.serial.length > 150 || asset.serial !== serialChange.after) {
        throw new Error('El serial o la sede del equipo cambió en Inventario. Compara el serial nuevamente.');
      }
    }

    const now = Date.now();
    const revision = (current.contentRevision || 1) + 1;
    const before = {
      recipient: current.recipient,
      observations: current.observations || '',
      documentDetails: current.documentDetails || {},
    };
    const after = data ? {
      recipient: data.recipient,
      observations: data.observations || '',
      documentDetails: data.documentDetails || {},
    } : before;
    if (stableJson(before) === stableJson(after) && !serialChange) {
      throw new Error('No hay cambios por guardar. Modifica algún dato antes de guardar.');
    }
    const update: Record<string, unknown> = {
      ...(serialChange ? {} : after),
      contentRevision: revision,
      lastEditId: revisionRef.id,
      lastEditedAt: now,
      lastEditedByUid: resolvedActorUid,
      lastEditReason: editReason,
      updatedAt: now,
      updatedByUid: resolvedActorUid,
    };
    if (serialChange) update.assetSnapshot = { ...current.assetSnapshot, serial: serialChange.after };

    if (current.status === 'issued') {
      Object.assign(update, {
        status: 'draft',
        issuedAt: deleteField(),
        generatedPdf: null,
        pdfUrl: null,
        pdfPath: null,
        pdfName: null,
        pdfContentType: null,
        pdfSize: null,
      });
    }

    transaction.update(actRef, update);
    transaction.set(revisionRef, {
      actId: id,
      revision,
      reason: editReason,
      fromStatus: current.status,
      toStatus: current.status === 'issued' ? 'draft' : current.status,
      ...(serialChange ? { kind: 'asset_serial', serialChange: { before: serialChange.before, after: serialChange.after } } : { before, after }),
      createdAt: now,
      createdByUid: resolvedActorUid,
    });
    return revision;
  });
};
export const deleteAct = (id: string, actorUid?: string) => {
  const now = Date.now();
  return updateDoc(doc(db, 'acts', id), {
    isDeleted: true,
    deletedAt: now,
    deletedByUid: actorUid,
    updatedAt: now,
    updatedByUid: actorUid,
  });
};

// MAINTENANCES
export const getMaintenances = async (filters?: QueryFilters) => {
  const all = await fetchCollection<Maintenance>('maintenances', 'siteId');
  return all.filter((item) => {
    if (filters?.siteId && item.siteId !== filters.siteId) return false;
    if (filters?.startDate && item.scheduledDate && item.scheduledDate < filters.startDate) return false;
    if (filters?.endDate && item.scheduledDate && item.scheduledDate > filters.endDate) return false;
    if (filters?.assetId && item.assetId !== filters.assetId) return false;
    if (filters?.status && item.status !== filters.status) return false;
    return true;
  });
};
export const addMaintenance = (data: Omit<Maintenance, 'id'>, actorUid?: string) => addDoc(collection(db, 'maintenances'), { ...data, createdAt: Date.now(), createdByUid: actorUid });
export const updateMaintenance = (id: string, data: Partial<Maintenance>, actorUid?: string) => updateDoc(doc(db, 'maintenances', id), { ...data, updatedAt: Date.now(), updatedByUid: actorUid });
export const softDeleteMaintenance = (id: string, actorUid?: string) => {
  const now = Date.now();
  return updateDoc(doc(db, 'maintenances', id), {
    isDeleted: true,
    deletedAt: now,
    deletedByUid: actorUid,
    updatedAt: now,
    updatedByUid: actorUid,
  });
};
