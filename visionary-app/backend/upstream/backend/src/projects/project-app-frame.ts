import { randomBytes } from 'node:crypto';
import { withInteractiveBridge } from './project-app.contract';

// The renderer in the isolated guest worker only emits allowed HTML. This
// fixed relay is the only script allowed to run in the opaque-origin frame.
const relay = `(() => {
  const { channel, revision, origin, ready } = document.currentScript.dataset;
  const controls = Array.from(document.querySelectorAll('[data-build-control]'));
  let locked = true;
  const enable = () => {
    locked = ready !== 'true';
    for (const control of controls) control.disabled = locked;
  };
  const announce = () => parent.postMessage({ type: 'visionary-build-ready', channel, revision: Number(revision), available: ready === 'true' }, origin);
  const submit = (name, values) => {
    if (locked || !name) return;
    locked = true;
    for (const control of controls) control.disabled = true;
    parent.postMessage({ type: 'visionary-build-action', channel, revision: Number(revision), action: { name, fields: values } }, origin);
  };
  document.addEventListener('click', event => {
    const button = event.target?.closest?.('button[data-action]');
    if (!button) return;
    event.preventDefault();
    submit(button.dataset.action, {});
  });
  document.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (!form.matches('form[data-action]') || locked) return;
    const entries = Array.from(new FormData(form));
    if (entries.length > 12 || entries.some(([, value]) => typeof value !== 'string' || new TextEncoder().encode(value).length > 256)) {
      parent.postMessage({ type: 'visionary-build-input', channel }, origin);
      return;
    }
    submit(form.dataset.action, Object.fromEntries(entries));
  });
  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== origin) return;
    if (event.data?.type === 'visionary-build-hello') announce();
    else if (event.data?.type === 'visionary-build-unlock' && event.data.channel === channel) enable();
  });
  announce();
})();`;

export function interactiveBuildFrame(view: { html: string; revision: number; available: boolean }, origin: string) {
  const channel = randomBytes(16).toString('hex');
  const nonce = randomBytes(18).toString('base64');
  const script = '<script nonce="' + nonce + '" data-channel="' + channel + '" data-revision="' + view.revision +
    '" data-origin="' + origin + '" data-ready="' + String(view.available) + '">' + relay + '</script>';
  return {
    html: withInteractiveBridge(view.html, script),
    csp: "sandbox allow-scripts; default-src 'none'; script-src 'nonce-" + nonce +
      "'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  };
}
