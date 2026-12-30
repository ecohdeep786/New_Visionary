import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findReleasedTopic } from '../src/lib/topicFinder.js';

const release = { manifestDigest:'current' };
const subject = { kind:'subject', id:'board:subject:physics', title:'Physics', preferred:true };
const book = { kind:'book', id:'board:book:physics', title:'Physics I' };
const math = { kind:'subject', id:'board:subject:math', title:'Mathematics' };
const mathBook = { kind:'book', id:'board:book:math', title:'Class 12 Mathematics' };
const chapter = (title,id) => ({ kind:'chapter', title, id:'board:chapter:'+id });
const plates = chapter('2. Electrostatic Potential and Capacitance',2);
const ready = (node,children=[],trail=[]) => ({ status:'ready', release, node, children, trail });
const overview = { status:'ready', subjects:[subject,math], release };
const data = new Map([
  [subject.id,ready(subject,[book])],
  [book.id,ready(book,[chapter('1. Electric Charges and Fields',1),plates,chapter('Current Electricity',3),
    chapter('Wave Optics',4),chapter('Ray Optics',5)])],
  [math.id,ready(math,[mathBook])],
  [mathBook.id,ready(mathBook,[chapter('Probability',6),chapter('Applications of Derivatives',7)])],
  [plates.id,ready(plates,[],[subject,book,plates])],
]);
const find = (request,options={}) => findReleasedTopic({ request, locale:'en', overview, readNode:id => data.get(id), ...options });
const link = result => new URL(result.selected.to,'http://student.localhost:5197').searchParams;

test('natural lesson requests open the exact released chapter with no prompt in the URL',async()=>{
  for(const [question,id] of [
    ['Can you teach me about capacitance?',2],
    ['I want to learn current electricity',3],
    ['Help me understand how capacitors work',2],
    ['What is the electric field?',1],
    ['Explain probability to me please.',6],
    ['teach me calculus',7],
    ['Ohm’s law',3],
  ]) {
    const params = link(await find(question,{ locale:'hi' }));
    assert.equal(params.get('node'),'board:chapter:'+id,question);
    assert.deepEqual([...params.keys()],['node','explore','teach']);
    assert.equal(params.get('teach'),'hi');
  }
  assert.equal(link(await find('Teach me math')).get('node'),math.id);
  assert.equal(link(await find('Resume',{ saved:{ nodeId:plates.id, trail:[subject] } })).get('node'),plates.id);
});

test('independent trolley uses an authorized physics subject and never a different subject',async()=>{
  const params = link(await find('Teach me forces'));
  assert.equal(params.get('node'),subject.id);
  assert.equal(params.get('lab'),'trolley');
  const blocked = await find('Teach me forces',{ overview:{ ...overview, subjects:[math] } });
  assert.equal(blocked.selected,undefined);
  assert.ok(blocked.choices.every(item => item.subject === math.title));
});

test('ambiguity is clarified, release changes and interruptions stop the handoff', async()=>{
  const optics = await find('Teach me optics');
  assert.equal(optics.selected,undefined);
  assert.deepEqual(optics.choices.map(item=>item.title),['Wave Optics','Ray Optics']);
  assert.equal((await find('Teach me pottery')).selected,undefined);
  await assert.rejects(find('Capacitance',{ readNode: id => ({ ...data.get(id), release:{ manifestDigest:'older' } }) }));
  const control = new AbortController();
  await assert.rejects(find('Capacitance',{ signal:control.signal, readNode:id => { control.abort(); return data.get(id); } }), {name:'AbortError'});
});
