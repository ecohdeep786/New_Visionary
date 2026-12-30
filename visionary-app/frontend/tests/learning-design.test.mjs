import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchingRows, hasPrintedNumber, chapterDiagram, savedInBook } from '../src/lib/courseOutline.js';
import { browseEditions, groupEditions, groupTopics, chapterGroups } from '../src/lib/teachingLibrary.js';
import { createLessonDraft, lessonTopic } from '../src/services/lessonFromTopic.js';
import { personalCurriculumCopy } from '../src/lib/personalCurriculumCopy.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';

const topics = [
  { title: 'Electric Charges and Fields', subject: 'Physics', book: 'Part 1', chapter: 'Charges', id: 'a' },
  { title: 'Current electricity', subject: 'Physics', book: 'Part 1', chapter: 'Charges', id: 'b' },
  { title: 'Three - Dimensional Geometry', subject: 'Mathematics', book: 'Part 2', chapter: 'Geometry', id: 'c' },
  { title: 'विद्युत क्षेत्र', subject: 'Physics', book: 'Part 2', chapter: 'Charges', id: 'd' },
  { title: 'গণিত', subject: 'Maths', book: 'Part 1', chapter: 'Geometry', id: 'e' },
];
test('the course filter preserves links, order and multilingual terms', () => {
  assert.equal(matchingRows(topics, ' '), topics);
  assert.deepEqual(matchingRows(topics,'ELECTRIC'), topics.slice(0,2));
  assert.equal(matchingRows(topics, 'Fields  charges')[0], topics[0]);
  assert.equal(matchingRows(topics, 'Three–dimensional')[0], topics[2]);
  assert.equal(matchingRows(topics, 'क्षेत्र')[0], topics[3]);
  assert.equal(matchingRows(topics, 'গণিত')[0], topics[4]);
  assert.deepEqual(matchingRows(topics, 'unknown'), []);
});
test('never add competing positional numbers to a numbered syllabus', () => {
  assert.equal(hasPrintedNumber(topics), false);
  assert.equal(hasPrintedNumber([{title:'6 . Money and Banking'}]), true);
  assert.equal(hasPrintedNumber([{title:'Unit-I: Relations'}]), true);
});
test('diagrams respect the actual subject and avoid substring matches from other courses', () => {
  assert.equal(chapterDiagram('Business Environment','business'), null);
  assert.equal(chapterDiagram('Patterns of Social Inequality','sociology'), null);
  assert.equal(chapterDiagram('Atoms','physics'), 'atom');
  for (const title of ['Electric field lines', 'Superposition of electric fields', 'विद्युत क्षेत्र', 'তড়িৎ ক্ষেত্র']) {
    assert.equal(chapterDiagram(title, 'physics'), 'charge');
    assert.equal(chapterDiagram(title, 'mathematics'), null);
  }
  assert.equal(chapterDiagram('Calculus','mathematics'), 'integral');
  assert.equal(chapterDiagram('Inverse Trigonometric Functions','mathematics'), 'wave');
  assert.equal(chapterDiagram('Matrices','physics'), null);
  assert.equal(chapterDiagram('Matrices','mathematics'), 'matrix');
  assert.equal(chapterDiagram('History','__proto__'), null);
});
const editions = ['10th','9th','12th','11th'].map((grade,index)=>({
  grade, id: 'item'+index, board:'CBSE', kind:'school', medium:'en', academicYear:'2026-12-10',
}));
test('board shelf sorts numerically and a class query never matches a month', () => {
  assert.deepEqual(groupEditions(editions)[0].volumes.map(v=>v.grade), ['9th','10th','11th','12th']);
  for(const query of ['12','CBSE 12','CBSE Class 12','CBSE Grade 12','12th','कक्षा 12']) {
    assert.deepEqual(groupEditions(editions,query)[0].volumes, [editions[2]]);
  }
  assert.equal(groupEditions(editions,'CBSE 1').length,0);
  assert.equal(groupEditions(editions,'Missing board').length,0);
  assert.equal(groupEditions(editions,'2026')[0].volumes.length,4);
});
test('KAN-65 board filters understand Hindi and Bengali numerals without losing word boundaries', () => {
  const volumes = editions.map(item => ({ ...item, board: 'UP-MSP', medium: 'hi' }));
  for (const query of ['UP-MSP कक्षा १०', 'UP-MSP শ্রেণি ১০', 'up msp कक्षा१०', 'UP-MSP শ্রেণি১০', 'UP-MSP １0']) {
    assert.deepEqual(groupEditions(volumes, query).map(group => group.volumes), [[volumes[0]]], query);
  }
  for (const query of ['कक्षा १', 'শ্রেণি ১', 'CBSE १०', 'UP-MSP ১ ০']) {
    assert.equal(groupEditions(volumes, query).length, 0, query);
  }
  assert.equal(groupEditions(volumes, '২০২৬')[0].volumes.length, 4);
});
test('board search reads later pages only through the provided client', async () => {
  const first = {releases:editions.slice(0,2),nextAfter:'item1'};
  const signal = new AbortController().signal;
  const all = await browseEditions(first, async (after,received) => {
    assert.equal(received,signal);
    assert.equal(after,'item1');
    return {releases:editions.slice(2),nextAfter:null};
  },signal);
  assert.deepEqual(all,editions);
  assert.deepEqual(groupEditions(all,'12')[0].volumes,[editions[2]]);
  await assert.rejects(browseEditions(first, async () => first,signal),/Repeated/);
  await assert.rejects(browseEditions(first,async()=>{throw new Error('offline')},signal),/offline/);
});
test('leaving the page cancels an unfinished board search',async()=>{
  const c = new AbortController();
  c.abort();
  await assert.rejects(browseEditions({releases:editions,nextAfter:'x'},()=>assert.fail(),c.signal),{name:'AbortError'});
});
test('teacher topic groups keep records in their respective book, including repeated names',()=>{
  const groups = groupTopics(topics);
  assert.equal(groups.length,4);
  assert.deepEqual(groups[0].topics,topics.slice(0,2));
  assert.deepEqual(chapterGroups(groups[0].topics)[0].topics,topics.slice(0,2));
  assert.equal(chapterGroups(topics).length,4);
});
test('lesson links carry only the server lookup and cannot override a selected lesson',()=>{
  assert.equal(lessonTopic(new URLSearchParams('lesson=draft&release=foo&topic=bar')),null);
  assert.equal(lessonTopic(new URLSearchParams()),null);
  assert.deepEqual(lessonTopic(new URLSearchParams('release=foo')),{invalid:true});
  assert.deepEqual(lessonTopic(new URLSearchParams('release=foo&topic=..%2Fbad')),{invalid:true});
  assert.deepEqual(lessonTopic(new URLSearchParams('release=abc&topic=t.1&title=override&digest=override')),
    {releaseId:'abc',topicId:'t.1',query:'',after:null});
});
const reference = {releaseId:'course-1',topicId:'t.1',digest:'a'.repeat(64)};
const confirmed = {id:'draft',draft:{revision:1,value:{curriculum:reference,title:'Optics'}}};
const client = value=>({
  async createPreparation(command){
    assert.deepEqual(command, {title:'Optics',instructions:'',editorPosition:null,curriculum:reference,commandId:'command'});
    return {id:'draft',revision:1};
  },
  async preparation(id){assert.equal(id,'draft');return value},
});
test('creating a lesson from a topic uses the approved reference, then verifies the draft',async()=>{
  assert.equal(await createLessonDraft(client(confirmed),'Optics',{reference},'command'),confirmed);
});
test('a changed topic, lesson, revision or title cannot produce a success state',async()=>{
  for(const change of [v=>v.id='other',v=>v.draft.revision++,v=>v.draft.value.title='Other',
    v=>v.draft.value.curriculum=null,v=>v.draft.value.curriculum.digest='b'.repeat(64)]){
    const value=structuredClone(confirmed);
    change(value);
    await assert.rejects(createLessonDraft(client(value),'Optics',{reference},'command'),/not be confirmed/);
  }
  await assert.rejects(createLessonDraft({},'Optics',{reference:{topicId:'x'}},'command'),/Unconfirmed/);
});
test('lesson creation without a curriculum topic still works',async()=>{
  const value=structuredClone(confirmed);
  value.draft.value.curriculum=null;
  const plain={...client(value),createPreparation:async command=>{
    assert.equal(command.curriculum,null);
    return {id:'draft',revision:1};
  }};
  assert.equal(await createLessonDraft(plain,'Optics',null,'command'),value);
});
test('new choices have Hindi and Bengali labels',()=>{
  for(const locale of ['hi','bn']){
    for(const key of ['Find a chapter','Find a subject','Next chapter','Previous chapter','Clear search','No matching chapters','No matching subjects']){
      assert.notEqual(personalCurriculumCopy(locale)(key),key);
    }
    for(const key of ['Find a board, class or exam','Clear search','All boards','Create draft','Lesson topic','Plan a lesson','Remove topic','View class progress']){
      assert.notEqual(classroomCopy(locale)(key),key);
    }
  }
});

test('student and teacher class headings and links share the class banner and photo preference', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/pages/dashboard/AccountClassroom.jsx',import.meta.url),'utf8');
  const banner = readFileSync(new URL('../src/components/ui/ClassBanner.jsx',import.meta.url),'utf8');
  assert.match(source, /!title && <ClassBanner room=\{classroom\}/);
  assert.ok(source.split('<ClassBanner room={row}').length >= 3);
  assert.match(banner, /coverImage\(cover\?\.photo\)/);
  assert.match(banner, /photo \? <img/);
});

test('Continue follows the saved book and subject regardless of filtering or duplicate titles', () => {
  const chapter = [{ id: 'physics' }, { id: 'volume1', title: 'Physics' }, { id: 'waves' }];
  for (const trail of [chapter, [...chapter, { id: 'sound' }], [...chapter, { id: 'sound' }, { id: 'frequency' }]]) {
    assert.equal(savedInBook({ trail }, 'physics', 'volume1'), true);
    assert.equal(savedInBook({ trail }, 'physics', 'volume2'), false);
    assert.equal(savedInBook({ trail }, 'chemistry', 'volume1'), false);
    assert.equal(savedInBook({ trail }, 'physics', null), false);
  }
  assert.equal(savedInBook(null, 'physics', 'volume1'), false);
  assert.equal(savedInBook({ trail: [] }, null, null), false);
});
