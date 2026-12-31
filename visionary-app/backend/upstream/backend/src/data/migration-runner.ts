import { migrationChecksum,assertTransactionalStatement } from './migration-registry';
import { DataTransaction, PostgresMigrationStore } from './migration-store';
import type { RegisteredMigration,ApplyingResult,VerifyResult } from './migration-types';

// Exact forward-only schema artifacts eligible for populated databases after
// release approval. DDL adding columns uses nullable or valid defaults, existing
// constraints are widened, and newly added unique keys retain existing identities.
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
  [31, 'bee8ba1e492e37d83d561663e60a5e1193a07cac37565a610796d4af6c188939'],
  [32, 'ea2095e785d29f7c134670bc442a0ecbac79149b8b50b3971208e1cd9ba2608c'],
  [33, '692eb024556e2e427c1b03a4b903f572b1c46759dd73c6b17767627798ede37c'],
  [34, '9eb113194dc49ff16b68d4953d8f1a5b371d2ef1b3abb7feec711538b710236a'],
  [35, '887da441aaca197e9e394a973f6c07462cc6f389523218fd47f4cc7b53582a28'],
  [36, '5695d8237edc7cf18ec0f1813fef08bdd5f62bd6351977c8111d9040ad9623f6'],
  [37, '1e882353b399e1c6ce96ccc236c24ed266af72d927b78facb6f65b5ffc21a151'],
  [38, '39ccf67efc38702076a473f2badfac1c37d2123ee443b52709012bac3d0216e5'],
  [39, '33b4897ba5ec613d15286b4d11b4bbd82f435dd51d83a7ba18ba0fe246d38ae2'],
  [40, 'ab9bd93d70dd7fcde7911f39bda7ee5d2ec210f60c57d1992df0c9615eed22f1'],
  [41, 'f564c4f4b67e32377f2bb737e83273a66a6ce570d96b3b6b2b6f19ef55b5cd36'],
  [42, '61006b4f887d8da5485f9cf45788712eea74a426c240ca974639365ba6b030ed'],
  [43, '3cf32eb5bd5d84cb95283fbc31339550516548400d7026687a63e3c5edddfc69'],
  [44, '595c865308115769c0310e9ed541c41690294d92d236d1351d99e3a5ae0cb454'],
  [45, '619b5156104bd964d739fcd2b3e5c8836a61aa3c95cd58bb75333fefb786e8f4'],
  [46, '4043376cf0b4eae8b558ec5d45f38ec4b512aa7bfd2f20bd02aee1ad7655c019'],
  [47, '3f74b972cb0ddbca29309664bb37b1a52ad1be03cbb1e84f254b6806150ab230'],
  [48, '495bb7591eefa78f224f79f83e64ad117445c1588b4a656c35cd18bc11952d75'],
  [49, 'b8cb7eb3b55772720d2f396db955c0b052bf96cadbfa875488de14c517b3bed8'],
  [50, 'd148a7b55a71f992ec3f8ac2adb5863b245163642b00af9a5d4781a2921f2c65'],
  [51, 'cf59aeebf8a2f74675d7d0baea1d138719f4e8647d1600602ab514b03a486c39'],
  [52, '9739f1b8da1a1bd35ae353a7989b26582fb398c7db7768ceafa45c54aae329a7'],
  [53, '29d9e90774e9a836b8cf184298c40dfb730c6e3cbf35d4bc13eab9cd28cea62b'],
  [54, 'e9c8c0dfab69538f46efdf40b8652b4c5137133aef75f178c763bb3bb775923d'],
  [55, '21252acb7eff836c238d079c9676103a6b38b0a8cf2a437bf4503c17d0dca273'],
  [56, '543ad5edd66f15add703a314aa1e2fd1fb125ec39e4124c218271c3d8b9ca9f8'],
  [57, '945610fc1556d3b0a38d954bb979905fde9e8a1376843a4c5977698690ac6a00'],
  [58, 'bd4830ecb6ce7718b0d9626270c83c174c6fe6b9aedb6c699f9e6ae72c61a276'],
  [59, '4fb7df22b91d8c83f709ee3010166470b077d793e15df82cd433651aa2bcc6ac'],
  [60, '244e3618d24a5c5197ac23738fdea7c2545eb352a4f8adf3d68c9b7e58a18db3'],
  [61, '87f64ad9534b951bff67d3d59d51ed80a8b86a7f71064d926401b5bc6d9a63aa'],
  [62, 'c4ef123070da287941d755216a2988339dc0fdac9c7d39bbb4f4ba690d1ccb1e'],
  [63, '9e6738d108609e61254e9d2c63e82ac332379e2c78ba94593bf737a84d6f8d29'],
  [64, '77d80330d072825203b50a61b95d7339c2cccba5b7a09bfd6735bcf4e02b8ca1'],
  [65, '61f5d06bdf9d1137d4cb4059042ac8b0d584f60d5e1e91b87503766d44fded9e'],
  [66, 'b64cc1454a762e482bbdea4377e6539b08ba567bbe098778540e35aeb6a95e6d'],
  [67, 'db4c372f8aa94a5054427bd386bdfc4d6eba7fd2f6c1db8205f10fb1ddda9d4a'],
  [68, '9f90b2bf9984d5c9bab54c8d4afd36470467463b54d61a4bcaf275ab98672397'],
  [69, '196d1219904a4d04fc7ea8581b2be6c6153f617211fd6109aee72c72650126e2'],
  [70, 'f862876dc11d3998b2c485df21de41517d368eb354440f1563fc3077ed6bcb95'],
  [71, '3860fd6a53d5c4fd4d38073761f292d97af42a6cccafa29ceecf588bfc6d80d4'],
  [72, 'a793afe688e09de4b9aab74e0bfc50eda10a7e5d00d94439ef60fd860feffc0c'],
  [73, '5dbb33941d8c6e8e61978b196e711e80ea0046b7c015c1aafa0cc06f878f9f0a'],
  [74, 'a534eeba44f0139b57671075770132a3d9fdd3bb683b30f12c092381f36e3675'],
  [75, 'a5bc6824068b5231eb918d719b4dcc48c914ebdb4fd78a4516f7116e44e5d1b6'],
  [76, '6cbe607ba817ed9b9d7720c405d9c298db0116d1a5aaf766181968f79f45ece3'],
  [77, '24b53857fb5aba701ea6f1258e5ddf4fb4847fea04e71c23bcfdda03a4eefb2e'],
  [78, '15c31f1ee3099e182449fbf5463698465989d73da32bbb49d7190b022f47bbe6'],
  [79, 'a8b28bcb7ff6d178f766b5623cfafd05203824dae6fa447008a29c8ba1b0d075'],
  [80, '583b902589737fb7c184a2656fb60dc18fe61ffe3734d8cabbf67937ae88460f'],
  [81, 'd0a78565ff90cfbcc8737d1c5a7a8f676c1dc143e7de5e99e66d234288d1147b'],
  [82, '0a49a1e0ca65c661855df873ffcabe187f8fcd7525cd10d3b5f98649a6ce8aea'],
  [83, '795205fa19ee64db3853f140f1b074639d00472c11e7b4e0a11b0680d90cf9a4'],
  [84, 'caa4b402802a3942e5a1ebe1298b14f1cc4814a8c16ecde83ee891cbdfb13dee'],
  [85, 'f2ea28e55328b26d071efd9fdf043ad123da993392aaa889160ae04ace5777bc'],
  [86, 'bbf1ebdb5856dea524b1dc9a02c20802ee14167c48e18ea1bc1d5645b1d55e0f'],
  [87, 'ee34d9d8df709b8b8e72f74fcf660d870c196dfcdded8253f3bdef24285eeec8'],
  [88, '10e0aa2dce9ad51b82fabd497788b4aeb0c6d6ef1f5bb6aa7c75ac947a4aec7f'],
  [89, '4157deb41589ad2c8a3c2bc0eb0641399ab1c62124b896104128ce5f55c4fb5e'],
  [90, '1d229e1b508e19701833964bdeb3b812a9597f1694299497c62c5b90176dfc3f'],
  [91, 'd63a8035d49932dc6e0154364e5dbeba42e4772ec5b764177565a53a9e3797cf'],
  // Workspace tables, nullable or defaulted columns and indexed relations.
  // 99 replaces the link foreign key so revocation also removes derived shares.
  [92, '695253b6565e0fd83d99f5f67e3fbe0388218674497607f91fcbb2bcc48fc3e7'],
  [93, 'b4e59821c381986ada97bb27566f5d0aeea43e8dd2fceb0f9a4936bea4cf77ad'],
  [94, '08fb336bf3e5eb242e2bfb3c356515999615f07f1f0cba101667df2150b161e5'],
  [95, '465c48d989c27e29ee3d75b1f0cc78fd38ee43efb6ffac4450234f5c5e2193f1'],
  [96, '6da2b5469dc564b895966772d77c9c64e91129cc586fc3a207de34082add5744'],
  [97, 'e2ed48d02d02be45691258252404916d71e1301ce4bddea450f566f4a28c38be'],
  [98, '00893e20fb7fa45e424ebb98e97f62016ea63d1ed7282c9eb7da46fa7f048e40'],
  [99, '5df9379f53291d5fe1d16194f9142478d973392b0840c987a16e457347fd4a50'],
  [100, '7c862db79f6cac925c3eec97a29d74d68f83662d03d09226b9dfe71f7d1c010d'],
  [101, 'efa8028d8f3c17c87f893577b4adf33b4641d36123d11b7f7c5d3ce53e335913'],
  // Existing grants satisfy the deadline constraint with a null expiry.
  [102, 'e0fb9a27d1f87647a96a631a2dadac377776697fe28a2c2ed4240bc43730a43e'],
  // Comment assignment/mentions use empty defaults and a new reaction table.
  [103, '194e047abb99852d45e693fe79f9e3e3a2098d692e394204aee14a25af9bddb6'],
  // Task fields, message depth and form response review use additive columns/tables/indexes.
  [104, '0462866e2f59b49bebdb07bdc7e7280bfad3ca0e28f3734964ba25e5268edf24'],
  [105, 'a0c0221cdcf56ab064dd6bd8d5340a1f58269871363030963d2ffe3899792d9b'],
  [106, '9c05efce7626a875764f078d4ad021b104c912c089b3ac032221ed12d9a829f8'],
  [107, '8b0b80e92de7e7c511c4e79822eeb33c2ce4df475e2dd77918348007cba4d421'],
  [108, '684e2c8cefe139db903e8bcac4b684d46aa88fc7ccb7535316abd1d08f8e00e0'],
  [109, 'c55b23fd840d52532092b5499596783ae373f58ad1941c4eb94aea6b22e9d0ed'],
  [110, '78e4754489b1f53a58faca0fbdd9b83c416072ff6f24b8e63603d1f32cab61cf'],
  [111, '331a148b1b692e8b3f3b77087508a842a7ab0b41241578f4abeeb684dc038daa'],
  [112, '6c4c2a31540a747855f96c776a978652408478c9cf7194dc47c6781bf51565eb'],
  [113, 'c567297aa7b4ff732886a8fb4ee67c472455bb35e11ec11c6bbfb77d3e1b34f9'],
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
