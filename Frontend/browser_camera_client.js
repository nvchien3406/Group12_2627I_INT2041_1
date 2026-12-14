export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const MIRRORED_HAND_MAP = {left: "Right", right: "Left"};
const LOCAL_VISION_BUNDLE = "/static/vendor/mediapipe/vision_bundle.mjs";
const CDN_VISION_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";
const LOCAL_WASM_ROOT = "/static/vendor/mediapipe/wasm";
const CDN_WASM_ROOT = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm";
const MODEL_ASSET_PATH = "/api/models/hand_landmarker.task";

const cachedLandmarkers = {1: null, 2: null};
let cachedVisionPromise = null;
let cachedLandmarkerDelegate = "GPU";
let monotonicDetectMs = 0;

function round4(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
}

class OneEuroFilter2D {
  constructor(minCutoff = 5.0, beta = 1.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = null;
    this.tPrev = null;
  }

  _alpha(dt, cutoff) {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  }

  filter(pt, tsSec) {
    const x = [Number(pt[0]), Number(pt[1])];
    if (!this.xPrev) {
      this.xPrev = x;
      this.dxPrev = [0, 0];
      this.tPrev = tsSec;
      return [x[0], x[1]];
    }
    const dt = tsSec - this.tPrev;
    if (dt <= 0) return [this.xPrev[0], this.xPrev[1]];
    if (dt > 0.2) {
      this.reset();
      return this.filter(x, tsSec);
    }
    const dx0 = (x[0] - this.xPrev[0]) / dt;
    const dx1 = (x[1] - this.xPrev[1]) / dt;
    const aD = this._alpha(dt, this.dCutoff);
    const dxHat0 = aD * dx0 + (1 - aD) * this.dxPrev[0];
    const dxHat1 = aD * dx1 + (1 - aD) * this.dxPrev[1];
    const speed = Math.hypot(dxHat0, dxHat1);
    const cutoff = this.minCutoff + this.beta * speed;
    const alpha = this._alpha(dt, cutoff);
    const xHat = [
      alpha * x[0] + (1 - alpha) * this.xPrev[0],
      alpha * x[1] + (1 - alpha) * this.xPrev[1],
    ];
    this.xPrev = xHat;
    this.dxPrev = [dxHat0, dxHat1];
    this.tPrev = tsSec;
    return [xHat[0], xHat[1]];
  }
}

export class EdgeNoteEngine {
  constructor({pinchOn = 0.28, pinchOff = 0.45, confirmSeconds = 0.035, lineStabilize = true} = {}) {
    this.pinchOn = Number(pinchOn);
    this.pinchOff = Number(pinchOff);
    this.confirmSeconds = Number(confirmSeconds);
    this.lineStabilize = Boolean(lineStabilize);
    this.filter = new OneEuroFilter2D(5.0, 1.0, 1.0);
    this.strokeId = 0;
    this.reset();
  }

  applyCalibration(pinchOn = null, pinchOff = null) {
    if (pinchOn != null && Number.isFinite(Number(pinchOn))) {
      this.pinchOn = Math.max(0.18, Math.min(0.38, Number(pinchOn)));
    }
    if (pinchOff != null && Number.isFinite(Number(pinchOff))) {
      this.pinchOff = Math.max(Math.max(0.28, this.pinchOn + 0.08), Math.min(0.60, Number(pinchOff)));
    } else if (this.pinchOff < this.pinchOn + 0.08) {
      this.pinchOff = Math.max(0.28, Math.min(0.60, this.pinchOn + 0.12));
    }
  }

  applyPinchPreference(pinchOn) {
    if (pinchOn != null && Number.isFinite(Number(pinchOn))) {
      this.pinchOn = Number(pinchOn);
      this.pinchOff = Math.round((this.pinchOn + 0.17) * 10000) / 10000;
    }
  }

  _clearStrokeState() {
    this.drawing = false;
    this.candidateAt = null;
    this.offset = [0, 0];
    this.strokeOrigin = null;
    this.lineY = null;
    this.lineLocked = false;
    this._recentY = [];
  }

  reset() {
    this.filter.reset();
    this.armed = false;
    this.drawing = false;
    this.candidateAt = null;
    this.candidatePoint = null;
    this.offset = [0, 0];
    this.lastTime = null;
    this.strokeOrigin = null;
    this.lineY = null;
    this.lineLocked = false;
    this._recentY = [];
  }

  update(landmarks, timestampSec, aspect = 1.0) {
    if (this.lastTime !== null && timestampSec - this.lastTime > 0.25) {
      this.reset();
    }
    if (!Array.isArray(landmarks) || landmarks.length < 21) {
      this.reset();
      return {
        state: "lost",
        x: null,
        y: null,
        stroke_id: null,
        pinch_ratio: null,
        armed: false,
        line_locked: false,
      };
    }

    const p0 = getXY(landmarks[0]);
    const p4 = getXY(landmarks[4]);
    const p5 = getXY(landmarks[5]);
    const p8 = getXY(landmarks[8]);
    const p9 = getXY(landmarks[9]);
    const p17 = getXY(landmarks[17]);
    if (!p0 || !p4 || !p5 || !p8 || !p9 || !p17) {
      return this.update(null, timestampSec, aspect);
    }

    this.lastTime = timestampSec;
    const safeAspect = (Number.isFinite(Number(aspect)) && Number(aspect) > 0) ? Number(aspect) : 1.0;
    const dPalmV = Math.hypot((p9[0] - p0[0]) * safeAspect, p9[1] - p0[1]);
    const dPalmH = Math.hypot((p17[0] - p5[0]) * safeAspect, p17[1] - p5[1]);
    const palm = Math.max(dPalmV, dPalmH, 0.03);
    const pinch = Math.hypot((p4[0] - p8[0]) * safeAspect, p4[1] - p8[1]) / palm;
    let point = this.filter.filter(p8, timestampSec);

    if (pinch >= this.pinchOff) {
      this.armed = true;
      this._clearStrokeState();
    } else if (!this.drawing) {
      if (pinch <= this.pinchOn && this.armed) {
        if (this.candidateAt === null) {
          this.candidateAt = timestampSec;
          this.candidatePoint = [point[0], point[1]];
        }
        if (timestampSec - this.candidateAt >= this.confirmSeconds) {
          this.drawing = true;
          this.strokeId += 1;
          this.offset = [this.candidatePoint[0] - point[0], this.candidatePoint[1] - point[1]];
          this.strokeOrigin = null;
          this.lineY = null;
          this.lineLocked = false;
          this._recentY = [];
        }
      } else {
        this.candidateAt = null;
      }
    }

    if (this.drawing) {
      point = [point[0] + this.offset[0], point[1] + this.offset[1]];
      if (!this.strokeOrigin) {
        this.strokeOrigin = [point[0], point[1]];
        this.lineY = point[1];
        this._recentY.push(this.lineY);
      } else if (this.lineStabilize) {
        this._recentY.push(point[1]);
        if (this._recentY.length > 6) this._recentY.shift();
        const dx = Math.abs(point[0] - this.strokeOrigin[0]);
        const dy = Math.abs(point[1] - this.strokeOrigin[1]);
        const dyRecent = Math.abs(point[1] - this.lineY);

        if (!this.lineLocked && dx >= 0.025 && (dy / (dx + 1e-6)) < 0.22) {
          this.lineLocked = true;
          const sorted = [...this._recentY].sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          this.lineY = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
        }
        if (this.lineLocked) {
          if (dyRecent > 0.038) {
            this.lineLocked = false;
            this.lineY = point[1];
          } else {
            const stabilizedY = 0.85 * this.lineY + 0.15 * point[1];
            point[1] = stabilizedY;
            this.lineY = stabilizedY;
          }
        } else {
          this.lineY = point[1];
        }
      }
    } else if (this.candidateAt !== null && this.candidatePoint) {
      point = [this.candidatePoint[0], this.candidatePoint[1]];
    }

    const px = (point[0] - 0.10) / 0.80;
    const py = (point[1] - 0.10) / 0.80;
    if (px < -0.06 || px > 1.06 || py < -0.06 || py > 1.06) {
      return this.update(null, timestampSec, aspect);
    }

    return {
      state: this.drawing ? "draw" : "hover",
      x: Math.max(0, Math.min(1, px)),
      y: Math.max(0, Math.min(1, py)),
      stroke_id: this.drawing ? this.strokeId : null,
      pinch_ratio: round4(pinch),
      armed: Boolean(this.armed),
      line_locked: Boolean(this.lineLocked),
    };
  }
}

function getXY(pt) {
  if (!pt) return null;
  const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
  const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
  return (Number.isFinite(x) && Number.isFinite(y)) ? [x, y] : null;
}

export function computeLocalTouchpadGeometry(landmarks, aspect = 1.0) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return null;
  const wrist = getXY(landmarks[0]);
  const indexMcp = getXY(landmarks[5]);
  const pip1 = getXY(landmarks[6]);
  const tip1 = getXY(landmarks[8]);
  const middleMcp = getXY(landmarks[9]);
  const pip2 = getXY(landmarks[10]);
  const tip2 = getXY(landmarks[12]);
  const pinkyMcp = getXY(landmarks[17]);
  if (!wrist || !indexMcp || !pip1 || !tip1 || !middleMcp || !pip2 || !tip2 || !pinkyMcp) {
    return null;
  }

  const safeAspect = (Number.isFinite(Number(aspect)) && Number(aspect) > 0) ? Number(aspect) : 1.0;
  const dVert = Math.hypot((middleMcp[0] - wrist[0]) * safeAspect, middleMcp[1] - wrist[1]);
  const dHoriz = Math.hypot((pinkyMcp[0] - indexMcp[0]) * safeAspect, pinkyMcp[1] - indexMcp[1]);
  const palmHeight = Math.max(dVert, dHoriz, 0.05);

  const boxWidth = 2.4 * palmHeight;
  const boxHeight = 2.0 * palmHeight;
  const xMin = wrist[0] - boxWidth * 0.5;
  const xMax = wrist[0] + boxWidth * 0.5;
  const yMax = wrist[1] + boxHeight * 0.15;
  const yMin = yMax - boxHeight;

  const tipMidX = (tip1[0] + tip2[0]) * 0.5;
  const tipMidY = (tip1[1] + tip2[1]) * 0.5;
  const pipMidX = (pip1[0] + pip2[0]) * 0.5;
  const pipMidY = (pip1[1] + pip2[1]) * 0.5;

  return {
    box: {
      x_min: xMin,
      y_min: yMin,
      x_max: xMax,
      y_max: yMax,
      wrist_x: wrist[0],
      wrist_y: wrist[1],
      palm_height: palmHeight,
    },
    contactPoint: [
      tipMidX * 0.70 + pipMidX * 0.30,
      tipMidY * 0.70 + pipMidY * 0.30,
    ],
    handCenter: [
      (wrist[0] + middleMcp[0]) * 0.5,
      (wrist[1] + middleMcp[1]) * 0.5,
    ],
  };
}

export function normalizeMirroredHandedness(label) {
  const raw = String(label || "").trim();
  const mapped = MIRRORED_HAND_MAP[raw.toLowerCase()];
  if (mapped) return mapped;
  return raw || "Right";
}

export function normalizeBrowserHands(mpResult) {
  const landmarkLists = mpResult?.landmarks;
  if (!Array.isArray(landmarkLists) || !landmarkLists.length) return [];
  const handednessLists = Array.isArray(mpResult?.handednesses) ? mpResult.handednesses : [];
  const hands = [];

  for (let idx = 0; idx < Math.min(2, landmarkLists.length); idx++) {
    const rawPts = landmarkLists[idx];
    if (!Array.isArray(rawPts) || rawPts.length !== 21) continue;
    const cat = handednessLists[idx]?.[0] || {};
    const scoreRaw = Number(cat.score ?? 1);
    const pts = [];
    let valid = true;
    for (let i = 0; i < 21; i++) {
      const p = rawPts[i];
      const x = Array.isArray(p) ? Number(p[0]) : Number(p?.x);
      const y = Array.isArray(p) ? Number(p[1]) : Number(p?.y);
      const z = Array.isArray(p) ? Number(p[2]) : Number(p?.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        valid = false;
        break;
      }
      pts.push([round4(x), round4(y), round4(z)]);
    }
    if (!valid) continue;
    hands.push({
      index: idx,
      handedness: normalizeMirroredHandedness(cat.categoryName ?? cat.displayName ?? "Right"),
      handedness_score: Number.isFinite(scoreRaw) ? Math.max(0, Math.min(1, round4(scoreRaw))) : 1,
      landmarks: pts,
    });
  }
  return hands;
}

function pointXY(pt, width, height) {
  const x = Array.isArray(pt) ? pt[0] : pt?.x;
  const y = Array.isArray(pt) ? pt[1] : pt?.y;
  return [
    Math.max(0, Math.min(width - 1, Math.round(Number(x) * (width - 1)))),
    Math.max(0, Math.min(height - 1, Math.round(Number(y) * (height - 1)))),
  ];
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawBrowserHud(ctx, width, height, {
  hands = [],
  hud = null,
  status = null,
  delegate = "GPU",
  fps = 0,
  processingMs = 0,
  noteSample = null,
} = {}) {
  if (!ctx || width <= 0 || height <= 0) return;
  const colors = ["#48e972", "#41bee6"];

  // 1. Skeleton 21 khop tay
  for (let hIdx = 0; hIdx < hands.length; hIdx++) {
    const hand = hands[hIdx];
    const lm = hand?.landmarks;
    if (!Array.isArray(lm) || lm.length !== 21) continue;
    const stroke = colors[hIdx % colors.length];
    const pts = lm.map(p => pointXY(p, width, height));

    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a][0], pts[a][1]);
      ctx.lineTo(pts[b][0], pts[b][1]);
    }
    ctx.stroke();

    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const radius = (i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20) ? 4 : 3;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.8, radius - 1.5), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const mode = hud?.interaction_mode || status?.interaction_mode || "read";
  const locked = Boolean(hud?.locked ?? status?.locked);
  const tState = hud?.touchpad_state || status?.touchpad_state || "IDLE";
  const isInertia = Boolean(hud?.is_inertia);
  const isCoasting = Boolean(hud?.is_coasting ?? status?.is_coasting);
  const fpsVal = fps > 0 ? Number(fps) : Number(hud?.fps || status?.fps || 0);
  const gainMult = Number(hud?.gain_multiplier ?? status?.gain_multiplier ?? 1);
  const cal = hud?.calibration_status || status?.calibration;
  const primaryLm = hands[0]?.landmarks;
  const localGeom = (!locked && primaryLm)
    ? computeLocalTouchpadGeometry(primaryLm, width / Math.max(height, 1))
    : null;

  // 2. Calibration banner (uu tien cao nhat)
  if (cal?.active) {
    const bx0 = Math.max(14, width / 2 - 210);
    const bw = Math.min(420, width - 28);
    ctx.fillStyle = "rgba(18, 26, 22, 0.84)";
    drawRoundedRect(ctx, bx0, 14, bw, 72, 10);
    ctx.fill();
    ctx.strokeStyle = "#ffe600";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#ffe600";
    ctx.font = "600 13px Inter, Segoe UI, sans-serif";
    ctx.fillText(`CALIBRATION ${cal.step_index || 1}/${cal.total_steps || 3}: ${String(cal.step_key || "pose").toUpperCase()}`, bx0 + 14, 38);
    ctx.fillStyle = "#d7e4dc";
    ctx.font = "12px Inter, Segoe UI, sans-serif";
    ctx.fillText(cal.hand_detected ? "Hold steady..." : "Show hand in frame...", bx0 + 14, 56);

    const fillW = Math.max(0, (bw - 28) * Math.max(0, Math.min(1, Number(cal.step_progress || 0))));
    ctx.fillStyle = "rgba(60, 75, 65, 0.9)";
    ctx.fillRect(bx0 + 14, 68, bw - 28, 8);
    if (fillW > 0) {
      ctx.fillStyle = "#46e178";
      ctx.fillRect(bx0 + 14, 68, fillW, 8);
    }
    return;
  }

  // 3. Mode HUD
  let title = "SCROLL: STANDBY";
  const perfMetric = processingMs > 0 ? `${Math.round(processingMs)}ms` : `Gain x${gainMult.toFixed(2)}`;
  let subtitle = `WebGL ${delegate} · FPS ${fpsVal > 0 ? fpsVal.toFixed(0) : "--"} · ${perfMetric}`;
  let accent = "#94a3b8";

  if (locked) {
    accent = "#f59e0b";
    title = "LOCKED (SAFE)";
    subtitle = "Open hand, then hold FIST to unlock";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, width - 4, height - 4);
  } else if (mode === "note") {
    const x0 = width * 0.10;
    const y0 = height * 0.10;
    const zw = width * 0.80;
    const zh = height * 0.80;
    ctx.strokeStyle = "rgba(145, 130, 75, 0.7)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, y0, zw, zh);

    const corner = 22;
    ctx.strokeStyle = "#ffe600";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + corner); ctx.lineTo(x0, y0); ctx.lineTo(x0 + corner, y0);
    ctx.moveTo(x0 + zw - corner, y0); ctx.lineTo(x0 + zw, y0); ctx.lineTo(x0 + zw, y0 + corner);
    ctx.moveTo(x0, y0 + zh - corner); ctx.lineTo(x0, y0 + zh); ctx.lineTo(x0 + corner, y0 + zh);
    ctx.moveTo(x0 + zw - corner, y0 + zh); ctx.lineTo(x0 + zw, y0 + zh); ctx.lineTo(x0 + zw, y0 + zh - corner);
    ctx.stroke();

    const ns = noteSample ?? hud?.note_sample;
    if (ns && ns.x != null && ns.y != null) {
      const nx = (0.10 + Number(ns.x) * 0.80) * width;
      const ny = (0.10 + Number(ns.y) * 0.80) * height;
      if (ns.state === "draw") {
        ctx.fillStyle = "#ffe600";
        ctx.beginPath(); ctx.arc(nx, ny, 10, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(nx, ny, 13, 0, Math.PI * 2); ctx.stroke();
      } else if (ns.armed === false) {
        ctx.strokeStyle = "#ffc300";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(nx, ny, 11, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.strokeStyle = "#ffe600";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(nx, ny, 10, 0, Math.PI * 2); ctx.stroke();
      }
    }
    if (!ns || ns.state === "lost") {
      title = "HIGHLIGHT: WAITING HAND";
      accent = "#94a3b8";
    } else if (ns.armed === false) {
      title = "HIGHLIGHT: OPEN PINCH";
      accent = "#f59e0b";
    } else if (ns.state === "draw") {
      title = "HIGHLIGHT: DRAWING";
      accent = "#ffe600";
    } else {
      title = "HIGHLIGHT: HOVER";
      accent = "#38bdf8";
    }
    subtitle = `WebGL ${delegate} · FPS ${fpsVal > 0 ? fpsVal.toFixed(0) : "--"}`;
  } else {
    // READ touchpad box + velocity gauge
    if (isCoasting) {
      title = "SCROLL: COASTING";
      accent = "#ffc300";
    } else if (isInertia) {
      title = "SCROLL: INERTIA";
      accent = "#d278f0";
    } else if (tState === "TOUCH_DOWN" || tState === "SCROLLING") {
      title = "SCROLL: 2-FINGER";
      accent = "#46e178";
    } else if (tState === "HOVER") {
      title = "SCROLL: HOVER";
      accent = "#87ceeb";
    } else {
      title = "SCROLL: STANDBY";
      accent = "#94a3b8";
    }

    const box = localGeom?.box || hud?.box;
    if (box) {
      const pxMin = Math.max(0, Math.min(width - 1, box.x_min * width));
      const pyMin = Math.max(0, Math.min(height - 1, box.y_min * height));
      const pxMax = Math.max(0, Math.min(width - 1, box.x_max * width));
      const pyMax = Math.max(0, Math.min(height - 1, box.y_max * height));
      const bw = Math.max(4, pxMax - pxMin);
      const bh = Math.max(4, pyMax - pyMin);
      ctx.strokeStyle = accent;
      ctx.lineWidth = tState === "HOVER" ? 2 : 3;
      ctx.strokeRect(pxMin, pyMin, bw, bh);

      const wx = Math.max(0, Math.min(width - 1, box.wrist_x * width));
      const wy = Math.max(0, Math.min(height - 1, box.wrist_y * height));
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath(); ctx.arc(wx, wy, 6, 0, Math.PI * 2); ctx.fill();
    }

    const cp = localGeom?.contactPoint || hud?.contact_point;
    if (Array.isArray(cp) && (tState === "TOUCH_DOWN" || tState === "SCROLLING")) {
      const cx = Math.max(0, Math.min(width - 1, cp[0] * width));
      const cy = Math.max(0, Math.min(height - 1, cp[1] * height));
      ctx.strokeStyle = "#46e178";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(cx - 4, cy - 4, 8, 8);
    }

    // Velocity gauge
    const gaugeX = width - 34;
    const gaugeW = 12;
    const gaugeH = Math.round(height * 0.45);
    const gaugeY = Math.round((height - gaugeH) / 2);
    const centerY = gaugeY + Math.round(gaugeH / 2);
    ctx.fillStyle = "rgba(15, 20, 18, 0.6)";
    drawRoundedRect(ctx, gaugeX - 8, gaugeY - 18, 30, gaugeH + 36, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(210, 220, 215, 0.7)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gaugeX - 4, centerY);
    ctx.lineTo(gaugeX + gaugeW + 4, centerY);
    ctx.stroke();

    const vel = Number(hud?.scroll_delta || 0);
    const barRatio = Math.max(-1, Math.min(1, vel / 160));
    const barLen = Math.round(barRatio * (gaugeH / 2));
    if (Math.abs(barLen) > 2) {
      ctx.fillStyle = accent;
      if (barLen > 0) ctx.fillRect(gaugeX, centerY, gaugeW, barLen);
      else ctx.fillRect(gaugeX, centerY + barLen, gaugeW, -barLen);
    }
    ctx.fillStyle = "#b4e6b4";
    ctx.font = "10px JetBrains Mono, monospace";
    ctx.fillText("UP", gaugeX - 1, gaugeY - 5);
    ctx.fillText("DN", gaugeX - 1, gaugeY + gaugeH + 12);
  }

  // Status pill
  ctx.fillStyle = "rgba(14, 18, 16, 0.76)";
  drawRoundedRect(ctx, 12, 12, 272, 50, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(28, 30, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.font = "600 12.5px Inter, Segoe UI, sans-serif";
  ctx.fillText(title, 41, 34);
  ctx.fillStyle = "#c4d0ca";
  ctx.font = "11px JetBrains Mono, Segoe UI, monospace";
  ctx.fillText(subtitle, 22, 52);

  // Dwell ring
  const dwellProgress = Number(hud?.dwell_progress || 0);
  if (hud?.dwell_gesture && dwellProgress > 0) {
    const hc = localGeom?.handCenter || (Array.isArray(hud.hand_center) ? hud.hand_center : [0.5, 0.5]);
    const rcx = Math.max(54, Math.min(width - 54, hc[0] * width));
    const rcy = Math.max(54, Math.min(height - 54, hc[1] * height));
    const ringColor = hud.dwell_gesture === "FIST"
      ? (locked ? "#46e178" : "#f59e0b")
      : hud.dwell_gesture === "VOICE_CALL"
        ? "#e879f9"
        : "#ffe600";
    ctx.strokeStyle = "rgba(30, 36, 32, 0.85)";
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(rcx, rcy, 32, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(rcx, rcy, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, dwellProgress)));
    ctx.stroke();
  }
}

async function loadVisionModule() {
  try {
    return {mod: await import(LOCAL_VISION_BUNDLE), wasmRoot: LOCAL_WASM_ROOT};
  } catch {
    return {mod: await import(CDN_VISION_BUNDLE), wasmRoot: CDN_WASM_ROOT};
  }
}

async function getVisionFileset() {
  if (!cachedVisionPromise) {
    cachedVisionPromise = (async () => {
      const {mod, wasmRoot} = await loadVisionModule();
      const {FilesetResolver, HandLandmarker} = mod;
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks(wasmRoot);
      } catch {
        vision = await FilesetResolver.forVisionTasks(CDN_WASM_ROOT);
      }
      return {vision, HandLandmarker};
    })().catch(err => {
      cachedVisionPromise = null;
      throw err;
    });
  }
  return cachedVisionPromise;
}

async function getOrCreateLandmarker(numHands = 1) {
  const count = Number(numHands) >= 2 ? 2 : 1;
  if (!cachedLandmarkers[count]) {
    cachedLandmarkers[count] = (async () => {
      const {vision, HandLandmarker} = await getVisionFileset();
      for (const delegate of ["GPU", "CPU"]) {
        try {
          const lm = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_ASSET_PATH,
              delegate,
            },
            runningMode: "VIDEO",
            numHands: count,
            minHandDetectionConfidence: 0.50,
            minHandPresenceConfidence: 0.40,
            minTrackingConfidence: 0.25,
          });
          cachedLandmarkerDelegate = delegate;
          return lm;
        } catch (err) {
          if (delegate === "CPU") throw err;
        }
      }
      throw new Error("Không khởi tạo được MediaPipe WebGL/WASM trên trình duyệt.");
    })().catch(err => {
      cachedLandmarkers[count] = null;
      throw err;
    });
  }
  return cachedLandmarkers[count];
}

export class BrowserCameraClient {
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

    this.mode = "read";
    this.context = "";
    this.controlReady = true;
    this.modeRevision = 0;
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.lastNoteSequence = 0;
    this.lastMetaSequence = 0;
    this.lastCalibrationSequence = 0;

    this.sessionId = null;
    this.generation = 0;
    this.stopping = false;
    this.ws = null;
    this.stream = null;
    this.video = null;
    this.landmarker = null;
    this.landmarkerDual = null;
    this._dualLoading = false;
    this._dualUntilMs = 0;
    this._inferCanvas = null;
    this._inferCtx = null;
    this._preferredHandedness = "right";
    this.rafId = null;
    this.pingTimer = null;
    this.primaryCanvas = null;
    this.secondaryCanvas = null;

    this.latestHud = null;
    this.latestStatus = null;
    this.latestHands = [];
    this._localFps = 0;
    this._lastFrameTs = 0;
    this._lastVideoTime = -1;
    this._lastEmitFpsAt = 0;
    this._lastProcMs = 0;
    this._frameSeq = 0;
    this._ackedFrameSeq = 0;
    this._lastWsSendAt = 0;
    this._lastHandSeenAt = 0;
    this.localNoteEnabled = true;
    this._hasCustomPinchPref = false;
    this._localNoteEngine = new EdgeNoteEngine();
    this._localNoteSample = null;
    this._reqSeq = 0;
    this._pendingAcks = new Map();
    this.landmarkerLoader = getOrCreateLandmarker;
  }

  setLandmarkerLoader(fn) {
    this.landmarkerLoader = typeof fn === "function" ? fn : getOrCreateLandmarker;
  }

  _ensureDualLandmarker() {
    if (this.landmarkerDual || this._dualLoading) return;
    this._dualLoading = true;
    Promise.resolve(this.landmarkerLoader(2))
      .then(lm => { this.landmarkerDual = lm; })
      .catch(() => {})
      .finally(() => { this._dualLoading = false; });
  }

  setPreviewCanvases(primaryCanvas, secondaryCanvas = null) {
    this.primaryCanvas = primaryCanvas || null;
    this.secondaryCanvas = secondaryCanvas || null;
  }

  async listVideoDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter(d => d.kind === "videoinput")
      .map((d, idx) => ({
        deviceId: d.deviceId || "",
        label: d.label || `Camera ${idx + 1}`,
      }));
  }

  _rejectPendingAcks(reason = "Phiên camera trình duyệt đã đóng.") {
    for (const [, entry] of this._pendingAcks) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    this._pendingAcks.clear();
  }

  _syncLocalNoteConfig(statusObj) {
    if (!statusObj || typeof statusObj !== "object") return;
    const cal = statusObj.calibration?.profile;
    if (cal && !this._hasCustomPinchPref) {
      this._localNoteEngine.applyCalibration(cal.pinch_on, cal.pinch_off);
    }
    const prefPinch = statusObj.preferences?.pinch_on;
    if (prefPinch != null && this._hasCustomPinchPref) {
      this._localNoteEngine.applyPinchPreference(prefPinch);
    }
  }

  _handleSocketMessage(rawData) {
    let data;
    try {
      data = JSON.parse(rawData);
    } catch {
      return;
    }
    if (!data || typeof data !== "object") return;

    if (data.type === "FRAME_ACK") {
      const seq = Number(data.frame_seq);
      if (Number.isFinite(seq) && seq > this._ackedFrameSeq) {
        this._ackedFrameSeq = seq;
      }
      return;
    }

    if (data.type === "ACK") {
      const pending = this._pendingAcks.get(data.req_id);
      if (pending) {
        clearTimeout(pending.timer);
        this._pendingAcks.delete(data.req_id);
        pending.resolve(data.status || {});
      }
      if (data.status) {
        this.latestStatus = data.status;
        this._syncLocalNoteConfig(data.status);
        this.onStatus?.(this._decorateStatus(data.status));
      }
      return;
    }

    if (data.type === "STATUS") {
      const seq = Number(data.frame_seq);
      if (Number.isFinite(seq) && seq > this._ackedFrameSeq) {
        this._ackedFrameSeq = seq;
      }
      if (data.hud) this.latestHud = data.hud;
      if (data.status) {
        if (data.status.preferences?.handedness) {
          this._preferredHandedness = data.status.preferences.handedness;
        }
        this.latestStatus = data.status;
        this._syncLocalNoteConfig(data.status);
        this.onStatus?.(this._decorateStatus(data.status));
      }
      return;
    }

    if (!this.controlReady || (data.context ?? "") !== this.context) return;

    if (data.type === "META") {
      if (data.sequence > this.lastMetaSequence) {
        this.lastMetaSequence = data.sequence;
        if (data.action === "DWELL") {
          this.latestHud = {
            ...(this.latestHud || {}),
            dwell_gesture: data.dwell_gesture || null,
            dwell_progress: Number(data.dwell_progress || 0),
          };
        } else if (
          data.action === "DWELL_CLEAR"
          || ["MODE_TO_HIGHLIGHT", "MODE_TO_READ", "LOCK", "UNLOCK", "VOICE_TRIGGER"].includes(data.action)
        ) {
          this.latestHud = {
            ...(this.latestHud || {}),
            dwell_gesture: null,
            dwell_progress: 0,
          };
        }
        if (["MODE_TO_HIGHLIGHT", "MODE_TO_READ", "LOCK", "UNLOCK"].includes(data.action)) {
          this.mode = data.interaction_mode;
          this._localNoteEngine.reset();
          this._localNoteSample = null;
        }
        this.onMeta?.(data);
      }
    } else if (data.type === "CALIBRATION") {
      if (data.sequence > this.lastCalibrationSequence) {
        this.lastCalibrationSequence = data.sequence;
        if (data.profile && !this._hasCustomPinchPref) {
          this._localNoteEngine.applyCalibration(data.profile.pinch_on, data.profile.pinch_off);
        }
        this.onCalibration?.(data);
      }
    } else if (data.type === "NOTE" && this.mode === "note") {
      if (this.localNoteEnabled) return;
      if (data.sequence > this.lastNoteSequence) {
        this.lastNoteSequence = data.sequence;
        this.onNote?.(data);
      }
    } else if (data.type === "SCROLL" && this.mode === "read" && this.onScroll) {
      if (Number.isFinite(data.scroll_delta) && data.sequence > this.lastScrollSequence) {
        this.lastScrollSequence = data.sequence;
        this.onScroll(data);
      }
    } else if (this.mode === "read" && data.gesture && data.sequence > this.lastGestureSequence) {
      this.lastGestureSequence = data.sequence;
      this.onGesture?.(data);
    }
  }

  _decorateStatus(statusObj) {
    if (!statusObj || typeof statusObj !== "object") return statusObj;
    const fps = this._localFps > 0 ? this._localFps : Number(statusObj.fps || 0);
    const procMs = this._lastProcMs > 0 ? this._lastProcMs : Number(statusObj.processing_ms || 0);
    return {
      ...statusObj,
      engine: "browser",
      delegate: cachedLandmarkerDelegate,
      fps: Number(fps.toFixed(1)),
      processing_ms: Number(procMs.toFixed(1)),
    };
  }

  _sendCommand(payload, timeoutMs = 5000) {
    if (!this.ws || this.ws.readyState !== 1) {
      return Promise.reject(new Error("Kết nối WebSocket Edge-AI chưa sẵn sàng."));
    }
    const reqId = ++this._reqSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pendingAcks.delete(reqId);
        reject(new Error("Máy chủ không phản hồi lệnh camera kịp thời."));
      }, timeoutMs);
      this._pendingAcks.set(reqId, {resolve, reject, timer});
      try {
        this.ws.send(JSON.stringify({...payload, req_id: reqId}));
      } catch (err) {
        clearTimeout(timer);
        this._pendingAcks.delete(reqId);
        reject(err);
      }
    });
  }

  _cleanupResources({clearCanvas = true} = {}) {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    this._rejectPendingAcks();

    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    if (this.video) {
      try { this.video.pause(); } catch {}
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try { track.stop(); } catch {}
      }
      this.stream = null;
    }
    if (clearCanvas) {
      for (const cv of [this.primaryCanvas, this.secondaryCanvas]) {
        if (cv) {
          const ctx = cv.getContext("2d");
          ctx?.clearRect(0, 0, cv.width, cv.height);
        }
      }
    }
    this.onStreamReset?.();
  }

  _mapMediaError(err) {
    const name = err?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "Trình duyệt chưa được cấp quyền dùng Webcam. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép Camera.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "Không tìm thấy webcam nào trên thiết bị này.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "Webcam đang được ứng dụng khác (Zoom/Teams/Camera) sử dụng.";
    }
    return err?.message || "Không mở được camera trên trình duyệt.";
  }

  async start(deviceIdOrIndex = "", handedness = null) {
    const gen = ++this.generation;
    this._cleanupResources({clearCanvas: false});
    this.lastGestureSequence = 0;
    this.lastScrollSequence = 0;
    this.lastNoteSequence = 0;
    this.lastMetaSequence = 0;
    this.lastCalibrationSequence = 0;
    this.modeRevision = 0;
    this.mode = "read";
    this.context = "";
    this.controlReady = true;
    this.latestHud = null;
    this.latestStatus = null;
    this.latestHands = [];
    this._localFps = 0;
    this._lastFrameTs = 0;
    this._lastVideoTime = -1;
    this._lastProcMs = 0;
    this._frameSeq = 0;
    this._ackedFrameSeq = 0;
    this._lastWsSendAt = 0;
    this._lastHandSeenAt = 0;
    this._dualUntilMs = 0;
    this._hasCustomPinchPref = false;
    this._localNoteEngine.reset();
    this._localNoteSample = null;
    this._preferredHandedness = (handedness === "right" || handedness === "left" || handedness === "auto")
      ? handedness
      : "right";

    this.onStatus?.({state: "starting", engine: "browser"});

    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = location.protocol !== "https:" && !["localhost", "127.0.0.1", "::1"].includes(location.hostname)
        ? "Trình duyệt yêu cầu kết nối HTTPS để bật webcam."
        : "Trình duyệt này không hỗ trợ getUserMedia webcam.";
      this.onStatus?.({state: "error", engine: "browser", error: msg});
      throw new Error(msg);
    }

    const videoConstraints = {
      width: {ideal: 480, max: 640},
      height: {ideal: 360, max: 480},
      frameRate: {ideal: 30},
    };
    if (typeof deviceIdOrIndex === "string" && deviceIdOrIndex && !/^[0-4]$/.test(deviceIdOrIndex)) {
      videoConstraints.deviceId = {exact: deviceIdOrIndex};
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({video: videoConstraints, audio: false});
    } catch (err) {
      const msg = this._mapMediaError(err);
      this.onStatus?.({state: "error", engine: "browser", error: msg});
      throw new Error(msg);
    }

    if (gen !== this.generation) {
      for (const t of stream.getTracks()) t.stop();
      return null;
    }

    const video = document.createElement("video");
    video.playsInline = true;
    video.muted = true;
    video.autoplay = true;
    video.srcObject = stream;
    try {
      await video.play();
    } catch {}

    this.stream = stream;
    this.video = video;

    const initNumHands = this._preferredHandedness === "auto" ? 2 : 1;
    let landmarker;
    try {
      landmarker = await this.landmarkerLoader(initNumHands);
    } catch (err) {
      this._cleanupResources();
      const msg = err?.message || "Không nạp được mô hình MediaPipe WebGL trên trình duyệt.";
      this.onStatus?.({state: "error", engine: "browser", error: msg});
      throw new Error(msg);
    }
    if (gen !== this.generation) return null;
    this.landmarker = landmarker;
    if (initNumHands >= 2) this.landmarkerDual = landmarker;

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/edge-gesture`;
    const readyData = await new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error("Hết thời gian kết nối WebSocket Edge-AI."));
      }, 8000);

      ws.onmessage = (event) => {
        if (this.ws !== ws || gen !== this.generation) return;
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg?.type === "READY") {
          clearTimeout(timer);
          ws.onmessage = (ev) => {
            if (this.ws !== ws || gen !== this.generation) return;
            this._handleSocketMessage(ev.data);
          };
          resolve(msg);
        }
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Không kết nối được WebSocket Edge-AI tới máy chủ."));
      };
      ws.onclose = () => {
        clearTimeout(timer);
        if (this.ws === ws && gen === this.generation && !this.stopping) {
          this.sessionId = null;
          this._cleanupResources();
          this.onStatus?.({
            state: "error",
            engine: "browser",
            error: "Kết nối WebSocket camera đã ngắt. Hãy bấm Bật camera lại.",
          });
        }
        reject(new Error("Kết nối WebSocket camera bị đóng."));
      };
    }).catch(err => {
      if (gen === this.generation) {
        this._cleanupResources();
        this.onStatus?.({state: "error", engine: "browser", error: err.message});
      }
      throw err;
    });

    if (gen !== this.generation) return null;

    this.sessionId = readyData.session_id;
    this.latestStatus = readyData.status || {state: "running", engine: "browser"};
    if (handedness === "right" || handedness === "left" || handedness === "auto") {
      this._preferredHandedness = handedness;
      try { await this.setHandedness(handedness); } catch {}
    } else if (this.latestStatus?.preferences?.handedness) {
      this._preferredHandedness = this.latestStatus.preferences.handedness;
    }

    this.onStatus?.(this._decorateStatus(this.latestStatus));
    this.pingTimer = setInterval(() => this.pingHeartbeat(), 15000);
    this._startInferenceLoop(gen);
    return this.sessionId;
  }

  _startInferenceLoop(gen) {
    const step = () => {
      if (gen !== this.generation || this.stopping || !this.video || !this.landmarker) return;
      const video = this.video;
      if (video.readyState >= 2 && video.currentTime !== this._lastVideoTime) {
        this._lastVideoTime = video.currentTime;
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 480;
        const prefHand = this.latestStatus?.preferences?.handedness || this._preferredHandedness || "right";

        // 1. Chạy MediaPipe trên canvas ẩn 320x240 để giảm 4x số pixel cần đọc về WebGL (từ ~63ms xuống ~22ms)
        if (!this._inferCanvas && typeof document !== "undefined") {
          this._inferCanvas = document.createElement("canvas");
        }
        const inferCanvas = this._inferCanvas;
        let hands = [];
        let procMs = 0;
        const tStart = performance.now();
        const nowMs = Math.max(Math.round(tStart), monotonicDetectMs + 1);
        monotonicDetectMs = nowMs;

        if (inferCanvas) {
          const inferW = Math.min(320, vw);
          const inferH = Math.max(1, Math.min(vh, Math.round((inferW * vh) / Math.max(vw, 1))));
          if (inferCanvas.width !== inferW || inferCanvas.height !== inferH) {
            inferCanvas.width = inferW;
            inferCanvas.height = inferH;
            this._inferCtx = inferCanvas.getContext("2d");
          }
          const iCtx = this._inferCtx || inferCanvas.getContext("2d");
          if (iCtx) {
            iCtx.save();
            iCtx.translate(inferW, 0);
            iCtx.scale(-1, 1);
            iCtx.drawImage(video, 0, 0, inferW, inferH);
            iCtx.restore();

            const wantDual = (prefHand === "auto") || (tStart < this._dualUntilMs);
            if (wantDual) this._ensureDualLandmarker();
            const detector = (wantDual && this.landmarkerDual) ? this.landmarkerDual : this.landmarker;
            try {
              const mpRes = detector.detectForVideo(inferCanvas, nowMs);
              procMs = performance.now() - tStart;
              hands = normalizeBrowserHands(mpRes);
              if (
                !wantDual &&
                (prefHand === "left" || prefHand === "right") &&
                hands.length === 1 &&
                hands[0].handedness.toLowerCase() !== prefHand
              ) {
                this._dualUntilMs = tStart + 2000;
                this._ensureDualLandmarker();
              } else if (wantDual && (prefHand === "left" || prefHand === "right") && hands.length >= 2) {
                this._dualUntilMs = Math.max(this._dualUntilMs, tStart + 1500);
              }
            } catch {
              procMs = performance.now() - tStart;
            }
          }
        }
        this.latestHands = hands;
        this._lastProcMs = Math.round(procMs * 10) / 10;

        if (this._lastFrameTs > 0) {
          const dtSec = Math.max((tStart - this._lastFrameTs) / 1000, 0.0001);
          const instFps = 1 / dtSec;
          this._localFps = this._localFps ? (0.8 * this._localFps + 0.2 * instFps) : instFps;
        }
        this._lastFrameTs = tStart;

        const visibleHands = (prefHand === "left" || prefHand === "right")
          ? hands.filter(item => item.handedness.toLowerCase() === prefHand)
          : hands;
        const isLocked = Boolean(this.latestStatus?.locked);
        const calActive = Boolean(this.latestStatus?.calibration?.active);
        const noteModeLocal = this.localNoteEnabled && this.mode === "note" && !isLocked && !calActive;

        // Xử lý con trỏ Highlight 0 ms ngay trên trình duyệt để không phụ thuộc round-trip mạng
        if (noteModeLocal && this.controlReady) {
          const primaryLm = visibleHands[0]?.landmarks || null;
          const prevNoteState = this._localNoteSample?.state;
          const noteRes = this._localNoteEngine.update(primaryLm, nowMs / 1000, vw / Math.max(vh, 1));
          this._localNoteSample = noteRes;
          if (noteRes.state !== "lost" || (prevNoteState && prevNoteState !== "lost")) {
            this.lastNoteSequence += 1;
            this.onNote?.({
              ...noteRes,
              mode: "note",
              context: this.context,
              sequence: this.lastNoteSequence,
              timestamp: nowMs / 1000,
              emitted_at_ms: Date.now(),
            });
          }
        } else if (!noteModeLocal) {
          this._localNoteSample = null;
        }

        if (hands.length > 0) this._lastHandSeenAt = tStart;

        // Chống nghẽn hàng đợi WebSocket trên Render Free: giới hạn tối đa 2 frame đang chờ & điều tiết nhịp theo trạng thái
        const inFlight = this._frameSeq - this._ackedFrameSeq;
        const ackTimedOut = (tStart - this._lastWsSendAt) >= 350;
        const idleNoHand = (
          hands.length === 0 &&
          (this.latestStatus?.hand_count ?? 0) === 0 &&
          !calActive &&
          !this.latestHud?.is_inertia &&
          !this.latestHud?.is_coasting &&
          (tStart - this._lastHandSeenAt) > 300
        );
        const minIntervalMs = idleNoHand ? 250 : (noteModeLocal ? 100 : 46);
        const cadenceOk = (tStart - this._lastWsSendAt) >= minIntervalMs;
        if (
          this.ws &&
          this.ws.readyState === 1 &&
          this.ws.bufferedAmount < 65536 &&
          cadenceOk &&
          (inFlight < 2 || ackTimedOut)
        ) {
          if (ackTimedOut && inFlight >= 2) this._ackedFrameSeq = this._frameSeq;
          const nextSeq = ++this._frameSeq;
          this._lastWsSendAt = tStart;
          try {
            this.ws.send(JSON.stringify({
              type: "landmarks",
              frame_seq: nextSeq,
              local_note: noteModeLocal,
              timestamp_ms: nowMs,
              aspect: vw / Math.max(vh, 1),
              processing_ms: this._lastProcMs,
              hands,
            }));
          } catch {}
        }

        // 2. Vẽ khung hình xem trước gọn (<= 440x330) + skeleton & touchpad HUD không trễ
        const canvas = this.primaryCanvas;
        if (canvas) {
          const dispScale = Math.min(1, 440 / vw, 330 / vh);
          const w = Math.max(1, Math.round(vw * dispScale));
          const h = Math.max(1, Math.round(vh * dispScale));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.save();
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(video, 0, 0, w, h);
            ctx.restore();

            drawBrowserHud(ctx, w, h, {
              hands: visibleHands.length ? visibleHands : [],
              hud: this.latestHud,
              status: this.latestStatus,
              delegate: cachedLandmarkerDelegate,
              fps: this._localFps,
              processingMs: this._lastProcMs,
              noteSample: noteModeLocal ? this._localNoteSample : null,
            });

            if (this.secondaryCanvas && !this.secondaryCanvas.hidden) {
              if (this.secondaryCanvas.width !== w || this.secondaryCanvas.height !== h) {
                this.secondaryCanvas.width = w;
                this.secondaryCanvas.height = h;
              }
              const sCtx = this.secondaryCanvas.getContext("2d");
              sCtx?.drawImage(canvas, 0, 0, w, h);
            }

            if (tStart - this._lastEmitFpsAt >= 450 && this.latestStatus) {
              this._lastEmitFpsAt = tStart;
              this.onStatus?.(this._decorateStatus({
                ...this.latestStatus,
                hand_count: visibleHands.length,
                hands: visibleHands,
                processing_ms: this._lastProcMs,
              }));
            }
          }
        }
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  async setInteraction(mode, context = crypto.randomUUID()) {
    this.mode = mode;
    this.context = context;
    this.controlReady = false;
    this._localNoteEngine.reset();
    this._localNoteSample = null;
    this.onStreamReset?.();
    if (!this.sessionId) return false;
    const session = this.sessionId;
    const revision = ++this.modeRevision;
    const data = await this._sendCommand({type: "set_interaction", mode, context, revision});
    if (this.sessionId !== session || this.context !== context || data.control_context !== context) return false;
    this.controlReady = true;
    this.onStatus?.(this._decorateStatus(data));
    return true;
  }

  async setLock(locked) {
    this._localNoteEngine.reset();
    this._localNoteSample = null;
    if (!this.sessionId) return null;
    return this._sendCommand({type: "set_lock", locked: Boolean(locked)});
  }

  async applyPreferences(preferences) {
    if (preferences && preferences.pinch_on != null) {
      this._hasCustomPinchPref = Math.abs(Number(preferences.pinch_on) - 0.28) > 1e-6;
      this._localNoteEngine.applyPinchPreference(preferences.pinch_on);
    }
    if (!this.sessionId || !preferences) return null;
    return this._sendCommand({type: "apply_preferences", preferences});
  }

  async setHandedness(handedness) {
    if (handedness === "right" || handedness === "left" || handedness === "auto") {
      this._preferredHandedness = handedness;
    }
    if (!this.sessionId) return null;
    return this._sendCommand({type: "set_handedness", handedness});
  }

  async startCalibration() {
    if (!this.sessionId) return null;
    return this._sendCommand({type: "calibration_start"});
  }

  async cancelCalibration() {
    if (!this.sessionId) return null;
    return this._sendCommand({type: "calibration_cancel"});
  }

  async applyCalibrationProfile(profile) {
    if (profile && !this._hasCustomPinchPref) {
      this._localNoteEngine.applyCalibration(profile.pinch_on, profile.pinch_off);
    }
    if (!this.sessionId || !profile) return null;
    return this._sendCommand({type: "calibration_profile", profile});
  }

  async resetCalibration() {
    this._localNoteEngine.applyCalibration(0.28, 0.45);
    if (!this.sessionId) return null;
    return this._sendCommand({type: "calibration_reset"});
  }

  pingHeartbeat() {
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify({type: "ping"})); } catch {}
    }
  }

  async stop() {
    if (!this.sessionId && !this.stream && !this.ws) return;
    if (this.stopping) return;
    this.stopping = true;
    this.generation++;
    this.sessionId = null;
    this.onStatus?.({state: "stopping", engine: "browser"});
    try {
      this._cleanupResources();
      this.onStatus?.({state: "stopped", engine: "browser"});
    } finally {
      this.stopping = false;
    }
  }

  beaconStop() {
    this.stopping = false;
    this.generation++;
    this.sessionId = null;
    this._cleanupResources();
  }
}
