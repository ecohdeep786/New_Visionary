import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fixture from '../data-02/postgres-fixture.cjs';
const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { withLibraryPublisher } = req('./dist/src/publication/sql-publisher.js');
const { readLibrary, libraryQuery } = req('./dist/src/learning/library-read.js');
const { PostgresOverviewStore } = req('./dist/src/overview/postgres-overview.store.js');

test('a licensed, reviewed SQL release is visible only through its live membership, approved lineage and exact edition', async () => {
  const f = await stagingDatabase();
  try {
    await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
    await f.grantRuntime();
    const tables = ['library_content_nodes','library_publications','library_entries','library_grants'];
    const role = '"' + f.runtimeRole + '"';
    for (const table of tables) {
      await f.db.$executeRawUnsafe('REVOKE ALL ON ' + table + ' FROM ' + role);
      await f.db.$executeRawUnsafe('GRANT SELECT ON ' + table + ' TO ' + role);
    }
    const uid = 'library-reader', publisher = 'source-owner', reviewer = 'source-reviewer';
    await f.db.person.create({ data: { uid } });
    const ws = await f.db.workspace.create({ data: { uid, name: 'Review workspace', slug:'library-test' } });
    const source = { provider:'QA publisher', edition:'QA edition', version:'1' };
    const { nodes, release } = await withLibraryPublisher(f.db, async (catalog, publications) => {
      const nodes = [];
      for (const kind of ['curriculum','book','chapter','topic']) {
        const node = await catalog.register({ kind, name:'QA '+kind, parentId:nodes.at(-1)?.publicId ?? null,
          ownerUid:publisher, source, license:'disposable-qa-only', authoredLanguage:'bn' });
        await catalog.approveSource(node.publicId,publisher,'approved');
        await catalog.approveSource(node.publicId,publisher,'released');
        nodes.push(await catalog.publish(node.publicId,publisher));
      }
      const draft = await publications.submitForReview({ requesterUid:publisher, ownerUid:publisher, workspaceId:ws.id,
        nodeKey:nodes[1].publicId, source, ingestion:{jobId:'qa-ingestion',inputDigest:'qa-snapshot',evaluationPassed:true} });
      await publications.approve(draft.publicationId,reviewer,'Disposable edition');
      const release = await publications.release(draft.publicationId,publisher,draft.revision);
      return {nodes,release};
    });
    const id=release.publicationId, digest=release.pointer.targetDigest, book=nodes[1].publicId;
    await f.db.$transaction(async tx => {
      let parent=null;
      for (const [index,kind] of ['stage','board','source','subject','book','chapter','topic'].entries()) {
        const content=nodes[Math.max(0,index-3)];
        const key=index<4 ? 'qa-'+kind : content.publicId;
        await tx.$executeRawUnsafe('INSERT INTO library_entries(publication_id,digest,id,parent_id,kind,title,content_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          id,digest,key,parent,kind,index<4 ? 'QA '+kind : content.name,content.publicId);
        parent=key;
      }
      await tx.$executeRawUnsafe("INSERT INTO library_grants(workspace_id,publication_id,digest,rights_ref,roles) VALUES ($1,$2,$3,'qa-only',ARRAY['OWNER'])",ws.id,id,digest);
    });
    const store=new PostgresOverviewStore(f.runtime,{role:f.runtimeRole,schema:f.schema,database:new URL(f.config.runtimeUrl).pathname.slice(1)},async()=>{throw Error('unused');});
    const read=(query={})=>store.withWorkspace(uid,ws.id,(tx,role)=>readLibrary(tx,uid,role,libraryQuery({workspaceId:ws.id,locale:'hi',...query})));
    assert.deepEqual((await read()).items.map(row=>row.id),['qa-stage']);
    const listed=(await read({node:'qa-subject'})).items[0];
    assert.deepEqual(listed.publication,{sourceId:book,revision:digest,provider:source.provider,edition:source.edition,language:'bn'});
    const edition=createHash('sha256').update(JSON.stringify([book,book,digest,source.provider,source.edition,'bn'])).digest('hex');
    assert.equal((await read({node:nodes[3].publicId,edition})).trail.at(-1).title,'QA topic');
    await assert.rejects(read({node:book,edition:'0'.repeat(64)}),err=>err.getStatus()===412);
    const corrupt=async (path,value)=>f.db.$executeRawUnsafe('UPDATE library_publications SET record=jsonb_set(record,$2::text[],$3::jsonb) WHERE id=$1',id,path,JSON.stringify(value));
    await corrupt(['ingestion','inputDigest'],'different');
    assert.deepEqual((await read()).items,[]);
    await corrupt(['ingestion','inputDigest'],'qa-snapshot');
    await withLibraryPublisher(f.db,catalog=>catalog.withdraw(nodes[0].publicId,publisher));
    assert.deepEqual((await read()).items,[]);
    await assert.rejects(read({node:nodes[3].publicId,edition}),err=>err.getStatus()===404);
    await withLibraryPublisher(f.db,catalog=>catalog.publish(nodes[0].publicId,publisher));
    assert.equal((await read()).items.length,1);
    await withLibraryPublisher(f.db,(_catalog,publications)=>publications.withdraw(id,publisher));
    assert.deepEqual((await read()).items,[]);
    assert.equal((await withLibraryPublisher(f.db,(_catalog,publications)=>publications.listEvents(id,publisher))).events.at(-1).type,'withdrawn');
    await assert.rejects(f.runtime.$executeRawUnsafe('UPDATE library_publications SET record=record WHERE id=$1',id));
  } finally { await f.close(); }
});
