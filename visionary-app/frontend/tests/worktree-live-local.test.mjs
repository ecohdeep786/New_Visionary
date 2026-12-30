import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { localLiveTurn } from '../scripts/worktree-live-local.mjs';

const installed = ['Xenova/all-MiniLM-L6-v2', 'HuggingFaceTB/SmolLM2-135M-Instruct'].every(model =>
  existsSync(new URL('../lesson-ai.local/models/'+model+'/onnx/model_quantized.onnx', import.meta.url)));

test('installed Live models interpret free-form questions, context and changes to a lesson', {
  skip: installed ? false : 'Local lesson model files are optional',
}, async () => {
  const ask = async (text, context = {}) => {
    const turn = await localLiveTurn({version:1, area:'home', locale:'en', history:[], text, ...context},
      AbortSignal.timeout(60000));
    assert.equal(turn.source, 'local');
    return turn.plan;
  };
  const help = await ask('How is Learn different from Build if I have a project in mind?');
  assert.equal(help.action, 'answer');
  assert.match(help.reply, /syllabus/iu);
  assert.match(help.reply, /project/iu);
  const comparison = await ask('What can I do in Learn and how does it differ from Practice?');
  assert.equal(comparison.action, 'answer');
  assert.match(comparison.reply, /Learn.*Practice/u);
  const destination = await ask('Please open Practice');
  assert.equal(destination.action, 'navigate');
  assert.equal(destination.target, 'practice');
  assert.equal((await ask('I want to learn')).action, 'choose');
  const offer = {role:'assistant',content:'Asked whether to resume saved learning or choose a new topic.'};
  assert.equal((await ask('Yes', {history:[offer]})).action, 'resume');
  assert.equal((await ask('I could use some help picking up that chapter I was reading last time. Could you take me there?')).action, 'resume');
  assert.equal((await ask('How is my progress?')).action, 'progress');

  const scene = {area:'learn',lesson:{model:'plates',step:0,setting:0,checking:false,part:null}};
  for (const text of ['What if I increase the gap?', 'What if we slide the plates farther apart?']) {
    const plan = await ask(text, scene);
    assert.equal(plan.action, 'compare');
    assert.equal(plan.target, 1);
    assert.match(plan.reply, /C\/2/u);
  }
  const home = await ask('Could you take me home?', scene);
  assert.equal(home.action, 'navigate');
  assert.equal(home.target, 'home');
  assert.equal((await ask('Do not go home.', scene)).action, 'answer');
});
