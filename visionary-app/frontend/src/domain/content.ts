import type { Locale } from './workspace.ts';

export type ContentStatus = 'sample' | 'provisional' | 'official';
export interface ContentProvenance { provider: string; sourceId: string; version: string }
export interface ContentSelection { board: string; classLevel: string; subject: string }
export interface ContentSubjectSummary {subject:string; origin:'catalog'|'profile'|'saved'}
export interface ContentSubjectCatalogue {board:string;classLevel:string;subjects:string[]}
export interface ContentQuestion { id: string; prompt: string; options: string[]; answerIndex: number; source: 'authored-sample' | 'database' }
export interface ContentCriterion { id: string; label: string; prompt: string }
export interface RepresentationDescriptor { id: string; kind: 'text' | 'diagram' | 'cube' | 'number-line' | 'scene'; alternative: string; assetId?: string; numberLine?:{minimum:number;maximum:number;divisions:number;initial:number}; series?:{label:string;value:number}[] }
export interface ContentTextbook { id: string; title: string; chapterIds: string[] }
export interface ContentChapter { id: string; title: string; textbookId: string; topicIds: string[]; status: ContentStatus }
export interface ContentTopic { id: string; title: string; chapterId: string; conceptIds: string[]; status: ContentStatus }
export interface ContentConcept { id: string; title: string; topicId: string; prerequisiteIds: string[]; status: ContentStatus; officialId?: string; explanation?: string; check?: ContentQuestion; practice?: ContentQuestion[]; project?: { title: string; brief: string; criteria?: ContentCriterion[] }; representations: RepresentationDescriptor[]; audience?: 'general' | 'adult'; locale?: Locale; availableLocales?: Locale[]; languageUnavailable?: boolean; provenance?: ContentProvenance }
export interface ContentSyllabus extends ContentSelection { id: string; status: ContentStatus; textbooks: ContentTextbook[]; chapters: ContentChapter[]; contentLocale?: Locale; availableLocales?: Locale[]; provenance?: ContentProvenance }
export interface CurriculumMapping {
 fromConceptId:string; fromSelection:ContentSelection; fromSource:ContentProvenance;
 disposition:'equivalent'|'archive'; toConceptId?:string; reason:string;
 reviewedBy:string; reviewedAt:string;
}
export interface ContentGraph { syllabus: ContentSyllabus; topics: ContentTopic[]; concepts: ContentConcept[]; continuityMappings?:CurriculumMapping[] }
