import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materialLink, validMaterials, materialValues, readMaterial } from '../src/services/assignmentMaterials.js';
import { deliveryIssue, validPlan, planValues, publicationTime, releaseInstant, localRelease, scheduledRelease } from '../src/services/assignmentPlan.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';

test('link cards name the actual destination and only accept canonical HTTPS links', () => {
  for (const bad of ['http://docs.google.com/', 'javascript:alert(1)', 'data:text/plain,sample',
    'https://user:password@example.com', 'https://bad address.com', '//example.org', 'https://localhost']) {
    assert.equal(materialLink(bad), null);
  }
  assert.equal(materialLink('https://drive.google.com/').service, 'Google Drive');
  assert.equal(materialLink('https://docs.google.com.example.org/doc').service, '');
  assert.equal(materialLink('https://youtu.be/fixture').service, 'YouTube');
  assert.equal(materialLink('https://example.com').href, 'https://example.com/');
});

test('attachment round trip preserves order and rejects duplicates, control bytes and oversized imports', async () => {
  const plain = await readMaterial(new File(['প্রশ্ন ১'], 'Notes.md'));
  assert.deepEqual(plain, { kind: 'note', title: 'Notes.md', content: 'প্রশ্ন ১' });
  const card = { title: 'Notes', content: 'https://example.org/', kind: 'link' };
  assert.equal(validMaterials(materialValues([plain, card])), true);
  assert.equal(validMaterials([card, { ...card, title: 'Another title' }]), false);
  assert.equal(validMaterials(Array.from({ length: 7 }, (_, index) => ({ ...plain, content: String(index) }))), false);
  assert.equal(validMaterials([plain, { ...plain, content: 'अ'.repeat(4001) }]), false);
  for (const file of [new File(['text'], 'test.html'), new File(['ab\0cd'], 'test.txt'),
    new File([Uint8Array.of(0xff)], 'test.md'), new File(['x'.repeat(12001)], 'test.csv')]) {
    assert.equal(await readMaterial(file), null);
  }
});

test('recipient selections are stable, scoped by enrollment and never silently broadened', () => {
  const ids = ['20000000-0000-4000-8000-000000000000', '10000000-0000-4000-8000-000000000000'];
  const plan = { topic: ' Fields ', recipients: ids, dueTime: '15:00 Asia/Kolkata', releaseAt: null };
  assert.equal(validPlan(plan, '2027-04-18'), true);
  assert.equal(validPlan(plan, null), false);
  assert.equal(validPlan({ ...plan, recipients: [ids[0], ids[0]] }, '2027-04-18'), false);
  assert.equal(validPlan({ ...plan, recipients: ['student'] }, '2027-04-18'), false);
  assert.equal(validPlan({ ...plan, dueTime: '25:66 Missing/Zone' }, '2027-04-18'), false);
  assert.deepEqual(planValues(plan).recipients, [...ids].reverse());
  assert.equal(planValues(plan).topic, 'Fields');
});

test('local release times round trip and invalid order is blocked before publication', () => {
  const time = '2027-05-09T13:30';
  const plan = { releaseAt: releaseInstant(time) };
  assert.equal(localRelease(plan.releaseAt), time);
  assert.equal(releaseInstant('2027-02-30T00:00'), null);
  assert.equal(deliveryIssue(plan, '2027-05-11', false, 0), '');
  assert.ok(deliveryIssue(plan, '2027-05-07', false, 0));
  assert.ok(deliveryIssue(plan, null, false, Date.parse(plan.releaseAt)));
  assert.equal(deliveryIssue(plan, null, true, Date.parse(plan.releaseAt)), '');
  const overnight = { releaseAt: '2027-05-09T20:00:00.000Z', dueTime: '01:30 Asia/Kolkata' };
  assert.ok(deliveryIssue(overnight, '2027-05-10', false, 0));
  assert.ok(deliveryIssue(overnight, '2027-05-10', true, 0));
  assert.equal(deliveryIssue({ ...overnight, dueTime: '01:31 Asia/Kolkata' }, '2027-05-10', false, 0), '');
});

test('publication review distinguishes immediate release, a scheduled revision and an invalid past first release', () => {
  const plan = { releaseAt: '2028-01-01T09:00:00.000Z' };
  const now = Date.parse(plan.releaseAt);
  assert.equal(scheduledRelease(null, null, now), null);
  assert.equal(scheduledRelease({ releaseAt: null }, null, now), null);
  assert.equal(scheduledRelease(plan, null, now - 1), plan.releaseAt);
  assert.equal(scheduledRelease(plan, { version: 1 }, now - 1), plan.releaseAt);
  assert.equal(scheduledRelease(plan, null, now), plan.releaseAt);
  assert.ok(deliveryIssue(plan, null, null, now));
  assert.equal(scheduledRelease(plan, { version: 1 }, now), null);
  assert.equal(deliveryIssue(plan, null, { version: 1 }, now), '');
});

test('publication review uses the offset at the release instant and translated action labels', () => {
  const instant = '2028-01-01T09:00:00.000Z';
  const india = publicationTime(instant, 'en', 'Asia/Kolkata');
  assert.match(india, /2:30|14:30/);
  assert.match(india, /GMT\+05:30/);
  assert.match(publicationTime(instant, 'en', 'America/New_York'), /GMT-05:00/);
  assert.match(publicationTime('2028-07-01T09:00:00.000Z', 'en', 'America/New_York'), /GMT-04:00/);
  for (const label of ['Release immediately', 'Publish', 'Schedule', 'Release date and time']) {
    assert.equal(classroomCopy('en')(label), label);
    assert.match(classroomCopy('hi')(label), /\p{Script=Devanagari}/u);
    assert.match(classroomCopy('bn')(label), /\p{Script=Bengali}/u);
  }
});
