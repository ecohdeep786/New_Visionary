// From visionary-app after npm run backend:build, run
// node frontend/scripts/qa-meeting-media.mjs. This test has no signed-in user,
// device permissions, server listener, application database or ICE servers.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import puppeteer from 'puppeteer';

const require = createRequire(import.meta.url);
const { MeetingSignalChannel } = require('../../backend/upstream/backend/dist/src/workspace-apps/workspace-meetings.signaling.js');
const meetingId = randomUUID();
const channel = new MeetingSignalChannel();
const modules = new Map(await Promise.all([
  'lib/meetingMedia.js', 'lib/meetingFormat.js', 'services/meetingsClient.js', 'lib/workspaceProvider.js',
  'api/firebase/authTransport.js', 'lib/requestReference.js', 'lib/readRecovery.js',
].map(async file => ['/' + file, await readFile(new URL('../src/' + file, import.meta.url))])));

// The two test actors are already admitted. Exercise the same ephemeral room,
// event filtering and host control checks as the product without an HTTP server.
const membership = {
  async signalAccess({ uid, workspaceId }, id) {
    assert.equal(id, meetingId);
    assert.equal(workspaceId, 'test-' + uid);
    return { meetingId, hostUid: 'teacher', host: uid === 'teacher', workspaceId, email: uid + '@example.test' };
  },
};
const errors = [];
const browser = await puppeteer.launch({ headless: true, args: [
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling',
] });

async function participant(uid) {
  const workspaceId = 'test-' + uid;
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', error => errors.push(error.message));
  // Intercept every page request in the fresh context. The only resources
  // available to the test are the checked-out client modules listed above.
  await page.setRequestInterception(true);
  page.on('request', request => {
    const { origin, pathname } = new URL(request.url());
    if (origin !== 'http://localhost') return request.abort();
    if (pathname === '/') return request.respond({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    if (!modules.has(pathname)) return request.abort();
    return request.respond({ contentType: 'text/javascript', body: modules.get(pathname) });
  });
  await page.exposeFunction('roomRequest', async (path, accountId, method, body) => {
    const route = new URL(path, 'http://localhost');
    assert.equal(route.pathname, '/workspaces/' + workspaceId + '/apps/meetings/' + meetingId + '/signal');
    assert.equal(accountId, uid);
    const actor = { uid, workspaceId };
    if (method === 'POST') return channel.write(membership, actor, meetingId, body);
    assert.equal(method, 'GET');
    return new Promise((resolve, reject) => {
      channel.read(membership, actor, meetingId, Object.fromEntries(route.searchParams),
        (status, data) => status === 200 ? resolve(data) : reject(Error('Signal poll failed')), () => {}).catch(reject);
    });
  });
  await page.goto('http://localhost/');
  await page.evaluate(async ({ uid, workspaceId, meetingId }) => {
    const { MeetingMediaSession } = await import('/lib/meetingMedia.js');
    const { createMeetingSignalTransport } = await import('/services/meetingsClient.js');
    const input = new AudioContext();
    const captures = [], timers = [], captions = [], recognizers = [];
    // Keep speech synthetic while using the same live tracks and signaling
    // as the call. Never open a real microphone or contact a speech provider.
    Object.defineProperty(window, 'SpeechRecognition', { value: class {
      start(track) {
        if (!track?.enabled || track.readyState !== 'live' || track.kind !== 'audio') throw Error('Missing audio');
        const result = this.onresult;
        this.emit = text => result({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
        this.track = track;
        recognizers.push(this);
      }
      abort() { this.aborted = true; }
    } });
    function syntheticAudio() {
      const tone = input.createOscillator();
      const gain = input.createGain();
      gain.gain.value = 0.15;
      const out = input.createMediaStreamDestination();
      tone.connect(gain).connect(out);
      tone.start();
      return out.stream.getAudioTracks()[0];
    }
    function syntheticVideo(color) {
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext('2d');
      let tick = 0;
      timers.push(setInterval(() => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = 'white';
        ctx.fillRect(++tick % 300, 0, 10, 10);
      }, 80));
      return canvas.captureStream(12).getVideoTracks()[0];
    }
    function capture(tracks) {
      captures.push(...tracks);
      return new MediaStream(tracks);
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      async getUserMedia({ audio, video }) {
        return capture([audio && syntheticAudio(), video && syntheticVideo(uid === 'teacher' ? 'red' : 'lime')].filter(Boolean));
      },
      async getDisplayMedia() { return capture([syntheticVideo('blue')]); },
    } });
    const remote = document.createElement('video');
    remote.autoplay = true;
    // Browser-wide --mute-audio silences the test. Chromium skips decoding
    // audio for a muted element, leaving the receiver's audio level at zero.
    document.body.append(remote);
    const sample = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const peers = new Set();
    const session = new MeetingMediaSession({
      meeting: { id: meetingId }, uid, clientId: 'client-' + uid, iceServers: [],
      settings: { cameraOn: true, microphoneOn: true },
      onCaption: ({ self, text }) => { if (!self) captions.push(text); },
      createSignalTransport: clientId => createMeetingSignalTransport({
        getAccountId: () => uid, workspaceId, meetingId, clientId,
        async request(path, { accountId, method = 'GET', signal, beforeSend, body }) {
          beforeSend();
          signal?.throwIfAborted();
          const response = await window.roomRequest(path, accountId, method, body);
          signal?.throwIfAborted();
          return response;
        },
      }),
      onChange({ remotes }) {
        const stream = remotes[0]?.stream || null;
        if (remote.srcObject !== stream) remote.srcObject = stream;
      },
    });
    const peer = () => [...session.peers.values()][0];
    function color() {
      if (remote.readyState < 2) return '';
      sample.drawImage(remote, 0, 0, 1, 1);
      const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
      return r > 180 ? 'red' : g > 180 ? 'green' : b > 180 ? 'blue' : Math.max(r, g, b) < 25 ? 'black' : '';
    }
    async function stats() {
      const pc = peer().pc;
      peers.add(pc);
      const inbound = [...(await pc.getStats()).values()].filter(row => row.type === 'inbound-rtp');
      const audio = inbound.find(row => row.kind === 'audio');
      const video = inbound.find(row => row.kind === 'video');
      return { packets: audio?.packetsReceived, level: audio?.audioLevel, frames: video?.framesDecoded, color: color() };
    }
    async function stop() {
      session.stop();
      timers.forEach(clearInterval);
      await input.close();
      return session.stopped && !session.peers.size && session.channel.closed && !session.channel.controllers.size &&
        !session.analysers.size && !session.speakingTimer && !session.engine && !session.audioContext &&
        !session.localStream.getTracks().length && !session.screenStream && peers.size > 0 &&
        [...peers].every(pc => pc.connectionState === 'closed' && !pc.getConfiguration().iceServers.length) &&
        captures.length > 0 && captures.every(track => track.readyState === 'ended');
    }
    window.qa = { session, captures, peer, color, stats, stop, captions, recognizers };
    await session.start();
  }, { uid, workspaceId, meetingId });
  return page;
}

const connected = page => page.waitForFunction(() => qa.peer()?.pc.connectionState === 'connected' &&
  !qa.peer().makingOffer && qa.peer().pc.signalingState === 'stable' && qa.session.snapshot.signalMode === 'room');
async function verifyInbound(page, expected, previous = {}) {
  await page.waitForFunction(async (expected, previous) => {
    const { packets, level, frames, color } = await qa.stats();
    return packets > (previous.packets || 0) + 2 && level > 0.01 && frames > (previous.frames || 0) + 2 && color === expected;
  }, { polling: 100 }, expected, previous);
  return page.evaluate(() => qa.stats());
}

let stage = 'join';
try {
  const teacher = await participant('teacher');
  const student = await participant('student');
  await Promise.all([connected(teacher), connected(student)]);
  for (const page of [teacher, student]) {
    assert.equal(await page.evaluate(() => qa.captures.length), 0, 'Capture must be off on entry');
    assert.ok(await page.evaluate(() => qa.session.setCaptions(true) && qa.recognizers.length === 0));
  }
  stage = 'two-way audio and video';
  await Promise.all([teacher, student].map(page => page.evaluate(async () => {
    await qa.session.setMicEnabled(true);
    await qa.session.setCameraEnabled(true);
  })));
  await Promise.all([connected(teacher), connected(student)]);
  const inbound = await Promise.all([verifyInbound(teacher, 'green'), verifyInbound(student, 'red')]);
  console.log('Two-way synthetic WebRTC received', inbound);
  stage = 'captions and host mute';
  assert.ok(await student.evaluate(() => {
    qa.recognizers[0].emit('before mute');
    return qa.recognizers[0].track === qa.session.currentAudioTrack();
  }));
  await teacher.waitForFunction(() => qa.captions.includes('before mute'));
  stage = 'host mute and participant unmute';
  assert.ok(await teacher.evaluate(() => qa.session.sendControl('mute', 'student')));
  await student.waitForFunction(() => !qa.session.snapshot.micOn && !qa.session.currentAudioTrack().enabled);
  await teacher.waitForFunction(async () => qa.peer().presence.muted && (await qa.stats()).level < 0.001);
  assert.ok(await student.evaluate(() => {
    qa.recognizers[0].emit('muted result');
    return qa.recognizers[0].aborted && qa.session.snapshot.captionsOn;
  }));
  await teacher.evaluate(() => qa.recognizers[0].emit('still readable'));
  await student.waitForFunction(() => qa.captions.includes('still readable'));
  await student.evaluate(() => qa.session.setMicEnabled(true));
  await student.evaluate(() => {
    qa.recognizers[0].emit('stale result');
    qa.recognizers[1].emit('after unmute');
  });
  await teacher.waitForFunction(() => qa.captions.includes('after unmute'));
  assert.deepEqual(await teacher.evaluate(() => qa.captions), ['before mute', 'after unmute']);
  await verifyInbound(teacher, 'green');
  stage = 'camera mute and recovery';
  await teacher.evaluate(() => qa.session.setCameraEnabled(false));
  await student.waitForFunction(() => qa.peer().presence.cameraOff && qa.color() === 'black');
  await teacher.evaluate(() => qa.session.setCameraEnabled(true));
  await verifyInbound(student, 'red');
  stage = 'lost input recovery';
  await student.evaluate(() => {
    // stop() alone does not dispatch the ended event raised by device loss.
    for (const track of qa.session.localStream.getTracks()) { track.stop(); track.dispatchEvent(new Event('ended')); }
  });
  await teacher.waitForFunction(() => qa.peer().presence.muted && qa.peer().presence.cameraOff);
  assert.ok(await student.evaluate(() => qa.recognizers.at(-1).aborted && !qa.session.captioner));
  const beforeRecovery = await teacher.evaluate(() => qa.stats());
  assert.ok(await student.evaluate(async () => {
    if (qa.session.snapshot.micOn || qa.session.snapshot.cameraOn || qa.session.localStream.getTracks().length) return false;
    await qa.session.setMicEnabled(true);
    await qa.session.setCameraEnabled(true);
    return Boolean(qa.session.currentAudioTrack() && qa.session.currentVideoTrack());
  }));
  await verifyInbound(teacher, 'green', beforeRecovery);
  stage = 'virtual presentation';
  assert.ok(await teacher.evaluate(() => qa.session.startScreenShare('window')));
  await student.waitForFunction(() => qa.peer().presence.sharing && qa.color() === 'blue');
  stage = 'camera replacement during presentation';
  const beforeSwitch = await student.evaluate(() => qa.stats());
  await teacher.evaluate(async () => {
    await qa.session.switchDevice('videoinput', 'synthetic-replacement');
    await qa.session.setResolution('720p');
  });
  await connected(teacher);
  assert.ok(await teacher.evaluate(() => !qa.session.currentVideoTrack().enabled &&
    qa.peer().videoSender.track === qa.session.screenStream.getVideoTracks()[0]),
    'Switching a camera must preserve the presentation track');
  await verifyInbound(student, 'blue', beforeSwitch);
  stage = 'camera loss and restore during presentation';
  const beforeLoss = await student.evaluate(() => qa.stats());
  await teacher.evaluate(async () => {
    const camera = qa.session.currentVideoTrack();
    camera.stop();
    camera.dispatchEvent(new Event('ended'));
    await qa.session.setCameraEnabled(true);
    await qa.session.setCameraEnabled(false);
  });
  await verifyInbound(student, 'blue', beforeLoss);
  await teacher.evaluate(() => qa.session.stopScreenShare());
  await student.waitForFunction(() => !qa.peer().presence.sharing && qa.peer().presence.cameraOff && qa.color() === 'black');
  await teacher.evaluate(() => qa.session.setCameraEnabled(true));
  await verifyInbound(student, 'red');
  stage = 'teardown';
  assert.ok(await student.evaluate(() => qa.stop()));
  await teacher.waitForFunction(() => !qa.session.peers.size);
  assert.ok(await teacher.evaluate(() => qa.stop()));
  assert.deepEqual(errors, []);
  console.log('PASS muted entry, host mute, caption privacy, camera mute, device recovery, virtual presentation and teardown');
} catch (error) {
  console.error('Meeting media check failed during ' + stage, errors);
  throw error;
} finally {
  channel.stop();
  await browser.close();
}
