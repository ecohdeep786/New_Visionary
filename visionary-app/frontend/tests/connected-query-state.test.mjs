import test from 'node:test';
import assert from 'node:assert/strict';
import { connectedReadState } from '../src/lib/connectedReadState.js';

test('connected reads distinguish loading, offline, errors and confirmed data', () => {
  assert.equal(connectedReadState({ isPending: true }), 'pending');
  assert.equal(connectedReadState({ isPending: true, isPaused: true }), 'paused-empty');
  assert.equal(connectedReadState({ isError: true }), 'error-empty');
  assert.equal(connectedReadState({ isError: true, data: { items: [] } }), 'error-with-data');
  assert.equal(connectedReadState({ isSuccess: true, data: { items: [] } }), 'ready');
});

test('offline state takes precedence and retains last-confirmed data explicitly', () => {
  assert.equal(connectedReadState({ isPending: true, isError: true, isPaused: true }), 'paused-empty');
  assert.equal(connectedReadState({ isSuccess: true, isPaused: true, data: { items: [] } }), 'paused-with-data');
  assert.equal(connectedReadState({ isError: true, isPaused: true, data: { items: [{ id: 'saved' }] } }), 'paused-with-data');
});
