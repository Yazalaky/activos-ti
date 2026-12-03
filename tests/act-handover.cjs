const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = require('node:path').resolve(__dirname, '..');
if (process.env.GCLOUD_PROJECT !== 'demo-act-signatures' || !process.env.FIRESTORE_EMULATOR_HOST) throw Error('Solo emulador');
const req = createRequire(root + '/functions/index.js');
req('firebase-admin/app').initializeApp({ projectId: 'demo-act-signatures' });
const db = req('firebase-admin/firestore').getFirestore();
const { createHandover } = require('../functions/actHandover');
const recipient = { fullName: 'Felipe ficticio', position: 'SIAU', documentNumber: '123' };
const request = (actId, extra = {}) => ({ actId, recipient, expectedAssetUpdatedAt: null, expectedSiteUpdatedAt: null, ...extra });
const details = { deviceTypes: { desktop: false, laptop: true, printer: false, tablet: false, cellphone: false, other: false },
  standardSoftware: { office365: false, antivirus: false, adobeReader: false, sevenZip: false, chrome: false, mozilla: false },
  requestedSoftware: { tns: false, tipificador: false, progsalud: false, ccleaner: false, ipscan: false, anydesk: false },
  discountSources: { fees: false, salary: false, benefits: false }, directorSnapshot: { fullName: 'Director anterior' }, deliveredByName: 'Usuario anterior', discountSignatureCount: 1 };
const asset = { siteId: 'site', fixedAssetId: 'TEST-001', status: 'asignado', type: 'laptop', brand: 'Marca', model: 'Modelo', serial: 'NUEVO', currentAssignment: { assignedToName: 'Juan ficticio', assignedToPosition: 'SIAU', assignedToResponsible: 'Sistemas', assignedAt: 1 } };
const original = { assetId: 'asset', siteId: 'site', status: 'signed', signedPdf: { path: 'firmado.pdf' }, companyId: 'medicuc', templateId: 'medicuc', companyNitSnapshot: '123', fixedAssetIdSnapshot: 'TEST-001', recipient: { fullName: 'Juan ficticio', position: 'SIAU' }, assetSnapshot: { serial: 'ANTERIOR' }, documentDetails: details, createdAt: 1 };
async function main() {
  await Promise.all([
    db.doc('users/tech').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['site'], name: 'Sistemas nuevo' }),
    db.doc('users/other').set({ role: 'tech', active: true, accessScope: 'sites', siteIds: ['other'], name: 'Otro' }),
    db.doc('users/auditor').set({ role: 'auditor', active: true, accessScope: 'global', name: 'Auditor' }),
    db.doc('assets/asset').set(asset), db.doc('acts/original').set(original),
    db.doc('sites/site').set({ companyId: 'medicuc', director: { fullName: 'Director vigente' } }),
  ]);
  for (const uid of ['other', 'auditor']) await assert.rejects(createHandover(db, uid, request('original')), e => e.code === 'permission-denied');
  await assert.rejects(createHandover(db, 'tech', request('original', { handoverDate: '2026-02-31' })), e => e.code === 'invalid-argument');
  await assert.rejects(createHandover(db, 'tech', request('original', { expectedAssetUpdatedAt: 123 })), e => e.code === 'failed-precondition');
  const { actId: id } = await createHandover(db, 'tech', request('original'));
  const draft = (await db.doc(`acts/${id}`).get()).data();
  if (process.env.HANDOVER_SAMPLE) require('node:fs').writeFileSync(process.env.HANDOVER_SAMPLE, JSON.stringify(draft));
  assert.equal(draft.status, 'draft');
  assert.equal(draft.previousActId, 'original');
  assert.equal(draft.assetSnapshot.serial, 'NUEVO');
  assert.equal(draft.documentDetails.directorSnapshot.fullName, 'Director vigente');
  assert.equal(draft.documentDetails.deliveredByName, 'Sistemas nuevo');
  assert.equal(draft.recipient.fullName, recipient.fullName);
  assert.equal(draft.handoverDate, null);
  assert.equal((await db.doc('assets/asset').get()).data().currentAssignment.assignedToName, recipient.fullName);
  assert.deepEqual((await db.doc('acts/original').get()).data(), original);
  assert.equal((await db.doc('actHandoverLocks/original').get()).data().assetId, 'asset');
  await assert.rejects(createHandover(db, 'tech', request('original')), e => e.code === 'failed-precondition');
  await db.doc(`acts/${id}`).update({ status: 'void' });
  const currentAsset = (await db.doc('assets/asset').get()).data();
  const retried = await createHandover(db, 'tech', request('original', { expectedAssetUpdatedAt: currentAsset.updatedAt }));
  assert.equal((await db.doc(`acts/${retried.actId}`).get()).data().status, 'draft');
  assert.deepEqual((await db.doc('acts/original').get()).data(), original);
  await db.doc('assets/shared').set({ ...asset, fixedAssetId: 'TEST-003' });
  await db.doc('acts/shared').set({ ...original, assetId: 'shared', documentDetails: { ...details, discountSignatureCount: 2 } });
  await assert.rejects(createHandover(db, 'tech', request('shared')), e => e.code === 'failed-precondition');
  await db.doc('assets/asset2').set({ ...asset, fixedAssetId: 'TEST-002' });
  await db.doc('acts/original2').set({ ...original, assetId: 'asset2', fixedAssetIdSnapshot: 'TEST-002' });
  const concurrent = await Promise.allSettled([createHandover(db, 'tech', request('original2')), createHandover(db, 'tech', request('original2'))]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(concurrent.filter(result => result.status === 'rejected').length, 1);
  assert.equal((await db.collection('acts').where('assetId', '==', 'asset2').get()).size, 2);
  console.log('PASS: relevo atómico, firma histórica, asignación, permisos y concurrencia');
}
main().then(() => process.exit(0)).catch(e => { console.error('FAIL:', e); process.exit(1); });
