import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canOfferFileShare, hostedFileQuery } from '../src/lib/fileStorageScope.js';

test('Home titles and assignment identifiers stay private during initial lookup, errors, mixed pages and refresh', () => {
  const connected = { isSuccess: true, data: { pages: [{}] } };
  const computer = { storageLocation: 'computer', canShareLocally: false };
  assert.equal(hostedFileQuery(connected), true);
  assert.equal(hostedFileQuery({ isSuccess: true, data: { usedBytes: 0 } }), true);
  for (const sample of [undefined, {}, { isSuccess: false }, { ...connected, isPaused: true }, { ...connected, isFetching: true },
    { ...connected, isError: true }, { isSuccess: true, data: { pages: [] } }, { isSuccess: true, data: { computer: true } },
    { isSuccess: true, data: { pages: [computer] } }, { isSuccess: true, data: { pages: [{}, computer] } }]) {
    assert.equal(hostedFileQuery(sample), false);
    assert.equal(canOfferFileShare(sample), false);
  }
  const shareable = { isSuccess: true, data: { pages: [{ ...computer, canShareLocally: true }] } };
  assert.equal(canOfferFileShare(shareable), true);
  assert.equal(hostedFileQuery(shareable), false);
});
