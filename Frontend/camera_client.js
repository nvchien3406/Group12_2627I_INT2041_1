async function request(url, method = "GET", body = null) {
  const response = await fetch(url, {
    method,
    headers: body ? {"Content-Type": "application/json"} : {},
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Yêu cầu camera không hợp lệ.");
  return data;
}

export class CameraClient {
  constructor(onStatus, onError, onGesture = null, onScroll = null, onStreamReset = null, onNote = null) {
    this.onStatus = onStatus;
    this.onError = onError;
    this.onGesture = onGesture;
    this.onScroll = onScroll;
    this.onStreamReset = onStreamReset;
    this.onNote = onNote;
    this.mode = 'read';
    this.context = '';
    this.controlReady = true;
    this.modeRevision = 0;
    this.lastNoteSequence = 0;
    this.clientId = crypto.randomUUID();
    this.sessionId = null;
    this.generation = 0;
    this.timer = this.heartbeatTimer = null;
    this.ws = null;
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.reconnectTimer = null;
  }

  clearTimers() {
    clearTimeout(this.timer);
    clearInterval(this.heartbeatTimer);
  }

  disconnectSocket() {
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
    this.onStreamReset?.();
  }

  connectWebSocket(session, generation) {
    if (this.generation !== generation || this.sessionId !== session) return;
    this.disconnectSocket();
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/gesture/${session}`;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.onmessage = (event) => {
        if (this.ws !== ws || this.generation !== generation || this.sessionId !== session) return;
        try {
          const data = JSON.parse(event.data);
          if (!this.controlReady || (data.context ?? '') !== this.context) return;
          if (data.type === 'NOTE' && this.mode === 'note') {
            if (data.sequence > this.lastNoteSequence) {
              this.lastNoteSequence = data.sequence;
              this.onNote?.(data);
            }
          } else if (data.type === "SCROLL" && this.mode === 'read' && this.onScroll) {
            if (Number.isFinite(data.scroll_delta) && data.sequence > this.lastScrollSequence) {
              this.lastScrollSequence = data.sequence;
              this.onScroll(data);
            }
          } else if (this.mode === 'read' && data.gesture && data.sequence > this.lastGestureSequence) {
            this.lastGestureSequence = data.sequence;
            if (this.onGesture) this.onGesture(data);
          }
        } catch (_) {}
      };
      ws.onerror = () => {
        ws.close();
      };
      ws.onclose = () => {
        if (this.ws !== ws || this.generation !== generation || this.sessionId !== session) return;
        this.ws = null;
        this.onStreamReset?.();
        this.reconnectTimer = setTimeout(() => this.connectWebSocket(session, generation), 300);
      };
    } catch (_) {}
  }

  async start(cameraIndex) {
    const data = await request("/api/camera/start", "POST", {
      client_id: this.clientId,
      camera_index: cameraIndex,
    });
    this.sessionId = data.session_id;
    this.generation++;
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.lastNoteSequence = 0;
    this.modeRevision = 0;
    this.mode = 'read';
    this.context = '';
    this.controlReady = true;
    this.onStatus(data);
    this.connectWebSocket(data.session_id, this.generation);
    this.watch();
    return data.session_id;
  }

  async setInteraction(mode, context = crypto.randomUUID()) {
    this.mode = mode;
    this.context = context;
    this.controlReady = false;
    this.onStreamReset?.();
    if (!this.sessionId) return false;
    const session = this.sessionId;
    const revision = ++this.modeRevision;
    const data = await request(`/api/camera/${session}/interaction`, 'POST', {mode, context, revision});
    if (this.sessionId !== session || this.context !== context || data.control_context !== context) return false;
    this.controlReady = true;
    this.onStatus(data);
    return true;
  }

  watch() {
    this.clearTimers();
    const session = this.sessionId,
      generation = this.generation;
    let failures = 0;

    const poll = async () => {
      if (generation !== this.generation || !session) return;
      try {
        const data = await request(`/api/camera/${session}/status`);
        if (generation !== this.generation) return;
        failures = 0;

        // Fallback nhận diện gesture nếu WebSocket không kịp tới
        if (this.mode === 'read' && this.controlReady && (data.control_context ?? '') === this.context && data.gesture_sequence && data.gesture_sequence > this.lastGestureSequence) {
          this.lastGestureSequence = data.gesture_sequence;
          if (this.onGesture && data.last_gesture) {
            this.onGesture({gesture: data.last_gesture, sequence: data.gesture_sequence});
          }
        }

        // A last delta is not a motion history. Resume scrolling only on live WS events.

        if (["stopped", "error"].includes(data.state)) {
          this.sessionId = null;
          this.generation++;
          this.clearTimers();
          this.disconnectSocket();
          this.onStatus(data);
          return;
        }
        this.onStatus(data);
      } catch (error) {
        if (generation !== this.generation) return;
        if (++failures >= 3) {
          this.beaconStop();
          this.sessionId = null;
          this.generation++;
          this.clearTimers();
          this.disconnectSocket();
          this.onStatus({
            state: "error",
            error: "Mất kết nối tới camera. Kiểm tra terminal server rồi thử lại.",
          });
          return;
        }
      }
      if (generation === this.generation) this.timer = setTimeout(poll, 400);
    };

    this.timer = setTimeout(poll, 200);
    this.heartbeatTimer = setInterval(() => {
      if (session === this.sessionId) request(`/api/camera/${session}/heartbeat`, "POST").catch(() => {});
    }, 3000);
  }

  async stop() {
    if (!this.sessionId) return;
    const session = this.sessionId;
    this.clearTimers();
    this.disconnectSocket();
    this.generation++;
    this.onStatus({state: "stopping"});
    try {
      await request(`/api/camera/${session}/stop`, "POST");
      this.sessionId = null;
      this.onStatus({state: "stopped"});
    } catch (error) {
      this.watch();
      this.connectWebSocket(session, this.generation);
      throw error;
    }
  }

  beaconStop() {
    const session = this.sessionId;
    this.generation++;
    this.sessionId = null;
    this.clearTimers();
    this.disconnectSocket();
    if (session) navigator.sendBeacon(`/api/camera/${session}/stop`, "");
  }
}
