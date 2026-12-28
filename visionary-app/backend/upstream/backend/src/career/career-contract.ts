import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

export type CareerGoalKind = 'professional' | 'teaching';
export type CareerActor = { uid: string; workspaceId: string; goalKind?: CareerGoalKind; trackSelection?: string };
export function careerKindForProfile(profile: { age_band?: string; identity?: string; onboarding_complete?: boolean }): CareerGoalKind | null {
  if (profile.age_band !== 'adult' || profile.onboarding_complete !== true) return null;
  if (profile.identity === 'professional') return 'professional';
  return profile.identity === 'teacher' ? 'teaching' : null;
}
export const careerEnvelope = ({ uid, workspaceId, goalKind }: CareerActor) =>
  ({ version: 1, uid, workspaceId, ...(goalKind === 'teaching' && { goalKind }) });
export const careerUnavailable = () => new NotFoundException({ code: 'career_unavailable', message: 'This career item is unavailable.' });
export const portfolioUnavailable = () => new NotFoundException({ code: 'portfolio_unavailable', message: 'This portfolio link is unavailable.' });
export const careerChanged = () => new ConflictException({ code: 'revision_conflict', message: 'Your saved career work changed.' });
const invalid = () => new BadRequestException('Invalid career request.');
const projectPattern = /^prj_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fileDigest = /^[a-f0-9]{64}$/;
const steps = ['direction', 'evidence', 'review', 'portfolio'] as const;
export type CareerStep = typeof steps[number];
export type ProjectPin = { projectId: string; revision: number };
export type CareerTrackPin = { id: string; edition: string; category: string; subcategory: string; title: string };
export type EvidenceSource = { kind: 'project'; id: string; revision: number } | { kind: 'lesson'; id: string };
export type GoalDraft = {
  title: string; outcome: string; category: string; skill: string; step: CareerStep;
  evidence: { source: EvidenceSource | null; note: string };
  portfolio: ProjectPin | null;
  recipient: string;
  track?: CareerTrackPin | null;
};

function record(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}
function text(input: unknown, maximum: number, required = false) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(input) ||
      required && !input.trim()) throw invalid();
  return input;
}
export function careerId(input: unknown) {
  if (typeof input !== 'string' || !learningId.test(input)) throw invalid();
  return input;
}
export function careerWorkspace(input: string) {
  if (!resumeWorkspaceId.test(input)) throw invalid();
  return input;
}
function projectId(input: unknown) {
  if (typeof input !== 'string' || !projectPattern.test(input)) throw invalid();
  return input;
}
// Mutations reserve room for the next revision. A snapshot uses the existing number.
const maxRevision = 2147483647;
function revision(input: unknown, minimum = 1, maximum = maxRevision - 1) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < minimum || input > maximum) throw invalid();
  return input;
}
function commandRecord(input: unknown, fields: string[]) {
  return record(input, ['version', 'commandId', 'goalKind', ...fields]);
}
function command(value: Record<string, unknown>) {
  if (value.version !== 1) throw invalid();
  return careerId(value.commandId);
}
function projectPin(input: unknown): ProjectPin {
  const value = record(input, ['projectId','revision']);
  return { projectId: projectId(value.projectId), revision: revision(value.revision) };
}
function evidenceSource(input: unknown): EvidenceSource {
  const value = record(input, ['kind','id','revision']);
  if (value.kind === 'project') return { kind: 'project', id: projectId(value.id), revision: revision(value.revision) };
  if (value.kind === 'lesson' && value.revision === undefined) return { kind: 'lesson', id: careerId(value.id) };
  throw invalid();
}
function curriculumNode(input: unknown) {
  if (typeof input !== 'string' || !/^[a-zA-Z0-9_:.~-]{1,600}$/.test(input)) throw invalid();
  return input;
}
function catalogueEdition(input: unknown) {
  if (typeof input !== 'string' || !fileDigest.test(input)) throw invalid();
  return input;
}
function careerTrack(input: unknown): CareerTrackPin {
  const value = record(input, ['id', 'edition', 'category', 'subcategory', 'title']);
  return { id: curriculumNode(value.id), edition: catalogueEdition(value.edition),
    category: text(value.category, 800, true), subcategory: text(value.subcategory, 2000, true), title: text(value.title, 2000, true) };
}
export function trackQuery(input: unknown) {
  const value = record(input, ['edition', 'categoryId', 'subcategoryId']);
  const edition = value.edition === undefined ? null : catalogueEdition(value.edition);
  const categoryId = value.categoryId === undefined ? null : curriculumNode(value.categoryId);
  const subcategoryId = value.subcategoryId === undefined ? null : curriculumNode(value.subcategoryId);
  if (Boolean(categoryId) !== Boolean(edition) || subcategoryId && !categoryId) throw invalid();
  return { edition, categoryId, subcategoryId };
}
export function goalData(input: unknown): GoalDraft {
  const value = record(input, ['title','outcome','category','skill','step','evidence','portfolio','recipient','track']);
  const evidence = record(value.evidence, ['source','note']);
  if (!steps.includes(value.step as CareerStep)) throw invalid();
  return { title: text(value.title, 180, true).trim(), outcome: text(value.outcome, 6000),
    category: text(value.category, 100, true).trim(), skill: text(value.skill, 160, true).trim(), step: value.step as CareerStep,
    evidence: { source: evidence.source === null ? null : evidenceSource(evidence.source), note: text(evidence.note, 6000) },
    portfolio: value.portfolio === null ? null : projectPin(value.portfolio), recipient: text(value.recipient ?? '', 254),
    ...(value.track !== undefined && { track: value.track === null ? null : careerTrack(value.track) }) };
}
export function careerDirectionData(input: unknown) {
  const value = record(input, ['title', 'outcome', 'category', 'skill', 'track']);
  const title = text(value.title, 720);
  const outcome = text(value.outcome, 24000);
  if (title.length > 180 || outcome.length > 6000) throw invalid();
  return { title, outcome, category: text(value.category, 100), skill: text(value.skill, 160),
    ...(value.track === undefined ? {} : { track: value.track === null ? null : careerTrack(value.track) }) };
}
export function careerDirectionCommand(input: unknown) {
  const value = commandRecord(input, ['expectedRevision', 'data']);
  return { commandId: command(value), expectedRevision: revision(value.expectedRevision), data: careerDirectionData(value.data) };
}
export function goalCommand(input: unknown) {
  const value = commandRecord(input, ['id', 'expectedRevision', 'data']);
  return { commandId: command(value), id: careerId(value.id), expectedRevision: revision(value.expectedRevision, 0), data: goalData(value.data) };
}
export function mentoringCommand(input: unknown) {
  const value = commandRecord(input, ['expectedRevision']);
  return { commandId: command(value), expectedRevision: revision(value.expectedRevision) };
}
export function evidenceCommand(input: unknown) {
  const value = commandRecord(input, ['expectedRevision', 'source', 'note']);
  return { commandId: command(value), expectedRevision: revision(value.expectedRevision), source: evidenceSource(value.source),
    note: text(value.note, 6000) };
}
export function reviewCommand(input: unknown) {
  const value = commandRecord(input, ['goalId', 'expectedRevision', 'body']);
  return { commandId: command(value), goalId: careerId(value.goalId), expectedRevision: revision(value.expectedRevision, 0),
    body: text(value.body, 12000) };
}
export function reviewVersionCommand(input: unknown) {
  const value = record(input, ['version', 'goalId', 'expectedRevision']);
  if (value.version !== 1) throw invalid();
  return { goalId: careerId(value.goalId), expectedRevision: revision(value.expectedRevision, 1, maxRevision) };
}
export function reviewVersionsQuery(input: unknown) {
  const { goal, before } = record(input, ['goal', 'before']);
  if (before !== undefined && (typeof before !== 'string' || !/^[1-9]\d{0,9}$/.test(before))) throw invalid();
  return { goalId: careerId(goal), before: before === undefined ? null : revision(Number(before), 1, maxRevision) };
}
export function shareCommand(input: unknown) {
  const value = commandRecord(input, ['goalId', 'pin', 'digest', 'recipient']);
  const recipient = text(value.recipient, 254, true).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || typeof value.digest !== 'string' || !fileDigest.test(value.digest)) throw invalid();
  return { commandId: command(value), goalId: careerId(value.goalId), pin: projectPin(value.pin), digest: value.digest, recipient };
}
export function revokeCommand(input: unknown) {
  const value = commandRecord(input, []);
  return { commandId: command(value) };
}
export function goalQuery(input: unknown) {
  const value = record(input, ['goal','after','direction','directionAfter']);
  const direction = value.direction === undefined ? null : careerId(value.direction);
  const directionAfter = value.directionAfter === undefined ? null : careerId(value.directionAfter);
  if ((direction || directionAfter) && (value.goal !== undefined || value.after !== undefined) || direction && directionAfter) throw invalid();
  return { goal: value.goal === undefined ? null : careerId(value.goal), after: value.after === undefined ? null : careerId(value.after),
    direction, directionAfter };
}
export function scopeQuery(input: unknown) {
  const value = record(input, ['goal','after']);
  return { goal: careerId(value.goal), after: value.after === undefined ? null : careerId(value.after) };
}
export const pageQuery = (input: unknown) => {
  const value = record(input, ['after']);
  return value.after === undefined ? null : careerId(value.after);
};
export function sourceQuery(input: unknown) {
  const value = record(input, ['project','lesson']);
  return { project: value.project === undefined ? null : projectId(value.project),
    lesson: value.lesson === undefined ? null : careerId(value.lesson) };
}
export function pinQuery(input: unknown) {
  const value = record(input, ['project','revision','after']);
  if (value.revision !== undefined && (typeof value.revision !== 'string' || !/^[1-9]\d{0,9}$/.test(value.revision))) throw invalid();
  if (value.after !== undefined && (typeof value.after !== 'string' || !/^[1-9]\d{0,9}$/.test(value.after))) throw invalid();
  return { projectId: projectId(value.project), revision: value.revision === undefined ? null : revision(Number(value.revision)),
    after: value.after === undefined ? null : revision(Number(value.after)) };
}
