const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{createRequire}=require('node:module');
const { brotliCompressSync, gzipSync } = require('node:zlib');
const req=createRequire(path.resolve(__dirname,'../upstream/backend/package.json'));req('reflect-metadata');
const {Module,Controller,Get,Req}=req('@nestjs/common'),{NestFactory}=req('@nestjs/core');
const {configureProductionHttp}=req('./dist/src/platform/production-http.js');
for(const hops of [1,2])test(`production HTTP preserves cookie/cache/API boundaries with ${hops} verified proxy hops`,async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kan162-http-'));fs.mkdirSync(path.join(root,'assets'));fs.writeFileSync(path.join(root,'index.html'),'<!doctype html><html><body>Product fixture</body></html>');fs.writeFileSync(path.join(root,'assets','fixture-hash.js'),'console.log("fixture");');
 const compiled = 'fixture-HASH0001.js';
 const source = 'console.log("compiled fixture");\n'.repeat(50);
 const assetRoot = path.join(root, 'assets');
 const encodedRoot = path.join(assetRoot, '.encoded');
 fs.mkdirSync(encodedRoot);
 fs.writeFileSync(path.join(assetRoot, compiled), source);
 fs.writeFileSync(path.join(encodedRoot, compiled + '.br'), brotliCompressSync(source));
 fs.writeFileSync(path.join(encodedRoot, compiled + '.gz'), gzipSync(source));
 class Probe{
   stream(request, response){
     if (request.params.kind === 'raw') {
       response.writeHead(403, 'Denied', ['X-Filename','fixture','CaChe-Control','public','CDN-Cache-Control','public']);
     } else {
       response.setHeader('Cache-Control', 'private, no-store');
       response.writeHead(200, {'Surrogate-Control':'public','cache-control':'public','X-Filename':'fixture'});
     }
     response.end('fixture');
   }
   probe(request){
     if (request.params.value === 'override') {
       request.res.setHeader('Cache-Control','public, max-age=300');
       request.res.setHeader('CDN-Cache-Control','public');
       request.res.setHeader('Surrogate-Control','max-age=900');
     }
     return {ip:request.ip,cookies:request.cookies};
   }
 } Controller('probe')(Probe);Get(['',':value'])(Probe.prototype,'probe',Object.getOwnPropertyDescriptor(Probe.prototype,'probe'));Req()(Probe.prototype,'probe',0);
 Get('stream/:kind')(Probe.prototype,'stream',Object.getOwnPropertyDescriptor(Probe.prototype,'stream'));
 Req()(Probe.prototype,'stream',0);
 req('@nestjs/common').Res()(Probe.prototype,'stream',1);
 class Fixture{}Module({controllers:[Probe]})(Fixture);const app=await NestFactory.create(Fixture,{logger:false,bodyParser:false});
 const telemetry=[];
 let ready = true;
 try{assert.throws(()=>configureProductionHttp(app,{publicRoot:root,origin:'http://app.visionary.org.in',trustedProxyHops:hops,firebaseAuthDomain:'visionary-research.firebaseapp.com',releaseCommit:'0123456789abcdef0123456789abcdef01234567'}));configureProductionHttp(app,{publicRoot:root,origin:'https://app.visionary.org.in',trustedProxyHops:hops,firebaseAuthDomain:'visionary-research.firebaseapp.com',releaseCommit:'0123456789abcdef0123456789abcdef01234567',readiness: async () => ready,requestTelemetry(event){telemetry.push(event);if(event.route==='/api/probe/:value')throw Error('synthetic sink outage');}});await app.listen(0,'127.0.0.1');const base=await app.getUrl();
 const page=await fetch(base+'/dashboard/learn');assert.equal(page.status,200);assert.match(await page.text(),/Product fixture/);assert.equal(page.headers.get('cache-control'),'no-cache');assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(page.headers.get('x-frame-options'),'DENY');
 assert.equal(page.headers.get('permissions-policy'),'camera=(self), geolocation=(), microphone=(self), display-capture=(self)');
 const csp=page.headers.get('content-security-policy');for(const directive of ['script-src','frame-src','connect-src'])assert.match(csp.split('; ').find(value=>value.startsWith(directive+' ')),/https:\/\/www\.google\.com\/recaptcha\//);assert.doesNotMatch(csp,/script-src[^;]*'unsafe-inline'|script-src[^;]*\*/);
 assert.match(csp, /img-src 'self' data: blob: /);
 assert.match(csp, /media-src 'self' blob:;/);
 assert.doesNotMatch(csp, /(?:frame|script|object)-src[^;]*blob:/);
 const login = await fetch(base + '/login');
 const personalized = await fetch(base + '/api/probe/override', { headers: { Cookie: 'account=fixture' } });
 assert.equal((await personalized.json()).cookies.account, 'fixture');
 for(const header of ['cache-control','cdn-cache-control','surrogate-control']){
   assert.equal(personalized.headers.get(header), 'no-store', header);
 }
 for(const kind of ['raw','object']){
   const stream = await fetch(base + '/api/probe/stream/' + kind);
   assert.equal(stream.status,kind === 'raw' ? 403 : 200);
   assert.equal(stream.headers.get('cache-control'),kind === 'raw' ? 'no-store' : 'private, no-store');
   assert.equal(stream.headers.get('cdn-cache-control'),'no-store');
   assert.equal(stream.headers.get('surrogate-control'),'no-store');
   assert.equal(stream.headers.get('x-filename'),'fixture');
   assert.equal(await stream.text(),'fixture');
 }
 assert.equal(login.headers.get('permissions-policy'),'camera=(), geolocation=(), microphone=()');
 const frameSources = value => value.split('; ').find(directive => directive.startsWith('frame-src '));
 assert.equal(frameSources(login.headers.get('content-security-policy')), frameSources(csp));
 assert.match(frameSources(csp), /https:\/\/app\.visionary\.org\.in\/api\/workspaces\/ /);
 assert.doesNotMatch(frameSources(csp), /'self'/);
 const asset=await fetch(base+'/assets/fixture-hash.js');assert.equal(asset.status,200);assert.match(asset.headers.get('cache-control'),/immutable/);assert.equal((await fetch(base+'/missing.js')).status,404);
 const resource = base + '/assets/' + compiled;
 const load = (encoding, options = {}) => fetch(resource, {
   ...options,
   headers: { 'Accept-Encoding': encoding, ...options.headers },
 });
 const variants = [];
 for (const encoding of ['br', 'gzip', 'identity']) {
   const response = await load(encoding);
   assert.equal(response.status, 200);
   assert.equal(response.headers.get('content-encoding'), encoding === 'identity' ? null : encoding);
   assert.match(response.headers.get('content-type'), /javascript/);
   assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
   assert.equal(response.headers.get('vary'), 'Accept-Encoding');
   assert.equal(await response.text(), source);
   const etag = response.headers.get('etag');
   assert.ok(etag);
   variants.push(etag);
   const unchanged = await load(encoding, { cache: 'force-cache', headers: { 'If-None-Match': etag } });
   assert.equal(unchanged.status, 304);
   assert.equal(unchanged.headers.get('vary'), 'Accept-Encoding');
   assert.equal(await unchanged.text(), '');
 }
 assert.equal(new Set(variants).size, 3);
 assert.equal((await load('br', { cache: 'force-cache', headers: { 'If-None-Match': variants[2] } })).status, 200);
 assert.equal((await load('br;q=0, gzip;q=1')).headers.get('content-encoding'), 'gzip');
 assert.equal((await load('br;q=0.1, identity;q=1')).headers.get('content-encoding'), null);
 assert.equal((await load('br;q=0, gzip;q=0, identity;q=0')).status, 406);
 const encodedHead = await load('br', { method: 'HEAD' });
 assert.equal(encodedHead.headers.get('content-encoding'), 'br');
 assert.equal(encodedHead.headers.get('etag'), variants[0]);
 assert.equal(await encodedHead.text(), '');
 const range = await load('br, gzip', { headers: { Range: 'bytes=0-6' } });
 assert.equal(range.status, 206);
 assert.equal(range.headers.get('content-encoding'), null);
 assert.equal(range.headers.get('vary'), 'Accept-Encoding');
 assert.equal(await range.text(), source.slice(0, 7));
 assert.equal((await fetch(base + '/assets/%2eencoded/' + compiled + '.br')).status, 404);
 const missing=await fetch(base+'/api/unknown');assert.equal(missing.status,404);assert.match(missing.headers.get('content-type'),/json/);assert.equal(missing.headers.get('cache-control'),'no-store');assert.equal((await fetch(base+'/healthz')).status,200);
 const health=await fetch(base+'/api/health');assert.equal(health.status,200);assert.deepEqual(await health.json(),{status:'ok',authPolicy:{version:1,globalSignOut:false}});assert.equal(health.headers.get('cache-control'),'no-store');assert.equal(health.headers.get('x-visionary-revision'),'0123456789abcdef0123456789abcdef01234567');assert.equal((await fetch(base+'/api/health/nested')).status,404);
 const readiness = await fetch(base + '/api/ready');
 assert.equal(readiness.status, 200);
 assert.deepEqual(await readiness.json(), { status: 'ready' });
 assert.equal(readiness.headers.get('cache-control'), 'no-store');
 assert.equal(readiness.headers.get('x-visionary-revision'), health.headers.get('x-visionary-revision'));
 ready = false;
 const unavailable = await fetch(base + '/api/ready');
 assert.equal(unavailable.status, 503);
 assert.deepEqual(await unavailable.json(), { status: 'unavailable' });
 assert.equal(unavailable.headers.get('retry-after'), '15');
 const head = await fetch(base + '/api/ready', { method: 'HEAD' });
 assert.equal(head.status, 503);
 assert.equal(await head.text(), '');
 assert.equal((await fetch(base + '/api/health')).status, 200);
 assert.equal((await fetch(base + '/api/ready', { method: 'POST' })).status, 404);
 assert.equal((await fetch(base + '/api/ready/nested')).status, 404);
 const rejected=await fetch(base+'/__deploy-check');assert.equal(rejected.status,503);assert.equal((await rejected.json()).ready,false);
 ready=true;
 const candidate=await fetch(base+'/__deploy-check',{headers:{'X-Forwarded-For':'198.51.100.99'}});assert.equal(candidate.status,200);assert.deepEqual(await candidate.json(),{status:'ok',ready:true,authPolicy:{version:1,globalSignOut:false},forwardedForSanitized:false});assert.equal(candidate.headers.get('cache-control'),'no-store');assert.equal((await fetch(base+'/__deploy-check/')).status,200);
 const probe=await(await fetch(base+'/api/probe',{headers:{Cookie:'__Host-visionary-session=fixture; __Host-visionary-device=device; __Host-visionary-csrf=csrf','X-Forwarded-For':hops===1?'198.51.100.99, 203.0.113.7':'198.51.100.99, 203.0.113.7, 203.0.113.8'}})).json();assert.equal(probe.ip,'203.0.113.7');assert.equal(probe.cookies['__Host-visionary-device'],'device');
 const privateValue='synthetic-unmarked-learner-note';
 const supplied='00000000-0000-4000-8000-000000000003';
 const marked=await fetch(base+'/api/probe/'+privateValue+'?note='+privateValue,{headers:{'X-Request-Id':supplied}});
 assert.equal(marked.status,200);
 const requestId=marked.headers.get('x-request-id');
 assert.match(requestId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.notEqual(requestId,supplied);
 assert.notEqual(requestId,unavailable.headers.get('x-request-id'));
 assert.equal((await fetch(base+'/api/unknown/'+privateValue)).status,404);
 assert.equal((await fetch(base+'/api/probe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:privateValue})})).status,404);
 assert.ok(telemetry.some(event=>event.route==='/api/probe/:value'&&event.status===200&&event.requestId===requestId));
 assert.ok(telemetry.some(event=>event.route==='/api/ready'&&event.status===503));
 assert.ok(telemetry.some(event=>event.route==='unclassified'&&event.status===404));
 for(const event of telemetry){
   assert.deepEqual(Object.keys(event).sort(),['event','latencyMs','requestId','route','status']);
   assert.equal(event.event,'product.api.request');
   assert.ok(Number.isInteger(event.latencyMs)&&event.latencyMs>=0&&event.latencyMs<=3600000);
 }
 assert.doesNotMatch(JSON.stringify(telemetry),/synthetic-unmarked-learner-note|198\.51\.100\.99|visionary-session|dashboard\/learn/);
 assert.ok(!JSON.stringify(telemetry).includes(supplied));
 }catch(error){console.error(error);throw error;}finally{await app.close();const resolved=fs.realpathSync(root),parent=fs.realpathSync(os.tmpdir());if(path.dirname(resolved)!==parent||!path.basename(resolved).startsWith('kan162-http-'))throw Error('Refuse cleanup outside the exact temporary fixture boundary.');fs.rmSync(resolved,{recursive:true,force:true});}
});

test('initial workspace and curriculum reads recover once within the server document', async () => {
  const { productPage } = req('./dist/src/platform/product-page.js');
  const { beginProductRequest } = req('./dist/src/platform/product-request-reference.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'visionary-page-retry-'));
  try {
    const publicRoot = path.join(root, 'public');
    fs.mkdirSync(path.join(publicRoot, '.vite'), { recursive: true });
    fs.mkdirSync(path.join(root, 'server'));
    fs.writeFileSync(path.join(publicRoot, 'index.html'), '<div id="root"></div>');
    fs.writeFileSync(path.join(publicRoot, '.vite', 'manifest.json'), '{}');
    fs.writeFileSync(path.join(root, 'server', 'entry-server.cjs'), [
      'exports.renderPage = async (_template, url, read) => {',
      '  const { id } = await read("/auth/me?passive=1");',
      '  const value = await read(url.searchParams.get("resource"), { accountId: id });',
      '  return { status: 200, html: JSON.stringify(value) };',
      '};',
    ].join('\n'));

    const statuses = [];
    let attempts;
    const accountId = 'synthetic-returning-account';
    async function controllerRead(request) {
      assert.equal(request.headers['x-visionary-account'], accountId);
      attempts++;
      if (statuses.length) {
        const failure = statuses.shift();
        if (failure instanceof Error) throw failure;
        throw Object.assign(Error('Synthetic service response'), { status: failure });
      }
      return { active: 'personal', progress: { title: 'Saved chapter', revision: 4 } };
    }
    const controllers = new Map([
      ['FirebaseProductController', { me: async () => ({ id: accountId }) }],
      ['OverviewController', { workspaces: controllerRead }],
      ['AccountPreferenceController', { read: controllerRead }],
      ['LocalMigrationController', { stageProfile: controllerRead }],
      ['PersonalCurriculumController', { overview: controllerRead, node: controllerRead, progress: controllerRead }],
    ]);
    const render = productPage({ get: token => controllers.get(token.name) ?? {} }, publicRoot, 'https://example.test');

    function documentRequest(resource, responses, destroyed = false) {
      attempts = 0;
      statuses.splice(0, statuses.length, ...responses);
      const res = { destroyed, setHeader() {} };
      return {
        request: { originalUrl: '/dashboard/learn?' + new URLSearchParams({ resource }), headers: {}, res },
        reference: beginProductRequest(res),
      };
    }

    for (const [resource, first] of [
      ['/overview/workspaces?limit=20', 503],
      ['/account/preferences', 504],
      ['/account/learning/curriculum', 502],
      ['/account/learning/curriculum/node', 503],
      ['/account/learning/curriculum/progress', 503],
      ['/account/migration/local/stage-profile?workspaceId=synthetic-personal', 503],
    ]) {
      const { request, reference } = documentRequest(resource, [first]);
      const page = await render(request);
      assert.deepEqual(JSON.parse(page.html), { active: 'personal', progress: { title: 'Saved chapter', revision: 4 } });
      assert.equal(attempts, 2);
      assert.equal(reference.readStatus, undefined);
    }

    for (const status of [401, 403, 404, 409, 429]) {
      const { request } = documentRequest('/overview/workspaces', [status]);
      await assert.rejects(render(request), error => error.status === status);
      assert.equal(attempts, 1);
    }

    const { ServiceUnavailableException } = req('@nestjs/common');
    const damaged = new ServiceUnavailableException({
      code: 'curriculum_place_unconfirmed', message: 'Private details', uid: 'never return this',
    });
    const report = documentRequest('/account/learning/curriculum/progress?recent=1', [damaged]);
    await assert.rejects(render(report.request), error => {
      assert.equal(error.status, 503);
      assert.equal(error.code, 'curriculum_place_unconfirmed');
      assert.equal(error.requestId, report.reference.id);
      assert.doesNotMatch(error.message + JSON.stringify(error), /Private details|never return this/);
      return true;
    });
    assert.equal(attempts, 1);
    const unrelated = documentRequest('/account/learning/curriculum/node', [damaged, damaged]);
    await assert.rejects(render(unrelated.request), error => error.status === 503 && !error.code);
    assert.equal(attempts, 2);

    const outage = documentRequest('/account/learning/curriculum', [503, 503]);
    await assert.rejects(render(outage.request), error => error.status === 503 && error.requestId === outage.reference.id);
    assert.equal(attempts, 2);
    assert.equal(outage.reference.readStatus, 503);

    const disconnected = documentRequest('/account/learning/curriculum', [503], true);
    await assert.rejects(render(disconnected.request), error => error.status === 503);
    assert.equal(attempts, 1);
  } finally {
    const resolved = fs.realpathSync(root);
    assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('visionary-page-retry-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
