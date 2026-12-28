import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { command, production } from '../release.mjs';

const staging = { project: 'visionary-product-dev-174851', projectNumber: '911732943361' };
const configUrl = new URL('../../../firebase.json', import.meta.url);
const firestore = JSON.parse(readFileSync(configUrl, 'utf8')).firestore;
const group = 'learningSessions';
const indexName = /^projects\/([^/]+)\/databases\/([^/]+)\/collectionGroups\/([^/]+)\/indexes\/[^/]+$/;
const orders = new Set(['ASCENDING', 'DESCENDING']);
const states = new Set(['READY', 'CREATING', 'NEEDS_REPAIR']);

function fieldSequence(fields) {
  if (!Array.isArray(fields) || !fields.every(field => typeof field?.fieldPath === 'string' &&
      orders.has(field.order) && field.arrayConfig === undefined && field.vectorConfig === undefined &&
      field.searchConfig === undefined)) return undefined;
  const last = fields.at(-1);
  if (!last) return undefined;
  const normalized = fields.map(({ fieldPath, order }) => [fieldPath, order]);
  // The Admin API returns the document ID field even when the manifest omits it.
  if (last.fieldPath !== '__name__') normalized.push(['__name__', last.order]);
  return JSON.stringify(normalized);
}

export function auditLearningIndexes(environment, run = command) {
  if (environment !== 'staging' && environment !== 'production') throw Error('Select staging or production.');
  const { project, projectNumber } = environment === 'staging' ? staging : production;
  const config = firestore.find(entry => entry.database === 'default');
  if (!config) throw Error('The named Firestore database is missing from firebase.json.');
  const { database } = config;
  const manifest = JSON.parse(readFileSync(new URL(config.indexes, configUrl), 'utf8'));
  const required = manifest.indexes.filter(index => index.collectionGroup === group);
  if (!required.length || required.some(index => index.queryScope !== 'COLLECTION' || index.fields?.length < 2 ||
      !fieldSequence(index.fields) || index.fields.some(field => !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(field.fieldPath)))) {
    throw Error('Review the learning index manifest before planning index changes.');
  }
  const target = [`--project=${project}`, `--database=${database}`];
  let inventory;
  try {
    inventory = JSON.parse(run('gcloud', ['firestore', 'indexes', 'composite', 'list', ...target, '--format=json', '--quiet'], true));
  } catch {
    throw Error(`Could not list composite indexes in ${project}/${database} with the active Google Cloud CLI identity.`);
  }
  if (!Array.isArray(inventory)) throw Error('Firestore composite index inventory is invalid.');
  const existing = new Map();
  for (const row of inventory) {
    const name = indexName.exec(row?.name ?? '');
    if (!name || ![project, projectNumber].includes(name[1]) || name[2] !== database) {
      throw Error('Firestore returned index metadata outside the selected project and database.');
    }
    if (name[3] !== group || row.queryScope !== 'COLLECTION' ||
        (row.apiScope !== undefined && row.apiScope !== 'ANY_API')) continue;
    const sequence = fieldSequence(row.fields);
    if (sequence) existing.set(sequence, states.has(row.state) ? row.state : 'UNKNOWN');
  }
  const indexes = required.map(({ collectionGroup, queryScope, fields }) => {
    const state = existing.get(fieldSequence(fields)) ?? 'MISSING';
    const index = { collectionGroup, queryScope, fields, state };
    if (state !== 'MISSING') return index;
    const args = ['firestore', 'indexes', 'composite', 'create', ...target,
      `--collection-group=${collectionGroup}`, '--query-scope=collection', '--async',
      ...fields.map(({ fieldPath, order }) => `--field-config=field-path=${fieldPath},order=${order.toLowerCase()}`)];
    return { ...index, createCommand: ['gcloud', ...args].join(' ') };
  });
  return { project, database, ready: indexes.filter(index => index.state === 'READY').length, required: indexes.length, indexes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const receipt = auditLearningIndexes(process.argv[2]);
    process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
    if (receipt.ready !== receipt.required) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
