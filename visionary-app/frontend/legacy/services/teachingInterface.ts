import type { Locale, RequestContext } from '../../src/domain/workspace.ts';
import type { ContentQuestion, RepresentationDescriptor } from './contentRepository.ts';
import { validateContentQuestion } from './contentRepository.ts';
import { workspaceIdentity } from './workspaceService.ts';
import { getStagePresentation, type StagePresentation } from './stagePresentation.ts';

export type TeachingMode = 'explanation' | 'practice' | 'feedback' | 'project';
export interface PromptPacket { input: string; conceptId?: string; sessionId?: string; intent?: 'understand' | 'solve' | 'check' | 'plan' | 'build'; language?: Locale; difficulty?: number; context?: Record<string, unknown>; audience?: 'general' | 'adult'; promptVersion?: string; stagePresentation?: StagePresentation }
export type TeachingResponse =
 | { status: 'ready'; source: 'adapter'; text: string; locale: Locale; promptVersion: string; question?: ContentQuestion; representations?: RepresentationDescriptor[] }
 | { status: 'not_connected'; source: 'not_connected'; text: string; locale?: Locale; question?: never; representations?: never; promptVersion?: never }
 | { status: 'blocked'; source: 'safety'; text: string; locale: Locale; question?: never; representations?: never; promptVersion?: never };
export interface TeachingInterface { requestExplanation(packet: PromptPacket): Promise<TeachingResponse>; requestPracticeQuestion(packet: PromptPacket): Promise<TeachingResponse>; requestFeedback(packet: PromptPacket): Promise<TeachingResponse>; requestProjectGuidance(packet: PromptPacket): Promise<TeachingResponse> }
export interface TeachingAdapter { request(mode: TeachingMode, packet: PromptPacket, ctx: RequestContext): Promise<TeachingResponse> }
let adapter: TeachingAdapter | null = null;
/** No model implementation or answer generation is included in this frontend. */
export function configureTeachingInterface(next: TeachingAdapter | null) { adapter = next; }
const crisis = /\b(?:suicid(?:e|al)|kill myself|end my life|hurt myself|self[ -]?harm|want to die)\b|आत्महत्या|खुद को मार|जीना नहीं|खुद को नुकसान|আত্মহত্যা|নিজেকে মার|বাঁচতে চাই না|নিজের ক্ষতি/iu;
export function hasSafetyConcern(input: string) { return crisis.test(input); }
const safetyText: Record<Locale, string> = {
 en: 'Your safety matters. Teaching is paused. If you may hurt yourself or are in immediate danger, contact local emergency services or a trusted person who can stay with you now. This app cannot contact anyone for you. Crisis support is not connected here.',
 hi: 'आपकी सुरक्षा महत्वपूर्ण है। पढ़ाई रोक दी गई है। अगर आप खुद को नुकसान पहुँचा सकते हैं या तत्काल खतरे में हैं, तो स्थानीय आपातकालीन सेवा या किसी भरोसेमंद व्यक्ति से संपर्क करें जो अभी आपके साथ रह सके। यह ऐप आपकी ओर से किसी से संपर्क नहीं कर सकता। यहाँ संकट सहायता सेवा जुड़ी नहीं है।',
 bn: 'আপনার নিরাপত্তা গুরুত্বপূর্ণ। শেখানো আপাতত থামানো হয়েছে। নিজেকে আঘাত করার আশঙ্কা বা তাৎক্ষণিক বিপদ থাকলে স্থানীয় জরুরি পরিষেবা অথবা এখন আপনার পাশে থাকতে পারেন এমন বিশ্বস্ত কারও সঙ্গে যোগাযোগ করুন। এই অ্যাপ আপনার হয়ে কাউকে যোগাযোগ করতে পারে না। এখানে সংকট সহায়তা পরিষেবা যুক্ত নেই।',
};
const ageText: Record<Locale, string> = {
 en: 'This activity is not available for this age profile. Choose a general learning activity.',
 hi: 'यह गतिविधि इस आयु प्रोफ़ाइल के लिए उपलब्ध नहीं है। सामान्य सीखने की गतिविधि चुनें।',
 bn: 'এই বয়সের প্রোফাইলের জন্য এই কার্যকলাপটি উপলব্ধ নয়। সাধারণ শেখার কার্যকলাপ বেছে নিন।',
};
const unavailableText: Record<Locale, string> = {
 en: 'Your question is saved in this workspace. Guided answers are not available in this workspace yet, so no model answer has been generated. You can keep learning from example lessons and your saved records.',
 hi: 'आपका प्रश्न इस कार्यक्षेत्र में सहेजा गया है। इस कार्यक्षेत्र में निर्देशित उत्तर अभी उपलब्ध नहीं हैं, इसलिए मॉडल से कोई उत्तर नहीं बनाया गया है। आप उदाहरण पाठ और अपने सहेजे रिकॉर्ड से सीखना जारी रख सकते हैं।',
 bn: 'আপনার প্রশ্ন এই কর্মক্ষেত্রে সংরক্ষিত হয়েছে। এই কর্মক্ষেত্রে নির্দেশিত উত্তর এখনও উপলব্ধ নয়, তাই মডেল থেকে কোনো উত্তর তৈরি করা হয়নি। আপনি উদাহরণ পাঠ ও সংরক্ষিত রেকর্ড থেকে শেখা চালিয়ে যেতে পারেন।',
};
function check(ctx: RequestContext) { if (ctx.signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); return workspaceIdentity(ctx); }
async function abortable<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
 if (!signal) return request;
 if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
 let cancel: (() => void) | undefined;
 try { return await Promise.race([request, new Promise<never>((_, reject) => { cancel = () => reject(new DOMException('Cancelled', 'AbortError')); signal.addEventListener('abort', cancel, { once: true }); })]); }
 finally { if (cancel) signal.removeEventListener('abort', cancel); }
}
export function getTeachingInterface(ctx: RequestContext): TeachingInterface {
 check(ctx);
 async function request(mode: TeachingMode, packet: PromptPacket): Promise<TeachingResponse> {
  const identity = check(ctx); const locale = packet?.language ?? ctx.locale;
  if (!packet || typeof packet.input !== 'string' || !['en', 'hi', 'bn'].includes(locale)) throw new Error('Choose a supported teaching language and enter your question.');
  // L1 guards the raw input before L4 sees it. No prompt text is written to telemetry here.
  const contextText = packet.context ? JSON.stringify(packet.context) : '';
  if (hasSafetyConcern(packet.input) || hasSafetyConcern(contextText)) return { status: 'blocked', source: 'safety', text: safetyText[locale], locale };
  if (packet.audience === 'adult' && identity.person.ageBand !== 'adult') return { status: 'blocked', source: 'safety', text: ageText[locale], locale };
  const current = adapter;
  if (!current) return { status: 'not_connected', source: 'not_connected', text: unavailableText[locale], locale };
  // Derive presentation from the authorized profile. Caller hints cannot override
  // safety or impersonate another stage; no raw profile or ability score is added.
  const outbound = structuredClone(packet);
  outbound.stagePresentation = getStagePresentation(ctx);
  const expectedPresentation = JSON.stringify(outbound.stagePresentation);
  const result = await abortable(current.request(mode, outbound, ctx), ctx.signal);
  check(ctx);
  if(JSON.stringify(getStagePresentation(ctx))!==expectedPresentation)throw new Error('Your learning stage or age profile changed during this request. Your saved work is unchanged. Please retry in the current stage.');
  if (!result || !['ready', 'not_connected', 'blocked'].includes(result.status) || !['adapter', 'not_connected', 'safety'].includes(result.source) || typeof result.text !== 'string' || !result.text.trim() || result.text.length > 12000) throw new Error('The teaching service returned an incomplete response. Your saved work is unchanged.');
  if (result.status === 'ready' && (result.source !== 'adapter' || result.locale !== locale || typeof result.promptVersion !== 'string' || !result.promptVersion.trim())) throw new Error('The teaching service returned an incomplete or wrong-language response. Your saved work is unchanged.');
  if ((result.status === 'not_connected' && result.source !== 'not_connected') || (result.status === 'blocked' && result.source !== 'safety')) throw new Error('The teaching service returned an inconsistent response. Your saved work is unchanged.');
  if ((result.status === 'blocked' && result.locale !== locale) || (result.status === 'not_connected' && result.locale !== undefined && result.locale !== locale && result.locale !== 'en')) throw new Error('The teaching service returned a wrong-language status. Your saved work is unchanged.');
  if (result.question !== undefined) validateContentQuestion(result.question);
  if (result.representations !== undefined && (!Array.isArray(result.representations) || result.representations.length > 10 || result.representations.some(item => !item || typeof item.id !== 'string' || !item.id.trim() || typeof item.alternative !== 'string' || !item.alternative.trim() || (item.assetId !== undefined && typeof item.assetId !== 'string') || !['text', 'diagram', 'cube', 'number-line', 'scene'].includes(item.kind)))) throw new Error('The teaching service returned an incomplete representation. Your saved work is unchanged.');
  const untrusted = result as unknown as Record<string, unknown>;
  if (result.status !== 'ready' && (untrusted.question || untrusted.representations || untrusted.promptVersion)) throw new Error('Unavailable teaching responses cannot start an activity.');
  // Only the contract fields may cross into saved sessions; a transport must not
  // persist arbitrary response metadata, credentials or private server context.
  if (result.status === 'ready') return { status: 'ready', source: 'adapter', text: result.text, locale, promptVersion: result.promptVersion,
   ...(result.question ? { question: { id: result.question.id, prompt: result.question.prompt, options: [...result.question.options], answerIndex: result.question.answerIndex, source: result.question.source } } : {}),
   ...(result.representations ? { representations: result.representations.map(item => ({ id: item.id, kind: item.kind, alternative: item.alternative, ...(item.assetId ? { assetId: item.assetId } : {}) })) } : {}) };
  return { status: result.status, source: result.source, text: result.text, locale: result.status === 'blocked' ? locale : result.locale || 'en' } as TeachingResponse;
 }
 return { requestExplanation: p => request('explanation', p), requestPracticeQuestion: p => request('practice', p), requestFeedback: p => request('feedback', p), requestProjectGuidance: p => request('project', p) };
}
