import test from 'node:test';
import assert from 'node:assert/strict';
import { taskDescription, taskNotesWithOrigin, messageTask, taskDestination, taskOrigin, readTaskOrigin } from '../src/lib/taskOrigin.js';
import { flushWrites } from '../src/lib/editorWrites.js';
const id = 'a0011444-aabb-4cd1-aeee-000000000001';
const second = 'ff232323-dbab-4ff1-abb1-000000000002';

test('message follow-up uses explicitly selected writable list and title, without copying conversation text', () => {
  const input = { title: '  Read chapter 2 ', messageId: id, conversationId: second, body: 'private', listId: id, lists: [{id, capability:'editor'}] };
  const payload = messageTask(input);
  const path = '/dashboard/messages?c=' + second + '&m=' + id;
  assert.deepEqual(payload, { title: 'Read chapter 2', notes:path, listItemId:id });
  assert.deepEqual(readTaskOrigin(payload.notes), { path, label:'Open message' });
  for (const fields of [{title:' '}, {lists:[]}, {lists:[{id,capability:'viewer'}]}, {lists:[{id}]}, {messageId:'invalid'}]) {
    assert.equal(messageTask({...input,...fields}),null);
  }
});
test('return only to an exact internal project or message URL with known IDs', () => {
  const path = taskOrigin({projectId: id});
  assert.deepEqual(readTaskOrigin('Lesson\n' + path), { path, label:'Open project' });
  for (const text of [path+'&next=x', path+'#hash', 'https://example.com'+path, '/dashboard/messages?c='+id, 'javascript:alert(1)', null]) {
    assert.equal(readTaskOrigin(text), null);
  }
  assert.equal(taskDestination({task:{id}},second), '/dashboard/tasks?list='+second+'&task='+id);
  assert.equal(taskDestination({id},second),taskDestination({task:{id}},second));
  assert.equal(taskDestination({id:'invalid'},second),'');
});
test('Back joins autosave and waits for overlapping changes before leaving', async () => {
  const saving = {current:null};
  let saved = '', text='A', release;
  const commits=[];
  const first = new Promise(resolve=>{release=resolve;});
  const run = () => flushWrites(saving,()=>saved !== text,async()=>{
    const value=text; commits.push(value);
    await first; saved=value; return true;
  });
  const timer=run();
  text='AB';
  const back=run();
  assert.equal(timer,back);
  release();
  assert.equal(await back,true);
  assert.deepEqual(commits,['A','AB']);
  assert.equal(saving.current,null);
  assert.equal(await flushWrites(saving,()=>true,async()=>false),false);
  assert.equal(saving.current,null);
});

test('task description hides only a final origin, preserves edits and leaves room for a full link', () => {
  const path = taskOrigin({projectId:id});
  const origin = readTaskOrigin(path);
  assert.equal(taskDescription(path), '');
  assert.equal(taskDescription('Work\n' + path), 'Work');
  assert.equal(taskDescription(path + '\nquoted'), path + '\nquoted');
  assert.equal(taskNotesWithOrigin('Edited', origin), 'Edited\n' + path);
  assert.equal(taskNotesWithOrigin('Edited', null), 'Edited');
  const max = taskNotesWithOrigin('a'.repeat(4000), origin);
  assert.equal(max.length,4000);
  assert.deepEqual(readTaskOrigin(max), origin);
});
