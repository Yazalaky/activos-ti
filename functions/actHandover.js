const { HttpsError } = require('firebase-functions/v2/https');

const text = (value, label, max, required = false) => {
  if (typeof value !== 'string' && value != null) throw new HttpsError('invalid-argument', `${label} no es válido.`);
  const result = (value || '').trim();
  if ((required && !result) || result.length > max) throw new HttpsError('invalid-argument', `${label} no es válido.`);
  return result;
};

async function createHandover(db, uid, input) {
  if (!uid) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  const actId = text(input?.actId, 'El acta', 150, true);
  if (actId.includes('/')) throw new HttpsError('invalid-argument', 'El acta no es válida.');
  const recipient = {};
  for (const [key, label, max, required] of [['fullName', 'Nombre', 200, true], ['position', 'Cargo', 150, true],
    ['documentNumber', 'Documento', 80, true], ['email', 'Correo', 254, false], ['area', 'Área', 150, false],
    ['phone', 'Teléfono', 80, false], ['extension', 'Extensión', 30, false], ['networkUser', 'Usuario de red', 150, false]]) {
    const value = text(input?.recipient?.[key], label, max, required);
    if (value) recipient[key] = value;
  }
  if (recipient.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email)) throw new HttpsError('invalid-argument', 'El correo no es válido.');
  const handoverDate = text(input?.handoverDate, 'Fecha de entrega', 10);
  const parsedDate = new Date(`${handoverDate}T00:00:00Z`);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (handoverDate && (!/^\d{4}-\d{2}-\d{2}$/.test(handoverDate) || Number.isNaN(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== handoverDate || handoverDate > today)) {
    throw new HttpsError('invalid-argument', 'La fecha de entrega no es válida.');
  }
  const originalRef = db.collection('acts').doc(actId);
  const newRef = db.collection('acts').doc();
  return db.runTransaction(async tx => {
    const originalSnap = await tx.get(originalRef);
    const profileSnap = await tx.get(db.doc(`users/${uid}`));
    const profile = profileSnap.data();
    const original = originalSnap.data();
    if (!profile || profile.active === false || !['admin', 'tech'].includes(profile.role)) throw new HttpsError('permission-denied', 'No tienes permiso para cambiar responsables.');
    if (!original || original.isDeleted || original.status !== 'signed' || !original.assetId || !original.siteId || !original.signedPdf) throw new HttpsError('failed-precondition', 'El acta anterior debe estar firmada y tener un PDF firmado registrado.');
    if (profile.accessScope === 'sites' && (!Array.isArray(profile.siteIds) || !profile.siteIds.includes(original.siteId))) throw new HttpsError('permission-denied', 'No tienes acceso a la sede.');
    if (profile.accessScope && !['sites', 'global'].includes(profile.accessScope)) throw new HttpsError('permission-denied', 'Alcance de acceso inválido.');
    if ((original.documentDetails?.discountSignatureCount ?? 1) !== 1) throw new HttpsError('failed-precondition', 'Los equipos compartidos requieren un flujo separado.');
    const assetRef = db.collection('assets').doc(original.assetId);
    const assetSnap = await tx.get(assetRef);
    const siteSnap = await tx.get(db.collection('sites').doc(original.siteId));
    const historySnap = await tx.get(db.collection('acts').where('assetId', '==', original.assetId));
    const historyLockRef = db.collection('actHandoverLocks').doc(actId);
    const historyLock = await tx.get(historyLockRef);
    const asset = assetSnap.data(), site = siteSnap.data();
    if (!asset || asset.isDeleted || asset.status !== 'asignado' || asset.siteId !== original.siteId || !asset.currentAssignment) throw new HttpsError('failed-precondition', 'La asignación o sede del equipo cambió.');
    if (!site || site.isDeleted || site.companyId !== original.companyId) throw new HttpsError('failed-precondition', 'La empresa de la sede cambió y requiere revisión.');
    if (!Object.hasOwn(input, 'expectedAssetUpdatedAt') || !Object.hasOwn(input, 'expectedSiteUpdatedAt')
        || (asset.updatedAt ?? null) !== input.expectedAssetUpdatedAt || (site.updatedAt ?? null) !== input.expectedSiteUpdatedAt) {
      throw new HttpsError('failed-precondition', 'El equipo o la sede cambió. Actualiza el listado y revisa los datos antes de continuar.');
    }
    const active = historySnap.docs.map(d => ({ id: d.id, ...d.data() })).filter(a => !a.isDeleted && a.status !== 'void');
    const replaced = new Set(active.map(a => a.previousActId).filter(Boolean));
    const current = active.filter(a => !replaced.has(a.id));
    if (current.length !== 1 || current[0].id !== actId || current[0].status !== 'signed') throw new HttpsError('failed-precondition', 'Hay otra acta vigente o un cambio pendiente; revisa el historial antes de continuar.');
    const director = text(site.director?.fullName || original.documentDetails?.directorSnapshot?.fullName, 'Director de unidad', 200, true);
    const deliveredByName = text(profile.name, 'Nombre de quien entrega', 200, true);
    const oldDetails = original.documentDetails;
    if (!oldDetails || typeof oldDetails !== 'object' || Array.isArray(oldDetails)) throw new HttpsError('failed-precondition', 'El acta anterior requiere revisión manual.');
    for (const [key, fields] of Object.entries({ deviceTypes: ['desktop', 'laptop', 'printer', 'tablet', 'cellphone', 'other'],
      standardSoftware: ['office365', 'antivirus', 'adobeReader', 'sevenZip', 'chrome', 'mozilla'],
      requestedSoftware: ['tns', 'tipificador', 'progsalud', 'ccleaner', 'ipscan', 'anydesk'],
      discountSources: ['fees', 'salary', 'benefits'] })) {
      if (!oldDetails[key] || typeof oldDetails[key] !== 'object' || Array.isArray(oldDetails[key])
          || Object.keys(oldDetails[key]).length !== fields.length || fields.some(field => typeof oldDetails[key][field] !== 'boolean')) {
        throw new HttpsError('failed-precondition', 'El acta anterior necesita revisión de accesorios y condiciones antes del relevo.');
      }
    }
    const textLimits = { otherDeviceType: 100, charger: 100, mouse: 100, monitor: 150, license: 150, keyboard: 100,
      phoneSerial: 100, phoneImei: 100, otherSoftware: 1000, discountAmountWords: 300, discountAmountValue: 80 };
    const allowedDetails = new Set([...Object.keys(textLimits), 'deliveredByName', 'directorSnapshot', 'deviceTypes', 'standardSoftware',
      'requestedSoftware', 'discountSources', 'partyType', 'discountSignatureCount', 'blankDiscountSigners']);
    if (Object.keys(oldDetails).some(key => !allowedDetails.has(key))
        || Object.entries(textLimits).some(([key, max]) => oldDetails[key] != null && (typeof oldDetails[key] !== 'string' || oldDetails[key].length > max))
        || (oldDetails.partyType != null && !['employee', 'contractor'].includes(oldDetails.partyType))
        || (original.observations != null && (typeof original.observations !== 'string' || original.observations.length > 4000))) {
      throw new HttpsError('failed-precondition', 'El acta anterior tiene datos que requieren revisión manual antes del relevo.');
    }
    const snapshot = {};
    for (const [key, max, required] of [['type', 50, true], ['brand', 100, true], ['model', 150, true], ['serial', 150, true], ['processor', 150, false], ['ram', 100, false], ['storage', 100, false], ['os', 100, false]]) {
      const value = text(asset[key] == null ? '' : String(asset[key]), key, max, required);
      if (value) snapshot[key] = value;
    }
    if (!original.templateId || !original.companyNitSnapshot || !asset.fixedAssetId) throw new HttpsError('failed-precondition', 'Faltan datos de empresa o de inventario; revisa el acta anterior.');
    const now = Date.now();
    const details = { ...original.documentDetails, deliveredByName, directorSnapshot: { fullName: director }, blankDiscountSigners: true, discountSignatureCount: 1 };
    const draft = { assetId: original.assetId, siteId: original.siteId, companyId: original.companyId, templateId: original.templateId,
      ...(original.templateVersion ? { templateVersion: original.templateVersion } : {}), companyNitSnapshot: original.companyNitSnapshot,
      fixedAssetIdSnapshot: asset.fixedAssetId, assetSnapshot: snapshot, recipient, documentDetails: details,
      ...(original.observations ? { observations: original.observations } : {}), status: 'draft', contentRevision: 1,
      createdAt: now, createdByUid: uid, previousActId: actId, handoverRecordedAt: now, handoverDate: handoverDate || null };
    const currentAssignment = { assignedToName: recipient.fullName, assignedToPosition: recipient.position,
      assignedToDoc: recipient.documentNumber, assignedToResponsible: deliveredByName, assignedAt: now };
    tx.update(assetRef, { currentAssignment, updatedAt: now, updatedByUid: uid });
    tx.create(newRef, draft);
    if (!historyLock.exists) tx.create(historyLockRef, { actId, assetId: original.assetId, createdAt: now, createdByUid: uid });
    return { actId: newRef.id };
  });
}
module.exports = { createHandover };
