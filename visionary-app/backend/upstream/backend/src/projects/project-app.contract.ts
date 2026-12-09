import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { learningId } from '../learning/learning.contract';
import { maximumSourceRevision } from './project-source-contract';

export const interactiveManifest = 'visionary.app.json';
const marker = /^<!doctype html><!--visionary-build-app-v1:([a-zA-Z0-9_-]{1,5462})-->/;
const inertPolicy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">';
const actionName = /^[a-z][a-z0-9_-]{0,47}$/;
const fieldName = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const invalid = () => new BadRequestException('Invalid Build app action.');

export function buildAppsEnabled(config: ConfigService) {
  return config.get('DATA_BUILD_APPS_ENABLED') === 'true' && config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true' &&
    config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true' && config.get('DATA_BUILD_RUNS_ENABLED') === 'true';
}

export function buildAppTarget(kind: string, id: string) {
  if ((kind !== 'runs' && kind !== 'deployments') || !learningId.test(id)) throw invalid();
  return { kind, id };
}

export type BuildAppTarget = ReturnType<typeof buildAppTarget>;
export type BuildAction = ReturnType<typeof buildAppCommand>['action'];

function fields(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) throw invalid();
  return input as Record<string, unknown>;
}

export function buildAppCommand(input: unknown) {
  const { version, commandId, expectedRevision, action } = fields(input, ['version', 'commandId', 'expectedRevision', 'action']);
  if (version !== 1 || typeof commandId !== 'string' || !learningId.test(commandId) ||
      typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision >= maximumSourceRevision) throw invalid();
  const { name, fields: values } = fields(action, ['name', 'fields']);
  if (typeof name !== 'string' || !actionName.test(name) || !values || typeof values !== 'object' || Array.isArray(values) ||
      Object.keys(values).length > 12) throw invalid();
  const normalized = Object.entries(values).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => {
      if (!fieldName.test(key) || typeof value !== 'string' || Buffer.byteLength(value) > 256 ||
          /[\u0000\p{Surrogate}]/u.test(value)) throw invalid();
      return [key, value] as const;
    });
  return { commandId, expectedRevision, action: { name, fields: Object.fromEntries(normalized) } };
}

/** The worker emits this sealed prefix ahead of its own sanitized document.
 * The review digest covers both the initial guest state and the rendered artifact. */
export function interactiveArtifact(preview: unknown) {
  if (typeof preview !== 'string' || Buffer.byteLength(preview) > 32768 || preview.includes('\0')) return null;
  const match = marker.exec(preview);
  if (!match) return null;
  const html = '<!doctype html>' + preview.slice(match[0].length);
  if (!html.startsWith('<!doctype html><html><head>') || !html.endsWith('</body></html>') || !html.includes(inertPolicy)) return null;
  try {
    const raw = Buffer.from(match[1], 'base64url');
    if (raw.toString('base64url') !== match[1] || raw.length > 4096) return null;
    const state = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    const value = JSON.parse(state);
    return value && typeof value === 'object' && !Array.isArray(value) ? { state, html } : null;
  } catch { return null; }
}

export function withInteractiveBridge(html: string, script: string) {
  return html.replace(inertPolicy, '').slice(0, -'</body></html>'.length) + script + '</body></html>';
}
