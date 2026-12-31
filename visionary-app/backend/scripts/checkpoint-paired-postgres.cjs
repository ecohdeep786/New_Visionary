'use strict';

// Explicit operator command only. The portals never receive owner credentials.
const { readFileSync, realpathSync, lstatSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

function checkpoint() {
  const { env } = process;
  if (process.platform !== 'win32' || env.K_SERVICE || env.CLOUD_RUN_JOB ||
      env.NODE_ENV === 'production' || !env.LOCALAPPDATA) throw Error();
  const marker = join(__dirname,'../../frontend/.visionary-postgres.local');
  if (readFileSync(marker,'utf8').trim() !== 'local-postgres') throw Error();
  const dir = join(env.LOCALAPPDATA,'Visionary','PostgresDevelopment');
  const source = join(dir,'provision.json');
  if (realpathSync.native(source) !== source || !lstatSync(source).isFile()) throw Error();
  const user = 'visionary_local_owner';
  const password = JSON.parse(readFileSync(source,'utf8'))[user];
  if (!/^[\w-]{40,80}$/.test(password)) throw Error();
  const name = 'dev-' + new Date().toISOString().replace(/[-:.]/g,'') + '.backup';
  const dest = join(dir,name);
  const tools = 'C:\\Program Files\\PostgreSQL\\16\\bin';
  const local = { SystemRoot:env.SystemRoot, TEMP:env.TEMP, TMP:env.TMP };
  function run(command,args,db = false) {
    return execFileSync(join(tools,command + '.exe'),args,{
      windowsHide:true, timeout:120000, stdio:['ignore','pipe','pipe'], encoding:'utf8', maxBuffer:8388608,
      env:db ? {...local,PGHOST:'127.0.0.1',PGPORT:'5433',PGUSER:user,PGPASSWORD:password,
        PGDATABASE:'visionary_data_staging_app', PGCONNECT_TIMEOUT:'5'} : local
    });
  }
  const expected = Number(run('psql',['-X','-w','-At','-c',
    "SELECT count(*) FROM pg_tables WHERE schemaname='product' AND current_user='visionary_local_owner' AND inet_server_port()=5433"],true));
  if (!Number.isSafeInteger(expected) || expected < 1) throw Error();
  run('pg_dump',['-w','-Fc','--file',dest + '.partial'],true);
  const list = run('pg_restore',['--list',dest + '.partial']);
  const count = list.match(/ TABLE DATA product /g)?.length;
  if (count !== expected || !list.includes(' FUNCTION product saved_download_once(')) throw Error();
  // Read through the archive to catch incomplete or damaged data blocks.
  run('pg_restore',['--file=NUL',dest + '.partial']);
  renameSync(dest + '.partial',dest);
  console.log('Verified local PostgreSQL backup', name, count, 'product tables');
}

try { checkpoint(); }
catch { console.error('Local backup failed. Check the development marker, private configuration, server and free space.'); process.exitCode=1; }
