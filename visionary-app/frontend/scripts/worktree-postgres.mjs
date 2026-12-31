import { fork, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { request } from 'node:http';
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const entry = fileURLToPath(new URL('../../backend/scripts/paired-postgres.cjs',import.meta.url));
const marker = fileURLToPath(new URL('../.visionary-postgres.local',import.meta.url));
let backend, endpoint;
// Select one target for the lifetime of the portals, even if the child stops
// or a marker is removed mid-session. A missing pipe must fail closed.
let selected;
export const pairedEnabled = () => (selected ??= pairedDatabaseMode()) === 'local';
export function pairedDatabaseMode() {
  if (!existsSync(marker)) return 'cloud';
  if (readFileSync(marker,'utf8').trim() !== 'local-postgres' || process.platform !== 'win32' ||
      process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.NODE_ENV === 'production')
    throw Error('Invalid local development database selection.');
  return 'local';
}

export async function compilePairedDatabase() {
  if (!pairedEnabled()) return;
  const base = fileURLToPath(new URL('../../backend/upstream/backend/',import.meta.url));
  const dest = join(base,'dist-worktree/src/main-product.js');
  const built = existsSync(dest) && existsSync(join(base,'dist-worktree/src/file/index.js')) ? statSync(dest).mtimeMs : 0;
  const inputs = ['tsconfig.json','tsconfig.product.json','tsconfig.worktree.json','package-lock.json',
    ...readdirSync(join(base,'src'),{recursive:true}).filter(p=>/\.(ts|json)$/.test(p)).map(p=>join('src',p))];
  if (built && inputs.every(p=>statSync(join(base,p)).mtimeMs < built)) return;
  await promisify(execFile)(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.worktree.json','--pretty','false'],
    {cwd:base,windowsHide:true,timeout:180000});
}

export async function startPairedDatabase() {
  if (backend || !pairedEnabled()) return;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(PATH|PATHEXT|APPDATA|LOCALAPPDATA|PROGRAMFILES|COMSPEC|HOME|USERPROFILE|TEMP|TMP|SYSTEMROOT|WINDIR|HOMEDRIVE|HOMEPATH|CLOUDSDK_CONFIG)$/i.test(name)));
  const child = fork(entry,[],{ cwd:join(entry,'..'), windowsHide:true, execArgv:[],
    env:{...env,NODE_ENV:'development',VISIONARY_PAIRED_POSTGRES:'1'} });
  backend = child;
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Object.assign(Error('Local PostgreSQL backend unavailable. Check the paired backend and credentials.'),{name:'WorktreeConfigError'}));
    const timer=setTimeout(()=>{child.kill();fail();},65000);
    child.once('error',fail);
    child.once('exit',()=>{
      clearTimeout(timer);
      endpoint=undefined;
      if (backend===child) {
        console.error('Local PostgreSQL backend stopped. Cloud database fallback is disabled.');
        fail();
      }
    });
    child.once('message',msg=>{
      if (typeof msg?.pipe!=='string' || !msg.pipe.startsWith('\\\\.\\pipe\\visionary-') || !/^[a-f0-9]{64}$/.test(msg.secret)) {
        child.kill();fail();return;
      }
      endpoint=msg;
      clearTimeout(timer);
      resolve();
    });
  });
}
export function stopPairedDatabase() {
  if (backend?.connected) backend.send('stop');
  endpoint=undefined;
  backend=undefined;
}

// Session creation, account records and billing stay on the private cloud service.
// Onboarding and database-backed workspace writes use the paired backend.
export function pairedPath(pathname) {
  return !/^\/api\/(?:auth\/(?:methods|csrf|session|logout|logout-all|me)|account\/(?:overview|devices|invoices|feedback)|system\/intelligence\/status|billing(?:\/.*)?)$/.test(pathname);
}
export function pairedRequest(target, options, callback) {
  if (!endpoint || !target.pathname.startsWith('/api/')) throw Error('Local API unavailable');
  return request({ ...options, agent:false, socketPath:endpoint.pipe, path:target.pathname+target.search,
    headers:{...options.headers,'x-visionary-pipe':endpoint.secret} },callback);
}
export async function pairedRead(target,headers,signal) {
  return new Promise((resolve,reject)=>{
    const req=pairedRequest(target,{headers,signal,method:'GET'},response=>{
      const body=[204,304].includes(response.statusCode)?null:Readable.toWeb(response);
      resolve(new Response(body,{status:response.statusCode,headers:response.headers}));
    });
    req.on('error',reject);
    req.end();
  });
}
