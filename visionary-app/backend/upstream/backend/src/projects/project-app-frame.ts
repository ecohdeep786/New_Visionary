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
  const submitForm = form => {
    if (locked || !(form instanceof HTMLFormElement)) return;
    const name = Element.prototype.getAttribute.call(form, 'data-action');
    if (!name) return;
    const entries = Array.from(new FormData(form));
    if (entries.length > 12 || entries.some(([, value]) => typeof value !== 'string' || new TextEncoder().encode(value).length > 256)) {
      parent.postMessage({ type: 'visionary-build-input', channel }, origin);
      return;
    }
    submit(name, Object.fromEntries(entries));
  };
  document.addEventListener('click', event => {
    const button = event.target?.closest?.('button');
    if (button?.dataset.action) {
      event.preventDefault();
      submit(button.dataset.action, {});
    } else if (button?.type === 'submit') {
      event.preventDefault();
      submitForm(button.form);
    }
  });
  document.addEventListener('keydown', event => {
    const input = event.target;
    if (event.key !== 'Enter' || event.isComposing || !(input instanceof HTMLInputElement) ||
        !input.form || !Element.prototype.querySelector.call(input.form, 'button[type="submit"]:enabled')) return;
    event.preventDefault();
    submitForm(input.form);
  });
  document.addEventListener('submit', event => {
    event.preventDefault();
    submitForm(event.target);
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
