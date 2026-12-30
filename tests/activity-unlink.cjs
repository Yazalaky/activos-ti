// Solo emulador: firebase emulators:exec --project demo-activity-unlink --only firestore 'node --experimental-strip-types tests/activity-unlink.cjs'
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
if (process.env.GCLOUD_PROJECT !== 'demo-activity-unlink' || !process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Esta prueba requiere exclusivamente el emulador demo-activity-unlink.');
}
const root = path.resolve(__dirname, '..');
const adminRequire = createRequire(path.join(root, 'functions/index.js'));
const { initializeApp: initAdmin } = adminRequire('firebase-admin/app');
const { getFirestore: adminFirestore } = adminRequire('firebase-admin/firestore');
let initializeApp, deleteApp, getFirestore, connectFirestoreEmulator, doc, getDoc, updateDoc, terminate;
initAdmin({ projectId: 'demo-activity-unlink' });
const adminDb = adminFirestore();
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const clients = [];
function client(uid) {
  const app = initializeApp({ projectId: 'demo-activity-unlink', apiKey: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  clients.push({ app, db });
  return db;
}
async function main() {
  ({ initializeApp, deleteApp } = await import('firebase/app'));
  ({ getFirestore, connectFirestoreEmulator, doc, getDoc, updateDoc, terminate } = await import('firebase/firestore'));
  const { activityUpdateData } = await import('../utils/activityUpdate.ts');
  const activity = { date: '2026-02-23', techName: 'Técnico ficticio', siteId: 'site-a',
    description: 'Actividad histórica ficticia', type: 'Requerimiento', priority: 'alta',
    assetId: 'asset-a', createdAt: 100, createdByUid: 'other' };
  await Promise.all([
    adminDb.doc('users/admin').set({ role: 'admin', active: true, accessScope: 'global' }),
    adminDb.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site-a'] }),
    adminDb.doc('users/other-tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site-b'] }),
    adminDb.doc('users/auditor').set({ role: 'auditor', active: true, accessScope: 'global' }),
    adminDb.doc('sites/site-a').set({ name: 'A' }), adminDb.doc('sites/site-b').set({ name: 'B' }),
    adminDb.doc('assets/asset-a').set({ siteId: 'site-a', status: 'baja' }),
    adminDb.doc('assets/asset-b').set({ siteId: 'site-a', status: 'asignado' }),
    adminDb.doc('activities/a').set(activity), adminDb.doc('activities/b').set(activity),
    adminDb.doc('activities/c').set(activity),
  ]);
  const admin = client('admin'); const tech = client('tech');
  const otherTech = client('other-tech'); const auditor = client('auditor');
  const ref = doc(admin, 'activities', 'a');
  // La actualización anterior conservaba assetId y fallaba al cambiar de sede.
  await assert.rejects(() => updateDoc(ref, { siteId: 'site-b', updatedAt: 101, updatedByUid: 'admin' }),
    (e) => e.code === 'permission-denied');
  await updateDoc(ref, { ...activityUpdateData({ assetId: '' }), updatedAt: 102, updatedByUid: 'admin' });
  let saved = (await getDoc(ref)).data();
  assert.equal('assetId' in saved, false);
  assert.equal(saved.siteId, 'site-a');
  assert.equal(saved.description, activity.description);
  assert.equal(saved.createdByUid, 'other');
  assert.equal(saved.createdAt, 100);
  await updateDoc(ref, { ...activityUpdateData({ assetId: 'asset-b' }), updatedAt: 103, updatedByUid: 'admin' });
  assert.equal((await getDoc(ref)).data().assetId, 'asset-b');
  await updateDoc(ref, { ...activityUpdateData({ description: 'Editada' }), updatedAt: 104, updatedByUid: 'admin' });
  assert.equal((await getDoc(ref)).data().assetId, 'asset-b');
  await assert.rejects(() => updateDoc(doc(otherTech, 'activities', 'b'),
    { ...activityUpdateData({ assetId: '' }), updatedAt: 105, updatedByUid: 'other-tech' }), (e) => e.code === 'permission-denied');
  await assert.rejects(() => updateDoc(doc(auditor, 'activities', 'b'),
    { ...activityUpdateData({ assetId: '' }), updatedAt: 105, updatedByUid: 'auditor' }), (e) => e.code === 'permission-denied');
  await assert.rejects(() => updateDoc(doc(tech, 'activities', 'c'),
    { ...activityUpdateData({ assetId: '', siteId: 'site-b' }), updatedAt: 105, updatedByUid: 'tech' }), (e) => e.code === 'permission-denied');
  await updateDoc(doc(tech, 'activities', 'b'), { ...activityUpdateData({ assetId: '' }), updatedAt: 106, updatedByUid: 'tech' });
  saved = (await getDoc(doc(tech, 'activities', 'b'))).data();
  assert.equal('assetId' in saved, false);
  assert.equal(saved.description, activity.description);
  await updateDoc(doc(admin, 'activities', 'c'),
    { ...activityUpdateData({ assetId: '', siteId: 'site-b' }), updatedAt: 107, updatedByUid: 'admin' });
  saved = (await getDoc(doc(admin, 'activities', 'c'))).data();
  assert.equal(saved.siteId, 'site-b');
  assert.equal('assetId' in saved, false);
  await Promise.all(clients.map(async ({ app, db }) => { await terminate(db); await deleteApp(app); }));
  console.log('PASS: desvinculación, cambio de activo, historial y permisos por sede');
}
main().then(() => process.exit(0)).catch((error) => { console.error('FAIL:', error); process.exit(1); });
