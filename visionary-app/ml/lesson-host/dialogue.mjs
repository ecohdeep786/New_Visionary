import { validModel } from './contract.mjs';

// The relay supplies the run, never a user ID or user-authored prompt.
// Cloud Run independently checks IAM and the target ID-token audience.
export const audience = 'visionary-dev-tutor';
export const adapterVersion = 'smollm2-135m-q8-dialogue-v1';
const keys = ['version', 'model', 'role', 'runId', 'issuedAt', 'audience'];
export function validRun(value, now = Date.now()) {
  return value && typeof value === 'object' && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)) && value.version === 1 && validModel(value.model) &&
    ['student', 'teacher'].includes(value.role) && value.audience === audience &&
    Number.isSafeInteger(value.issuedAt) && value.issuedAt <= now && now - value.issuedAt < 12000 &&
    typeof value.runId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.runId);
}
export function validReply(result, input, now = Date.now()) {
  return validRun(input, now) && result && Object.keys(result).length === keys.length + 3 &&
    keys.every(key => result[key] === input[key]) && result.adapterVersion === adapterVersion &&
    typeof result.digest === 'string' && /^[0-9a-f]{64}$/.test(result.digest) &&
    Array.isArray(result.order) && result.order.length >= 2 && result.order.length <= 10 &&
    new Set(result.order).size === result.order.length &&
    result.order.every(index => Number.isInteger(index) && index >= 0 && index < 10);
}

// Bound each process's work independently of the outer HTTP deadline.
// A failed or repeated run cannot be used to enqueue another generation.
export function runOnce(dispatch, clock = Date.now) {
  const seen = new Map();
  let pending = 0;
  return async input => {
    const now = clock();
    if (!validRun(input, now)) throw Error('Invalid dialogue scope');
    for (const [key, until] of seen) if (until <= now) seen.delete(key);
    if (seen.has(input.runId)) throw Object.assign(Error('Duplicate run'), { code: 'duplicate' });
    if (seen.size >= 256 || pending >= 4) throw Error('Dialogue unavailable');
    seen.set(input.runId, input.issuedAt + 12000);
    pending++;
    try {
      const output = await dispatch(input);
      if (!validReply(output, input, clock())) throw Error('Invalid dialogue reply');
      return output;
    } finally { pending--; }
  };
}

const origin = 'https://visionary-dev-tutor-911732943361.asia-south1.run.app';
const metadata = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=' +
  encodeURIComponent(origin);
export async function dispatchDialogue(input, transport = fetch) {
  if (!validRun(input) || process.env.K_SERVICE !== 'visionary-dev-lesson-model' ||
      process.env.VISIONARY_DEV_PROJECT !== 'visionary-product-dev-174851') throw Error('Invalid caller');
  const signal = AbortSignal.timeout(10000);
  const options = { redirect: 'error', signal, cache: 'no-store', credentials: 'omit' };
  const identity = await transport(metadata, { ...options, headers: { 'Metadata-Flavor': 'Google' } });
  if (!identity.ok || identity.headers.get('metadata-flavor') !== 'Google') throw Error('Identity unavailable');
  const token = (await identity.text()).trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || !validRun(input)) throw Error('Invalid invocation');
  const reply = await transport(origin + '/v1/dialogue', {
    ...options, method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(input),
  });
  if (reply.status !== 200 || Number(reply.headers.get('content-length')) > 2048 ||
      !/^application\/json(?:;|$)/i.test(reply.headers.get('content-type') ?? '')) {
    await reply.body?.cancel();
    throw Error('Tutor unavailable');
  }
  let size = 0;
  const chunks = [];
  for await (const part of reply.body) {
    size += part.byteLength;
    if (size > 2048) throw Error('Oversized reply');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
