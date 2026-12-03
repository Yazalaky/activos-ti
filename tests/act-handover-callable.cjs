const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw Error('Solo emuladores');
const ui = createRequire(root + '/package.json'), server = createRequire(root + '/functions/index.js');
server('firebase-admin/app').initializeApp({ projectId: 'demo-act-signatures' });
const db = server('firebase-admin/firestore').getFirestore();
const { initializeApp, deleteApp } = ui('firebase/app');
const { getAuth, connectAuthEmulator, signInAnonymously, signOut } = ui('firebase/auth');
const { getFunctions, connectFunctionsEmulator, httpsCallable } = ui('firebase/functions');
async function main() {
  const app = initializeApp({ projectId: 'demo-act-signatures', apiKey: 'demo' });
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  const uid = (await signInAnonymously(auth)).user.uid;
  const details = { deviceTypes: { desktop: false, laptop: true, printer: false, tablet: false, cellphone: false, other: false },
    standardSoftware: { office365: false, antivirus: false, adobeReader: false, sevenZip: false, chrome: false, mozilla: false },
    requestedSoftware: { tns: false, tipificador: false, progsalud: false, ccleaner: false, ipscan: false, anydesk: false },
    discountSources: { fees: false, salary: false, benefits: false }, directorSnapshot: { fullName: 'Director ficticio' } };
  await Promise.all([
    db.doc(`users/${uid}`).set({ role: 'tech', active: true, name: 'Sistemas ficticio', accessScope: 'sites', siteIds: ['site'] }),
    db.doc('sites/site').set({ companyId: 'medicuc', director: { fullName: 'Director ficticio' } }),
    db.doc('assets/asset').set({ siteId: 'site', fixedAssetId: 'TEST-001', status: 'asignado', type: 'laptop', brand: 'Marca', model: 'Modelo', serial: 'TEST', currentAssignment: { assignedToName: 'Anterior', assignedToPosition: 'Cargo', assignedToResponsible: 'Sistemas', assignedAt: 1 } }),
    db.doc('acts/original').set({ assetId: 'asset', siteId: 'site', status: 'signed', signedPdf: { path: 'firmado.pdf' }, companyId: 'medicuc', templateId: 'medicuc', companyNitSnapshot: '123', fixedAssetIdSnapshot: 'TEST-001', recipient: { fullName: 'Anterior', position: 'Cargo' }, documentDetails: details, createdAt: 1 }),
  ]);
  const call = httpsCallable(functions, 'changeActResponsibility');
  const response = await call({ actId: 'original', recipient: { fullName: 'Nuevo ficticio', position: 'Cargo', documentNumber: '123' }, expectedAssetUpdatedAt: null, expectedSiteUpdatedAt: null });
  assert.equal((await db.doc(`acts/${response.data.actId}`).get()).data().createdByUid, uid);
  await assert.rejects(() => call({ actId: 'original', recipient: { fullName: 'Otro', position: 'Cargo', documentNumber: '123' }, expectedAssetUpdatedAt: null, expectedSiteUpdatedAt: null }));
  await signOut(auth); await deleteApp(app);
  console.log('PASS: callable autenticada crea un solo borrador en emuladores');
}
main().then(() => process.exit(0)).catch(e => { console.error('FAIL:', e); process.exit(1); });
