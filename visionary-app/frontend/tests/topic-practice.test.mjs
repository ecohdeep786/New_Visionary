import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleModels } from '../src/lib/chapterExamples.js';
import { exampleParams, examplePath, requestedCurriculum, studyDestination } from '../src/lib/curriculumLinks.js';
import { checkPractice, practiceQuestions, spokenChoice } from '../src/lib/practiceQuestions.js';
import { answerPractice, attemptSummary, beginPractice, commitPractice, groupAttempts, nextQuestion, practiceStart, reviewTarget, sameTopic, topicAttempts, topicSummary } from '../src/lib/topicAttempts.js';
import { topicPracticeCopy } from '../src/lib/topicPracticeCopy.js';

const scope = { nodeId:'science:chapter:capacitor', edition:'sample', subject:'Physics', topic:'Capacitance', model:'plates', locale:'en' };

function memory(t) {
  const store = new Map();
  globalThis.window = { localStorage: { getItem:key => store.get(key), setItem:(key,value)=>store.set(key,value) } };
  t.after(() => { delete globalThis.window; });
  return store;
}

test('Learn to Practice to Build and revision carry authorized topic identifiers and visual settings only', () => {
  const options = { explore:'1', setting:'1', frame:'2', teach:'bn' };
  const base = 'http://student.localhost:5197';
  const location = new URL(examplePath('learn',scope.nodeId,options),base);
  location.searchParams.set('answer','private');
  const practice = studyDestination({ key:'practice',to:'/dashboard/practice' },location);
  assert.equal(practice,examplePath('practice',scope.nodeId,options));
  const fromPractice = new URL(practice,base);
  assert.equal(requestedCurriculum(fromPractice.searchParams),scope.nodeId);
  assert.deepEqual(exampleParams(fromPractice.searchParams),options);
  for (const key of ['learn','ask','build']) {
    assert.equal(studyDestination({ key, to:'/dashboard/'+key },fromPractice), examplePath(key,scope.nodeId,options));
  }
  fromPractice.searchParams.append('curriculum','another');
  assert.equal(studyDestination({ key:'learn', to:'/dashboard/learn' },fromPractice),'/dashboard/learn');
  assert.equal(exampleParams(new URLSearchParams('explore=1&lab=trolley')).lab,'trolley');
  assert.equal(exampleParams(new URLSearchParams('explore=1&lab=unverified')).lab,undefined);
});

test('every authored lesson produces answerable, distinct checks in all three supported languages', () => {
  for (const model of exampleModels) for (const locale of ['en','hi','bn']) {
    const questions = practiceQuestions(model,locale);
    assert.ok(questions.length >= 3,model);
    assert.equal(new Set(questions.map(q=>q.id)).size,questions.length,model);
    for (const q of questions) {
      assert.ok(q.prompt && q.hint && q.explanation && q.concept, model);
      assert.equal(checkPractice(q,q.correct),true, model);
      assert.equal(checkPractice(q,'yes'),null, model);
      if (q.options) {
        assert.ok(q.options.length >= 2,model);
        assert.equal(new Set(q.options).size,q.options.length,model);
        assert.equal(checkPractice(q,(q.correct+1)%q.options.length),false, model);
      }
    }
  }
  assert.deepEqual(practiceQuestions('reading','en'),[]);
});

test('spoken choices, local digits and units are checked without treating unclear speech as a wrong answer', () => {
  const [gap,charge] = practiceQuestions('plates');
  assert.equal(spokenChoice(gap,'I choose option B!'),gap.correct);
  assert.equal(spokenChoice(gap,'It halves.'),gap.correct);
  assert.equal(spokenChoice(gap,'The capacitance drops by half'),gap.correct);
  assert.equal(spokenChoice(gap,'It will not halve'),null);
  const pressure = practiceQuestions('plates')[2];
  assert.equal(spokenChoice(pressure,'As the plates get closer, the capacitance rises'),pressure.correct);
  assert.equal(spokenChoice(pressure,'The plates move closer'),null);
  assert.equal(spokenChoice(pressure,'The capacitance does not increase when the gap shrinks'),null);
  assert.equal(spokenChoice(gap,'I don’t know'),null);
  for (const response of ['4','4.0 pF','४','৪','four picofarads']) assert.equal(checkPractice(charge,response),true,response);
  for (const response of ['','4 or 12','4 V','yes']) assert.equal(checkPractice(charge,response),null,response);
  assert.equal(checkPractice(charge,'12'),false);
  assert.equal(checkPractice(practiceQuestions('trolley')[1],'3 m/s²'),true);
  assert.equal(checkPractice(practiceQuestions('current')[3],'4 A'),true);
});

test('opening and resuming Practice never starts a second attempt, including from a stale tab', t => {
  const records = memory(t);
  const questions = practiceQuestions('plates');
  const draft = beginPractice(scope,questions);
  const stale = beginPractice(scope,questions);
  assert.equal(records.size,0);
  assert.equal(nextQuestion(draft,questions[0].id),draft);
  const submitted = answerPractice(draft,questions[0],false);
  const save = (row,before) => commitPractice('student','mine',row,before);
  assert.equal(save(submitted).status,'saved');
  const [resume] = topicAttempts('student','mine');
  assert.equal(beginPractice(scope,questions,resume).id,draft.id);
  assert.equal(save(answerPractice(stale,questions[0],true)).status,'changed');
  assert.equal(topicAttempts('student','mine').length,1);
  assert.equal(topicAttempts('student','other').length,0);
  assert.equal(topicAttempts('different','mine').length,0);
  assert.equal(sameTopic(resume,{...scope,edition:'changed'}),false);
  const retry = answerPractice(resume,questions[0],true);
  assert.equal(save(retry,resume).status,'saved');
  assert.equal(save(nextQuestion(resume,questions[0].id),resume).status,'changed');
  assert.equal(answerPractice(retry,questions[0],false),retry);
  const next = nextQuestion(retry,questions[0].id);
  assert.equal(save(next,retry).status,'saved');
  const [restored] = topicAttempts('student','mine');
  assert.equal(restored.cursor,1);
  assert.equal(nextQuestion(restored,questions[0].id),restored);
  assert.equal(restored.answers[0].tries,2);
  assert.equal(attemptSummary(restored).first,0);
  assert.equal(attemptSummary(restored).accuracy,0);
  assert.equal(attemptSummary(restored).demonstrated.length,1);
  assert.ok(![...records.values()][0].includes(questions[0].prompt));
});

test('results, recurring mistakes and change reflect first responses across completed attempts in one topic', t => {
  memory(t);
  const questions = practiceQuestions('plates');
  let prior;
  for (let round = 0; round < 2; round++) {
    let row = beginPractice(scope,questions,prior);
    if (round) assert.equal(row.order[0],questions[1].id);
    for (const id of row.order) {
      const q = questions.find(item=>item.id === id);
      row = answerPractice(row,q,q.id!==questions[1].id && (round===1 || q.id!==questions[2].id));
      row = nextQuestion(row,q.id);
    }
    assert.ok(row.completedAt);
    assert.equal(attemptSummary(row).accuracy,round ? 75 : 50);
    assert.equal(commitPractice('student','mine',row,prior).status,'saved');
    prior = row;
  }
  const rows = topicAttempts('student','mine');
  assert.equal(rows.length,2);
  assert.equal(groupAttempts(rows).length,1);
  assert.deepEqual(topicSummary(rows), { improvement:25, recurring:[{ concept:questions[1].concept, count:2 }] });
  assert.equal(groupAttempts([...rows,{...prior,nodeId:'different'}]).length,2);
  assert.equal(nextQuestion(prior,questions[0].id),prior);
});

test('unavailable device storage cannot produce a saved result', t => {
  memory(t);
  globalThis.window.localStorage.setItem = () => { throw Error('quota'); };
  const questions = practiceQuestions('plates');
  const submitted = answerPractice(beginPractice(scope,questions),questions[0],true);
  assert.equal(commitPractice('student','mine',submitted).status,'failed');
  assert.deepEqual(topicAttempts('student','mine'),[]);
});

test('one continuation is selected before completed records, with a route back to an unpractised chapter', () => {
  const unfinished = { nodeId:'unfinished', completedAt:null };
  const complete = { nodeId:'finished', completedAt:500 };
  const saved = { nodeId:'different' };
  const current = { id:'current' };
  const due = [{ id:'first' }, { id:'second' }];
  assert.deepEqual(practiceStart([complete,unfinished],current,due,saved),{kind:'resume',item:unfinished});
  assert.deepEqual(practiceStart([complete],current,due,saved),{kind:'session',item:current});
  assert.deepEqual(practiceStart([complete],null,due,saved),{kind:'due',item:due[0]});
  assert.deepEqual(practiceStart([complete],null,[],saved),{kind:'chapter',item:saved});
  assert.deepEqual(practiceStart([complete],null,[],{nodeId:complete.nodeId}),{kind:'results',item:complete});
  assert.equal(practiceStart([],null,[],null),null);
});

test('review prioritizes a step still needing work over the first corrected response', () => {
  const questions = practiceQuestions('plates');
  const [gap,scale] = questions;
  let row = beginPractice(scope,questions);
  assert.equal(reviewTarget(row),undefined);
  row = answerPractice(answerPractice(row,gap,false),gap,true);
  assert.equal(reviewTarget(row).frame,gap.frame);
  row = answerPractice(nextQuestion(row,gap.id),scale,false);
  assert.equal(reviewTarget(row).frame,scale.frame);
  assert.equal(attemptSummary(row).first,0);
});

test('practice details, feedback and progress remain localized in Hindi and Bengali', () => {
  for (const [locale,script] of [['hi',/\p{Script=Devanagari}/u],['bn',/\p{Script=Bengali}/u]]) {
    const t = topicPracticeCopy(locale);
    for (const phrase of ['About this practice','Hint','Correct on the first try','Progress is saved on this device.',
      '{count} of {total} answered','Question {n} of {total}','Review this step','Corrected on retry','Try another answer']) {
      assert.match(t(phrase,{count:2,n:3,total:4}),script);
    }
  }
});
