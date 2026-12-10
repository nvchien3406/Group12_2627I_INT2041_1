// Run with Node: node tests/frontend/highlight_scroll.test.mjs
import {inflateSync} from 'node:zlib';
import {AnnotationStore, exportAnnotatedPdf} from '../../Frontend/annotation_store.js';
import {CameraClient} from '../../Frontend/camera_client.js';

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// Provide minimal localStorage mock when running in bare Node
const memStorage = new Map();
if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = {
    getItem: k => memStorage.get(k) ?? null,
    setItem: (k, v) => memStorage.set(k, String(v)),
    removeItem: k => memStorage.delete(k),
  };
}

async function runTests() {
  const results = [];

  // 1. AnnotationStore validates highlight tool + alpha + width <= 48 and supports multi-page undoLatest
  const store = new AnnotationStore();
  store.load('doc-hl', 3);
  const hlStroke = {tool: 'highlight', color: '#ffe600', width: 16, alpha: 0.38, points: [[50, 200], [220, 200]]};
  store.add(2, hlStroke);
  assert(store.get(2).length === 1 && store.canUndoAny(), 'highlight stroke must be stored');
  const undonePage = store.undoLatest(1);
  assert(undonePage === 2 && !store.hasNotes, 'undoLatest should undo latest stroke across pages');
  results.push('AnnotationStore highlight validation & cross-page undoLatest');

  // 2. exportAnnotatedPdf emits Multiply BlendMode and exact path for highlights
  const {PDFDocument} = await import('../../Frontend/vendor/pdf-lib/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]);
  const srcBytes = await doc.save();
  const outBytes = await exportAnnotatedPdf(srcBytes, {1: [hlStroke]});
  const outDoc = await PDFDocument.load(outBytes);
  const rawPdf = new TextDecoder('latin1').decode(await outDoc.save({useObjectStreams: false}));
  assert(rawPdf.includes('/Multiply'), 'exported PDF must embed Multiply blend mode');
  const contentsRef = outDoc.getPage(0).node.normalizedEntries().Contents;
  let foundPath = false;
  for (let i = 0; i < contentsRef.size(); i++) {
    const stream = outDoc.context.lookup(contentsRef.get(i));
    const decoded = inflateSync(stream.getContents()).toString('utf8');
    if (decoded.includes('50 -200 m') && decoded.includes('220 -200 l')) foundPath = true;
  }
  assert(foundPath, 'exported highlight SVG path must invert Y cleanly in PDF space');
  results.push('exportAnnotatedPdf yellow Multiply single-path');

  // 3. CameraClient META & CALIBRATION routing with immediate hands-free mode switching
  const originals = new Map(['WebSocket', 'crypto', 'location', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'AbortSignal']
    .map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  try {
    let wsInstance = null;
    Object.defineProperty(globalThis, 'crypto', {value: {randomUUID: () => 'cid'}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'location', {value: {protocol: 'http:', host: '127.0.0.1:8000'}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'setTimeout', {value: () => 1, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'clearTimeout', {value: () => {}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'setInterval', {value: () => 1, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'clearInterval', {value: () => {}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'AbortSignal', {value: {timeout: () => undefined}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'WebSocket', {value: class {
      constructor() { wsInstance = this; }
      close() {}
    }, configurable: true, writable: true});

    const metas = [], notes = [], cals = [], scrolls = [];
    const client = new CameraClient(
      () => {}, () => {}, null,
      e => scrolls.push(e), null,
      e => notes.push(e),
      e => metas.push(e),
      e => cals.push(e),
    );
    client.sessionId = 's1';
    client.context = 'ctx1';
    client.controlReady = true;
    client.connectWebSocket('s1', 0);

    // Hands-free mode switch updates client.mode immediately so next NOTE sample arrives without delay
    wsInstance.onmessage({data: JSON.stringify({type: 'META', action: 'MODE_TO_HIGHLIGHT', interaction_mode: 'note', locked: false, sequence: 1, context: 'ctx1'})});
    assert(client.mode === 'note' && metas.length === 1, 'META must switch mode immediately');
    wsInstance.onmessage({data: JSON.stringify({type: 'NOTE', state: 'draw', x: 0.4, y: 0.4, sequence: 1, context: 'ctx1'})});
    wsInstance.onmessage({data: JSON.stringify({type: 'SCROLL', scroll_delta: -20, sequence: 1, context: 'ctx1'})});
    assert(notes.length === 1 && scrolls.length === 0, 'NOTE mode must isolate SCROLL after META switch');
    wsInstance.onmessage({data: JSON.stringify({type: 'CALIBRATION', active: true, step_index: 1, sequence: 1, context: 'ctx1'})});
    assert(cals.length === 1, 'CALIBRATION event must be delivered');
    results.push('CameraClient META + CALIBRATION routing');
  } finally {
    for (const [k, d] of originals) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }

  return results;
}

console.log(await runTests());
