const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST) throw Error('Solo emulador');
const ui = createRequire(root + '/package.json'), server = createRequire(root + '/functions/index.js');
server('firebase-admin/app').initializeApp({ projectId: 'demo-act-signatures' });
const admin = server('firebase-admin/firestore').getFirestore();
const { initializeApp, deleteApp } = ui('firebase/app');
const { getFirestore, connectFirestoreEmulator, doc, updateDoc, terminate } = ui('firebase/firestore');
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const app = initializeApp({ projectId: 'demo-act-signatures', apiKey: 'demo' });
const db = getFirestore(app);
connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: 'tech', user_id: 'tech' } });
const pdf = (id, name) => ({ url: `https://example.invalid/${name}.pdf`, path: `acts/${id}/signed/${name}.pdf`, name: `${name}.pdf`, contentType: 'application/pdf', size: 100 });
const signed = id => ({ assetId: 'asset', siteId: 'site', companyId: 'medicuc', templateId: 'medicuc', fixedAssetIdSnapshot: 'TEST-001',
  assetSnapshot: { type: 'laptop', brand: 'Marca', model: 'Modelo', serial: 'TEST' }, recipient: { fullName: 'Persona', position: 'Cargo' },
  status: 'signed', signatureMethod: 'uploaded_pdf', signedAt: 100, signedByUid: 'tech', signedPdf: pdf(id, 'old'), createdAt: 100, createdByUid: 'tech', updatedAt: 100, updatedByUid: 'tech' });
async function main() {
  await Promise.all([admin.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'global' }),
    admin.doc('sites/site').set({ name: 'Sede', companyId: 'medicuc' }), admin.doc('assets/asset').set({ siteId: 'site' }),
    admin.doc('acts/normal').set(signed('normal')), admin.doc('acts/locked').set(signed('locked')),
    admin.doc('actHandoverLocks/locked').set({ assetId: 'asset', actId: 'locked' })]);
  const update = id => ({ signedPdf: pdf(id, 'new'), signedPdfHistory: [pdf(id, 'old')], updatedAt: Date.now(), updatedByUid: 'tech' });
  // La aplicación utiliza una función autenticada para el reemplazo; no depende de escritura directa.
  await assert.rejects(() => updateDoc(doc(db, 'acts', 'normal'), update('normal')), e => e.code === 'permission-denied');
  await assert.rejects(() => updateDoc(doc(db, 'acts', 'locked'), update('locked')), e => e.code === 'permission-denied');
  assert.equal((await admin.doc('acts/locked').get()).data().signedPdf.name, 'old.pdf');
  console.log('PASS: escritura directa de reemplazo rechazada y PDF histórico conservado');
  await terminate(db); await deleteApp(app);
}
main().then(() => process.exit(0)).catch(e => { console.error('FAIL:', e); process.exit(1); });
