// CONTENT-02 — the bounded stage implementations. Each stage is a pure
// transformation over explicit inputs (no hidden state, no network except the
// injected embedding adapter) so the same bytes always produce the same
// artifacts: restarts, retries and replays stay idempotent, and every refusal
// is a typed error, never a silent truncation.
import { createHash } from 'node:crypto';
import {
  DEFAULT_INGESTION_BOUNDS,SUPPORTED_CONTENT_TYPES,TRANSFORMATION_VERSIONS,
} from './ingestion-bounds';
import { IngestionError } from './ingestion-errors';
import type {
  ChunkRecord,EmbeddingModelDescriptor,EvaluationReceipt,ParsedDocument,
  PageMarker,SectionSpan,SourceObjectReceipt,SourceProvenance,
} from './ingestion-types';
import type { IngestionBounds } from './ingestion-bounds';

export type ResolvedBounds=IngestionBounds & typeof DEFAULT_INGESTION_BOUNDS;

export function resolveBounds(bounds?:Partial<IngestionBounds>):ResolvedBounds{
  const resolved = { ...DEFAULT_INGESTION_BOUNDS, ...bounds };
  const positiveLimits = [resolved.maxBytes, resolved.maxChars, resolved.maxChunks, resolved.maxChunkChars,
    resolved.maxSections, resolved.embedBatchSize];
  if (Object.keys(resolved).some(key => !(key in DEFAULT_INGESTION_BOUNDS)) || !positiveLimits.every(value => Number.isSafeInteger(value) && value > 0)
    || !Number.isFinite(resolved.maxDuplicateRatio) || resolved.maxDuplicateRatio < 0 || resolved.maxDuplicateRatio > 1) {
    throw new IngestionError('INPUT_TOO_LARGE', 'Invalid ingestion limits.');
  }
  return resolved;
}

export function digestOf(value:unknown):string{
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// ---------------------------------------------------------------------------
// scan — the FILE-01/02 receipt gate. Ingestion never rescans bytes; it only
// accepts a clean, scanned, manifest-verified generation and enforces bounds.
// ---------------------------------------------------------------------------

export interface ScanGateOutput {
  objectRef:string;
  digest:string;
  byteSize:number;
  contentType:string;
  notes:string[];
}

export function scanGate(object:SourceObjectReceipt,bounds:ResolvedBounds):ScanGateOutput{
  const notes:string[]=[];
  if(!object.objectRef||!object.digest)throw new IngestionError('OBJECT_UNVERIFIED','missing object reference or digest','scan');
  if(!object.manifestVerified)throw new IngestionError('OBJECT_UNVERIFIED','object generation reference not verified against its manifest','scan');
  if(!object.scannedAt||object.scanVerdict==='unscanned')throw new IngestionError('SCAN_NOT_CLEAN','object has no completed scan receipt','scan');
  if(object.scanVerdict!=='clean')throw new IngestionError('SCAN_NOT_CLEAN','object scan verdict is '+object.scanVerdict,'scan');
  if(!Number.isSafeInteger(object.byteSize)||object.byteSize<0)throw new IngestionError('INPUT_TOO_LARGE','object byte size is not a bounded number','scan');
  if(object.byteSize>bounds.maxBytes)throw new IngestionError('INPUT_TOO_LARGE','object '+object.byteSize+' bytes exceeds bound '+bounds.maxBytes,'scan');
  if(!SUPPORTED_CONTENT_TYPES.includes(object.contentType))throw new IngestionError('UNSUPPORTED_TYPE','content type '+object.contentType+' is not a supported ingestion input','scan');
  notes.push('scan gate '+TRANSFORMATION_VERSIONS.scan+' accepted verified generation');
  return {objectRef:object.objectRef,digest:object.digest,byteSize:object.byteSize,contentType:object.contentType,notes};
}

// ---------------------------------------------------------------------------
// parse — bounded text extraction. Supports text/plain and text/markdown:
// newline normalization, form-feed page markers and markdown headings become
// page/section structure; everything else is refused or fails loudly.
// ---------------------------------------------------------------------------

const HEADING_RE=/(^|[\n\f])(#{1,6})[ \t]+([^\n\f]*)/g;

export function parseStage(bytes:Buffer,contentType:string,bounds:ResolvedBounds):ParsedDocument{
  const warnings:string[]=[];
  if(!SUPPORTED_CONTENT_TYPES.includes(contentType))throw new IngestionError('UNSUPPORTED_TYPE','content type '+contentType+' is not a supported ingestion input','parse');
  const text=decodeUtf8(bytes);
  if(text.length>bounds.maxChars)throw new IngestionError('INPUT_TOO_LARGE','decoded document '+text.length+' chars exceeds bound '+bounds.maxChars,'parse');

  const normalized=text.replace(/\r\n?/g,'\n');
  if(normalized!==text)warnings.push('newline normalization applied');

  const pages:PageMarker[]=[{page:1,charStart:0}];
  for(let i=0;i<normalized.length;i++){
    if(normalized.charCodeAt(i)===12){
      pages.push({page:pages.length+1,charStart:i+1});
    }
  }

  const headings:{path:string;level:number;charStart:number}[]=[];
  HEADING_RE.lastIndex=0;
  let match:RegExpExecArray|null;
  while((match=HEADING_RE.exec(normalized))!==null){
    const title=match[3].trim();
    if(!title)continue;
    headings.push({path:title,level:match[2].length,charStart:match.index+match[1].length});
  }
  if(headings.length>bounds.maxSections)throw new IngestionError('SECTION_LIMIT','document declares '+headings.length+' headings exceeding bound '+bounds.maxSections,'parse');

  // Section spans from a heading stack: a heading closes every deeper-or-equal
  // open section, so sibling sections and parent chains resolve correctly.
  const sections:SectionSpan[]=[];
  const open:{path:string;level:number;charStart:number}[]=[];
  for(let i=0;i<headings.length;i++){
    const heading=headings[i];
    while(open.length&&open[open.length-1].level>=heading.level){
      const closed=open.pop()!;
      sections.push({path:closed.path,level:closed.level,charStart:closed.charStart,charEnd:heading.charStart});
    }
    const parent=open.length?open[open.length-1].path:null;
    open.push({path:parent?parent+' > '+heading.path:heading.path,level:heading.level,charStart:heading.charStart});
  }
  for(const closed of open.reverse())sections.push({path:closed.path,level:closed.level,charStart:closed.charStart,charEnd:normalized.length});
  sections.sort((a,b)=>a.charStart-b.charStart||b.level-a.level);
  return {text:normalized,pages,sections,parseWarnings:warnings};
}

function decodeUtf8(bytes: Buffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new IngestionError('PARSE_DECODE_FAILED', 'Source contains invalid UTF-8.', 'parse'); }
}

// ---------------------------------------------------------------------------
// chunk — deterministic paragraph accumulation with hard splits at the bound,
// each chunk carrying char offsets, the containing page and section path.
// ---------------------------------------------------------------------------

export interface ChunkPlan {
  chunks:{text:string;charStart:number;charEnd:number;page:number|null;sectionPath:string|null}[];
  warnings:string[];
}

export function chunkStage(parsed: ParsedDocument, bounds: ResolvedBounds): ChunkPlan {
  const { text, pages, sections } = parsed;
  const starts = [...new Set([0, ...pages.map(p => p.charStart), ...sections.map(s => s.charStart), text.length])]
    .sort((a, b) => a - b);
  const chunks: ChunkPlan['chunks'] = [];
  let pageIndex = 0;
  let sectionIndex = -1;
  for (let i = 0; i + 1 < starts.length; i++) {
    let cursor = starts[i];
    const limit = starts[i + 1];
    while (pageIndex + 1 < pages.length && pages[pageIndex + 1].charStart <= cursor) pageIndex++;
    while (sectionIndex + 1 < sections.length && sections[sectionIndex + 1].charStart <= cursor) sectionIndex++;
    const section = sections[sectionIndex];
    const sectionPath = section && cursor < section.charEnd ? section.path : null;
    while (cursor < limit) {
      let end = Math.min(cursor + bounds.maxChunkChars, limit);
      if (end < limit) {
        const span = text.slice(cursor, end);
        const boundary = Math.max(span.lastIndexOf(' '), span.lastIndexOf('\n'));
        if (boundary >= span.length / 2) end = cursor + boundary + 1;
        // Keep both code units of a supplementary character in one chunk.
        if (/[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) {
          if (end - cursor === 1) throw new IngestionError('CHUNK_LIMIT', 'The character exceeds the configured chunk size.', 'chunk');
          end--;
        }
      }
      const span = text.slice(cursor, end);
      const body = span.trim();
      if (body) {
        if (chunks.length >= bounds.maxChunks) throw new IngestionError('CHUNK_LIMIT', 'Document exceeds the configured chunk count.', 'chunk');
        const charStart = cursor + span.length - span.trimStart().length;
        chunks.push({ text: body, charStart, charEnd: charStart + body.length, page: pages[pageIndex]?.page ?? null, sectionPath });
      }
      cursor = end;
    }
  }
  return { chunks, warnings: chunks.length ? [] : ['document contains no extractable text'] };
}

// ---------------------------------------------------------------------------
// embed — adapter-driven, dimension-checked, batch-bounded.
// ---------------------------------------------------------------------------

// Some adapters reuse native output buffers. A shared adapter can accept its next call
// as soon as the previous output has been copied into job-owned vectors.
const adapterQueues = new WeakMap<object, Promise<void>>();

export async function embedStage(
  texts: readonly string[],
  adapter: { readonly descriptor: EmbeddingModelDescriptor; embedBatch(texts: readonly string[]): Promise<readonly (readonly number[])[]> },
  bounds: ResolvedBounds,
  verifyBatch?: () => Promise<void>,
): Promise<readonly (readonly number[])[]> {
  if (!adapter?.descriptor?.model) throw new IngestionError('EMBEDDER_UNAVAILABLE', 'An embedding adapter is required.', 'embed');
  const { model, dimension } = adapter.descriptor;
  if (!Number.isSafeInteger(dimension) || dimension < 1) throw new IngestionError('EMBEDDING_DIMENSION_MISMATCH', 'Invalid embedding dimension.', 'embed');
  if (texts.length > bounds.maxChunks) throw new IngestionError('CHUNK_LIMIT', 'Too many input chunks.', 'embed');
  const result: number[][] = [];
  for (let start = 0; start < texts.length; start += bounds.embedBatchSize) {
    const batch = texts.slice(start, start + bounds.embedBatchSize);
    const previous = adapterQueues.get(adapter) ?? Promise.resolve();
    const work = previous.then(async () => {
      await verifyBatch?.();
      if (adapter.descriptor.model !== model || adapter.descriptor.dimension !== dimension) {
        throw new IngestionError('EMBEDDER_UNAVAILABLE', 'The admitted model is unavailable.', 'embed');
      }
      const vectors = await adapter.embedBatch(batch);
      if (adapter.descriptor.model !== model || adapter.descriptor.dimension !== dimension) {
        throw new IngestionError('EMBEDDER_UNAVAILABLE', 'Embedding model changed during this batch.', 'embed');
      }
      if (vectors.length !== batch.length) throw new IngestionError('EMBEDDING_DIMENSION_MISMATCH', 'Expected one vector per chunk.', 'embed');
      return Array.from(vectors, vector => {
        if (!Array.isArray(vector) || vector.length !== dimension || !Array.from(vector).every(Number.isFinite)) {
          throw new IngestionError('EMBEDDING_DIMENSION_MISMATCH', 'Invalid vector for this embedding model.', 'embed');
        }
        return [...vector];
      });
    });
    const settled = work.then(() => {}, () => {});
    adapterQueues.set(adapter, settled);
    try {
      const owned = await work;
      await verifyBatch?.();
      for (const vector of owned) result.push(vector);
    } finally {
      if (adapterQueues.get(adapter) === settled) adapterQueues.delete(adapter);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// evaluate — deterministic quality gates over the assembled chunk set. Only a
// passed receipt may produce a result; failed evaluation fails the job so an
// incomplete ingestion can never approach publication.
// ---------------------------------------------------------------------------

export function evaluateStage(input:{
  chunks:readonly ChunkRecord[];
  parsed:ParsedDocument;
  model:EmbeddingModelDescriptor;
  bounds:ResolvedBounds;
}):EvaluationReceipt{
  const {chunks,parsed,model,bounds}=input;
  const checks:{id:string;passed:boolean;detail:string}[]=[];
  const failed:string[]=[];
  function check(id:string,passed:boolean,detail:string){
    checks.push({id,passed,detail});
    if(!passed)failed.push(id+': '+detail);
  }

  const chunkCount=chunks.length;
  check('chunks-present',chunkCount>0,'document produced '+chunkCount+' chunks');
  check('chunk-bounds',chunkCount<=bounds.maxChunks,chunkCount+' of '+bounds.maxChunks+' max chunks');

  let offsetsOk=chunkCount>0;
  let previousEnd=-1;
  for(const c of chunks){
    if(!(c.charStart>=0&&c.charEnd>c.charStart&&c.charEnd<=parsed.text.length&&c.charStart>=previousEnd&&parsed.text.slice(c.charStart,c.charEnd)===c.text)){offsetsOk=false;break;}
    previousEnd=c.charEnd;
  }
  check('offset-integrity',offsetsOk,'chunk offsets are ordered and inside the parsed document');

  const seen=new Map<string,number>();
  let duplicates=0;
  for(const c of chunks){
    const key=c.text.trim();
    const count=seen.get(key)??0;
    if(count>=1)duplicates+=1;
    seen.set(key,count+1);
  }
  const duplicateRatio=chunkCount>0?duplicates/chunkCount:1;
  check('dedup-ratio',duplicateRatio<=bounds.maxDuplicateRatio,(duplicateRatio*100).toFixed(1)+'% duplicate chunks (limit '+(bounds.maxDuplicateRatio*100)+'%)');

  const coverage=chunks.reduce((s,c)=>s+(c.charEnd-c.charStart),0);
  check('coverage',chunkCount===0?false:coverage>=Math.min(bounds.maxChunkChars,1),'extracted '+coverage+' characters');

  const embeddingOk=chunks.every((c)=>c.embeddingModel===model.model&&c.embeddingDimension===model.dimension&&c.embedding!==null&&c.embedding.length===model.dimension);
  check('embedding-consistency',embeddingOk,'all chunks preserve model '+model.model+' dimension '+model.dimension);

  return {passed:failed.length===0,checks,failedReasons:failed};
}

// ---------------------------------------------------------------------------
// result assembly — chunks with provenance, offsets and preserved identity.
// ---------------------------------------------------------------------------

export function assembleChunks(input:{
  plan:ChunkPlan;
  parsed:ParsedDocument;
  vectors:readonly (readonly number[])[];
  model:EmbeddingModelDescriptor;
  provenance:SourceProvenance;
}):ChunkRecord[]{
  const transformationVersions={scan:TRANSFORMATION_VERSIONS.scan,parse:TRANSFORMATION_VERSIONS.parse,chunk:TRANSFORMATION_VERSIONS.chunk,embed:TRANSFORMATION_VERSIONS.embed,evaluate:TRANSFORMATION_VERSIONS.evaluate};
  return input.plan.chunks.map((c,i)=>({
    chunkId:'chk_'+digestOf([input.provenance,input.model,c.charStart,c.charEnd,c.text]).slice(0,24),
    index:i,
    text:c.text,
    charStart:c.charStart,
    charEnd:c.charEnd,
    page:c.page,
    sectionPath:c.sectionPath,
    embedding:input.vectors[i],
    embeddingModel:input.model.model,
    embeddingDimension:input.model.dimension,
    transformationVersions,
    provenance:{...input.provenance},
  }));
}
