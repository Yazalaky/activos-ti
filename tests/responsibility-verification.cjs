// Solo emulador Firestore con proyecto ficticio.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST) throw Error('Solo emulador');
const ui = createRequire(root + '/package.json');
const server = createRequire(root + '/functions/index.js');
server('firebase-admin/app').initializeApp({ projectId: 'demo-act-signatures' });
const admin = server('firebase-admin/firestore').getFirestore();
const { initializeApp, deleteApp } = ui('firebase/app');
const { getFirestore, connectFirestoreEmulator, doc, setDoc, serverTimestamp, terminate } = ui('firebase/firestore');
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const clients = [];
function client(uid) {
  const app = initializeApp({ projectId: 'demo-act-signatures', apiKey: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  clients.push({ app, db });
  return db;
}
async function main() {
  const assignment = { assignedToName: 'Nombre ficticio', assignedToPosition: 'Cargo', assignedToResponsible: 'Sistemas', assignedAt: 123 };
  await Promise.all([
    admin.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site'] }),
    admin.doc('users/other').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['other'] }),
    admin.doc('users/auditor').set({ role: 'auditor', active: true, accessScope: 'global' }),
    admin.doc('assets/asset').set({ siteId: 'site', status: 'asignado', currentAssignment: assignment }),
  ]);
  const tech = client('tech'), other = client('other'), auditor = client('auditor');
  const value = { siteId: 'site', assignment, verifiedAt: serverTimestamp(), verifiedByUid: 'tech' };
  await setDoc(doc(tech, 'responsibilityVerifications', 'asset'), value);
  const stored = (await admin.doc('responsibilityVerifications/asset').get()).data();
  assert.equal(stored.verifiedByUid, 'tech');
  assert.deepEqual(stored.assignment, assignment);
  assert.ok(stored.verifiedAt.toMillis() > 0);
  const denied = async (db, data) => assert.rejects(() => setDoc(doc(db, 'responsibilityVerifications', 'asset'), data), e => e.code === 'permission-denied');
  await denied(other, { ...value, verifiedByUid: 'other' });
  await denied(auditor, { ...value, verifiedByUid: 'auditor' });
  await denied(tech, { ...value, verifiedByUid: 'other' });
  await denied(tech, { ...value, verifiedAt: new Date(0) });
  await denied(tech, { ...value, assignment: { ...assignment, assignedToName: 'Falso' } });
  await admin.doc('assets/asset').update({ currentAssignment: { ...assignment, assignedToName: 'Nuevo responsable' } });
  await denied(tech, value);
  console.log('PASS: verificación con sede, usuario, hora servidor y asignación vigente');
  await Promise.all(clients.map(async ({ app, db }) => { await terminate(db); await deleteApp(app); }));
}
main().then(() => process.exit(0)).catch(error => { console.error('FAIL:', error); process.exit(1); });
