import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';
const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { withLibraryPublisher } = req('./dist/src/publication/sql-publisher.js');
const { grantLibraryEdition, revokeLibraryGrant, retireLegacyPublication } = req('./dist/src/publication/library-grants.js');
const { syncLibraryNavigation } = req('./dist/src/publication/library-navigation.js');
const { approveTopicPassage, withdrawTopicPassage } = req('./dist/src/publication/topic-readings.js');
const { readLibrary, libraryQuery } = req('./dist/src/learning/library-read.js');
const { readingPositionSave, readReadingPosition, saveReadingPosition } = req('./dist/src/learning/library-reading-position.js');
const { PostgresOverviewStore } = req('./dist/src/overview/postgres-overview.store.js');

const { catalogExpectation } = req('./dist/src/content/content-types.js');
const { IngestionService } = req('./dist/src/ingestion/ingestion.service.js');
const { InMemoryIngestionStore } = req('./dist/src/ingestion/ingestion-store.js');
const { LocalDeterministicEmbedder } = req('./dist/src/ingestion/embedding-adapter.js');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const command = (record,head) => ({commandId:randomUUID(),expectedRevision:record.revision,expectedHeadRevision:head});

test('a licensed, reviewed SQL release is visible only through its live membership, approved lineage and exact edition', async () => {
  const f = await stagingDatabase();
  try {
    await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
    await f.grantRuntime();
    const tables = ['library_content_nodes','library_publications','library_entries','library_grants','library_catalog_releases','library_publication_heads','library_navigation','library_topic_readings'];
    const role = '"' + f.runtimeRole + '"';
    for (const table of tables) {
      await f.db.$executeRawUnsafe('REVOKE ALL ON ' + table + ' FROM ' + role);
      await f.db.$executeRawUnsafe('GRANT SELECT ON ' + table + ' TO ' + role);
    }
    for (const table of ['library_publication_commands','library_publication_events']) {
      await f.db.$executeRawUnsafe('REVOKE ALL ON '+table+' FROM '+role);
    }
    const uid = 'library-reader', publisher = 'source-owner', reviewer = 'source-reviewer';
    await f.db.person.create({ data: { uid } });
    const ws = await f.db.workspace.create({ data: { uid, name: 'Review workspace', slug:'library-test' } });
    const source = { provider:'QA publisher', edition:'QA edition', version:'1' };
    const bytes = Buffer.from('# পরীক্ষার প্রথম অংশ\n\nএটি কেবল পরীক্ষার জন্য তৈরি।\n\n# পরীক্ষার দ্বিতীয় অংশ\n\nএই অংশটি প্রকাশিত পাঠ্যক্রম নয়।');
    const originalDigest = sha(bytes);
    const provenance = { sourceId:'fixture-source',sha256:originalDigest,sourceUrl:'https://publisher.example/fixture',
      lastVerifiedOn:new Date().toISOString().slice(0,10) };
    const decision = { rightsRef:'fixture-rights',signatureRef:'fixture-review',sealSignatureRef:'fixture-seal' };
    const ingestion = new IngestionService(new InMemoryIngestionStore(),new LocalDeterministicEmbedder(16),{
      authority:async (binding,purposes)=>binding.file.digest===originalDigest && purposes.join()==='reference,embedding' ? decision : null,
      readOriginal:async ()=>bytes,
    });
    let workspaceLicensed=true, retrievalAllowed=true, learnerAllowed=true;
    const taxonomy=new Map();
    for(const [index,kind] of ['stage','board','source','subject'].entries()) {
      const row={workspaceId:ws.id,id:'qa-'+kind,parentId:index?Array.from(taxonomy.keys()).at(-1):null,
        kind,title:'Reviewed '+kind,position:10,revision:1,available:true,approvalRef:'fixture-workspace-taxonomy'};
      taxonomy.set(row.id,row);
    }
    const owners={ingestion,workspaceNavigation:async (workspace,ids)=>workspace===ws.id?ids.map(id=>taxonomy.get(id)).filter(Boolean):[],permitsWorkspaceGrant:async (owner,g)=>workspaceLicensed && owner===publisher && g.workspaceId===ws.id && g.rightsRef==='qa-only',
      permitsRetrieval:async ()=>retrievalAllowed,
      access:{publicationGrant:async (admission,original,purposes)=>admission.binding.file.digest===originalDigest &&
        original.sha256===originalDigest && purposes.join()==='retrieval,redistribution' ? decision : null,
        reviewerAssigned:async (actor,scope)=>actor===reviewer && scope.workspaceId===ws.id,
        learnerAllowed:async (actor,scope)=>learnerAllowed && actor===uid && scope.workspaceId===ws.id}};
    const write = action=>withLibraryPublisher(f.db,owners,action);
    const {nodes,siblings,otherBook,concept}=await write(async catalog=>{
      async function publishNode(kind,name,parentId) {
        let row=await catalog.register({kind,name,parentId,sourceNodeId:'fixture-'+name,ownerUid:publisher,
          source:{...source,provenance},license:'fixture license',authoredLanguage:kind==='curriculum'?'en':'bn'});
        row=await catalog.setVisibility(row.publicId,publisher,'public',catalogExpectation(row));
        row=await catalog.approveSource(row.publicId,publisher,'approved',catalogExpectation(row));
        row=await catalog.approveSource(row.publicId,publisher,'released',catalogExpectation(row));
        return catalog.publish(row.publicId,publisher,catalogExpectation(row));
      }
      const nodes=[];
      for(const [kind,title] of [['curriculum','QA curriculum'],['book','পরীক্ষার বই'],['chapter','পরীক্ষার অধ্যায়'],['topic','পরীক্ষার বিষয়']]) {
        nodes.push(await publishNode(kind,title,nodes.at(-1)?.publicId??null));
      }
      const siblings=[];
      for(const name of ['Z introduction','A appendix']) siblings.push(await publishNode('chapter',name,nodes[1].publicId));
      const otherBook=await publishNode('book','Second fixture book',nodes[0].publicId);
      const concept=await publishNode('concept','পরীক্ষার ধারণা',nodes.at(-1).publicId);
      return {nodes,siblings,otherBook,concept};
    });
    async function startEdition(identity,nodeKey=nodes[1].publicId) {
      const {job}=await ingestion.startIngestion({requesterUid:publisher,
      authorization:{ownerUid:publisher,workspaceId:ws.id,rightsGrant:'fixture-processing',processingConsent:true},
      object:{ownerUid:publisher,objectRef:'fixture/'+originalDigest,generation:'1',manifestDigest:sha('fixture manifest'),digest:originalDigest,
        byteSize:bytes.length,contentType:'text/markdown',scanVerdict:'clean',scannedAt:new Date().toISOString(),manifestVerified:true},
      content:bytes,provenance:{...identity,language:'bn',sourceId:provenance.sourceId,contentPublicId:nodeKey}});
    assert.equal((await ingestion.run(job.jobId)).status,'succeeded');
    return {ownerUid:publisher,workspaceId:ws.id,nodeKey,source:identity,jobId:job.jobId};
    }
    const scope=await startEdition(source);
    const legacy={...scope,publicationId:'pub-legacy',state:'released',revision:1,ingestion:{evaluationPassed:true},pointer:null};
    await f.db.$executeRawUnsafe('INSERT INTO library_publications(id,record) VALUES ($1,$2::jsonb)',legacy.publicationId,JSON.stringify(legacy));
    const retire=(actor,rev)=>write((_c,_p,tx)=>retireLegacyPublication(tx,actor,legacy.publicationId,rev));
    await assert.rejects(retire(reviewer,1),/owned legacy/);
    await assert.rejects(retire(publisher,0),/current legacy/);
    await retire(publisher,1); await retire(publisher,1);
    const [legacyAudit]=await f.db.$queryRawUnsafe('SELECT event FROM library_publication_events WHERE publication_id=$1',legacy.publicationId);
    assert.deepEqual(legacyAudit.event.previous,legacy);
    const draftId=randomUUID();
    const draft=await write((_c,p)=>p.createDraft(publisher,draftId,scope));
    assert.deepEqual(await write((_c,p)=>p.createDraft(publisher,draftId,scope)),draft);
    await assert.rejects(write((_c,_p,tx)=>retireLegacyPublication(tx,publisher,draft.publicationId,0)),/owned legacy/);
    await assert.rejects(write((_c,p)=>p.createDraft(publisher,randomUUID(),scope)),error=>error.code==='DUPLICATE_PUBLICATION');
    const submitted=await write((_c,p)=>p.submitDraft(draft.publicationId,publisher,command(draft)));
    const reviewed=await write((_c,p)=>p.approve(draft.publicationId,reviewer,command(submitted),'Reviewed fixture'));
    const publishCommand=command(reviewed,0);
    const publish=()=>write((_c,p)=>p.release(draft.publicationId,publisher,publishCommand));
    await assert.rejects(write(async (_c,p)=>{await p.release(draft.publicationId,publisher,publishCommand);throw Error('rolled back');}),/rolled back/);
    const release=await publish();
    assert.deepEqual(await publish(),release);
    const id=release.publicationId, digest=release.pointer.targetDigest, book=nodes[1].publicId;
    const entries=[];
    for (const [index,kind] of ['stage','board','source','subject','book','chapter','topic'].entries()) {
      const content=nodes[Math.max(0,index-3)];
      entries.push({ id:index<4?'qa-'+kind:content.publicId, parentId:entries.at(-1)?.id??null,
        kind,title:index<4?'QA '+kind:content.name,contentId:content.publicId,contentRevision:content.revision,position:kind==='chapter'?2:0 });
    }
    siblings.forEach((s,i)=>entries.push({id:s.publicId,parentId:book,kind:'chapter',title:s.name,contentId:s.publicId,contentRevision:s.revision,position:i}));
    const grant={workspaceId:ws.id,publicationId:id,digest,rightsRef:'qa-only',roles:['OWNER'],expiresAt:null};
    const enroll=(manifest=entries)=>write((_c,_p,tx)=>grantLibraryEdition(tx,publisher,owners,grant,manifest));
    await enroll(); await enroll();
    await assert.rejects(enroll(entries.map((row,i)=>i===0?{...row,title:'Replacement'}:row)),/Review a new release/);
    const store=new PostgresOverviewStore(f.runtime,{role:f.runtimeRole,schema:f.schema,database:new URL(f.config.runtimeUrl).pathname.slice(1)},async()=>{throw Error('unused');});
    const read=(query={},bindings=owners)=>store.withWorkspace(uid,ws.id,(tx,role)=>readLibrary(tx,uid,role,libraryQuery({workspaceId:ws.id,locale:'hi',...query}),bindings));
    assert.deepEqual((await read()).items.map(row=>row.id),['qa-stage']);
    // Deny-only rows model previously distributed editions whose external rights were revoked.
    // The final eligible edition still goes through the real review and ingestion services.
    await f.db.$executeRawUnsafe(`INSERT INTO library_content_nodes(id,record)
      SELECT 'denied-book-'||i,jsonb_set(n.record,'{publicId}',to_jsonb('denied-book-'||i))
      FROM library_content_nodes n CROSS JOIN generate_series(1,70) i WHERE n.id=$1`,book);
    await f.db.$executeRawUnsafe(`INSERT INTO library_publications(id,record)
      SELECT 'denied-'||i,jsonb_set(jsonb_set(p.record,'{publicationId}',to_jsonb('denied-'||i)),'{nodeKey}',to_jsonb('denied-book-'||i))
      FROM library_publications p CROSS JOIN generate_series(1,70) i WHERE p.id=$1`,id);
    await f.db.$executeRawUnsafe(`INSERT INTO library_publication_heads(node_key,owner_uid,workspace_id,revision,publication_id)
      SELECT 'denied-book-'||i,$1,$2,1,'denied-'||i FROM generate_series(1,70) i`,publisher,ws.id);
    await f.db.$executeRawUnsafe(`INSERT INTO library_entries(publication_id,digest,id,parent_id,kind,title,content_id,content_revision,position)
      SELECT 'denied-'||i,e.digest,CASE WHEN e.kind='book' THEN 'denied-book-'||i ELSE e.id END,e.parent_id,e.kind,e.title,
        CASE WHEN e.kind='book' THEN 'denied-book-'||i ELSE e.content_id END,e.content_revision,e.position
      FROM library_entries e CROSS JOIN generate_series(1,70) i WHERE e.publication_id=$1 AND e.kind NOT IN ('chapter','topic')`,id);
    await f.db.$executeRawUnsafe(`INSERT INTO library_grants(workspace_id,publication_id,digest,rights_ref,roles)
      SELECT $1,'denied-'||i,$2,'expired-external-rights',ARRAY['OWNER'] FROM generate_series(1,70) i`,ws.id,digest);
    await f.db.$executeRawUnsafe("UPDATE library_entries SET title='Withdrawn display title',position=0 WHERE publication_id='denied-1' AND kind='stage'");
    for (const finalAllowed of [true,false]) {
      let calls=0,after=null,partialPages=0;
      const filtered={...owners,permitsWorkspaceGrant:async (_uid,g)=>{calls++;return finalAllowed && g.publicationId===id;}};
      const cursors=new Set();
      do {
        calls=0;
        const response=await read({limit:'1',...(after?{after}:{})},filtered);
        assert.ok(calls<=8);
        if(response.nextCursor) {
          assert.equal(response.checking,true); assert.deepEqual(response.items,[]); assert.deepEqual(response.trail,[]);
          assert.equal(response.publication,null); assert.match(response.nextCursor,/^p![0-9a-f]{64}$/);
          assert.equal(cursors.has(response.nextCursor),false);
          cursors.add(response.nextCursor); partialPages++;
        } else assert.deepEqual(response.items,finalAllowed?[{id:'qa-stage',kind:'stage',title:'Reviewed stage'}]:[]);
        after=response.nextCursor;
      } while(after && partialPages<12);
      assert.equal(after,null); assert.equal(partialPages,8);
      const [foreignCursor]=cursors;
      await assert.rejects(read({node:'qa-subject',after:foreignCursor},filtered),err=>err.getStatus()===404);
    }
    const otherScope=await startEdition(source,otherBook.publicId);
    const otherRelease=await write(async (_c,p)=>{
      const d=await p.createDraft(publisher,randomUUID(),otherScope);
      const submitted=await p.submitDraft(d.publicationId,publisher,command(d));
      const reviewed=await p.approve(d.publicationId,reviewer,command(submitted),'Reviewed second book');
      return p.release(d.publicationId,publisher,command(reviewed,0));
    });
    const otherEntries=entries.filter(e=>!['chapter','topic'].includes(e.kind)).map(e=>{
      if(e.kind==='book') return {...e,id:otherBook.publicId,contentId:otherBook.publicId,contentRevision:otherBook.revision,title:otherBook.name,parentId:'second-subject'};
      const prefix=taxonomy.get(e.id);
      const id='second-'+e.kind, parentId=prefix.parentId?.replace('qa-','second-')??null;
      taxonomy.set(id,{...prefix,id,parentId,position:5,title:'Another '+e.kind});
      return {...e,id,parentId};
    });
    const otherGrant={...grant,publicationId:otherRelease.publicationId,digest:otherRelease.pointer.targetDigest};
    await write((_c,_p,tx)=>grantLibraryEdition(tx,publisher,owners,otherGrant,otherEntries));
    const ordered=await read({limit:'1'});
    assert.deepEqual(ordered.items,[{id:'second-stage',kind:'stage',title:'Another stage'}]);
    let rest=await read({limit:'1',after:ordered.nextCursor});
    while(rest.checking) rest=await read({limit:'1',after:rest.nextCursor});
    assert.deepEqual(rest.items,[{id:'qa-stage',kind:'stage',title:'Reviewed stage'}]);
    assert.equal(rest.nextCursor,null);
    const originalStage=taxonomy.get('second-stage');
    taxonomy.set(originalStage.id,{...originalStage,revision:2,available:false});
    await write((_c,_p,tx)=>syncLibraryNavigation(tx,owners,ws.id,[originalStage.id]));
    taxonomy.set(originalStage.id,originalStage);
    await assert.rejects(write((_c,_p,tx)=>syncLibraryNavigation(tx,owners,ws.id,[originalStage.id])),/current approval/);
    await f.db.$executeRawUnsafe("UPDATE library_grants SET revoked_at=statement_timestamp() WHERE workspace_id=$1 AND rights_ref='expired-external-rights'",ws.id);
    const listed=(await read({node:'qa-subject'})).items[0];
    assert.deepEqual(listed.publication,{sourceId:provenance.sourceId,revision:digest,provider:source.provider,edition:source.edition,version:source.version,language:'bn'});
    const edition=createHash('sha256').update(JSON.stringify([book,provenance.sourceId,digest,source.provider,source.edition,'bn'])).digest('hex');
    const first=await read({node:book,edition,limit:'1'});
    assert.equal(first.items[0].title,'Z introduction');
    const second=await read({node:book,edition,limit:'1',after:first.nextCursor});
    assert.equal(second.items[0].title,'A appendix');
    const last=await read({node:book,edition,limit:'1',after:second.nextCursor});
    assert.equal(last.items[0].title,nodes[2].name);
    assert.equal(last.nextCursor,null);
    assert.equal((await read({node:nodes[3].publicId,edition})).trail.at(-1).title,nodes[3].name);
    const topicQuery={node:nodes[3].publicId,edition};
    assert.deepEqual((await read(topicQuery)).reading,{after:null,next:null,passage:null});
    const lineage=[...nodes,concept].map(({publicId,revision})=>({publicId,revision}));
    const material=await ingestion.getResult(scope.jobId,publisher);
    const [a,b]=material.chunks;
    const review=part=>({publicationId:id,digest,topicId:nodes[3].publicId,conceptId:concept.publicId,
      lineage,chunkId:part.chunkId,textDigest:sha(part.text),position:part.index});
    const approve=(actor,input,bindings=owners)=>write((_c,_p,tx)=>approveTopicPassage(tx,bindings,actor,input));
    await assert.rejects(approve(publisher,review(a)),/Independent review/);
    await assert.rejects(approve(reviewer,{...review(a),textDigest:sha('different text')}),/changed/);
    await assert.rejects(approve(reviewer,{...review(a),lineage:lineage.map((r,i)=>i===2?{...r,revision:r.revision+1}:r)}));
    const tampered={...material,chunks:material.chunks.map((row,i)=>i===0?{...row,sectionPath:'Other section'}:row)};
    await assert.rejects(approve(reviewer,review(a),{...owners,ingestion:{
      getEvaluatedJob:ingestion.getEvaluatedJob.bind(ingestion),getResult:async()=>tampered}}),/evaluated original/);
    let assigned=true;
    await assert.rejects(approve(reviewer,review(a),{...owners,
      access:{...owners.access,reviewerAssigned:async()=>assigned},
      ingestion:{getEvaluatedJob:ingestion.getEvaluatedJob.bind(ingestion),getResult:async()=>{assigned=false;return material;}}
    }),/assignment has ended/);
    const firstReading=await approve(reviewer,review(a));
    assert.equal(await approve(reviewer,review(a)),firstReading);
    const lastReading=await approve(reviewer,review(b));
    const firstPassage=(await read(topicQuery)).reading;
    assert.deepEqual(firstPassage.passage,{id:firstReading,title:concept.name,text:a.text,language:'bn',sourceVersion:source.version,contentType:'text/markdown',section:a.sectionPath});
    const nextReading={...topicQuery,readingAfter:firstPassage.next};
    const lastPassage=(await read(nextReading)).reading;
    assert.equal(lastPassage.passage.id,lastReading);
    assert.equal(lastPassage.passage.text,b.text);
    assert.equal(lastPassage.next,null);
    for (const table of ['library_reading_positions', 'library_reading_commands']) {
      await f.db.$executeRawUnsafe('REVOKE ALL ON ' + table + ' FROM ' + role);
    }
    const positionGrants = readFileSync(new URL('../../../../infrastructure/gcp/reading-position-grants.sql', import.meta.url), 'utf8')
      .replaceAll('product.', '"' + f.schema + '".').replaceAll('WORKSPACE_ROLE', role);
    for (const statement of positionGrants.split(';').map(sql => sql.trim()).filter(Boolean)) {
      await f.db.$executeRawUnsafe(statement);
    }
    const readingScope = { uid, workspaceId: ws.id, locale: 'hi' };
    const currentPosition = (reader = readingScope) => store.withWorkspace(reader.uid, reader.workspaceId,
      (tx, viewer) => readReadingPosition(tx, reader, viewer, owners));
    const savePosition = raw => store.withWorkspace(uid, ws.id,
      (tx, viewer) => saveReadingPosition(tx, readingScope, viewer, readingPositionSave(raw), owners));
    const saveCommand = { version: 1, workspaceId: ws.id, locale: 'hi', commandId: randomUUID(), expectedRevision: 0,
      position: { ...nextReading, passageId: lastReading, line: 1, fraction: 1_250 } };
    assert.deepEqual(await currentPosition(), { revision: 0, position: null, status: 'empty' });
    await assert.rejects(savePosition({ ...saveCommand, position: { ...saveCommand.position, passageId: firstReading } }), err => err.getStatus() === 404);
    await assert.rejects(savePosition({ ...saveCommand, position: { ...saveCommand.position, fraction: 10_001 } }), err => err.getStatus() === 400);
    const savedPosition = await savePosition(saveCommand);
    assert.deepEqual(savedPosition, { revision: 1, position: saveCommand.position, status: 'saved', title: concept.name, replayed: false });
    assert.deepEqual(await savePosition(saveCommand), { ...savedPosition, replayed: true });
    await assert.rejects(savePosition({ ...saveCommand, position: { ...saveCommand.position, line: 0 } }), err => err.getStatus() === 409);
    await assert.rejects(savePosition({ ...saveCommand, position: { ...saveCommand.position, line: 100 } }), err => err.getStatus() === 400);
    await assert.rejects(savePosition({ ...saveCommand, commandId: randomUUID() }), err => err.getStatus() === 409);
    const { replayed: _replayed, ...readback } = savedPosition;
    assert.deepEqual(await currentPosition(), readback);
    await f.db.$executeRawUnsafe('GRANT UPDATE (withdrawn) ON library_topic_readings TO '+role);
    await assert.rejects(read(nextReading),err=>err.getStatus()===503);
    await f.db.$executeRawUnsafe('REVOKE UPDATE (withdrawn) ON library_topic_readings FROM '+role);
    const otherWorkspace=await f.db.workspace.create({data:{uid,name:'Another workspace',slug:'library-reading-test'}});
    assert.deepEqual(await currentPosition({ ...readingScope, workspaceId: otherWorkspace.id }), { revision: 0, position: null, status: 'empty' });
    await assert.rejects(store.withWorkspace(uid,otherWorkspace.id,(tx,role)=>readLibrary(tx,uid,role,
      libraryQuery({workspaceId:otherWorkspace.id,locale:'hi',...nextReading}),owners)),err=>err.getStatus()===404);
    await assert.rejects(read({...nextReading,locale:'en'}),err=>err.getStatus()===404);
    await assert.rejects(read({...nextReading,node:book}),err=>err.getStatus()===404);
    await assert.rejects(read(topicQuery,{...owners,permitsRetrieval:async sources=>{
      if(sources.length===5) throw Error('Unavailable source authority');
      return true;
    }}),err=>err.getStatus()===503);
    const deniedConcept=await read(topicQuery,{...owners,permitsRetrieval:async sources=>sources.length<5});
    assert.equal(deniedConcept.reading.passage,null);
    await assert.rejects(read(topicQuery,{...owners,permitsRetrieval:async sources=>{
      if(sources.length===5) learnerAllowed=false;
      return true;
    }}),err=>err.getStatus()===404);
    learnerAllowed=false;
    await assert.rejects(read(nextReading),err=>err.getStatus()===404);
    learnerAllowed=true;
    const withdraw=actor=>write((_c,_p,tx)=>withdrawTopicPassage(tx,owners,actor,id,digest,topicQuery.node,firstReading));
    await assert.rejects(withdraw(uid),/assigned reviewer/);
    await withdraw(reviewer);
    assert.deepEqual(await currentPosition(), { revision: 1, position: null, status: 'unavailable' });
    await assert.rejects(savePosition(saveCommand), err => err.getStatus() === 404);
    await assert.rejects(approve(reviewer,review(a)),/existing passage review/);
    await assert.rejects(read(nextReading),err=>err.getStatus()===404);
    assert.equal((await read(topicQuery)).reading.passage.id,lastReading);
    await write(c=>c.withdraw(concept.publicId,publisher,catalogExpectation(concept)));
    assert.equal((await read(topicQuery)).reading.passage,null);
    await assert.rejects(read({node:book,edition:'0'.repeat(64)}),err=>err.getStatus()===412);
    const corrupt=async (path,value)=>f.db.$executeRawUnsafe('UPDATE library_publications SET record=jsonb_set(record,$2::text[],$3::jsonb) WHERE id=$1',id,path,JSON.stringify(value));
    await assert.rejects(read({},null),error=>error.getStatus()===503);
    await assert.rejects(read({},{...owners,permitsRetrieval:async()=>{throw Error('service offline');}}),error=>error.code==='AUTHORITY_UNAVAILABLE');
    await f.db.$executeRawUnsafe('GRANT SELECT (response) ON library_publication_commands TO '+role);
    await assert.rejects(read(),error=>error.getStatus()===503);
    await f.db.$executeRawUnsafe('REVOKE SELECT (response) ON library_publication_commands FROM '+role);
    workspaceLicensed=false; assert.deepEqual((await read()).items,[]); workspaceLicensed=true;
    retrievalAllowed=false; assert.deepEqual((await read()).items,[]); retrievalAllowed=true;
    learnerAllowed=false; assert.deepEqual((await read()).items,[]); learnerAllowed=true;
    await corrupt(['evidence','inputDigest'],'0'.repeat(64));
    assert.deepEqual((await read()).items,[]);
    await corrupt(['evidence','inputDigest'],release.evidence.inputDigest);
    await f.db.$executeRawUnsafe("UPDATE library_content_nodes SET record=jsonb_set(record,'{source,releasedAt}',to_jsonb($2::text)) WHERE id=$1", nodes[0].publicId, '2099-01-01T00:00:00.000Z');
    assert.deepEqual((await read()).items,[]);
    await f.db.$executeRawUnsafe("UPDATE library_content_nodes SET record=$2::jsonb WHERE id=$1", nodes[0].publicId, JSON.stringify(nodes[0]));
    const root=nodes[0];
    assert.equal((await write(c=>c.setVisibility(root.publicId,publisher,'public',catalogExpectation(root)))).revision,root.revision);
    assert.equal((await write(c=>c.publish(book,publisher,catalogExpectation(nodes[1])))).revision,nodes[1].revision);
    let staged=await write(catalog=>catalog.updateSourceVersion(book,publisher,{...source,version:'2',provenance},catalogExpectation(nodes[1])));
    assert.equal((await read({node:book,edition})).items.length,3);
    staged=await write(c=>c.updateSourceVersion(book,publisher,{...source,provenance},catalogExpectation(staged)));
    assert.equal((await read({node:book,edition})).items.length,3);
    staged=await write(c=>c.updateSourceVersion(book,publisher,{...source,version:'2',provenance},catalogExpectation(staged)));
    await write((_c,_p,tx)=>revokeLibraryGrant(tx,publisher,ws.id,id,digest));
    await assert.rejects(enroll(),/revoked/);
    assert.deepEqual((await read()).items,[]);
    staged=await write(async catalog=>{
      let node=await catalog.approveSource(book,publisher,'approved',catalogExpectation(staged));
      node=await catalog.approveSource(book,publisher,'released',catalogExpectation(node));
      return catalog.publish(book,publisher,catalogExpectation(node));
    });
    const nextScope=await startEdition({...source,version:'2'});
    const successor=await write((_c,p)=>p.createDraft(publisher,randomUUID(),nextScope));
    const submittedNext=await write((_c,p)=>p.submitDraft(successor.publicationId,publisher,command(successor)));
    const approvedNext=await write((_c,p)=>p.approve(successor.publicationId,reviewer,command(submittedNext),'Reviewed revision'));
    const race=await Promise.allSettled([0,1].map(()=>write((_c,p)=>p.release(successor.publicationId,publisher,command(approvedNext,1)))));
    assert.equal(race.filter(row=>row.status==='fulfilled').length,1);
    assert.equal(race.find(row=>row.status==='rejected').reason.code,'CONCURRENT_REVISION_CONFLICT');
    const current=race.find(row=>row.status==='fulfilled').value;
    assert.equal(current.pointer.revision,2);
    assert.equal((await write((_c,p)=>p.listEvents(id,publisher))).events.at(-1).type,'superseded');
    assert.deepEqual(await publish(),release);
    assert.deepEqual((await read({},null)).items,[]);
    const nextEntries=entries.filter(row=>!['topic','chapter'].includes(row.kind)).map(row=>row.kind==='book'?{...row,contentRevision:staged.revision}:row);
    await write((_c,_p,tx)=>grantLibraryEdition(tx,publisher,owners,{...grant,publicationId:current.publicationId,digest:current.pointer.targetDigest},nextEntries));
    assert.equal((await read({node:'qa-subject'})).items[0].publication.revision,current.pointer.targetDigest);
    await assert.rejects(read({node:book,edition}),error=>error.getStatus()===412);
    await write((_c,p)=>p.withdraw(current.publicationId,publisher,command(current,2)));
    assert.deepEqual((await read({},null)).items,[]);
    assert.deepEqual(await write((_c,p)=>p.getHead(id,publisher)),{publicationId:null,revision:3});
    await assert.rejects(f.runtime.$queryRawUnsafe('SELECT response FROM library_publication_commands LIMIT 1'));
    await assert.rejects(f.runtime.$executeRawUnsafe('UPDATE library_publications SET record=record WHERE id=$1',id));
  } finally { await f.close(); }
});
