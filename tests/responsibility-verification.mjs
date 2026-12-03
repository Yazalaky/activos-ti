import assert from 'node:assert/strict';
import { nextVerificationDate, responsibilityVerificationStatus } from '../utils/responsibilityVerification.ts';

const assignment = { assignedToName: 'Persona ficticia', assignedToPosition: 'Auxiliar', assignedAt: 1, assignedToResponsible: 'Sistemas' };
const asset = { id: 'a', siteId: 's', currentAssignment: assignment };
const record = { id: 'a', siteId: 's', assignment: { ...assignment }, verifiedAt: { toDate: () => new Date('2026-01-31T15:00:00Z') } };
assert.equal(nextVerificationDate(record.verifiedAt.toDate()), '2026-04-30');
assert.equal(responsibilityVerificationStatus(asset, record, new Date('2026-04-29T15:00:00Z')), 'current');
assert.equal(responsibilityVerificationStatus(asset, record, new Date('2026-04-30T15:00:00Z')), 'pending');
assert.equal(responsibilityVerificationStatus(asset, undefined), 'pending');
assert.equal(responsibilityVerificationStatus({ ...asset, siteId: 'otro' }, record), 'pending');
assert.equal(responsibilityVerificationStatus({ ...asset, currentAssignment: { ...assignment, assignedToName: 'Otra persona' } }, record), 'pending');
assert.equal(nextVerificationDate(new Date('2026-12-31T15:00:00Z')), '2027-03-31');
console.log('PASS: periodo trimestral y cambios de sede o asignación');
