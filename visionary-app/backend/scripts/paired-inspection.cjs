'use strict';
const { randomBytes,createHash } = require('node:crypto');
const { setTimeout:delay } = require('node:timers/promises');
const project = 'visionary-product-dev-174851';
const location = 'projects/' + project + '/locations/asia-south1';
const job = location + '/jobs/visionary-dev-paired-inspection';
const version = /^[1-9][0-9]{0,19}$/;
const service = 'https://run.googleapis.com/v2/';
const objects = 'https://storage.googleapis.com';
const quarantine = '/storage/v1/b/' + project + '-file-quarantine/o';
const receipts = '/storage/v1/b/' + project + '-file-originals/o';
const allowed = new Set(['clean','infected','uninspectable','archive_entry_bound','parser_output_bound']);

// The scanner's ingress stays internal. Only an opaque reference to the pinned
// input crosses the Jobs API. Never submit a local path or an executable override.
module.exports = function privateInspection(token, { DEFAULT_FILE_POLICY:policy, recognizedUploadScanner }) {
  async function call(url,options,deadline) {
    const timeout = AbortSignal.timeout(30000);
    const response = await fetch(url,{...options,redirect:'error',cache:'no-store',
      signal:deadline ? AbortSignal.any([deadline,timeout]) : timeout,
      headers:{...options.headers,Authorization:'Bearer ' + await token(),'x-goog-user-project':project}});
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('Cloud inspection HTTP ' + response.status);
    }
    if (options.method==='DELETE') return;
    return response.json();
  }
  async function discard(path,generation) {
    if (!version.test(generation)) return;
    await call(objects+path+'?ifGenerationMatch='+generation,{method:'DELETE'})
      .catch(()=>console.warn('Temporary inspection object cleanup pending.'));
  }
  return {
    acceptsPreviousScanner:recognizedUploadScanner,
    async inspect(bytes,type,signal) {
      if (!policy.allowedTypes.includes(type) || !bytes.length || bytes.length>policy.maxFileBytes) throw Error();
      const id = randomBytes(24).toString('hex');
      const digest = createHash('sha256').update(bytes).digest('hex');
      const key = encodeURIComponent('paired-scan-v1/'+id);
      const input = await call(objects+'/upload'+quarantine+'?uploadType=media&ifGenerationMatch=0&name='+key,
        {method:'POST',headers:{'content-type':'application/octet-stream'},body:bytes},signal);
      const generation = input.generation;
      if (!version.test(generation)) throw Error('Missing inspection generation.');
      const output = receipts+'/'+key;
      let resultGeneration;
      try {
        const env = [{name:'INPUT_ID',value:id},{name:'INPUT_TYPE',value:type},{name:'INPUT_GENERATION',value:generation}];
        const overrides = {containerOverrides:[{name:'inspect',env}]};
        let op = await call(service+job+':run',{method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify({overrides})},signal);
        const prefix = location+'/operations/';
        if (!op.name?.startsWith(prefix) || !/^[a-zA-Z0-9_-]+$/.test(op.name.slice(prefix.length))) throw Error('Invalid inspection operation.');
        const poll = service+op.name;
        while (!op.done) {
          await delay(3000,undefined,{signal});
          op = await call(poll,{},signal);
        }
        if (op.error || op.response?.succeededCount!==1 || !op.response?.name?.startsWith(job+'/executions/'))
          throw Error('Cloud inspection job failed.');
        const meta = await call(objects+output,{},signal);
        if (!version.test(meta.generation) || !(Number(meta.size)>0 && Number(meta.size)<4096)) throw Error();
        resultGeneration = meta.generation;
        const data = await call(objects+output+'?alt=media&ifGenerationMatch='+resultGeneration,{},signal);
        const r = data.receipt;
        if (data.id!==id || data.generation!==generation || data.type!==type || data.size!==bytes.length ||
            data.digest!==digest || !allowed.has(r?.verdict) || !recognizedUploadScanner(r.scanner) ||
            ![r.archiveEntries,r.parserOutputBytes].every(x=>Number.isSafeInteger(x) && x>=0))
          throw Error('Invalid cloud inspection result.');
        return r;
      } finally {
        await Promise.all([discard(quarantine+'/'+key,generation),discard(output,resultGeneration)]);
      }
    }
  };
};
