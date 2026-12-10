// Run with Node: node tests/frontend/account_and_notes.test.mjs
import {readFileSync, readdirSync} from 'node:fs';
import {AnnotationStore} from '../../Frontend/annotation_store.js';
import {AccountClient} from '../../Frontend/account_client.js';
import {SummaryStore} from '../../Frontend/summary_store.js';
import {StudyClient, SUS_QUESTIONS, computeSusScore, getTasksForCondition} from '../../Frontend/study_client.js';

const assert = (value, message) => { if (!value) throw new Error(message); };
const results = [];

// 1. Kiểm tra toàn bộ DOM ID mà app.js gọi $("...") đều tồn tại trong index.html
const html = readFileSync(new URL('../../Frontend/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../Frontend/app.js', import.meta.url), 'utf8');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const jsIds = new Set([...js.matchAll(/\$\(["']([^"']+)["']\)/g)].map(m => m[1]));
const missing = [...jsIds].filter(id => !htmlIds.has(id));
assert(missing.length === 0, `Thiếu DOM ID trong index.html: ${missing.join(', ')}`);
results.push(`all ${jsIds.size} DOM IDs in app.js exist in index.html`);

// 2. Kiểm tra AnnotationStore: clean save không đẩy server, dirty save đẩy đúng 1 lần, hydrate không gọi ngược onSave
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, v),
  removeItem: k => mem.delete(k),
};
const pushed = [];
const store = new AnnotationStore(() => {}, () => {}, payload => pushed.push(payload));
store.load('doc-abc', 3);
store.save();
assert(pushed.length === 0, 'clean save must not trigger remote sync');

store.add(1, {color: '#e53935', width: 2, points: [[10, 20], [30, 40]]});
store.save();
assert(pushed.length === 1 && pushed[0].documentId === 'doc-abc', 'dirty save must trigger remote sync once');
store.save();
assert(pushed.length === 1, 'second save without edits must not push again');

store.hydrate({'2': [{color: '#1e88e5', width: 4, points: [[5, 6]]}]});
assert(store.get(1).length === 0 && store.get(2).length === 1, 'hydrate must replace in-memory pages');
assert(pushed.length === 1, 'hydrate must not trigger onSave loop');
results.push('AnnotationStore dirty tracking and hydrate work cleanly');

// 3. Kiểm tra AccountClient gọi đúng đường dẫn, method và xử lý lỗi detail từ FastAPI
const calls = [];
globalThis.fetch = async (url, options = {}) => {
  calls.push({
    url,
    method: options.method || 'GET',
    body: typeof options.body === 'string' ? JSON.parse(options.body) : options.body ?? null,
    headers: options.headers || {},
  });
  if (url === '/api/auth/login' && options.body?.includes('wrong')) {
    return {ok: false, status: 401, json: async () => ({detail: 'Sai mật khẩu.'})};
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({ok: true}),
    arrayBuffer: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer,
  };
};
const client = new AccountClient();
await client.me();
await client.register({username: 'bao', password: 'secret123', display_name: 'Bảo'});
await client.login({username: 'bao', password: 'secret123', remember_me: true});
await client.getPreferences();
await client.updatePreferences({handedness: 'left', scroll_gain: 2200});
await client.resetPreferences();
await client.listDocuments();
await client.uploadDocument(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {name: 'bai.pdf', pageCount: 5});
const downloadedBytes = await client.downloadDocumentBytes('doc-1');
assert(downloadedBytes instanceof Uint8Array && downloadedBytes.length === 4, 'downloadDocumentBytes must return Uint8Array');
await client.updateDocumentProgress('doc-1', {last_page: 3, page_count: 5});
await client.deleteDocument('doc-1');
await client.getNotes('doc-1');
await client.saveNotes('doc-1', {document_name: 'a.pdf', last_page: 2, pages: {}});
await client.deleteNotes('doc-1');
await client.getSummaries('doc-1');
await client.saveSummaryPage('doc-1', 2, {bullets: ['Ý 1'], provider: 'local', latency_ms: 5});
await client.deleteSummaryPage('doc-1', 2);
await client.clearSummaries('doc-1');
await client.logout();

const expected = [
  ['GET', '/api/auth/me'],
  ['POST', '/api/auth/register'],
  ['POST', '/api/auth/login'],
  ['GET', '/api/me/preferences'],
  ['PUT', '/api/me/preferences'],
  ['POST', '/api/me/preferences/reset'],
  ['GET', '/api/me/documents'],
  ['POST', '/api/me/documents?name=bai.pdf&page_count=5'],
  ['GET', '/api/me/documents/doc-1/file'],
  ['PATCH', '/api/me/documents/doc-1'],
  ['DELETE', '/api/me/documents/doc-1'],
  ['GET', '/api/me/notes/doc-1'],
  ['PUT', '/api/me/notes/doc-1'],
  ['DELETE', '/api/me/notes/doc-1'],
  ['GET', '/api/me/summaries/doc-1'],
  ['PUT', '/api/me/summaries/doc-1/2'],
  ['DELETE', '/api/me/summaries/doc-1/2'],
  ['DELETE', '/api/me/summaries/doc-1'],
  ['POST', '/api/auth/logout'],
];
assert(calls.length === expected.length, `Expected ${expected.length} calls, got ${calls.length}`);
for (let i = 0; i < expected.length; i++) {
  assert(calls[i].method === expected[i][0] && calls[i].url === expected[i][1],
    `Call ${i} mismatch: got ${calls[i].method} ${calls[i].url}`);
}
assert(calls[7].headers['Content-Type'] === 'application/pdf' && calls[7].body instanceof Uint8Array,
  'uploadDocument must send raw PDF bytes with application/pdf');

let errMessage = '';
try {
  await client.login({username: 'bao', password: 'wrong'});
} catch (err) {
  errMessage = err.message;
}
assert(errMessage === 'Sai mật khẩu.', `Unexpected error message: ${errMessage}`);
results.push('AccountClient endpoints, HTTP methods, and error handling verified');

// 4. Kiểm tra CameraClient chống bắn /api/camera/null/heartbeat, xử lý 404 và chống gọi stop() chồng chéo
import {CameraClient} from '../../Frontend/camera_client.js';

const mockNames = ['fetch', 'location', 'crypto', 'WebSocket', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'AbortSignal'];
const savedDescriptors = new Map(mockNames.map(n => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const setGlobal = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
try {
  let tid = 0;
  const intervals = new Map();
  const camRequests = [];
  const statuses = [];
  let stopHandler = async () => ({ok: true, status: 200, json: async () => ({state: 'stopped'})});

  setGlobal('setTimeout', () => ++tid);
  setGlobal('clearTimeout', () => {});
  setGlobal('setInterval', fn => { const key = ++tid; intervals.set(key, fn); return key; });
  setGlobal('clearInterval', key => intervals.delete(key));
  setGlobal('AbortSignal', {timeout: () => undefined});
  setGlobal('location', {protocol: 'http:', host: '127.0.0.1:8000'});
  setGlobal('crypto', {randomUUID: () => 'cid-1'});
  setGlobal('WebSocket', class { close() { this.onclose?.(); } });
  setGlobal('fetch', async (url, options = {}) => {
    camRequests.push({url, method: options.method || 'GET'});
    if (url === '/api/camera/start') {
      return {ok: true, status: 200, json: async () => ({session_id: 's1', state: 'running'})};
    }
    if (url.endsWith('/stop')) {
      return await stopHandler(url);
    }
    return {ok: true, status: 200, json: async () => ({ok: true, state: 'running'})};
  });

  const cam = new CameraClient(s => statuses.push(s.state), () => {});

  // 4a. watch() khi sessionId === null không được tạo interval hay gọi /api/camera/null/heartbeat
  cam.sessionId = null;
  cam.watch();
  assert(intervals.size === 0, 'watch() with null sessionId must not register heartbeat interval');

  // 4b. stop() lỗi 409 khi sessionId đã bị xóa về null không được gọi watch() -> /null/heartbeat
  await cam.start(0);
  stopHandler = async () => {
    cam.sessionId = null;
    return {ok: false, status: 409, json: async () => ({detail: 'busy'})};
  };
  let caughtStatus = null;
  try {
    await cam.stop();
  } catch (err) {
    caughtStatus = err.status;
  }
  assert(caughtStatus === 409, `Expected 409 error status, got ${caughtStatus}`);
  assert(intervals.size === 0, 'failed stop after null sessionId must not re-arm heartbeat interval');
  for (const fn of intervals.values()) fn();
  assert(!camRequests.some(r => r.url.includes('/null/')), 'must never call /api/camera/null/heartbeat');

  // 4c. stop() gặp 404 phải tự đưa về stopped mà không ném lỗi
  await cam.start(0);
  stopHandler = async () => ({ok: false, status: 404, json: async () => ({detail: 'not found'})});
  await cam.stop();
  assert(cam.sessionId === null && statuses.at(-1) === 'stopped', '404 on stop must cleanly reset to stopped');

  // 4d. Gọi stop() chồng chéo chỉ gửi duy nhất 1 POST /stop
  await cam.start(0);
  let releaseStop;
  let stopCount = 0;
  stopHandler = () => {
    stopCount++;
    return new Promise(resolve => {
      releaseStop = () => resolve({ok: true, status: 200, json: async () => ({state: 'stopped'})});
    });
  };
  const p1 = cam.stop();
  const p2 = cam.stop();
  assert(stopCount === 1, `Concurrent stop() must only send 1 POST, got ${stopCount}`);
  releaseStop();
  await Promise.all([p1, p2]);
  assert(cam.sessionId === null && cam.stopping === false, 'concurrent stop must leave clean stopped state');
  results.push('CameraClient null-heartbeat guard, 404 stop reset, and stop concurrency verified');
} finally {
  for (const [name, descriptor] of savedDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

// 5. Kiểm tra đồng nhất cache-busting token (?v=...) giữa index.html và mọi relative import trong Frontend/*.js
const cssVersion = html.match(/\/static\/styles\.css\?v=([A-Za-z0-9._-]+)/)?.[1];
const appVersion = html.match(/\/static\/app\.js\?v=([A-Za-z0-9._-]+)/)?.[1];
assert(cssVersion && appVersion && cssVersion === appVersion,
  `Version token mismatch in index.html: styles=${cssVersion}, app=${appVersion}`);
const frontendDir = new URL('../../Frontend/', import.meta.url);
for (const fileName of readdirSync(frontendDir)) {
  if (!fileName.endsWith('.js')) continue;
  const content = readFileSync(new URL(fileName, frontendDir), 'utf8');
  for (const m of content.matchAll(/\bfrom\s+['"](\.\/[^'"]+\.js)(?:\?v=([A-Za-z0-9._-]+))?['"]/g)) {
    assert(m[2] === appVersion,
      `${fileName}: relative import "${m[0]}" must use ?v=${appVersion} (got ${m[2] || 'none'})`);
  }
}
results.push(`all Frontend ES imports use consistent cache token ?v=${appVersion}`);

// 6. Kiểm tra SummaryStore tách phạm vi theo tài khoản và hydrate sạch
const sumStore = new SummaryStore();
sumStore.setScope('user:1');
sumStore.load('doc-x', 5);
sumStore.set(2, {bullets: ['Tóm tắt của A']});
sumStore.setScope('user:2');
sumStore.load('doc-x', 5);
assert(sumStore.count() === 0, 'User B must not inherit User A cached summaries');
sumStore.hydrate({'4': {bullets: ['Tóm tắt từ server'], provider: 'local'}});
assert(sumStore.count() === 1 && sumStore.get(4).bullets[0] === 'Tóm tắt từ server', 'SummaryStore.hydrate failed');
results.push('SummaryStore user scope isolation and hydrate verified');

// 7. Kiểm tra StudyClient ghi nhận sự kiện, flush và finish phiên đánh giá
const studyCalls = [];
const savedStudyFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
try {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (url, options = {}) => {
      studyCalls.push({url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null});
      if (url === '/api/study/sessions' && options.method === 'POST') {
        return {ok: true, status: 201, json: async () => ({id: 7, participant_id: 'P02', condition: 'gesture_calibrated'})};
      }
      return {ok: true, status: 200, json: async () => ({id: 7, participant_id: 'P02', recorded: 1})};
    },
  });
  assert(getTasksForCondition('mouse_baseline').length === 4, 'mouse_baseline must use 4 core tasks (T1..T4)');
  assert(getTasksForCondition('gesture_calibrated').length === 6, 'gesture condition must use 6 tasks (T1..T6)');
  assert(SUS_QUESTIONS.length === 10, 'SUS_QUESTIONS must have 10 Brooke questions');
  assert(computeSusScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]) === 100, 'Max SUS score must equal 100');
  assert(computeSusScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]) === 0, 'Min SUS score must equal 0');
  assert(computeSusScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]) === 50, 'Neutral SUS score must equal 50');
  assert(computeSusScore([5, 1, 5]) === null, 'Incomplete SUS answers must return null');

  const study = new StudyClient();
  await study.start({participantId: 'P02', condition: 'gesture_calibrated', consentConfirmed: true});
  assert(study.totalTasks === 6, 'gesture_calibrated must set totalTasks=6');
  const t1 = study.toggleOrAdvanceTask('T1_scroll');
  assert(t1.action === 'started' && study.activeTask === 'T1_scroll', 'toggleOrAdvanceTask must start T1');
  study.logEvent('gesture', {detail: 'SWIPE_RIGHT'});
  const t1Done = study.toggleOrAdvanceTask('T1_scroll');
  assert(t1Done.action === 'completed' && t1Done.nextTaskId === 'T2_swipe', 'toggleOrAdvanceTask must advance to T2');

  // Kiểm tra task_fail (Alt+X): không cộng vào completedTasks và nhảy sang T3
  study.startTask('T2_swipe');
  const t2Fail = study.failActiveTask('T2_swipe');
  assert(t2Fail.action === 'failed' && t2Fail.nextTaskId === 'T3_highlight', 'failActiveTask must advance to T3');
  assert(study.failedTasks.has('T2_swipe') && !study.completedTasks.has('T2_swipe'), 'Failed task must not count as completed');

  // Kiểm tra Midas Touch (T6): sự kiện gesture/mode_switch/scroll tự chuyển thành false_trigger
  study.startTask('T6_midas_touch');
  study.logEvent('gesture', {detail: 'SWIPE_RIGHT'});
  study.logEvent('scroll', {detail: 'accidental'});
  study.logVoiceMiss('unknown_command');
  study.logObservedError('missed swipe');
  study.completeTask('T6_midas_touch');
  assert(study.counters.falseTriggers === 2, `Expected 2 false triggers in T6, got ${study.counters.falseTriggers}`);
  assert(study.counters.autoErrors === 1 && study.counters.observedErrors === 1 && study.totalErrors === 4,
    'Error counters breakdown mismatch');

  study.pauseTimer();
  const pausedElapsed = study.elapsedMs();
  await new Promise(r => setTimeout(r, 25));
  assert(study.elapsedMs() === pausedElapsed, 'elapsedMs must stay frozen while paused for SUS survey');

  await study.finish({susAnswers: [5, 2, 4, 2, 5, 2, 4, 2, 5, 2], fatigueScore: 2, notes: 'Tốt'});
  assert(!study.active && studyCalls.length === 3, `Expected 3 study requests, got ${studyCalls.length}`);
  assert(studyCalls[0].body.consent_confirmed === true, 'consent_confirmed must be sent on start');
  assert(studyCalls[1].body.events.some(e => e.event_type === 'false_trigger'), 'false_trigger event missing from batch');
  assert(studyCalls[1].body.events.some(e => e.event_type === 'task_fail'), 'task_fail event missing from batch');
  assert(studyCalls[2].body.completed_tasks === 2 && studyCalls[2].body.total_tasks === 6 && studyCalls[2].body.sus_score === 82.5, 'Finish SUS payload mismatch');
  assert(studyCalls[2].body.fatigue_score === 2, 'fatigue_score missing from finish payload');
  assert(typeof studyCalls[2].body.active_duration_sec === 'number', 'active_duration_sec missing');

  // Kiểm tra baseline condition chỉ dùng 4 tác vụ lõi (T1..T4)
  await study.start({participantId: 'P03', condition: 'mouse_baseline', consentConfirmed: true});
  assert(study.totalTasks === 4 && study.tasks.length === 4, 'mouse_baseline session must set totalTasks=4');
  await study.finish({susAnswers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], fatigueScore: 1});
  assert(studyCalls[studyCalls.length - 1].body.total_tasks === 4 && studyCalls[studyCalls.length - 1].body.fatigue_score === 1, 'Baseline finish payload mismatch');
  results.push('StudyClient baseline 4-task fairness, failTask, Midas Touch T6, consent, SUS & fatigue verified');
} finally {
  if (savedStudyFetch) Object.defineProperty(globalThis, 'fetch', savedStudyFetch);
  else delete globalThis.fetch;
}

console.log(results);
