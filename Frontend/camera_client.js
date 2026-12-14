import {BrowserCameraClient} from "./browser_camera_client.js?v=hci-26";

async function request(url, method = "GET", body = null) {
  const response = await fetch(url, {
    method,
    headers: body ? {"Content-Type": "application/json"} : {},
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(typeof data.detail === "string" ? data.detail : "Yêu cầu camera không hợp lệ.");
    error.status = response.status;
    throw error;
  }
  return data;
}

export class CameraClient {
  constructor(
    onStatus,
    onError,
    onGesture = null,
    onScroll = null,
    onStreamReset = null,
    onNote = null,
    onMeta = null,
    onCalibration = null,
  ) {
    this.onStatus = onStatus;
    this.onError = onError;
    this.onGesture = onGesture;
    this.onScroll = onScroll;
    this.onStreamReset = onStreamReset;
    this.onNote = onNote;
    this.onMeta = onMeta;
    this.onCalibration = onCalibration;
    this.engine = "local";
    this._localMode = 'read';
    this._localContext = '';
    this._localControlReady = true;
    this.modeRevision = 0;
    this.lastNoteSequence = 0;
    this._localLastMetaSequence = 0;
    this.lastCalibrationSequence = 0;
    this.clientId = crypto.randomUUID();
    this._localSessionId = null;
    this.generation = 0;
    this.timer = this.heartbeatTimer = null;
    this.ws = null;
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.reconnectTimer = null;
    this.stopping = false;
    this.browserClient = new BrowserCameraClient(
      onStatus,
      onError,
      onGesture,
      onScroll,
      onStreamReset,
      onNote,
      onMeta,
      onCalibration,
    );
  }

  get sessionId() {
    return this.engine === "browser" ? this.browserClient.sessionId : this._localSessionId;
  }
  set sessionId(val) {
    if (this.engine === "browser") this.browserClient.sessionId = val;
    else this._localSessionId = val;
  }

  get mode() {
    return this.engine === "browser" ? this.browserClient.mode : this._localMode;
  }
  set mode(val) {
    if (this.engine === "browser") this.browserClient.mode = val;
    else this._localMode = val;
  }

  get context() {
    return this.engine === "browser" ? this.browserClient.context : this._localContext;
  }
  set context(val) {
    if (this.engine === "browser") this.browserClient.context = val;
    else this._localContext = val;
  }

  get controlReady() {
    return this.engine === "browser" ? this.browserClient.controlReady : this._localControlReady;
  }
  set controlReady(val) {
    if (this.engine === "browser") this.browserClient.controlReady = val;
    else this._localControlReady = val;
  }

  get lastMetaSequence() {
    return this.engine === "browser" ? this.browserClient.lastMetaSequence : this._localLastMetaSequence;
  }
  set lastMetaSequence(val) {
    if (this.engine === "browser") this.browserClient.lastMetaSequence = val;
    else this._localLastMetaSequence = val;
  }

  setEngine(engine) {
    this.engine = engine === "browser" ? "browser" : "local";
    return this.engine;
  }

  getEngine() {
    return this.engine;
  }

  setPreviewCanvases(primaryCanvas, secondaryCanvas = null) {
    this.browserClient.setPreviewCanvases(primaryCanvas, secondaryCanvas);
  }

  async listBrowserDevices() {
    return this.browserClient.listVideoDevices();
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

          if (data.type === 'META') {
            if (data.sequence > this.lastMetaSequence) {
              this.lastMetaSequence = data.sequence;
              if (['MODE_TO_HIGHLIGHT', 'MODE_TO_READ', 'LOCK', 'UNLOCK'].includes(data.action)) {
                this.mode = data.interaction_mode;
              }
              this.onMeta?.(data);
            }
          } else if (data.type === 'CALIBRATION') {
            if (data.sequence > this.lastCalibrationSequence) {
              this.lastCalibrationSequence = data.sequence;
              this.onCalibration?.(data);
            }
          } else if (data.type === 'NOTE' && this.mode === 'note') {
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

  async start(cameraIndex, handedness = null) {
    if (this.engine === "browser") {
      return this.browserClient.start(cameraIndex, handedness);
    }
    const payload = {
      client_id: this.clientId,
      camera_index: cameraIndex,
    };
    if (handedness === "right" || handedness === "left" || handedness === "auto") {
      payload.handedness = handedness;
    }
    const data = await request("/api/camera/start", "POST", payload);
    this.sessionId = data.session_id;
    this.generation++;
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.lastNoteSequence = 0;
    this.lastMetaSequence = 0;
    this.lastCalibrationSequence = 0;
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
    if (this.engine === "browser") {
      return this.browserClient.setInteraction(mode, context);
    }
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

  async setLock(locked) {
    if (this.engine === "browser") return this.browserClient.setLock(locked);
    if (!this.sessionId) return null;
    const data = await request(`/api/camera/${this.sessionId}/lock`, 'POST', {locked: !!locked});
    this.onStatus(data);
    return data;
  }

  async applyPreferences(preferences) {
    if (this.engine === "browser") return this.browserClient.applyPreferences(preferences);
    if (!this.sessionId || !preferences) return null;
    const data = await request(`/api/camera/${this.sessionId}/preferences`, 'POST', preferences);
    this.onStatus(data);
    return data;
  }

  async setHandedness(handedness) {
    if (this.engine === "browser") return this.browserClient.setHandedness(handedness);
    if (!this.sessionId) return null;
    const data = await request(`/api/camera/${this.sessionId}/handedness`, 'POST', {handedness});
    this.onStatus(data);
    return data;
  }

  async startCalibration() {
    if (this.engine === "browser") return this.browserClient.startCalibration();
    if (!this.sessionId) return null;
    const data = await request(`/api/camera/${this.sessionId}/calibration/start`, 'POST');
    this.onStatus(data);
    return data;
  }

  async cancelCalibration() {
    if (this.engine === "browser") return this.browserClient.cancelCalibration();
    if (!this.sessionId) return null;
    const data = await request(`/api/camera/${this.sessionId}/calibration/cancel`, 'POST');
    this.onStatus(data);
    return data;
  }

  async applyCalibrationProfile(profile) {
    if (this.engine === "browser") return this.browserClient.applyCalibrationProfile(profile);
    if (!this.sessionId || !profile) return null;
    const data = await request(`/api/camera/${this.sessionId}/calibration/profile`, 'POST', profile);
    this.onStatus(data);
    return data;
  }

  async resetCalibration() {
    if (this.engine === "browser") return this.browserClient.resetCalibration();
    if (!this.sessionId) return null;
    const data = await request(`/api/camera/${this.sessionId}/calibration/reset`, 'POST');
    this.onStatus(data);
    return data;
  }

  pingHeartbeat() {
    if (this.engine === "browser") {
      this.browserClient.pingHeartbeat();
      return;
    }
    const session = this.sessionId;
    if (session) request(`/api/camera/${session}/heartbeat`, "POST").catch(() => {});
  }

  watch() {
    this.clearTimers();
    if (!this.sessionId) return;
    const session = this.sessionId,
      generation = this.generation;
    let failures = 0;

    const poll = async () => {
      if (generation !== this.generation || !session) return;
      try {
        const data = await request(`/api/camera/${session}/status`);
        if (generation !== this.generation) return;
        failures = 0;

        if (this.mode === 'read' && this.controlReady && (data.control_context ?? '') === this.context && data.gesture_sequence && data.gesture_sequence > this.lastGestureSequence) {
          this.lastGestureSequence = data.gesture_sequence;
          if (this.onGesture && data.last_gesture) {
            this.onGesture({gesture: data.last_gesture, sequence: data.gesture_sequence});
          }
        }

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
      if (generation === this.generation) this.timer = setTimeout(poll, 850);
    };

    this.timer = setTimeout(poll, 200);
    this.heartbeatTimer = setInterval(() => {
      if (session && session === this.sessionId) request(`/api/camera/${session}/heartbeat`, "POST").catch(() => {});
    }, 3000);
  }

  async stop() {
    if (this.engine === "browser") {
      return this.browserClient.stop();
    }
    if (!this.sessionId || this.stopping) return;
    const session = this.sessionId;
    this.stopping = true;
    this.clearTimers();
    this.disconnectSocket();
    this.generation++;
    this.onStatus({state: "stopping"});
    try {
      await request(`/api/camera/${session}/stop`, "POST");
      if (this.sessionId === session) this.sessionId = null;
      this.onStatus({state: "stopped"});
    } catch (error) {
      if (error?.status === 404) {
        if (this.sessionId === session) this.sessionId = null;
        this.onStatus({state: "stopped"});
        return;
      }
      if (this.sessionId === session) {
        this.watch();
        this.connectWebSocket(session, this.generation);
      }
      throw error;
    } finally {
      this.stopping = false;
    }
  }

  beaconStop() {
    if (this.engine === "browser") {
      this.browserClient.beaconStop();
      return;
    }
    const session = this.sessionId;
    this.stopping = false;
    this.generation++;
    this.sessionId = null;
    this.clearTimers();
    this.disconnectSocket();
    if (session) navigator.sendBeacon(`/api/camera/${session}/stop`, "");
  }
}
