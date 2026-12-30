const assert = require('node:assert/strict');

// The integration suite supplies the worker and gateway with their individual
// database roles. Only the external model capability response is synthetic.
module.exports = async function checkHealth(workerFor, gateway) {
  const worker = check => workerFor({ capability: check });
  const status = async (state, adapterVersion = null) =>
    assert.deepEqual(await gateway.askStatus(), { capability: 'ask', state, adapterVersion });
  const healthy = worker(async () => 'ask-teaching-1');
  const offline = worker(async () => null);
  await status('degraded');
  assert.equal(await healthy.probe(), 'ask-teaching-1');
  await status('ready', 'ask-teaching-1');
  await offline.probe();
  await status('degraded');
  await healthy.probe();
  await worker(async () => { throw Error('No model response'); }).probe();
  await status('degraded');
  await healthy.probe();
  const shutdown = new AbortController();
  await worker(async () => { shutdown.abort(); return null; }).probe(shutdown.signal);
  await status('ready', 'ask-teaching-1');

  async function overlap(oldResult, next) {
    const pending = Promise.withResolvers();
    const started = Promise.withResolvers();
    const first = worker(async () => { started.resolve(); return pending.promise; }).probe();
    await Promise.race([started.promise, first.then(() => assert.fail('probe did not start'))]);
    try { await next.probe(); }
    finally { pending.resolve(oldResult); }
    assert.equal(await first, null);
  }
  await overlap(null, worker(async () => 'ask-teaching-2'));
  await status('ready', 'ask-teaching-2');
  await overlap('ask-teaching-1', offline);
  await status('degraded');
  await healthy.probe();
  await status('ready', 'ask-teaching-1');
  await overlap('ask-teaching-1', worker(async () => 'ask-teaching-3'));
  await status('ready', 'ask-teaching-3');
};
