import { migrationChecksum,assertTransactionalStatement } from './migration-registry';
import { DataTransaction, PostgresMigrationStore } from './migration-store';
import type { RegisteredMigration,ApplyingResult,VerifyResult } from './migration-types';

// Exact additive DDL approved for populated databases. Other SQL or prerequisites require review.
const additiveMigrations = new Map([
  [10, '283bf389b899a75a770049c54e469f039cb9a07b3584189332fb8e17fc05a44e'],
  [11, '3b07b2150de2058a333474d58b3e7eead538623f99ad8b041d92074083acb861'],
  [12, 'd325d67a4e554c3996fb6a5096dae9d75b7ea808f814128508f3c2895eb64eb6'],
  [13, '90b5a9429bf4f897311466e1e75e9b159e2dea3f746a1b44b35664b80a73f830'],
  [14, '3bd6bd42017aebd9572580f4b9cb8533fd0366a819fc177123ca335aa0ca6102'],
  [15, '9a388e2b7db512171f465df4fc2f351cfcded599f8c27edace1d3ba477d1a8e2'],
  [16, 'b323f7879d4e8f21c0faa9bd0c866da81f2a2e1e07ccad5742c6684d89dc81a7'],
  [17, '16ceff1217bd796b94f0712801ae0796fbb97b52aa0f90a91c2cb0cad55b56e7'],
  [18, 'c371e5f2e896dc0245f77977deb4fb586f32c8c78a71cd9d658038f5ea01156d'],
  [19, '9c18c05811a2cd8a171dd83d5031c54d21d6ef8d0bef8cfd34d9a096f3f7d945'],
  [20, '55c1f847bcd5488f2c24ac48e17d7f280fc1f4936464cfb3482568052b2c18dc'],
  [21, '9540372a625ef723973170c08958c99018f35210c291be969e9fc7d8e538b9ef'],
  [22, '6b3d4855ba3f1ba8e25d67006f9f6373c300a6db965043fa6246654c807d8af1'],
  [25, 'fbcd461ac07c9faeea0ef05c65598c6fef4bf1edffd60607229e648dc90ca96b'],
  [26, '13d9cce6e28ecad1a1a7ec3691e929a98b6f9247f6381f0c3f87babbae8b3baf'],
  [27, '69ef4b6b16f2c4163e995f61f45f8a91d13503dbe00cc812469efd91449bf180'],
  [28, 'f610062d16a66fbd9fe14ab2e8b52af1033b46c278677a5488851c4eb76f2db6'],
  [29, '96eaf8f561043d0656dd3e40157b95be173c57bb161951df7886bc5e28819708'],
  [30, 'f368609f92be5c5dc6d5f1b945ff4aff6ce193ba0d62a80d998d56da9f0c33a2'],
  [64, '77d80330d072825203b50a61b95d7339c2cccba5b7a09bfd6735bcf4e02b8ca1'],
]);

function reviewedAdditiveDdl(migration: RegisteredMigration): boolean {
  const statements = migration.statements.map(sql => sql.replace(/\r\n/g, '\n'));
  return additiveMigrations.get(migration.version) === migrationChecksum({ ...migration, statements });
}
export class MigrationRunner {
  private readonly migrations:RegisteredMigration[];
  constructor(private readonly store:PostgresMigrationStore,migrations:readonly RegisteredMigration[]){
    this.migrations=JSON.parse(JSON.stringify(migrations));
  }
  private async issues(tx:DataTransaction):Promise<string[]>{
    const issues:string[]=[],seen=new Set<number>();let previous=0;
    if(!this.migrations.length)issues.push('no migrations registered');
    for(const m of this.migrations){
      if(!Number.isSafeInteger(m.version)||m.version<1||seen.has(m.version))issues.push('invalid/duplicate version');
      if(m.version<=previous)issues.push('registry must be in ascending version order');previous=m.version;
      if(!m.name||!m.statements.length||migrationChecksum(m)!==m.checksum)issues.push('artifact checksum invalid');
      if(m.reversible&&!m.down?.length)issues.push('rollback artifact missing');
      if(m.requires.some(v=>v>=m.version||!seen.has(v)))issues.push('invalid prerequisite order');
      for(const sql of [...m.statements,...(m.down??[])]){
        try{assertTransactionalStatement(sql);}catch{issues.push('unsupported migration statement');}
      }
      seen.add(m.version);
    }
    const receipts=await this.store.appliedReceipts(tx),applied=new Set(receipts.map(r=>r.version));
    for(const r of await this.store.history(tx)){
      const m=this.migrations.find(x=>x.version===r.version);
      if(!m||m.name!==r.name||m.checksum!==r.checksum)issues.push('applied migration drift');
    }
    for(const r of receipts){const m=this.migrations.find(x=>x.version===r.version);
      if(m?.requires.some(v=>!applied.has(v)))issues.push('applied prerequisite missing');}
    if(receipts.length&&receipts[receipts.length-1].schemaDigest!==await this.store.schemaDigest(tx))issues.push('physical schema drift');
    return issues;
  }
  async applyAll():Promise<ApplyingResult>{
    return this.store.transaction(async tx=>{
      const issues=await this.issues(tx);if(issues.length)throw Error('MIGRATION_PREFLIGHT_FAILED: '+issues.join('; '));
      const receipts=await this.store.appliedReceipts(tx),applied=new Set(receipts.map(r=>r.version));
      const pending=this.migrations.filter(m=>!applied.has(m.version));
      const retained = pending.length > 0 && !await this.store.isDomainEmpty(tx);
      if(retained && !pending.every(reviewedAdditiveDdl))throw Error('NON_EMPTY_STAGING_DENIED');
      for(const m of pending){
        if(m.requires.some(v=>!applied.has(v)))throw Error('PREREQUISITE_MISSING');
        if (retained && m.version === 11) {
          // The ordering migration alters an existing table. Keep it empty from the check through ALTER.
          await tx.$executeRawUnsafe('LOCK TABLE library_entries IN ACCESS EXCLUSIVE MODE');
          const [entries] = await tx.$queryRawUnsafe<{ present: boolean }[]>('SELECT EXISTS(SELECT 1 FROM library_entries) AS present');
          if (entries.present) throw Error('NON_EMPTY_STAGING_DENIED');
        }
        for(const sql of m.statements)await tx.$executeRawUnsafe(sql);
        await this.store.recordReceipt(tx,m,'applied');applied.add(m.version);
      }
      if (pending.some(reviewedAdditiveDdl)) await this.store.verifyLibraryRuntimeGrants(tx);
      if (pending.some(m => m.version === 17)) await this.store.verifyOriginalRuntimeGrants(tx);
      if (pending.some(m => m.version === 18)) await this.store.verifyProjectRuntimeGrants(tx);
      if (pending.some(m => m.version === 19)) await this.store.verifyProjectUploadRuntimeGrants(tx);
      if (pending.some(m => m.version === 20)) await this.store.verifyInspectionQueueRuntimeGrants(tx);
      if (pending.some(m => m.version === 21)) await this.store.verifyRevisionFileRuntimeGrants(tx);
      if (pending.some(m => m.version === 22)) await this.store.verifyCurriculumIngestionRuntimeGrants(tx);
      if (pending.some(m => m.version === 25)) await this.store.verifyContinuityRuntimeGrants(tx);
      if (pending.some(m => m.version === 26)) await this.store.verifyReadingPositionRuntimeGrants(tx);
      if (pending.some(m => m.version === 27)) await this.store.verifyAccountPreferenceRuntimeGrants(tx);
      if (pending.some(m => m.version === 28)) await this.store.verifyLocalMigrationRuntimeGrants(tx);
      return {applied:pending.length,skipped:receipts.length,receipts:await this.store.appliedReceipts(tx)};
    });
  }
  async verify(expectedApplied:readonly number[]=this.migrations.map(m=>m.version)):Promise<VerifyResult>{
    return this.store.transaction(async tx=>{
      const issues=await this.issues(tx),applied=new Set((await this.store.appliedReceipts(tx)).map(r=>r.version));
      if(new Set(expectedApplied).size!==expectedApplied.length||expectedApplied.some(v=>!this.migrations.some(m=>m.version===v)))issues.push('invalid expected migration state');
      for(const version of expectedApplied)if(!applied.has(version))issues.push('migration not applied: '+version);
      for(const version of applied)if(!expectedApplied.includes(version))issues.push('unexpected applied migration: '+version);
      return {consistent:!issues.length,issues};
    });
  }
  async rollbackLast(){
    return this.store.transaction(async tx=>{
      const issues=await this.issues(tx);if(issues.length)throw Error('MIGRATION_PREFLIGHT_FAILED: '+issues.join('; '));
      const receipts=await this.store.appliedReceipts(tx),latest=receipts[receipts.length-1];
      if(!latest)throw Error('NOTHING_TO_ROLLBACK');
      const m=this.migrations.find(x=>x.version===latest.version)!;
      if(!m.reversible||!m.down?.length)throw Error('ROLLBACK_DENIED');
      if(!(await this.store.isDomainEmpty(tx)))throw Error('NON_EMPTY_STAGING_DENIED');
      for(const sql of m.down)await tx.$executeRawUnsafe(sql);
      await this.store.recordReceipt(tx,m,'rolled_back');
      const history=await this.store.history(tx);return {...history[history.length-1],remainingVersions:receipts.slice(0,-1).map(r=>r.version)};
    });
  }
}
