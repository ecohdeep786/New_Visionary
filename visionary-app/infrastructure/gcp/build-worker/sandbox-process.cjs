'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');

const failure = code => ({ code, events: [], preview: null });
const resultCodes = new Set(['ok', 'time_limit', 'program_error', 'preview_limit', 'source_unavailable']);

function readResult(output) {
  const result = JSON.parse(output);
  if (!resultCodes.has(result?.code) || !Array.isArray(result.events) || result.events.length > 31 ||
      result.events.some(event => !['stdout', 'stderr'].includes(event?.kind) || typeof event.message !== 'string' ||
        event.message.includes('\0') || Buffer.byteLength(event.message) > 2048) ||
      (result.preview !== null && (result.code !== 'ok' || typeof result.preview !== 'string' ||
        Buffer.byteLength(result.preview) > 32768 || result.preview.includes('\0')))) return failure('worker_error');
  return result;
}

function executeSandbox(files, signal, step) {
  return new Promise(resolve => {
    if (signal?.aborted) return resolve(failure('worker_error'));
    const environment = process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
    const child = spawn(process.execPath, ['--max-old-space-size=96', '--permission', '--allow-fs-read=' + __dirname,
      join(__dirname, 'sandbox.cjs')], {
      cwd: __dirname, env: environment, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const output = [];
    let bytes = 0;
    let stopped = null;
    const stop = code => {
      stopped ??= code;
      child.kill('SIGKILL');
    };
    const cancel = () => stop('worker_error');
    const timeout = setTimeout(() => stop('time_limit'), 6000);
    signal?.addEventListener('abort', cancel, { once: true });
    child.on('error', () => { stopped ??= 'worker_error'; });
    child.on('close', code => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      if (stopped || code !== 0) return resolve(failure(stopped ?? 'worker_error'));
      try {
        resolve(readResult(Buffer.concat(output).toString('utf8')));
      } catch {
        resolve(failure('worker_error'));
      }
    });
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes <= 262144) output.push(chunk);
      else stop('worker_error');
    });
    child.stdin.on('error', () => { stopped ??= 'worker_error'; });
    child.stdin.end(JSON.stringify(step === undefined ? files : { sources: files, step }));
  });
}

module.exports = { executeSandbox };
