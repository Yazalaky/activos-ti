// Solo emulador: firebase emulators:exec --project demo-act-signatures --only firestore 'node tests/act-void.cjs'
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST) throw Error('Solo emulador');
const appRequire = createRequire(root + '/package.json');
const adminRequire = createRequire(root + '/functions/index.js');
const { initializeApp: initAdmin } = adminRequire('firebase-admin/app');
const { getFirestore: adminDb } = adminRequire('firebase-admin/firestore');
const { initializeApp, deleteApp } = appRequire('firebase/app');
const { getFirestore, connectFirestoreEmulator, doc, updateDoc, serverTimestamp, terminate } = appRequire('firebase/firestore');
initAdmin({ projectId: 'demo-act-signatures' });
const admin = adminDb();
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const clients = [];
function client(uid) {
  const app = initializeApp({ projectId: 'demo-act-signatures', apiKey: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  clients.push({ app, db });
  return db;
}
const act = (status = 'draft') => ({ assetId: 'asset', siteId: 'site', companyId: 'medicuc', templateId: 'medicuc',
  fixedAssetIdSnapshot: 'TEST-001', assetSnapshot: { type: 'laptop', brand: 'Marca', model: 'Modelo', serial: 'TEST' },
  recipient: { fullName: 'Persona ficticia', position: 'Auxiliar', documentNumber: '123' },
  status, contentRevision: 1, createdAt: 100, createdByUid: 'admin', updatedAt: 100, updatedByUid: 'admin',
  ...(status === 'issued' ? { issuedAt: 100 } : {}), ...(status === 'signed' ? { signatureMethod: 'uploaded_pdf' } : {}) });
const changes = (uid, extra = {}) => ({ status: 'void', voidReason: 'Datos incorrectos', voidedAt: serverTimestamp(),
  voidedByUid: uid, updatedAt: Date.now(), updatedByUid: uid, ...extra });
async function main() {
  await Promise.all([
    admin.doc('users/admin').set({ role: 'admin', active: true, accessScope: 'global' }),
    admin.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site'] }),
    admin.doc('users/other').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['other'] }),
    admin.doc('users/auditor').set({ role: 'auditor', active: true, accessScope: 'global' }),
    admin.doc('users/inactive').set({ role: 'tech', active: false, accessScope: 'global' }),
    admin.doc('sites/site').set({ name: 'Sede ficticia', companyId: 'medicuc' }),
    admin.doc('assets/asset').set({ siteId: 'site', serial: 'TEST' }),
  ]);
  const users = Object.fromEntries(['admin', 'tech', 'other', 'auditor', 'inactive'].map(uid => [uid, client(uid)]));
  for (const [uid, status] of [['admin', 'draft'], ['admin', 'issued'], ['tech', 'draft'], ['tech', 'issued']]) {
    const id = `${uid}-${status}`;
    await admin.doc(`acts/${id}`).set(act(status));
    await updateDoc(doc(users[uid], 'acts', id), changes(uid));
    const saved = (await admin.doc(`acts/${id}`).get()).data();
    assert.equal(saved.status, 'void');
    assert.equal(saved.voidedByUid, uid);
    assert.equal(saved.voidReason, 'Datos incorrectos');
    assert.ok(saved.voidedAt.toMillis() > 0);
    assert.equal(saved.assetId, 'asset');
    assert.equal(saved.recipient.fullName, 'Persona ficticia');
    await assert.rejects(() => updateDoc(doc(users[uid], 'acts', id), changes(uid)), e => e.code === 'permission-denied');
    await assert.rejects(() => updateDoc(doc(users[uid], 'acts', id), { status: 'draft', updatedAt: Date.now(), updatedByUid: uid }), e => e.code === 'permission-denied');
  }
  const fullAct = { ...act('issued'), pdfUrl: 'https://example.invalid/generated.pdf',
    generatedPdf: { url: 'https://example.invalid/generated.pdf', path: 'acts/full/generated/file.pdf', name: 'file.pdf', contentType: 'application/pdf', size: 42 },
    documentDetails: { directorSnapshot: { fullName: 'Directora ficticia' }, deliveredByName: 'Sistemas ficticio',
      charger: 'N/A', mouse: 'N/A', license: 'Windows 11', discountAmountValue: '1.000.000', discountSignatureCount: 2 } };
  await admin.doc('acts/full').set(fullAct);
  await updateDoc(doc(users.tech, 'acts', 'full'), changes('tech'));
  const savedFull = (await admin.doc('acts/full').get()).data();
  assert.deepEqual(savedFull.generatedPdf, fullAct.generatedPdf);
  assert.deepEqual(savedFull.documentDetails, fullAct.documentDetails);
  async function reject(id, uid, status = 'draft', overrides = {}, initial = {}) {
    await admin.doc(`acts/${id}`).set({ ...act(status), ...initial });
    await assert.rejects(() => updateDoc(doc(users[uid], 'acts', id), changes(uid, overrides)), e => e.code === 'permission-denied');
    assert.equal((await admin.doc(`acts/${id}`).get()).data().status, status);
  }
  await reject('other-site', 'other');
  await reject('auditor', 'auditor');
  await reject('inactive', 'inactive');
  await reject('signed', 'admin', 'signed');
  await reject('already-void', 'admin', 'void');
  await reject('signed-file', 'admin', 'issued', {}, { signedPdf: { path: 'example' } });
  await reject('deleted', 'admin', 'draft', {}, { isDeleted: true });
  await reject('short', 'tech', 'draft', { voidReason: 'mal' });
  await reject('empty', 'tech', 'draft', { voidReason: '     ' });
  await reject('wrong-author', 'tech', 'draft', { voidedByUid: 'admin' });
  await reject('wrong-updater', 'tech', 'draft', { updatedByUid: 'admin' });
  await reject('fake-time', 'tech', 'draft', { voidedAt: new Date(0) });
  await reject('other-content', 'tech', 'draft', { recipient: { fullName: 'Cambiado', position: 'Otro' } });
  await reject('legacy-pending', 'admin', 'issued', {}, { pdfUrl: 'https://example.invalid/old.pdf' });
  await admin.doc('acts/bypass').set(act('draft'));
  await assert.rejects(() => updateDoc(doc(users.admin, 'acts', 'bypass'), { status: 'void', updatedAt: Date.now(), updatedByUid: 'admin' }), e => e.code === 'permission-denied');
  console.log('PASS: anulaciones por rol y sede; auditoría, estado, firma y manipulaciones protegidas');
  await Promise.all(clients.map(async ({ app, db }) => { await terminate(db); await deleteApp(app); }));
}
main().then(() => process.exit(0)).catch(error => { console.error('FAIL:', error); process.exit(1); });
