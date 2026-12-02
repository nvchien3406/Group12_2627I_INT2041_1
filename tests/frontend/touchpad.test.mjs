// Run with modern Node: node tests/frontend/touchpad.test.mjs
import {CameraClient} from '../../Frontend/camera_client.js';
import {ScrollRenderer} from '../../Frontend/scroll_renderer.js';

export async function runTests() {
  const results = [];
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const names = ['fetch', 'location', 'crypto', 'WebSocket', 'setTimeout', 'clearTimeout',
    'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'AbortSignal'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const install = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  let id = 0, now = 0;
  const timers = new Map(), frames = new Map(), sockets = [];
  try {
    install('setTimeout', (fn, ms) => { const key = ++id; timers.set(key, {fn, ms}); return key; });
    install('clearTimeout', key => timers.delete(key));
    install('setInterval', () => ++id);
    install('clearInterval', () => {});
    install('requestAnimationFrame', fn => { const key = ++id; frames.set(key, fn); return key; });
    install('cancelAnimationFrame', key => frames.delete(key));
    install('performance', {now: () => now});
    install('AbortSignal', {timeout: () => undefined});
    install('location', {protocol: 'http:', host: 'localhost:8000'});
    install('crypto', {randomUUID: () => 'client'});
    install('fetch', async url => ({ok: true, json: async () => ({
      session_id: 'session', state: url.endsWith('/stop') ? 'stopped' : 'running',
      touchpad_state: 'SCROLLING', last_scroll_delta: 99,
    })}));
    install('WebSocket', class {
      constructor(url) { this.url = url; this.closed = false; sockets.push(this); }
      close() { this.closed = true; this.onclose?.(); }
    });

    const received = [];
    let resets = 0;
    const client = new CameraClient(() => {}, () => {}, null, event => received.push(event), () => resets++);
    await client.start(0);
    const first = sockets[0];
    assert(client.ws === first && !first.closed, 'watch must not close the socket');
    results.push('start keeps WebSocket open');
    const emit = (ws, sequence, delta = 2) => ws.onmessage({data: JSON.stringify({type: 'SCROLL', sequence, scroll_delta: delta})});
    emit(first, 1); emit(first, 1); emit(first, 0);
    assert(received.length === 1, 'duplicate/out-of-order events must be ignored');
    const poll = [...timers.values()].find(t => t.ms === 200);
    await poll.fn();
    assert(received.length === 1, 'status polling must not replay a scroll delta');
    results.push('deduplicates events and never replays polled delta');

    first.close();
    const reconnect = [...timers.values()].find(t => t.ms === 300);
    assert(reconnect && resets > 0, 'disconnect must reset rendering and reconnect');
    reconnect.fn();
    const second = sockets[1];
    emit(first, 2); emit(second, 1); emit(second, 2);
    assert(received.length === 2, 'only current socket and new sequences may scroll');
    await client.stop();
    emit(second, 3);
    assert(client.ws === null && second.closed && received.length === 2, 'stop must reject old events');
    results.push('reconnect/stop isolate old sockets');

    let total = 0, allowed = true;
    const renderer = new ScrollRenderer(delta => { total += delta; }, () => allowed);
    const frame = time => {
      now = time;
      const callbacks = [...frames.values()]; frames.clear();
      for (const callback of callbacks) callback(time);
    };
    renderer.push(20); renderer.push(10);
    assert(frames.size === 1, 'only one render loop may run');
    frame(16.67);
    assert(total > 20 && total < 30, 'must respond on next display frame');
    for (let t = 33.34; t < 145; t += 16.67) frame(t);
    assert(Math.abs(total - 30) < .01, 'must consume the delta once without adding momentum');
    results.push('renderer responds next frame and preserves distance');

    now = 200; renderer.push(50); allowed = false; frame(216.67);
    assert(Math.abs(total - 30) < .01 && frames.size === 0, 'hidden/busy view must discard pending motion');
    allowed = true; now = 300; renderer.push(50); frame(501);
    assert(Math.abs(total - 30) < .01, 'must discard stale backlog');
    results.push('renderer drops stale/hidden-view backlog');

    now = 600; renderer.push(20); renderer.push(-5);
    for (let t = 616.67; t < 745; t += 16.67) frame(t);
    assert(Math.abs(total - 25) < .02, 'reversal must not finish scrolling in the old direction');
    results.push('direction reversal cancels old pending movement');
    return results;
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

console.log(await runTests());
