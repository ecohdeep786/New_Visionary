import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { inflateSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { packLocaleData } from '../scripts/locale-bundle.mjs';
import { workspaceAppsRows } from '../src/lib/workspaceAppsCopyData.js';

const pack = source=>packLocaleData(source,parse(source,{sourceType:'module',ecmaVersion:'latest'}));
const unpack = code=>JSON.parse(new TextDecoder().decode(inflateSync(Buffer.from(code.match(/atob\("([^"]+)"\)/)[1],'base64'))));

test('the lazy translation table round-trips every workspace row without altering Hindi or Bengali text',()=>{
  const source = readFileSync(new URL('../src/lib/workspaceAppsCopyData.js',import.meta.url),'utf8');
  const {code}=pack(source);
  assert.ok(Buffer.byteLength(code)<Buffer.byteLength(source)/2);
  const [rows]=unpack(code);
  assert.deepEqual(rows.trim().split('\n').map(row=>row.trimEnd()),workspaceAppsRows);
});

test('only static translation values are packed, keeping keys and dynamic expressions intact',()=>{
  const label='अध्ययन के सवाल'.repeat(600);
  const key='प्रश्नों की सूची';
  const source='export const labels={"'+key+'":'+JSON.stringify(label)+',other:'+JSON.stringify(label)+',count:n=>n+"!"};';
  const {code}=pack(source);
  assert.deepEqual(unpack(code),[label]);
  assert.ok(code.includes('"'+key+'"'));
  assert.ok(code.includes('count:n=>n+"!"'));
  assert.equal(pack('export const id=42;'),null);
});
