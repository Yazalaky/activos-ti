// Solo emulador: firebase emulators:exec --project demo-act-signatures --only firestore 'node tests/act-serial-sync.cjs'
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST) throw Error('Solo emulador');
const appRequire = createRequire(root + '/package.json');
const adminRequire = createRequire(root + '/functions/index.js');
const { initializeApp: initAdmin } = adminRequire('firebase-admin/app');
const { getFirestore: adminDb } = adminRequire('firebase-admin/firestore');
const { initializeApp, deleteApp } = appRequire('firebase/app');
const { getFirestore, connectFirestoreEmulator, doc, collection, runTransaction, deleteField, terminate } = appRequire('firebase/firestore');
initAdmin({ projectId: 'demo-act-signatures' }); const admin = adminDb();
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const clients = [];
function client(uid) {
  const app = initializeApp({ projectId: 'demo-act-signatures', apiKey: 'demo' }, uid);
  const db = getFirestore(app); connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  clients.push({ app, db }); return db;
}
const details = { deviceTypes: { desktop: false, laptop: true, printer: false, tablet: false, cellphone: false, other: false },
  standardSoftware: { office365: false, antivirus: false, adobeReader: false, sevenZip: false, chrome: false, mozilla: false },
  requestedSoftware: { tns: false, tipificador: false, progsalud: false, ccleaner: false, ipscan: false, anydesk: false },
  discountSources: { fees: false, salary: false, benefits: false }, blankDiscountSigners: true };
const act = (status = 'draft') => ({ assetId: 'asset', siteId: 'site', companyId: 'medicuc', templateId: 'medicuc',
  fixedAssetIdSnapshot: 'TEST-001', companyNitSnapshot: '123', assetSnapshot: { type: 'laptop', brand: 'Marca', model: 'Modelo', serial: 'SERIAL-ANTERIOR', ram: '8 GB' },
  recipient: { fullName: 'Persona ficticia', position: 'Auxiliar', documentNumber: '123' }, documentDetails: details,
  status, contentRevision: 1, createdAt: 100, createdByUid: 'admin', updatedAt: 100, updatedByUid: 'admin',
  ...(status === 'issued' ? { issuedAt: 100 } : {}), ...(status === 'signed' ? { signatureMethod: 'uploaded_pdf' } : {}) });

async function sync(db, uid, id, options = {}) {
  const ref = doc(db, 'acts', id); const revisionRef = doc(collection(db, 'acts', id, 'revisions'));
  return runTransaction(db, async tx => {
    const current = (await tx.get(ref)).data();
    const asset = (await tx.get(doc(db, 'assets', current.assetId))).data();
    const before = { recipient: current.recipient, observations: current.observations || '', documentDetails: current.documentDetails || {} };
    const after = { ...before };
    const serialChange = { before: options.oldSerial ?? current.assetSnapshot.serial, after: options.serial ?? asset.serial };
    const now = Date.now(); const rev = (current.contentRevision || 1) + 1; const reason = 'Corregir serial del equipo';
    const nextAsset = { ...current.assetSnapshot, serial: serialChange.after, ...(options.assetChanges || {}) };
    const update = { assetSnapshot: nextAsset, contentRevision: rev, lastEditId: revisionRef.id,
      lastEditedAt: now, lastEditedByUid: uid, lastEditReason: reason, updatedAt: now, updatedByUid: options.auditUid ?? uid,
      ...(current.status === 'issued' ? { status: 'draft', issuedAt: deleteField(), generatedPdf: null, pdfUrl: null, pdfPath: null, pdfName: null, pdfContentType: null, pdfSize: null } : {}),
      ...(options.otherChanges || {}) };
    tx.update(ref, update);
    if (!options.omitRevision) tx.set(revisionRef, { kind: options.revisionKind ?? 'asset_serial', actId: id, revision: rev, reason, fromStatus: current.status, toStatus: 'draft',
      createdAt: now, createdByUid: options.revisionUid ?? uid, ...(options.omitSerialAudit ? {} : { serialChange }) });
    return revisionRef.id;
  });
}

async function main() {
  await Promise.all([
    admin.doc('users/admin').set({ role: 'admin', active: true, accessScope: 'global' }),
    admin.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site'] }),
    admin.doc('users/denied').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['other'] }),
    admin.doc('sites/site').set({ name: 'Sede ficticia', companyId: 'medicuc' }),
    admin.doc('assets/asset').set({ siteId: 'site', serial: 'SERIAL-NUEVO' }),
  ]);
  const authorized = client('admin'); const tech = client('tech'); const denied = client('denied');
  for (const status of ['draft', 'issued']) {
    await admin.doc(`acts/valid-${status}`).set(act(status));
    const rev = await sync(authorized, 'admin', `valid-${status}`);
    const saved = (await admin.doc(`acts/valid-${status}`).get()).data();
    const audit = (await admin.doc(`acts/valid-${status}/revisions/${rev}`).get()).data();
    assert.equal(saved.assetSnapshot.serial, 'SERIAL-NUEVO'); assert.equal(saved.assetSnapshot.brand, 'Marca');
    assert.equal(saved.assetSnapshot.ram, '8 GB'); assert.equal(saved.status, 'draft');
    assert.deepEqual(audit.serialChange, { before: 'SERIAL-ANTERIOR', after: 'SERIAL-NUEVO' });
    assert.equal(audit.createdByUid, 'admin'); assert.equal(saved.contentRevision, 2);
    if (status === 'issued') assert.equal(saved.issuedAt, undefined);
  }
  const full = act('issued');
  full.documentDetails = { ...details, directorSnapshot: { fullName: 'Directora ficticia' }, deliveredByName: 'Sistemas ficticio',
    otherDeviceType: '', charger: 'N/A', mouse: 'N/A', monitor: 'N/A', license: 'Windows 11', keyboard: 'N/A',
    phoneSerial: 'N/A', phoneImei: 'N/A', otherSoftware: '', partyType: 'employee',
    discountAmountWords: 'Un millón de pesos', discountAmountValue: '1.000.000', discountSignatureCount: 2 };
  full.recipient = { ...full.recipient, fullName: 'Directora ficticia', email: 'persona@example.invalid', area: 'Área', phone: '123', extension: '1', networkUser: 'usuario' };
  await admin.doc('acts/full-tech').set(full);
  await sync(tech, 'tech', 'full-tech');
  assert.equal((await admin.doc('acts/full-tech').get()).data().assetSnapshot.serial, 'SERIAL-NUEVO');
  console.log('CHECK: borrador y emitida actualizan solo serial con historial');
  const rejects = async (id, options = {}, user = authorized, uid = 'admin', status = 'draft') => {
    await admin.doc(`acts/${id}`).set(act(status));
    await assert.rejects(() => sync(user, uid, id, options), error => error.code === 'permission-denied');
    assert.equal((await admin.doc(`acts/${id}`).get()).data().assetSnapshot.serial, 'SERIAL-ANTERIOR');
  };
  await rejects('forged-serial', { serial: 'FALSO' });
  await rejects('other-field', { assetChanges: { brand: 'CAMBIADO' } });
  await rejects('other-content', { otherChanges: { recipient: { fullName: 'Falsificado', position: 'Otro', documentNumber: '999' } } });
  await rejects('other-site', { otherChanges: { siteId: 'otra-sede' } });
  await rejects('forged-before', { oldSerial: 'FALSO' });
  await rejects('missing-audit', { omitSerialAudit: true });
  await rejects('wrong-revision-kind', { revisionKind: 'otra' });
  await rejects('missing-revision', { omitRevision: true });
  await rejects('wrong-auditor', { auditUid: 'otra-persona' });
  await rejects('wrong-revision-user', { revisionUid: 'otra-persona' });
  await rejects('wrong-site', {}, denied, 'denied');
  await rejects('signed', {}, authorized, 'admin', 'signed');
  await rejects('void', {}, authorized, 'admin', 'void');
  await admin.doc('assets/asset').update({ serial: 'SERIAL-MAS-RECIENTE' });
  await rejects('stale', { serial: 'SERIAL-NUEVO' });
  await admin.doc('assets/asset').update({ siteId: 'otra-sede' });
  await rejects('moved', { serial: 'SERIAL-MAS-RECIENTE' });
  await admin.doc('assets/asset').update({ siteId: 'site', isDeleted: true });
  await rejects('deleted-asset', { serial: 'SERIAL-MAS-RECIENTE' });
  console.log('PASS: bloqueo de cambios ajenos, falsificación, acceso, firma y serial obsoleto');
  await Promise.all(clients.map(async ({ app, db }) => { await terminate(db); await deleteApp(app); }));
}
main().then(() => process.exit(0)).catch(error => { console.error('FAIL:', error); process.exit(1); });
