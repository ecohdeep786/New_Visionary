import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleContent, exampleModels, exampleSettings } from '../src/lib/chapterExamples.js';
import { lessonFrames } from '../src/lib/visualLesson.js';
import { liveCopy, liveStep, nextLiveFrame, openLiveScene } from '../src/lib/liveLesson.js';

test('starting live preserves every model preview selection and a valid camera', () => {
  for (const model of exampleModels) {
    const content = exampleContent(model, 'en');
    const frames = lessonFrames(model, content, 'en');
    content.settings.forEach((_, index) => {
      const pose = openLiveScene(model, index);
      assert.equal(pose.model, model);
      assert.equal(frames[pose.frame].setting, index);
      assert.equal(pose.frame === 0, index === exampleSettings(model));
      assert.ok(Math.abs(pose.yaw) <= Math.PI && Math.abs(pose.pitch) <= 1.42);
      assert.ok(pose.zoom >= .69 && pose.zoom <= 2.2);
    });
  }
});

test('private controls do not advance the room and a question returns to the prior step', () => {
  const count = 5;
  assert.equal(nextLiveFrame({ transcript: '1', check: undefined }, 1, false, count), null);
  assert.equal(nextLiveFrame({ teach: 'bn' }, 1, true, count), null);
  assert.equal(nextLiveFrame({ frame: '0' }, 1, false, count), 0);
  const frame = nextLiveFrame({ check: '1', frame: '2' }, 2, false, count);
  assert.equal(frame, count);
  const { checking, step } = liveStep({ frame }, count, 2);
  assert.equal(checking, true);
  assert.equal(nextLiveFrame({ check: undefined }, step, checking, count), 2);
  assert.deepEqual(liveStep({ frame: 3 }, count, 2), { checking: false, step: 3 });
});

test('lesson access and follow controls are localized', () => {
  for (const label of ['Teach in 3D', 'Start live lesson', 'Join live lesson', 'Explore on my own',
    'Follow teacher', 'End lesson', 'Review in 3D', 'Minimize lesson', 'Leave lesson']) {
    assert.equal(liveCopy('en')(label), label);
    for (const locale of ['hi', 'bn']) assert.notEqual(liveCopy(locale)(label), label);
  }
});
