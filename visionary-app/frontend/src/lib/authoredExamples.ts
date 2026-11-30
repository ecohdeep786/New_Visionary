import type { Locale } from '../domain/workspace.ts';
import type { ContentChapter, ContentConcept, ContentCriterion, ContentGraph, ContentQuestion, ContentSelection, ContentSyllabus, ContentTopic } from '../services/contentRepository.ts';
import { getJourney } from '../services/journeys.ts';

export const SAMPLE_SELECTION: ContentSelection = { board: 'Sample', classLevel: '6', subject: 'Mathematics' };
export const SAMPLE_LIBRARY_SELECTION:ContentSelection={board:'Sample library',classLevel:'6',subject:'Mathematics'};
export const PROFESSIONAL_SAMPLE_SELECTION: ContentSelection = { board: 'Sample', classLevel: 'Professional', subject: 'Data interpretation' };

/** Two already-authored activities, explicitly sample-only; not a curriculum or model generator. */
export function sample(locale: Locale, professional = false): ContentGraph {
 const syllabusId = professional ? 'sample:professional' : 'sample:math';
 const paths = professional ? [['data', 'sample:data']] : [['fractions', 'sample:fractions'], ['cube', 'sample:geometry']];
 const syllabus: ContentSyllabus = { ...(professional ? PROFESSIONAL_SAMPLE_SELECTION : SAMPLE_SELECTION), id: syllabusId, status: 'sample', contentLocale: locale, availableLocales: ['en', 'hi', 'bn'], provenance: { provider: 'Visionary authored samples', sourceId: syllabusId, version: '2' }, textbooks: [{ id: professional ? 'sample:professional:book' : 'sample:book', title: 'Authored sample activities', chapterIds: paths.map(([, chapterId]) => chapterId) }], chapters: [] };
 const topics: ContentTopic[] = []; const concepts: ContentConcept[] = [];
 for (const [journeyId, chapterId] of paths) {
  const journey = getJourney(journeyId!, locale); const topicId = `${chapterId}:topic`; const conceptId = `sample:${journeyId}:concept`;
  syllabus.chapters.push({ id: chapterId!, textbookId: syllabus.textbooks[0]!.id, title: journey.title, topicIds: [topicId], status: 'sample' });
  topics.push({ id: topicId, chapterId: chapterId!, title: journey.title, conceptIds: [conceptId], status: 'sample' });
  const questions: ContentQuestion[] = journey.questions.map((q, i) => ({ id: `${conceptId}:q:${i}`, prompt: q.prompt, options: q.options, answerIndex: q.answer, source: 'authored-sample' }));
  const cubeCriteria: Record<Locale, ContentCriterion[]> = {
   en: [{ id: 'capacity', label: 'Calculate capacity', prompt: 'Show the side length and volume of each box, with cubic units.' }, { id: 'comparison', label: 'Compare the boxes', prompt: 'Explain which box holds more and why.' }, { id: 'safety', label: 'Choose a safe material', prompt: 'Name a material and one safety or practical limitation.' }],
   hi: [{ id: 'capacity', label: 'क्षमता की गणना', prompt: 'हर डिब्बे की भुजा और आयतन घन इकाई में दिखाएँ।' }, { id: 'comparison', label: 'डिब्बों की तुलना', prompt: 'बताएँ कि किस डिब्बे में अधिक सामान आएगा और क्यों।' }, { id: 'safety', label: 'सुरक्षित सामग्री चुनें', prompt: 'एक सामग्री और उसकी एक सुरक्षा या व्यावहारिक सीमा बताएँ।' }],
   bn: [{ id: 'capacity', label: 'ধারণক্ষমতা গণনা', prompt: 'প্রতিটি বাক্সের বাহু ও আয়তন ঘন এককে দেখান।' }, { id: 'comparison', label: 'বাক্স তুলনা', prompt: 'কোন বাক্সে বেশি ধরবে এবং কেন তা ব্যাখ্যা করুন।' }, { id: 'safety', label: 'নিরাপদ উপাদান বেছে নিন', prompt: 'একটি উপাদান এবং একটি নিরাপত্তা বা ব্যবহারিক সীমা লিখুন।' }],
  };
  concepts.push({ id: conceptId, title: journey.title, topicId, prerequisiteIds: [], status: 'sample', explanation: journey.explanation, check: questions[0], practice: questions.slice(1), project: { title: journey.project, brief: journey.projectBrief, ...(journeyId === 'cube' ? { criteria: cubeCriteria[locale] } : {}) }, representations: [{ id: `${conceptId}:visual`, kind: journeyId === 'cube' ? 'cube' : journeyId === 'data' ? 'diagram' : 'number-line', alternative: journey.explanation,...(journeyId==='fractions'?{numberLine:{minimum:0,maximum:1,divisions:8,initial:4}}:journeyId==='data'?{series:[{label:locale==='hi'?'सप्ताह 1':locale==='bn'?'সপ্তাহ 1':'Week 1',value:20},{label:locale==='hi'?'सप्ताह 2':locale==='bn'?'সপ্তাহ 2':'Week 2',value:30},{label:locale==='hi'?'सप्ताह 3':locale==='bn'?'সপ্তাহ 3':'Week 3',value:25}]}:{}) }], audience: professional ? 'adult' : 'general', locale, availableLocales: ['en', 'hi', 'bn'], provenance: syllabus.provenance });
 }
 return { syllabus, topics, concepts };
}
/** Isolated multi-book rehearsal; old sample IDs/source versions remain unchanged. */
export function sampleLibrary(locale:Locale):ContentGraph {
 const graph=sample(locale),rebase=(id:string)=>id.replace(/^sample:/,'sample:library:');
 graph.syllabus={...graph.syllabus,...SAMPLE_LIBRARY_SELECTION,id:'sample:library',provenance:{provider:'Visionary authored samples',sourceId:'sample:library',version:'1'},textbooks:[{id:'sample:library:fractions-book',title:locale==='hi'?'भिन्न कार्यपुस्तिका':locale==='bn'?'ভগ্নাংশের অনুশীলন বই':'Fractions workbook',chapterIds:['sample:library:fractions']},{id:'sample:library:geometry-book',title:locale==='hi'?'ज्यामिति कार्यपुस्तिका':locale==='bn'?'জ্যামিতির অনুশীলন বই':'Geometry workbook',chapterIds:['sample:library:geometry']}],chapters:graph.syllabus.chapters.map(chapter=>({...chapter,id:rebase(chapter.id),textbookId:chapter.id==='sample:fractions'?'sample:library:fractions-book':'sample:library:geometry-book',topicIds:chapter.topicIds.map(rebase)}))};
 graph.topics=graph.topics.map(topic=>({...topic,id:rebase(topic.id),chapterId:rebase(topic.chapterId),conceptIds:topic.conceptIds.map(rebase)}));
 graph.concepts=graph.concepts.map(concept=>({...concept,id:rebase(concept.id),topicId:rebase(concept.topicId),prerequisiteIds:concept.prerequisiteIds.map(rebase),provenance:graph.syllabus.provenance}));
 return graph;
}
