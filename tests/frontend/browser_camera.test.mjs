// Run with Node: node tests/frontend/browser_camera.test.mjs
import {
  normalizeMirroredHandedness,
  normalizeBrowserHands,
  computeLocalTouchpadGeometry,
  EdgeNoteEngine,
} from '../../Frontend/browser_camera_client.js';
import {CameraClient} from '../../Frontend/camera_client.js';

const assert = (value, message) => { if (!value) throw new Error(message); };
const results = [];

// 1. Kiểm tra đảo nhãn Left/Right trên khung hình soi gương và lọc gói landmark hợp lệ
assert(normalizeMirroredHandedness('Left') === 'Right', 'Mirrored Left must normalize to Right');
assert(normalizeMirroredHandedness('right') === 'Left', 'Mirrored right must normalize to Left');

const validPts = Array.from({length: 21}, (_, idx) => ({
  x: 0.123456 + idx * 0.001,
  y: 0.5,
  z: -0.02,
}));
const badPts = [{x: 0.1, y: NaN, z: 0.2}];

const normalized = normalizeBrowserHands({
  landmarks: [validPts, badPts],
  handednesses: [[{categoryName: 'Left', score: 0.94123}], [{categoryName: 'Right', score: 0.8}]],
});
assert(normalized.length === 1, `Expected 1 valid hand, got ${normalized.length}`);
assert(normalized[0].handedness === 'Right', `Expected flipped handedness Right, got ${normalized[0].handedness}`);
assert(normalized[0].handedness_score === 0.9412, 'Score must round cleanly to 4 decimals');
assert(normalized[0].landmarks.length === 21 && normalized[0].landmarks[0].length === 3, 'Each landmark must be [x,y,z]');
assert(normalized[0].landmarks[0][0] === 0.1235, 'X coordinate must round to 4 decimals');

// Kiểm tra tính toán hình học Touchpad cục bộ 0ms không chờ RTT server
const sample21 = Array.from({length: 21}, () => [0.5, 0.5, 0.0]);
sample21[0] = [0.5, 0.72, 0];
sample21[5] = [0.46, 0.50, 0];
sample21[6] = [0.46, 0.40, 0];
sample21[8] = [0.46, 0.27, 0];
sample21[9] = [0.50, 0.49, 0];
sample21[10] = [0.50, 0.39, 0];
sample21[12] = [0.50, 0.26, 0];
sample21[17] = [0.58, 0.54, 0];
const geom = computeLocalTouchpadGeometry(sample21, 4 / 3);
assert(geom && geom.box.palm_height >= 0.22 && geom.contactPoint[1] < 0.35, 'Local Touchpad geometry calculation mismatch');
assert(computeLocalTouchpadGeometry([]) === null, 'Incomplete landmarks must return null safely');
results.push('normalizeMirroredHandedness, normalizeBrowserHands & computeLocalTouchpadGeometry verified');

// Kiểm tra EdgeNoteEngine 0ms Highlight (armed guard, pinch draw, line stabilization, soft clamp)
const noteEngine = new EdgeNoteEngine({lineStabilize: true});
const makeNoteHand = (pinched, x = 0.5, y = 0.5) => {
  const pts = Array.from({length: 21}, () => ({x, y: y + 0.15, z: 0}));
  pts[0] = {x, y: y + 0.22, z: 0};
  pts[9] = {x, y: y + 0.05, z: 0};
  pts[5] = {x: x - 0.03, y: y + 0.05, z: 0};
  pts[17] = {x: x + 0.04, y: y + 0.07, z: 0};
  pts[8] = {x, y, z: 0};
  pts[4] = pinched ? {x: x + 0.015, y, z: 0} : {x: x + 0.12, y, z: 0};
  return pts;
};
const sHover = noteEngine.update(makeNoteHand(false, 0.5, 0.5), 0.0, 1.0);
assert(sHover.state === 'hover' && sHover.armed === true, 'Open hand must arm hover state');
noteEngine.update(makeNoteHand(true, 0.5, 0.5), 0.02, 1.0);
const sDraw0 = noteEngine.update(makeNoteHand(true, 0.5, 0.5), 0.08, 1.0);
assert(sDraw0.state === 'draw' && sDraw0.stroke_id === 1, 'Sustained pinch must begin draw stroke');
for (let i = 1; i <= 6; i++) {
  noteEngine.update(makeNoteHand(true, 0.5 + i * 0.015, 0.5 + (i % 2 ? 0.003 : -0.003)), 0.08 + i * 0.03, 1.0);
}
const sLocked = noteEngine.update(makeNoteHand(true, 0.61, 0.502), 0.30, 1.0);
assert(sLocked.line_locked === true, 'Horizontal sweep must engage line stabilization lock');
noteEngine.reset();
const sEdge = noteEngine.update(makeNoteHand(false, 0.08, 0.5), 0.34, 1.0);
assert(sEdge.state === 'hover' && sEdge.x === 0, 'Soft margin clamp must hold edge highlight at x=0');
results.push('EdgeNoteEngine 0ms pinch, line-lock & soft margin clamp verified');

// 2. Kiểm tra CameraClient chuyển đổi song song Browser Edge-AI WebSocket & Local HTTP
const mockNames = [
  'fetch', 'location', 'crypto', 'WebSocket', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'performance', 'AbortSignal', 'navigator', 'document',
];
const saved = new Map(mockNames.map(n => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const setGlobal = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});

try {
  let id = 0;
  let tracksStopped = 0;
  const sockets = [];
  const statuses = [];
  const metas = [];
  const scrolls = [];
  const notesReceived = [];
  const fetchUrls = [];
  const rafQueue = [];

  setGlobal('setTimeout', (fn) => ++id);
  setGlobal('clearTimeout', () => {});
  setGlobal('setInterval', () => ++id);
  setGlobal('clearInterval', () => {});
  setGlobal('requestAnimationFrame', (fn) => { rafQueue.push(fn); return ++id; });
  setGlobal('cancelAnimationFrame', () => {});
  let nowMs = 1000;
  setGlobal('performance', {now: () => nowMs});
  setGlobal('AbortSignal', {timeout: () => undefined});
  setGlobal('location', {protocol: 'https:', host: 'gesture-slide.onrender.com', hostname: 'gesture-slide.onrender.com'});
  setGlobal('crypto', {randomUUID: () => 'ctx-uuid'});
  setGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => ({
        getTracks: () => [{stop: () => { tracksStopped += 1; }}],
      }),
      enumerateDevices: async () => [{kind: 'videoinput', deviceId: 'cam-abc', label: 'Integrated Webcam'}],
    },
  });
  const stubCtx = () => ({
    clearRect: () => {}, save: () => {}, restore: () => {},
    translate: () => {}, scale: () => {}, drawImage: () => {},
    beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
    arc: () => {}, fill: () => {}, stroke: () => {},
    strokeRect: () => {}, fillRect: () => {}, fillText: () => {},
    arcTo: () => {}, closePath: () => {},
  });
  setGlobal('document', {
    createElement: tag => {
      if (tag === 'video') {
        return {play: async () => {}, pause: () => {}, srcObject: null, readyState: 0};
      }
      return {width: 320, height: 240, getContext: stubCtx};
    },
  });
  setGlobal('fetch', async url => {
    fetchUrls.push(url);
    return {ok: true, status: 200, json: async () => ({session_id: 'local-1', state: 'running'})};
  });

  setGlobal('WebSocket', class {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.bufferedAmount = 0;
      this.sent = [];
      sockets.push(this);
      queueMicrotask(() => {
        this.onmessage?.({
          data: JSON.stringify({
            type: 'READY',
            session_id: 'edge-sess-1',
            status: {state: 'running', engine: 'browser', interaction_mode: 'read', locked: false, preferences: {handedness: 'right'}},
          }),
        });
      });
    }
    send(raw) {
      const payload = JSON.parse(raw);
      this.sent.push(payload);
      if (payload.req_id != null) {
        queueMicrotask(() => {
          const nextMode = payload.mode || (payload.locked != null ? 'read' : 'read');
          this.onmessage?.({
            data: JSON.stringify({
              type: 'ACK',
              req_id: payload.req_id,
              status: {
                state: 'running',
                engine: 'browser',
                interaction_mode: nextMode,
                control_context: payload.context ?? '',
                locked: Boolean(payload.locked),
                preferences: {handedness: payload.handedness || 'right'},
              },
            }),
          });
        });
      }
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  });

  const client = new CameraClient(
    st => statuses.push(st),
    err => { throw new Error(err); },
    null,
    sc => scrolls.push(sc),
    null,
    n => notesReceived.push(n),
    meta => metas.push(meta),
    null,
  );
  const requestedCounts = [];
  client.browserClient.setLandmarkerLoader(async (count = 1) => {
    requestedCounts.push(count);
    return {
      detectForVideo: () => ({
        landmarks: client.mode === 'note' ? [makeNoteHand(false, 0.5, 0.5)] : [],
        handednesses: client.mode === 'note' ? [[{categoryName: 'Right', score: 0.96}]] : [],
      }),
    };
  });

  client.setEngine('browser');
  assert(client.getEngine() === 'browser', 'Engine must switch to browser');

  const sid = await client.start('cam-abc', 'left');
  assert(requestedCounts[0] === 1, `Single-hand preference must initialize numHands=1, got ${requestedCounts[0]}`);
  assert(sid === 'edge-sess-1' && client.sessionId === 'edge-sess-1', 'Browser start must resolve READY session_id');
  assert(sockets[0].url === 'wss://gesture-slide.onrender.com/ws/edge-gesture', `Unexpected Edge WS url: ${sockets[0].url}`);
  assert(fetchUrls.length === 0, 'Browser mode must not call local HTTP /api/camera/start');

  const okMode = await client.setInteraction('note', 'ctx-note-1');
  assert(okMode === true && client.mode === 'note' && client.controlReady === true, 'setInteraction ACK must synchronize mode & controlReady');

  // Kiểm tra 0ms local EdgeNoteEngine chạy trong inference loop và gửi local_note: true + frame_seq
  client.setPreviewCanvases({width: 640, height: 480, getContext: stubCtx}, null);
  client.browserClient.video.readyState = 2;
  client.browserClient.video.currentTime = 1.5;
  client.browserClient.video.videoWidth = 640;
  client.browserClient.video.videoHeight = 480;
  client.browserClient.latestStatus = {state: 'running', locked: false, preferences: {handedness: 'left'}, calibration: {active: false}};
  const stepFn = rafQueue.pop();
  stepFn();
  assert(notesReceived.length === 1 && notesReceived[0].state === 'hover', 'Local EdgeNoteEngine must emit NOTE immediately at 0ms');
  const lmSent = sockets[0].sent.find(m => m.type === 'landmarks');
  assert(lmSent && lmSent.local_note === true && lmSent.frame_seq === 1, 'Edge landmark frame must carry local_note and frame_seq');
  sockets[0].onmessage({data: JSON.stringify({type: 'NOTE', state: 'hover', x: 0.1, y: 0.1, sequence: 99, context: 'ctx-note-1'})});
  assert(notesReceived.length === 1, 'Server NOTE echo must not overwrite 0ms local highlight pointer');

  // Kiểm tra chống ngập hàng đợi WebSocket: tối đa 2 frame in-flight khi chưa có FRAME_ACK
  nowMs = 1120;
  client.browserClient.video.currentTime = 1.6;
  const stepFn2 = rafQueue.pop();
  stepFn2();
  assert(sockets[0].sent.filter(m => m.type === 'landmarks').length === 2, '2nd frame under MAX_IN_FLIGHT=2 must send');

  nowMs = 1230;
  client.browserClient.video.currentTime = 1.7;
  const stepFn3 = rafQueue.pop();
  stepFn3();
  assert(sockets[0].sent.filter(m => m.type === 'landmarks').length === 2, '3rd unacked frame must wait for FRAME_ACK');

  sockets[0].onmessage({data: JSON.stringify({type: 'FRAME_ACK', frame_seq: 2})});
  nowMs = 1340;
  client.browserClient.video.currentTime = 1.8;
  const stepFn4 = rafQueue.pop();
  stepFn4();
  assert(sockets[0].sent.filter(m => m.type === 'landmarks').length === 3, 'FRAME_ACK must immediately unlock next frame');

  await client.setLock(true);
  await client.applyPreferences({scroll_gain: 3500});
  await client.startCalibration();

  // Emit WebSocket gesture/meta dwell & command events under current context
  sockets[0].onmessage({
    data: JSON.stringify({
      type: 'META',
      action: 'DWELL',
      dwell_gesture: 'VOICE_CALL',
      dwell_progress: 0.6,
      interaction_mode: 'note',
      locked: false,
      sequence: 1,
      context: 'ctx-note-1',
    }),
  });
  assert(
    client.browserClient.latestHud?.dwell_gesture === 'VOICE_CALL'
    && client.browserClient.latestHud?.dwell_progress === 0.6,
    'META DWELL must update latestHud immediately for WebGL ring overlay',
  );
  sockets[0].onmessage({
    data: JSON.stringify({
      type: 'META',
      action: 'DWELL_CLEAR',
      dwell_gesture: null,
      dwell_progress: 0,
      interaction_mode: 'note',
      locked: false,
      sequence: 2,
      context: 'ctx-note-1',
    }),
  });
  assert(
    client.browserClient.latestHud?.dwell_gesture === null
    && client.browserClient.latestHud?.dwell_progress === 0,
    'META DWELL_CLEAR must clear latestHud dwell ring immediately',
  );

  sockets[0].onmessage({
    data: JSON.stringify({type: 'META', action: 'LOCK', interaction_mode: 'note', locked: true, sequence: 3, context: 'ctx-note-1'}),
  });
  assert(metas.length === 3 && metas[2].action === 'LOCK', 'Edge WebSocket META event must dispatch to onMeta');

  // Switch context back to read for scroll check
  await client.setInteraction('read', 'ctx-read-2');
  sockets[0].onmessage({
    data: JSON.stringify({type: 'SCROLL', scroll_delta: 42.5, sequence: 1, context: 'ctx-read-2'}),
  });
  assert(scrolls.length === 1 && scrolls[0].scroll_delta === 42.5, 'Edge WebSocket SCROLL event must dispatch to onScroll');

  await client.stop();
  assert(client.sessionId === null && tracksStopped === 1, 'stop() must clear sessionId and stop MediaStream tracks');
  assert(statuses.some(s => s.state === 'stopped'), 'stop() must emit stopped status');

  // Verify switching back to local keeps existing HTTP /api/camera/start path intact
  client.setEngine('local');
  const localSid = await client.start(0);
  assert(localSid === 'local-1' && fetchUrls.includes('/api/camera/start'), 'Local engine must keep HTTP start contract');
  await client.stop();

  results.push('CameraClient dual-engine browser/local switching & Edge WebSocket ACK verified');
} finally {
  for (const name of mockNames) {
    const desc = saved.get(name);
    if (desc) Object.defineProperty(globalThis, name, desc);
    else delete globalThis[name];
  }
}

console.log(results);
