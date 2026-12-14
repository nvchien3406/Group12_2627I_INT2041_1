// Interactive Live Simulation Coach ("Xem hướng dẫn động → Bấm Đã hiểu → Thực hành thật từng bước")
// 3-state step gate ("briefing" -> "practicing" -> "completed") ensures users consciously learn
// and verify every single step at their own pace without accidental auto-advancing.
import {
  GestureDemoStage,
  speakVoiceSample,
  stopVoiceSample,
} from "./gesture_demo_stage.js?v=hci-26";

export const SIM_SCENARIOS = [
  {
    id: "scroll",
    number: "01",
    shortTitle: "Lướt đọc",
    title: "Lướt đọc & Phanh dừng tài liệu",
    needsMic: false,
    steps: [
      {
        id: "scroll_move",
        demoPhase: 1,
        requiredMode: "read",
        requiredLocked: false,
        label: "1. Cuộn tới đoạn mục tiêu",
        briefTitle: "Bước 1: Để ngang tay & chập khít 2 ngón đẩy lên xuống",
        prompt: "Đưa bàn tay nằm ngang, chập khít 2 ngón Trỏ & Giữa như mũi tên rồi đẩy nhẹ tay lên để cuộn tới khung màu xanh lá.",
        hint: "Đặt bàn tay nằm ngang, khép sát 2 ngón Trỏ và Giữa chạm nhau, gập gọn 2 ngón còn lại rồi kéo nhẹ lên xuống.",
      },
      {
        id: "scroll_brake",
        demoPhase: 2,
        requiredMode: "read",
        requiredLocked: false,
        label: "2. Tách chữ V để phanh dừng",
        briefTitle: "Bước 2: Tách nhẹ 2 ngón thành chữ V để phanh dừng ngay",
        prompt: "Đưa ngang 2 ngón chập khít cho trang bắt đầu trôi một nhịp, rồi tách rộng 2 ngón thành hình chữ V để phanh trang đứng im.",
        hint: "Đầu tiên giữ bàn tay nằm ngang khép 2 ngón cho trang nhích chạy, sau đó tách rộng 2 ngón thành chữ V (hoặc xòe tay) để dừng ngay.",
      },
    ],
  },
  {
    id: "swipe",
    number: "02",
    shortTitle: "Quẹt Slide",
    title: "Quẹt ngang bàn tay để chuyển Slide",
    needsMic: false,
    steps: [
      {
        id: "swipe_next",
        demoPhase: 1,
        requiredMode: "read",
        requiredLocked: false,
        label: "1. Quẹt Phải → Trái (Slide tiếp)",
        briefTitle: "Bước 1: Xòe bàn tay quẹt từ Phải sang Trái để sang Slide tiếp",
        prompt: "Xòe rộng cả 5 ngón tay rồi quẹt ngang dứt khoát từ Phải sang Trái (←) như lật trang sách để sang Slide 2.",
        hint: "Mở rộng bàn tay trước camera, giữ yên một tích tắc rồi phất gọn từ Phải qua Trái.",
      },
      {
        id: "swipe_prev",
        demoPhase: 2,
        requiredMode: "read",
        requiredLocked: false,
        label: "2. Quẹt Trái → Phải (Slide trước)",
        briefTitle: "Bước 2: Xòe bàn tay quẹt từ Trái sang Phải để lùi Slide trước",
        prompt: "Xòe rộng cả 5 ngón tay rồi quẹt ngang dứt khoát từ Trái sang Phải (→) để quay lại Slide 1.",
        hint: "Giữ 5 ngón tay mở thoải mái, dừng một nhịp rồi phất ngang từ Trái qua Phải.",
      },
    ],
  },
  {
    id: "highlight",
    number: "03",
    shortTitle: "Highlight",
    title: "Bật Highlight & Chụm tay tô sáng dòng",
    needsMic: false,
    steps: [
      {
        id: "hl_enter",
        demoPhase: 0,
        requiredMode: "read",
        requiredLocked: false,
        label: "1. Giơ ngón Cái bật Highlight",
        briefTitle: "Bước 1: Giơ ngón Cái dựng đứng để bật chế độ Highlight",
        prompt: "Giơ ngón Cái dựng đứng (giống nút Like) và giữ yên một nhịp cho vòng sáng vàng chạy kín.",
        hint: "Gập 4 ngón kia lại, dựng thẳng ngón Cái trước camera cho đến khi khung viền sáng vàng.",
      },
      {
        id: "hl_draw",
        demoPhase: 2,
        requiredMode: "note",
        requiredLocked: false,
        label: "2. Chụm Cái & Trỏ kéo tô câu mẫu",
        briefTitle: "Bước 2: Chụm ngón Cái & Trỏ kéo ngang tô sáng dòng chữ",
        prompt: "Đưa đầu ngón Trỏ vào dòng chữ khung vàng bên phải, rồi chụm ngón Cái & Trỏ kéo ngang để tô sáng.",
        hint: "Chạm hai đầu ngón Cái và Trỏ vào nhau để tô; thả nhẹ hai ngón ra để nhấc bút.",
      },
      {
        id: "hl_exit",
        demoPhase: 0,
        requiredMode: "note",
        requiredLocked: false,
        label: "3. Giơ ngón Cái về chế độ Đọc",
        briefTitle: "Bước 3: Xòe nhẹ 1 nhịp rồi giơ ngón Cái để về chế độ Đọc",
        prompt: "Xòe mở bàn tay một tích tắc, sau đó giơ ngón Cái dựng đứng giữ đầy vòng để thoát Highlight về chế độ Đọc.",
        hint: "Luôn xòe mở bàn tay 1 nhịp trước khi giơ ngón Cái lại để tránh máy hiểu nhầm.",
      },
    ],
  },
  {
    id: "lock",
    number: "04",
    shortTitle: "Khóa tay",
    title: "Xòe bàn tay rồi nắm đấm để Khóa / Mở khóa",
    needsMic: false,
    steps: [
      {
        id: "lock_on",
        demoPhase: 0,
        requiredMode: "read",
        requiredLocked: false,
        label: "1. Xòe tay rồi nắm đấm để Khóa",
        briefTitle: "Bước 1: Xòe bàn tay rồi nắm chặt thành nắm đấm để Khóa",
        prompt: "Đưa bàn tay xòe nhẹ trước camera rồi nắm chặt 5 ngón thành nắm đấm giữ một nhịp cho vòng đỏ đầy.",
        hint: "Chỉ cần xòe mở bàn tay rồi nắm gọn lại ở tư thế tự nhiên, thoải mái.",
      },
      {
        id: "lock_off",
        demoPhase: 2,
        requiredMode: "read",
        requiredLocked: true,
        label: "2. Xòe tay rồi nắm lại để Mở khóa",
        briefTitle: "Bước 2: Xòe rộng bàn tay 1 nhịp rồi nắm đấm lại để Mở khóa",
        prompt: "Xòe rộng cả 5 ngón tay một tích tắc, sau đó nắm chặt thành nắm đấm giữ cho vòng xanh lá đầy.",
        hint: "Xòe mở bàn tay ra trước rồi mới nắm gọn lại — khiên đỏ sẽ lập tức mở ra.",
      },
    ],
  },
  {
    id: "voice",
    number: "05",
    shortTitle: "Giọng nói",
    title: "Mở micro & Ra lệnh bằng Giọng nói",
    needsMic: true,
    voiceSampleText: "Hệ thống sang trang hai. Hoặc nói: Hệ thống tóm tắt trang này.",
    steps: [
      {
        id: "voice_open",
        demoPhase: 0,
        requiredMode: "read",
        requiredLocked: false,
        label: "1. Mở micro bằng cử chỉ Gọi hoặc phím V",
        briefTitle: "Bước 1: Tạo tay kiểu nghe điện thoại (Cái & Út) hoặc bấm phím V",
        prompt: "Nghiêng tay như đang nghe điện thoại — ngón Cái hướng lên tai, ngón Út hướng xuống miệng — giữ đầy vòng tím (hoặc bấm phím V / nút Micro).",
        hint: "Gập gọn 3 ngón giữa, mở thẳng ngón Cái hướng lên trên và ngón Út hướng xuống dưới rồi giữ yên một nhịp.",
      },
      {
        id: "voice_speak",
        demoPhase: 1,
        requiredMode: "read",
        requiredLocked: false,
        label: "2. Đọc thử 1 lệnh “Hệ thống …”",
        briefTitle: "Bước 2: Mở micro và đọc to 1 lệnh bắt đầu bằng “Hệ thống …”",
        prompt: "Bấm nút Micro (hoặc tạo tay kiểu nghe điện thoại / phím V) rồi đọc to: “Hệ thống sang trang 2” hoặc “Hệ thống tóm tắt trang này”.",
        hint: "Luôn mở đầu bằng “Hệ thống”. Nói nhầm cứ nói tiếp “à nhầm sang trang 3” trong cùng một hơi.",
      },
    ],
  },
];

const SIM_VOICE_SAMPLES = [
  {phrase: "Hệ thống sang trang 2", effect: "Nhảy sang trang 2 ngay"},
  {phrase: "Hệ thống tóm tắt trang này", effect: "Mở hộp tóm tắt ý chính"},
  {phrase: "Hệ thống phóng to", effect: "Phóng lớn trang tài liệu"},
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function createEl(tag, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

export class GestureSimulator {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.active = false;
    this.screen = "welcome"; // "welcome" | "practice" | "done"
    this.scenarioIndex = 0;
    this.stepIndex = 0;
    this.stepPhase = "briefing"; // "briefing" | "practicing" | "completed"
    this.completedScenarios = new Set();
    this.completedSteps = new Set();
    this.dominantHand = "right";
    this.cameraRunning = false;
    this.cameraStarting = false;
    this.cameraError = "";
    this.handCount = 0;
    this.previewSessionId = null;
    this.singleScenarioMode = false;
    this.hadCameraBefore = false;
    this.prevNoteMode = false;
    this.prevLocked = false;

    this._refStage = null;
    this._briefingStage = null;
    this._welcomeStage = null;
    this._brakeCheckTimer = null;
    this._sandboxState = {};
    this._lastSuccessText = "";
    this._bound = false;
  }

  _el(id) {
    return typeof document !== "undefined" ? document.getElementById(id) : null;
  }

  get currentScenario() {
    return SIM_SCENARIOS[this.scenarioIndex] || SIM_SCENARIOS[0];
  }

  get currentStep() {
    return this.currentScenario.steps[this.stepIndex] || this.currentScenario.steps[0];
  }

  bind() {
    if (this._bound || typeof document === "undefined") return;
    this._bound = true;

    const refCanvas = this._el("simRefCanvas");
    if (refCanvas) {
      this._refStage = new GestureDemoStage(refCanvas, {
        scenarioId: "scroll",
        hand: this.dominantHand,
        compact: true,
        lockPhase: true,
      });
    }
    const briefCanvas = this._el("simBriefingCanvas");
    if (briefCanvas) {
      this._briefingStage = new GestureDemoStage(briefCanvas, {
        scenarioId: "scroll",
        hand: this.dominantHand,
        compact: false,
        lockPhase: true,
      });
    }
    const welcomeCanvas = this._el("simWelcomeCanvas");
    if (welcomeCanvas) {
      this._welcomeStage = new GestureDemoStage(welcomeCanvas, {
        scenarioId: "hand",
        hand: this.dominantHand,
        compact: true,
      });
    }

    this._el("simCloseBtn")?.addEventListener("click", () => this.close({markSeen: true}));
    this._el("simWelcomeSkipBtn")?.addEventListener("click", () => this.close({markSeen: true}));
    this._el("simWelcomeStartBtn")?.addEventListener("click", () => this._startFromWelcome());

    for (const btn of [
      this._el("simHandLeft"),
      this._el("simHandRight"),
      this._el("simWelcomeHandLeft"),
      this._el("simWelcomeHandRight"),
    ]) {
      btn?.addEventListener("click", () => {
        const hand = btn.dataset.simHand === "left" ? "left" : "right";
        this.setDominantHand(hand);
        this.cb.onPickDominantHand?.(hand);
      });
    }

    this._el("simStartCameraBtn")?.addEventListener("click", () => this._ensureCamera());
    this._el("simCamRetryBtn")?.addEventListener("click", () => this._ensureCamera());

    // Briefing gate buttons
    this._el("simBriefingConfirmBtn")?.addEventListener("click", () => this.confirmBriefing());
    this._el("simBriefingSkipBtn")?.addEventListener("click", () => this._goNextStepOrScenario());
    this._bindTtsButton(this._el("simBriefingVoiceBtn"));

    // Step success buttons
    this._el("simSuccessRetryBtn")?.addEventListener("click", () => {
      this._enterStep(this.scenarioIndex, this.stepIndex, {phase: "practicing", clearDone: true});
    });
    this._el("simSuccessNextBtn")?.addEventListener("click", () => this._goNextStepOrScenario());

    // Footer buttons
    this._el("simReopenBriefingBtn")?.addEventListener("click", () => {
      this._enterStep(this.scenarioIndex, this.stepIndex, {phase: "briefing", clearDone: false});
    });
    this._el("simResetStepBtn")?.addEventListener("click", () => {
      this._enterStep(this.scenarioIndex, this.stepIndex, {phase: "practicing", clearDone: true});
    });
    this._el("simSkipStepBtn")?.addEventListener("click", () => this._goNextStepOrScenario());
    this._el("simNextScenarioBtn")?.addEventListener("click", () => this._goNextStepOrScenario());

    // Completion screen buttons
    this._el("simDoneOpenPdfBtn")?.addEventListener("click", () => {
      this.close({markSeen: true});
      this.cb.onFinishAndOpenPdf?.();
    });
    this._el("simDoneRestartBtn")?.addEventListener("click", () => {
      this.completedScenarios.clear();
      this.completedSteps.clear();
      this._showScreen("practice");
      this._enterStep(0, 0, {phase: "briefing", clearDone: true});
    });
    this._el("simDoneCloseBtn")?.addEventListener("click", () => this.close({markSeen: true}));

    window.addEventListener("keydown", event => {
      if (!this.active) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.close({markSeen: true});
      }
    });
  }

  _bindTtsButton(btn) {
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (btn.dataset.speaking === "1") {
        stopVoiceSample();
        btn.dataset.speaking = "0";
        btn.textContent = "🔊 Nghe đọc mẫu";
        return;
      }
      const txt = this.currentScenario.voiceSampleText || SIM_SCENARIOS[4].voiceSampleText;
      speakVoiceSample(txt, {
        onStart: () => { btn.dataset.speaking = "1"; btn.textContent = "⏹ Dừng đọc"; },
        onEnd: () => { btn.dataset.speaking = "0"; btn.textContent = "🔊 Nghe đọc mẫu"; },
        onUnsupported: () => { btn.textContent = "Trình duyệt chưa hỗ trợ"; },
      });
    });
  }

  setDominantHand(hand) {
    this.dominantHand = hand === "left" ? "left" : "right";
    if (typeof document !== "undefined") {
      for (const el of document.querySelectorAll("[data-sim-hand]")) {
        const isMatch = el.dataset.simHand === this.dominantHand;
        el.classList.toggle("is-active", isMatch);
        el.setAttribute("aria-pressed", String(isMatch));
      }
    }
    this._refStage?.setHand(this.dominantHand);
    this._briefingStage?.setHand(this.dominantHand);
    this._welcomeStage?.setHand(this.dominantHand);
    this._syncCameraGuidanceText();
  }

  renderThemeRefresh() {
    this._refStage?.render?.();
    this._briefingStage?.render?.();
    this._welcomeStage?.render?.();
  }

  async open({
    scenarioId = null,
    fromStart = true,
    dominantHand = "right",
    cameraRunning = false,
    sessionId = null,
    prevNoteMode = false,
    prevLocked = false,
  } = {}) {
    this.bind();
    this._clearTimers();
    stopVoiceSample();

    this.active = true;
    this.dominantHand = dominantHand === "left" ? "left" : "right";
    this.hadCameraBefore = Boolean(cameraRunning);
    this.cameraRunning = Boolean(cameraRunning);
    this.previewSessionId = sessionId || null;
    this.prevNoteMode = Boolean(prevNoteMode);
    this.prevLocked = Boolean(prevLocked);
    this.cameraError = "";
    this.singleScenarioMode = Boolean(scenarioId && !fromStart);

    const overlay = this._el("simOverlay");
    if (overlay) overlay.hidden = false;
    this.setDominantHand(this.dominantHand);
    this._renderScenarioNav();

    if (scenarioId) {
      const idx = SIM_SCENARIOS.findIndex(s => s.id === scenarioId);
      this.scenarioIndex = idx >= 0 ? idx : 0;
      this._showScreen("practice");
      await this._enterStep(this.scenarioIndex, 0, {phase: "briefing", clearDone: true});
      if (!this.cameraRunning) {
        await this._ensureCamera();
      } else {
        this._attachCameraPreview(this.previewSessionId);
      }
    } else if (fromStart && !this.cameraRunning) {
      this.scenarioIndex = 0;
      this._showScreen("welcome");
      this._welcomeStage?.setHand(this.dominantHand);
      this._welcomeStage?.setScenario("hand", {phaseIndex: 0, play: true});
      this._welcomeStage?.start();
    } else {
      this.scenarioIndex = 0;
      this._showScreen("practice");
      await this._enterStep(0, 0, {phase: "briefing", clearDone: true});
      this._attachCameraPreview(this.previewSessionId);
    }

    this.cb.onActiveChange?.(true);
  }

  async close({markSeen = true} = {}) {
    if (!this.active) return;
    this._clearTimers();
    stopVoiceSample();
    this._refStage?.stop();
    this._briefingStage?.stop();
    this._welcomeStage?.stop();
    this.active = false;

    const preview = this._el("simCameraPreview");
    if (preview) {
      preview.removeAttribute("src");
      preview.hidden = true;
    }
    const simCanvas = this._el("simCameraCanvas");
    if (simCanvas) simCanvas.hidden = true;

    const overlay = this._el("simOverlay");
    if (overlay) overlay.hidden = true;

    this.cb.onActiveChange?.(false);
    await this.cb.onClose?.({
      markSeen,
      hadCameraBefore: this.hadCameraBefore,
      prevNoteMode: this.prevNoteMode,
      prevLocked: this.prevLocked,
    });
  }

  _clearTimers() {
    clearInterval(this._brakeCheckTimer);
    this._brakeCheckTimer = null;
  }

  async _startFromWelcome() {
    this._welcomeStage?.stop();
    this._showScreen("practice");
    await this._enterStep(0, 0, {phase: "briefing", clearDone: true});
    await this._ensureCamera();
  }

  async _ensureCamera() {
    if (this.cameraRunning || this.cameraStarting) {
      this._attachCameraPreview(this.previewSessionId);
      return true;
    }
    this.cameraStarting = true;
    this.cameraError = "";
    this._syncCameraChrome();
    try {
      const session = await this.cb.requestStartCamera?.(this.dominantHand);
      if (!this.active) return false;
      if (session) {
        this.cameraRunning = true;
        this.previewSessionId = session;
        this._attachCameraPreview(session);
        if (this.stepPhase === "practicing") {
          await this._syncBackendForCurrentStep();
        }
      }
      return Boolean(session);
    } catch (err) {
      this.cameraError = err?.message || "Chưa mở được camera. Hãy kiểm tra webcam rồi thử lại.";
      return false;
    } finally {
      this.cameraStarting = false;
      this._syncCameraChrome();
    }
  }

  _attachCameraPreview(sessionId) {
    const img = this._el("simCameraPreview");
    const canvas = this._el("simCameraCanvas");
    const empty = this._el("simCameraEmpty");
    const engine = this.cb.getCameraEngine?.() || "local";
    if (sessionId && this.cameraRunning) {
      if (engine === "browser") {
        if (img) {
          img.removeAttribute("src");
          img.hidden = true;
        }
        if (canvas) canvas.hidden = false;
      } else {
        if (canvas) canvas.hidden = true;
        if (img) {
          const targetSrc = `/api/camera/${sessionId}/preview`;
          if (img.getAttribute("src") !== targetSrc) {
            img.src = targetSrc;
          }
          img.hidden = false;
        }
      }
      if (empty) empty.hidden = true;
    } else {
      if (img) {
        img.removeAttribute("src");
        img.hidden = true;
      }
      if (canvas) canvas.hidden = true;
      if (empty) empty.hidden = false;
    }
    this._syncCameraChrome();
  }

  _syncCameraChrome() {
    const pill = this._el("simCameraStatusPill");
    const startBtn = this._el("simStartCameraBtn");
    const errEl = this._el("simCameraErrorText");
    const empty = this._el("simCameraEmpty");
    const img = this._el("simCameraPreview");
    const canvas = this._el("simCameraCanvas");
    const engine = this.cb.getCameraEngine?.() || "local";

    if (pill) {
      if (this.cameraStarting) {
        pill.textContent = "Đang bật Camera…";
        pill.className = "sim-cam-pill is-starting";
      } else if (this.cameraRunning) {
        pill.textContent = this.handCount > 0
          ? `● Đã thấy ${this.dominantHand === "left" ? "tay trái" : "tay phải"}`
          : "● Camera bật · Đưa tay vào khung hình";
        pill.className = `sim-cam-pill ${this.handCount > 0 ? "is-detected" : "is-live"}`;
      } else {
        pill.textContent = "Camera chưa bật";
        pill.className = "sim-cam-pill";
      }
    }
    if (startBtn) {
      startBtn.hidden = this.cameraRunning;
      startBtn.disabled = this.cameraStarting;
      startBtn.textContent = this.cameraStarting ? "Đang bật…" : "🎥 Bật Camera";
    }
    if (errEl) {
      errEl.textContent = this.cameraError || "";
      errEl.hidden = !this.cameraError;
    }
    const showLive = this.cameraRunning && Boolean(this.previewSessionId);
    if (empty) empty.hidden = showLive;
    if (img) img.hidden = !(showLive && engine !== "browser");
    if (canvas) canvas.hidden = !(showLive && engine === "browser");
    this._syncCameraGuidanceText();
  }

  _syncCameraGuidanceText() {
    const handTxt = this.dominantHand === "left" ? "tay trái" : "tay phải";
    const tip = this._el("simCameraEmptyHint");
    if (tip) {
      tip.textContent = `Bật camera để hệ thống nhìn theo ${handTxt} của bạn và phản hồi trực tiếp từng bước.`;
    }
  }

  _showScreen(name) {
    this.screen = name;
    const welcome = this._el("simWelcomeScreen");
    const practice = this._el("simPracticeScreen");
    const done = this._el("simDoneScreen");
    if (welcome) welcome.hidden = name !== "welcome";
    if (practice) practice.hidden = name !== "practice";
    if (done) done.hidden = name !== "done";
  }

  _renderScenarioNav() {
    const nav = this._el("simScenarioNav");
    if (!nav) return;
    const pills = SIM_SCENARIOS.map((sc, idx) => {
      const done = this.completedScenarios.has(sc.id);
      const active = this.screen === "practice" && idx === this.scenarioIndex;
      const btn = createEl("button", `sim-nav-pill${active ? " is-active" : ""}${done ? " is-done" : ""}`);
      btn.type = "button";
      btn.dataset.simScenario = sc.id;
      const num = createEl("span", "sim-nav-num", done ? "✓" : sc.number);
      const lbl = createEl("span", "sim-nav-label", sc.shortTitle);
      btn.append(num, lbl);
      btn.addEventListener("click", async () => {
        if (this.screen !== "practice") {
          this._welcomeStage?.stop();
          this._showScreen("practice");
          if (!this.cameraRunning) await this._ensureCamera();
        }
        await this._enterStep(idx, 0, {phase: "briefing", clearDone: true});
      });
      return btn;
    });
    nav.replaceChildren(...pills);
  }

  async _syncBackendForCurrentStep() {
    if (!this.cameraRunning) return;
    const step = this.currentStep;
    const targetMode = step.requiredMode || "read";
    const targetLocked = Boolean(step.requiredLocked);
    // Ensure mode is applied while unlocked first so lock gate works properly
    await this.cb.requestSetLock?.(false);
    await this.cb.requestSetMode?.(targetMode);
    if (targetLocked) {
      await this.cb.requestSetLock?.(true);
    }
  }

  async _enterStep(scenarioIdx, stepIdx, {phase = "briefing", clearDone = false} = {}) {
    this._clearTimers();
    stopVoiceSample();
    this.scenarioIndex = clamp(scenarioIdx, 0, SIM_SCENARIOS.length - 1);
    const sc = this.currentScenario;
    this.stepIndex = clamp(stepIdx, 0, sc.steps.length - 1);
    this.stepPhase = phase;
    this._lastSuccessText = "";

    if (clearDone) {
      if (stepIdx === 0) {
        for (const st of sc.steps) this.completedSteps.delete(st.id);
        this.completedScenarios.delete(sc.id);
      } else {
        this.completedSteps.delete(this.currentStep.id);
      }
    }

    this._initSandboxStateForStep(sc.id, this.currentStep.id);
    this._renderScenarioNav();
    this._renderMissionHeader();
    this._renderSandboxDom();
    this._syncStepPhasePanels();
    this._updateDwellOverlay(0, "");
    this._syncFooter();

    if (this.stepPhase === "practicing") {
      await this._syncBackendForCurrentStep();
      if (this.currentStep.id === "scroll_brake") this._startBrakeWatcher();
    }
  }

  async confirmBriefing() {
    if (!this.active || this.screen !== "practice") return;
    stopVoiceSample();
    this.stepPhase = "practicing";
    this._initSandboxStateForStep(this.currentScenario.id, this.currentStep.id);
    this._renderMissionHeader();
    this._renderSandboxDom();
    this._syncStepPhasePanels();
    this._syncFooter();
    await this._syncBackendForCurrentStep();
    if (this.currentStep.id === "scroll_brake") this._startBrakeWatcher();
  }

  _initSandboxStateForStep(scenarioId, stepId) {
    if (scenarioId === "scroll") {
      const isBrake = stepId === "scroll_brake";
      this._sandboxState = {
        scrollPx: isBrake ? 70 : 0,
        maxScrollPx: 460,
        targetMin: 155,
        targetMax: 315,
        totalMoved: 0,
        brakeArmed: false,
        brakeMovePx: 0,
        lastScrollAt: 0,
        braked: false,
      };
    } else if (scenarioId === "swipe") {
      this._sandboxState = {
        slideIndex: stepId === "swipe_prev" ? 1 : 0,
        totalSlides: 3,
      };
    } else if (scenarioId === "highlight") {
      const inNote = stepId === "hl_draw" || stepId === "hl_exit";
      const sampleStroke = stepId === "hl_exit" ? [[[0.14, 0.48], [0.74, 0.48]]] : [];
      this._sandboxState = {
        mode: inNote ? "note" : "read",
        cursorX: 0.5,
        cursorY: 0.48,
        cursorVisible: false,
        drawing: false,
        strokes: sampleStroke,
        activeStroke: null,
        coveredMinX: 1,
        coveredMaxX: 0,
        coveragePct: stepId === "hl_exit" ? 100 : 0,
      };
    } else if (scenarioId === "lock") {
      this._sandboxState = {
        locked: stepId === "lock_off",
        lockedAt: 0,
        wavedWhileLocked: false,
      };
    } else if (scenarioId === "voice") {
      this._sandboxState = {
        micState: "stopped",
        micOpened: stepId === "voice_speak",
        transcript: "",
        lastCommandLabel: "",
        docPage: 1,
        zoomPct: 100,
        summaryOpen: false,
      };
    }
  }

  _syncStepPhasePanels() {
    const sc = this.currentScenario;
    const step = this.currentStep;
    const isBriefing = this.stepPhase === "briefing";
    const isPracticing = this.stepPhase === "practicing";
    const isCompleted = this.stepPhase === "completed";

    const briefPanel = this._el("simBriefingPanel");
    const sandbox = this._el("simSandboxStage");
    const successBar = this._el("simStepSuccessBar");
    const refCard = this._el("simRefCard");
    const missionPrompt = this._el("simMissionPrompt");
    const missionHint = this._el("simMissionHint");

    if (briefPanel) briefPanel.hidden = !isBriefing;
    if (sandbox) sandbox.hidden = isBriefing;
    if (successBar) successBar.hidden = !isCompleted;
    if (refCard) refCard.hidden = isBriefing;
    if (missionPrompt) missionPrompt.hidden = isBriefing;
    if (missionHint) missionHint.hidden = isBriefing;

    if (isBriefing) {
      if (this._el("simBriefingBadge")) {
        this._el("simBriefingBadge").textContent = `HƯỚNG DẪN · KỊCH BẢN ${sc.number} · BƯỚC ${this.stepIndex + 1} / ${sc.steps.length}`;
      }
      if (this._el("simBriefingTitle")) this._el("simBriefingTitle").textContent = step.briefTitle || step.label;
      if (this._el("simBriefingPrompt")) this._el("simBriefingPrompt").textContent = step.prompt;
      if (this._el("simBriefingHint")) this._el("simBriefingHint").textContent = step.hint;
      const voiceBtn = this._el("simBriefingVoiceBtn");
      if (voiceBtn) {
        voiceBtn.hidden = !sc.voiceSampleText;
        voiceBtn.dataset.speaking = "0";
        voiceBtn.textContent = "🔊 Nghe đọc mẫu";
      }
      this._refStage?.stop();
      if (this._briefingStage) {
        this._briefingStage.setHand(this.dominantHand);
        this._briefingStage.setScenario(sc.id, {phaseIndex: step.demoPhase ?? 0, play: true});
        this._briefingStage.start();
      }
      this._setLiveFeedback("Xem kỹ hình động mẫu bên phải, rồi bấm «Đã hiểu · Bắt đầu thử» để thực hành.", "neutral");
    } else {
      this._briefingStage?.stop();
      if (this._refStage) {
        this._refStage.setHand(this.dominantHand);
        this._refStage.setScenario(sc.id, {phaseIndex: step.demoPhase ?? 0, play: true});
        this._refStage.start();
      }
      const refCap = this._el("simRefCaption");
      if (refCap) refCap.textContent = `MẪU ĐỘNG TÁC: ${step.label.toUpperCase()}`;

      if (isPracticing) {
        this._setLiveFeedback("Đang nhận diện trực tiếp — hãy làm theo động tác mẫu ngay bây giờ!", "active");
      } else if (isCompleted) {
        this._syncSuccessBar();
      }
    }
  }

  _syncSuccessBar() {
    const sc = this.currentScenario;
    const isLastStep = this.stepIndex >= sc.steps.length - 1;
    const isLastScenario = this.scenarioIndex >= SIM_SCENARIOS.length - 1;
    const titleEl = this._el("simSuccessTitle");
    const descEl = this._el("simSuccessDesc");
    const nextBtn = this._el("simSuccessNextBtn");

    if (titleEl) {
      titleEl.textContent = isLastStep
        ? `🎉 Hoàn thành Kịch bản ${sc.number}: ${sc.shortTitle}!`
        : `✓ Hoàn thành Bước ${this.stepIndex + 1} / ${sc.steps.length}!`;
    }
    if (descEl) {
      descEl.textContent = this._lastSuccessText || "Tuyệt vời! Bạn vừa thực hiện thao tác rất chuẩn xác.";
    }
    if (nextBtn) {
      if (!isLastStep) {
        const nextStep = sc.steps[this.stepIndex + 1];
        nextBtn.textContent = `Xem hướng dẫn Bước ${this.stepIndex + 2}: ${nextStep.label.replace(/^\d+\.\s*/, "")} →`;
      } else if (!isLastScenario) {
        const nextSc = SIM_SCENARIOS[this.scenarioIndex + 1];
        nextBtn.textContent = `Sang Kịch bản ${nextSc.number}: ${nextSc.shortTitle} →`;
      } else {
        nextBtn.textContent = "Xem tổng kết & Bắt đầu dùng thật ✓";
      }
    }
  }

  _renderMissionHeader() {
    const sc = this.currentScenario;
    const step = this.currentStep;

    const badge = this._el("simMissionBadge");
    if (badge) {
      const phaseTag = this.stepPhase === "briefing"
        ? "XEM HƯỚNG DẪN"
        : this.stepPhase === "completed"
          ? "ĐÃ HOÀN THÀNH ✓"
          : "ĐANG THỰC HÀNH";
      badge.textContent = `KỊCH BẢN ${sc.number} / 05 · BƯỚC ${this.stepIndex + 1} / ${sc.steps.length} · ${phaseTag}`;
    }

    const title = this._el("simMissionTitle");
    if (title) title.textContent = sc.title;

    const prompt = this._el("simMissionPrompt");
    if (prompt) prompt.textContent = step.prompt;

    const hint = this._el("simMissionHint");
    if (hint) hint.textContent = step.hint;

    const checklist = this._el("simStepChecklist");
    if (checklist) {
      const items = sc.steps.map((st, idx) => {
        const done = this.completedSteps.has(st.id);
        const current = idx === this.stepIndex;
        const chip = createEl("button", `sim-step-chip${done ? " is-done" : ""}${current ? " is-current" : ""}`);
        chip.type = "button";
        chip.title = `Mở hướng dẫn ${st.label}`;
        const icon = createEl("span", "sim-step-icon", done ? "✓" : String(idx + 1));
        const txt = createEl("span", "", st.label.replace(/^\d+\.\s*/, ""));
        chip.append(icon, txt);
        chip.addEventListener("click", () => {
          this._enterStep(this.scenarioIndex, idx, {phase: "briefing", clearDone: false});
        });
        return chip;
      });
      checklist.replaceChildren(...items);
    }
  }

  _syncFooter() {
    const progress = this._el("simFooterProgress");
    if (progress) {
      progress.textContent = `Đã làm chủ ${this.completedScenarios.size} / ${SIM_SCENARIOS.length} kịch bản`;
    }
    const isBriefing = this.stepPhase === "briefing";
    const isCompleted = this.stepPhase === "completed";
    const reopenBtn = this._el("simReopenBriefingBtn");
    const resetBtn = this._el("simResetStepBtn");
    const skipBtn = this._el("simSkipStepBtn");
    const nextBtn = this._el("simNextScenarioBtn");

    if (reopenBtn) reopenBtn.hidden = isBriefing;
    if (resetBtn) resetBtn.hidden = isBriefing;
    if (skipBtn) {
      skipBtn.hidden = isCompleted;
      skipBtn.textContent = this.stepIndex < this.currentScenario.steps.length - 1
        ? "Bỏ qua bước này →"
        : "Bỏ qua kịch bản →";
    }
    if (nextBtn) {
      nextBtn.hidden = !isCompleted;
      const isLastStep = this.stepIndex >= this.currentScenario.steps.length - 1;
      const isLastScenario = this.scenarioIndex >= SIM_SCENARIOS.length - 1;
      nextBtn.textContent = !isLastStep
        ? `Sang Bước ${this.stepIndex + 2} →`
        : !isLastScenario
          ? `Sang Kịch bản ${this.scenarioIndex + 2} →`
          : "Hoàn tất hướng dẫn ✓";
    }
  }

  _setLiveFeedback(text, tone = "neutral") {
    const el = this._el("simLiveFeedback");
    if (!el) return;
    el.textContent = text;
    el.className = `sim-live-feedback is-${tone}`;
  }

  _updateDwellOverlay(progress = 0, label = "") {
    const wrap = this._el("simDwellOverlay");
    const fill = this._el("simDwellFill");
    const text = this._el("simDwellLabel");
    if (!wrap) return;
    const pct = Math.round(clamp(progress, 0, 1) * 100);
    if (pct <= 0) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    if (fill) fill.style.width = `${pct}%`;
    if (text) text.textContent = `${label} (${pct}%)`;
  }

  // ============================================================================
  // Interactive Sandbox Renderers (Real-time visual feedback per scenario)
  // ============================================================================
  _renderSandboxDom() {
    const host = this._el("simSandboxStage");
    if (!host) return;
    const id = this.currentScenario.id;
    host.dataset.simScenario = id;

    if (id === "scroll") {
      host.innerHTML = `
        <div class="sim-doc-chrome">
          <span>Tài liệu thực hành · Cuộn mượt 2 ngón</span>
          <span class="sim-doc-pill" id="simScrollStatus">Sẵn sàng cuộn</span>
        </div>
        <div class="sim-scroll-viewport" id="simScrollViewport">
          <div class="sim-scroll-content" id="simScrollContent">
            <div class="sim-doc-block">
              <div class="sim-doc-tag">PHẦN 1 · MỞ ĐẦU</div>
              <h4>Đọc tài liệu không cần chạm chuột</h4>
              <p>Để ngang bàn tay, chập sát ngón Trỏ và ngón Giữa như mũi tên rồi kéo nhẹ tay lên phía trên để trang tài liệu trôi xuống thật mượt.</p>
            </div>
            <div class="sim-doc-block sim-scroll-target" id="simScrollTarget">
              <div class="sim-doc-tag is-target">🎯 ĐÍCH ĐẾN · ĐOẠN CẦN ĐỌC</div>
              <h4>Điểm dừng hoàn hảo!</h4>
              <p>Khi đoạn này nằm gọn giữa khung hình, bạn có thể tách nhẹ 2 ngón thành hình chữ V để phanh trang đứng yên ngay tại đây.</p>
              <div class="sim-target-badge" id="simScrollTargetBadge">Đẩy tay lên để cuộn tới khung này</div>
            </div>
            <div class="sim-doc-block">
              <div class="sim-doc-tag">PHẦN 3 · TRẢI NGHIỆM</div>
              <h4>Đọc thoải mái trên bàn hoặc khi thuyết trình</h4>
              <p>Càng đẩy tay nhẹ nhàng, trang trượt càng êm. Bạn luôn có thể kéo ngược xuống để xem lại đoạn phía trên.</p>
            </div>
            <div class="sim-doc-block">
              <div class="sim-doc-tag">PHẦN 4 · MẸO NHANH</div>
              <h4>Tách chữ V hoặc xòe bàn tay là dừng tức thì</h4>
              <p>Cơ chế phanh nhanh giúp trang đứng đúng đoạn mắt bạn đang nhìn mà không bị trôi quá đà.</p>
            </div>
          </div>
          <div class="sim-scroll-rail"><div class="sim-scroll-thumb" id="simScrollThumb"></div></div>
        </div>
      `;
      this._updateScrollSandbox();
    } else if (id === "swipe") {
      host.innerHTML = `
        <div class="sim-doc-chrome">
          <span>Bài thuyết trình mẫu · Quẹt ngang chuyển trang</span>
          <span class="sim-doc-pill" id="simSwipeCounter">Slide 1 / 3</span>
        </div>
        <div class="sim-slide-viewport">
          <div class="sim-slide-track" id="simSlideTrack">
            <article class="sim-slide-card is-s1">
              <span class="sim-slide-kicker">SLIDE 01 / 03</span>
              <h3>Chào mừng đến bài thuyết trình</h3>
              <p>Xòe rộng cả 5 ngón tay rồi quẹt ngang dứt khoát từ <strong>Phải sang Trái</strong> để lật sang Slide 2.</p>
              <div class="sim-slide-arrow-cue">← Quẹt từ Phải sang Trái (Slide tiếp)</div>
            </article>
            <article class="sim-slide-card is-s2">
              <span class="sim-slide-kicker">SLIDE 02 / 03</span>
              <h3>Tuyệt vời — Đang ở Slide 2!</h3>
              <p>Xòe rộng cả 5 ngón tay rồi quẹt ngang dứt khoát từ <strong>Trái sang Phải</strong> để quay về Slide 1.</p>
              <div class="sim-slide-arrow-cue is-right">Quẹt từ Trái sang Phải (Slide trước) →</div>
            </article>
            <article class="sim-slide-card is-s3">
              <span class="sim-slide-kicker">SLIDE 03 / 03</span>
              <h3>Slide 3 · Quẹt Trái → Phải để lùi</h3>
              <p>Bạn có thể lật tới hoặc lùi thoải mái giống như lật từng trang sách trước mặt.</p>
            </article>
          </div>
        </div>
        <div class="sim-slide-dots" id="simSlideDots">
          <span class="is-active"></span><span></span><span></span>
        </div>
      `;
      this._updateSwipeSandbox();
    } else if (id === "highlight") {
      host.innerHTML = `
        <div class="sim-doc-chrome">
          <span>Trang ghi chú mẫu · Tô sáng thẳng dòng</span>
          <span class="sim-doc-pill" id="simHlModePill">Chế độ Đọc</span>
        </div>
        <div class="sim-hl-stage" id="simHlStage">
          <div class="sim-hl-paper" id="simHlPaper">
            <p class="sim-hl-muted">Khi giảng bài hoặc ôn thi, bạn có thể đánh dấu ngay ý quan trọng mà không cần chạm chuột.</p>
            <div class="sim-hl-target-line" id="simHlTargetLine">
              Tương tác tự nhiên giúp bạn tập trung trọn vẹn vào nội dung bài giảng.
            </div>
            <p class="sim-hl-muted">Hệ thống tự nắn nét tô thẳng hàng và giữ nguyên bản PDF gốc không bị hỏng.</p>
            <canvas class="sim-hl-canvas" id="simHlCanvas"></canvas>
            <div class="sim-hl-cursor" id="simHlCursor" hidden></div>
          </div>
          <div class="sim-hl-meter">
            <span>Tiến độ tô dòng mẫu</span>
            <div class="sim-hl-meter-bar"><div class="sim-hl-meter-fill" id="simHlMeterFill"></div></div>
            <strong id="simHlMeterPct">0%</strong>
          </div>
        </div>
      `;
      this._updateHighlightSandbox();
    } else if (id === "lock") {
      host.innerHTML = `
        <div class="sim-doc-chrome">
          <span>Bảo vệ màn hình khi thuyết trình</span>
          <span class="sim-doc-pill" id="simLockStatusPill">🔓 ĐANG MỞ</span>
        </div>
        <div class="sim-lock-stage" id="simLockStage">
          <div class="sim-lock-paper">
            <div class="sim-lock-lines"><span></span><span></span><span></span><span></span></div>
            <div class="sim-lock-shield" id="simLockShield">
              <div class="sim-lock-icon" id="simLockIcon">🔓</div>
              <strong id="simLockHeading">Đang mở điều khiển tay</strong>
              <p id="simLockDesc">Xòe bàn tay rồi nắm chặt thành nắm đấm giữ một nhịp cho vòng đỏ đầy để khóa trang.</p>
            </div>
          </div>
        </div>
      `;
      this._updateLockSandbox();
    } else if (id === "voice") {
      const sampleRows = SIM_VOICE_SAMPLES.map(s => `
        <div class="sim-voice-sample-chip">
          <strong>“${s.phrase}”</strong>
          <span>${s.effect}</span>
        </div>
      `).join("");
      host.innerHTML = `
        <div class="sim-doc-chrome">
          <span>Trợ lý giọng nói tiếng Việt</span>
          <span class="sim-doc-pill" id="simVoiceStatusPill">Chờ mở micro</span>
        </div>
        <div class="sim-voice-stage">
          <div class="sim-voice-top-row">
            <button type="button" class="button primary sim-voice-mic-btn" id="simVoiceMicBtn">🎙 Mở micro nói thử (Phím V)</button>
            <button type="button" class="button secondary sim-voice-tts-btn" id="simVoiceTtsBtn">🔊 Nghe đọc mẫu</button>
          </div>
          <div class="sim-voice-sub-box" id="simVoiceSubBox">
            <div class="sim-voice-sub-label" id="simVoiceSubLabel">Phụ đề trực tiếp</div>
            <div class="sim-voice-sub-text" id="simVoiceSubText">Tạo tay kiểu nghe điện thoại (hoặc bấm phím V) để bắt đầu nói lệnh…</div>
          </div>
          <div class="sim-voice-mini-doc" id="simVoiceMiniDoc">
            <div class="sim-voice-doc-page" id="simVoiceDocPage">
              <span class="sim-doc-tag" id="simVoicePageBadge">TRANG 1 / 3 · TỶ LỆ 100%</span>
              <h4 id="simVoicePageTitle">Bài giảng tương tác tự nhiên</h4>
              <p id="simVoicePageBody">Hãy đọc thử một lệnh mẫu bên dưới — màn hình này sẽ phản hồi ngay lập tức theo lời bạn nói.</p>
            </div>
            <div class="sim-voice-summary-card" id="simVoiceSummaryCard" hidden>
              <strong>✓ Tóm tắt ý chính trang này</strong>
              <ul>
                <li>Học qua thao tác trực tiếp giúp ghi nhớ nhanh hơn.</li>
                <li>Mở đầu bằng “Hệ thống” để tránh nhận nhầm khi giảng bài.</li>
              </ul>
            </div>
          </div>
          <div class="sim-voice-samples">${sampleRows}</div>
        </div>
      `;
      this._el("simVoiceMicBtn")?.addEventListener("click", () => {
        if (this.stepPhase !== "practicing") return;
        this.cb.requestTriggerVoice?.();
        this._markVoiceMicOpened();
      });
      this._bindTtsButton(this._el("simVoiceTtsBtn"));
      this._updateVoiceSandbox();
    }
  }

  _updateScrollSandbox() {
    const st = this._sandboxState;
    const content = this._el("simScrollContent");
    const thumb = this._el("simScrollThumb");
    const target = this._el("simScrollTarget");
    const badge = this._el("simScrollTargetBadge");
    const pill = this._el("simScrollStatus");
    if (content) content.style.transform = `translateY(${-Math.round(st.scrollPx)}px)`;
    if (thumb) {
      const ratio = st.maxScrollPx > 0 ? st.scrollPx / st.maxScrollPx : 0;
      thumb.style.transform = `translateY(${Math.round(ratio * 180)}px)`;
    }
    const inTarget = st.scrollPx >= st.targetMin && st.scrollPx <= st.targetMax;
    target?.classList.toggle("is-reached", inTarget || this.completedSteps.has("scroll_move"));
    target?.classList.toggle("is-braked", Boolean(st.braked));
    if (badge) {
      if (st.braked) badge.textContent = "✓ Đã phanh dừng chuẩn xác!";
      else if (this.currentStep.id === "scroll_brake") {
        badge.textContent = st.brakeArmed
          ? "Trang đang trôi — Tách 2 ngón chữ V ngay để phanh!"
          : "Đẩy nhẹ 2 ngón 1 nhịp cho trang trôi, rồi tách chữ V";
      } else {
        badge.textContent = "Đẩy tay lên để cuộn tới khung này";
      }
    }
    if (pill) {
      if (st.braked) pill.textContent = "Đã phanh dừng ✓";
      else if (st.totalMoved > 10 || st.brakeMovePx > 6) pill.textContent = "Đang cuộn mượt…";
      else pill.textContent = "Sẵn sàng cuộn";
    }
  }

  _updateSwipeSandbox() {
    const st = this._sandboxState;
    const track = this._el("simSlideTrack");
    const counter = this._el("simSwipeCounter");
    const dots = this._el("simSlideDots");
    if (track) track.style.transform = `translateX(${-st.slideIndex * 100}%)`;
    if (counter) counter.textContent = `Slide ${st.slideIndex + 1} / ${st.totalSlides}`;
    if (dots) {
      [...dots.children].forEach((d, idx) => d.classList.toggle("is-active", idx === st.slideIndex));
    }
  }

  _updateHighlightSandbox() {
    const st = this._sandboxState;
    const pill = this._el("simHlModePill");
    const paper = this._el("simHlPaper");
    const cursor = this._el("simHlCursor");
    const fill = this._el("simHlMeterFill");
    const pct = this._el("simHlMeterPct");
    const isHl = st.mode === "note";

    if (pill) {
      pill.textContent = isHl ? "🖍 ĐANG BẬT HIGHLIGHT" : "Chế độ Đọc";
      pill.classList.toggle("is-highlight", isHl);
    }
    paper?.classList.toggle("is-highlight-active", isHl);
    if (fill) fill.style.width = `${Math.round(st.coveragePct)}%`;
    if (pct) pct.textContent = `${Math.round(st.coveragePct)}%`;

    if (cursor && paper) {
      cursor.hidden = !(isHl && st.cursorVisible);
      cursor.style.left = `${(st.cursorX * 100).toFixed(1)}%`;
      cursor.style.top = `${(st.cursorY * 100).toFixed(1)}%`;
      cursor.classList.toggle("is-drawing", Boolean(st.drawing));
    }

    const canvas = this._el("simHlCanvas");
    if (canvas && paper) {
      const rect = paper.getBoundingClientRect();
      const cw = Math.max(240, Math.round(rect.width || 460));
      const ch = Math.max(140, Math.round(rect.height || 180));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, cw, ch);
        const all = st.activeStroke ? [...st.strokes, st.activeStroke] : st.strokes;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(250, 204, 21, 0.56)";
        ctx.lineWidth = 22;
        for (const pts of all) {
          if (!pts || pts.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(pts[0][0] * cw, pts[0][1] * ch);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i][0] * cw, pts[i][1] * ch);
          }
          ctx.stroke();
        }
      }
    }
  }

  _updateLockSandbox() {
    const st = this._sandboxState;
    const stage = this._el("simLockStage");
    const pill = this._el("simLockStatusPill");
    const icon = this._el("simLockIcon");
    const head = this._el("simLockHeading");
    const desc = this._el("simLockDesc");
    stage?.classList.toggle("is-locked", Boolean(st.locked));
    if (pill) {
      pill.textContent = st.locked ? "🔒 ĐÃ KHÓA AN TOÀN" : "🔓 ĐANG MỞ";
      pill.classList.toggle("is-locked", Boolean(st.locked));
    }
    if (icon) icon.textContent = st.locked ? "🔒" : "🔓";
    if (head) head.textContent = st.locked ? "Trang đang được khóa an toàn" : "Đang mở điều khiển tay";
    if (desc) {
      desc.textContent = st.locked
        ? "Trang đang đứng im an toàn! Xòe rộng bàn tay 1 nhịp rồi nắm đấm lại để Mở khóa."
        : "Xòe bàn tay rồi nắm chặt thành nắm đấm giữ một nhịp cho vòng đỏ đầy để Khóa trang.";
    }
  }

  _updateVoiceSandbox() {
    const st = this._sandboxState;
    const pill = this._el("simVoiceStatusPill");
    const subLabel = this._el("simVoiceSubLabel");
    const subText = this._el("simVoiceSubText");
    const subBox = this._el("simVoiceSubBox");
    const pageBadge = this._el("simVoicePageBadge");
    const pageTitle = this._el("simVoicePageTitle");
    const pageBody = this._el("simVoicePageBody");
    const summaryCard = this._el("simVoiceSummaryCard");
    const micBtn = this._el("simVoiceMicBtn");

    const listening = ["listening", "speaking", "transcribing"].includes(st.micState);
    if (pill) {
      pill.textContent = listening ? "🎙 Đang nghe…" : st.micOpened ? "Micro sẵn sàng" : "Chờ mở micro";
      pill.classList.toggle("is-listening", listening);
    }
    if (micBtn) {
      micBtn.textContent = listening ? "🎙 Đang nghe giọng bạn…" : "🎙 Mở micro nói thử (Phím V)";
    }
    subBox?.classList.toggle("is-listening", listening);
    if (subLabel) {
      subLabel.textContent = st.lastCommandLabel || (listening ? "Đang nghe giọng bạn — hãy nói “Hệ thống …”" : "Phụ đề trực tiếp");
    }
    if (subText) {
      subText.textContent = st.transcript || (listening ? "Hãy đọc thử: “Hệ thống sang trang 2”" : "Tạo tay kiểu nghe điện thoại (hoặc bấm phím V) để bắt đầu nói lệnh…");
    }
    if (pageBadge) pageBadge.textContent = `TRANG ${st.docPage} / 3 · TỶ LỆ ${st.zoomPct}%`;
    if (pageTitle) {
      pageTitle.textContent = st.docPage === 2
        ? "Trang 2 · Đã chuyển trang bằng giọng nói!"
        : st.docPage === 3
          ? "Trang 3 · Phản hồi giọng nói chính xác!"
          : "Bài giảng tương tác tự nhiên";
    }
    if (pageBody) {
      pageBody.textContent = st.docPage > 1
        ? "Màn hình đã tự nhảy trang ngay sau khi bạn nói lệnh “Hệ thống”!"
        : "Hãy đọc thử một lệnh mẫu bên dưới — màn hình này sẽ phản hồi ngay lập tức theo lời bạn nói.";
    }
    if (summaryCard) summaryCard.hidden = !st.summaryOpen;
  }

  // ============================================================================
  // Step Completion & User-Paced Progression (NEVER auto-jumps!)
  // ============================================================================
  _completeCurrentStep(feedbackText) {
    const sc = this.currentScenario;
    const step = this.currentStep;
    if (!step || this.stepPhase !== "practicing") return;

    this._clearTimers();
    this.completedSteps.add(step.id);
    this.stepPhase = "completed";
    this._lastSuccessText = feedbackText;

    const isLastStep = this.stepIndex >= sc.steps.length - 1;
    const allDone = sc.steps.every(st => this.completedSteps.has(st.id));
    if (isLastStep || allDone) {
      this.completedScenarios.add(sc.id);
      this.cb.playChime?.("calibration");
    } else {
      this.cb.playChime?.("done");
    }

    this._renderScenarioNav();
    this._renderMissionHeader();
    this._syncStepPhasePanels();
    this._setLiveFeedback(`✓ ${feedbackText}`, "success");
    this._syncFooter();
  }

  async _goNextStepOrScenario() {
    this._clearTimers();
    const sc = this.currentScenario;
    if (this.stepIndex < sc.steps.length - 1) {
      await this._enterStep(this.scenarioIndex, this.stepIndex + 1, {phase: "briefing", clearDone: false});
      return;
    }
    if (this.scenarioIndex < SIM_SCENARIOS.length - 1) {
      await this._enterStep(this.scenarioIndex + 1, 0, {phase: "briefing", clearDone: true});
    } else {
      this._showDoneScreen();
    }
  }

  _showDoneScreen() {
    this._clearTimers();
    stopVoiceSample();
    this._refStage?.stop();
    this._briefingStage?.stop();
    this._showScreen("done");
    this._renderScenarioNav();
    const list = this._el("simDoneChecklist");
    if (list) {
      const chips = SIM_SCENARIOS.map(sc => {
        const ok = this.completedScenarios.has(sc.id);
        const item = createEl("div", `sim-done-item${ok ? " is-done" : ""}`);
        item.append(
          createEl("span", "sim-done-mark", ok ? "✓" : "•"),
          createEl("span", "", `${sc.number}. ${sc.shortTitle}`)
        );
        return item;
      });
      list.replaceChildren(...chips);
    }
  }

  _startBrakeWatcher() {
    clearInterval(this._brakeCheckTimer);
    this._brakeCheckTimer = setInterval(() => {
      if (
        !this.active
        || this.screen !== "practice"
        || this.stepPhase !== "practicing"
        || this.currentStep.id !== "scroll_brake"
      ) {
        clearInterval(this._brakeCheckTimer);
        this._brakeCheckTimer = null;
        return;
      }
      const st = this._sandboxState;
      // CRITICAL: Require real active scroll motion FIRST so sitting still NEVER auto-completes Step 2!
      if (!st.brakeArmed) return;
      const idleMs = Date.now() - (st.lastScrollAt || 0);
      if (idleMs >= 650 && !st.braked) {
        st.braked = true;
        this._updateScrollSandbox();
        this._completeCurrentStep("Bạn vừa cuộn và tách chữ V phanh dừng tài liệu cực gọn!");
      }
    }, 120);
  }

  // ============================================================================
  // Real-time Event Handlers (Strictly gated on stepPhase === "practicing"!)
  // ============================================================================
  handleCameraStatus(data) {
    if (!this.active) return;
    const prevRunning = this.cameraRunning;
    this.cameraRunning = data?.state === "running";
    this.handCount = this.cameraRunning ? Number(data?.hand_count || 0) : 0;
    if (data?.state === "error" && data?.error) {
      this.cameraError = data.error;
    } else if (this.cameraRunning) {
      this.cameraError = "";
    }
    if (this.cameraRunning && !prevRunning && this.previewSessionId) {
      this._attachCameraPreview(this.previewSessionId);
    } else {
      this._syncCameraChrome();
    }
  }

  handleScroll(data) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    const sc = this.currentScenario;

    if (sc.id === "lock" && this._sandboxState.locked) {
      this._sandboxState.wavedWhileLocked = true;
      this._setLiveFeedback("Trang đang khóa nên hoàn toàn đứng yên!", "neutral");
      return;
    }
    if (sc.id !== "scroll") return;

    const delta = Number(data?.scroll_delta || 0);
    if (!Number.isFinite(delta)) return;
    const st = this._sandboxState;

    if (Math.abs(delta) > 0.35) {
      const moved = Math.abs(delta * 0.55);
      st.lastScrollAt = Date.now();
      st.scrollPx = clamp(st.scrollPx - delta * 0.55, 0, st.maxScrollPx);
      st.totalMoved += moved;

      if (this.currentStep.id === "scroll_move") {
        this._updateScrollSandbox();
        this._setLiveFeedback(
          delta < 0 ? "Đang đẩy lên — tài liệu trôi xuống rất mượt!" : "Đang kéo xuống — tài liệu trôi ngược lên!",
          "active"
        );
        const reached = (st.scrollPx >= st.targetMin && st.scrollPx <= st.targetMax + 45) || st.totalMoved >= 175;
        if (reached) {
          st.scrollPx = clamp(st.scrollPx, st.targetMin + 10, st.targetMax - 15);
          this._updateScrollSandbox();
          this._completeCurrentStep("Tuyệt vời! Bạn đã lướt tới đúng đoạn mục tiêu.");
        }
      } else if (this.currentStep.id === "scroll_brake") {
        st.brakeMovePx += moved;
        if (st.brakeMovePx >= 22) {
          st.brakeArmed = true;
          this._setLiveFeedback("Trang đang trôi — giờ tách 2 ngón chữ V (hoặc xòe tay) để phanh đứng ngay!", "active");
        } else {
          this._setLiveFeedback("Đẩy nhẹ thêm chút nữa cho trang trôi rồi tách chữ V nhé…", "active");
        }
        this._updateScrollSandbox();
      }
    }
  }

  handleGesture(event) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    const sc = this.currentScenario;
    if (sc.id !== "swipe") return;

    const gesture = event?.gesture;
    const st = this._sandboxState;
    // Natural page-turn direction: SWIPE_LEFT (Phải → Trái) = Next Slide; SWIPE_RIGHT (Trái → Phải) = Previous Slide
    if (gesture === "SWIPE_LEFT") {
      st.slideIndex = clamp(st.slideIndex + 1, 0, st.totalSlides - 1);
      this.cb.playChime?.("page");
      this._updateSwipeSandbox();
      if (this.currentStep.id === "swipe_next") {
        this._completeCurrentStep("Chuẩn xác! Quẹt từ Phải sang Trái đã lật sang Slide 2.");
      } else {
        this._setLiveFeedback("Bạn vừa quẹt Phải → Trái (lên Slide tiếp). Giờ thử quẹt ngược từ Trái sang Phải nhé!", "active");
      }
    } else if (gesture === "SWIPE_RIGHT") {
      st.slideIndex = clamp(st.slideIndex - 1, 0, st.totalSlides - 1);
      this.cb.playChime?.("page");
      this._updateSwipeSandbox();
      if (this.currentStep.id === "swipe_prev") {
        this._completeCurrentStep("Xuất sắc! Quẹt từ Trái sang Phải đã quay lại Slide 1.");
      } else {
        this._setLiveFeedback("Bạn vừa quẹt Trái → Phải. Hãy thử quẹt từ Phải sang Trái để lật sang Slide 2 nhé!", "active");
      }
    }
  }

  handleMeta(data) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    const sc = this.currentScenario;

    if (data?.action === "DWELL" && data.dwell_gesture && data.dwell_progress > 0) {
      let label = "Đang giữ tư thế…";
      if (data.dwell_gesture === "THUMBS_UP" || data.dwell_gesture === "THUMB_UP") {
        label = this._sandboxState.mode === "note" ? "Giữ ngón Cái → Về chế độ Đọc" : "Giữ ngón Cái → Bật Highlight";
      } else if (data.dwell_gesture === "FIST") {
        label = this._sandboxState.locked ? "Giữ nắm đấm → Mở khóa" : "Giữ nắm đấm → Khóa tay";
      } else if (data.dwell_gesture === "VOICE_CALL") {
        label = "Giữ dấu gọi điện → Mở micro";
      }
      this._updateDwellOverlay(data.dwell_progress, label);
      this._setLiveFeedback(`${label} — giữ yên thêm chút nữa…`, "active");
      return;
    }

    this._updateDwellOverlay(0, "");

    if (data?.action === "MODE_TO_HIGHLIGHT" && sc.id === "highlight") {
      this._sandboxState.mode = "note";
      this._updateHighlightSandbox();
      this.cb.playChime?.("mode");
      if (this.currentStep.id === "hl_enter") {
        this._completeCurrentStep("Đã bật chế độ Highlight vàng thành công!");
      }
    } else if (data?.action === "MODE_TO_READ" && sc.id === "highlight") {
      this._sandboxState.mode = "read";
      this._sandboxState.cursorVisible = false;
      this._sandboxState.drawing = false;
      this._updateHighlightSandbox();
      this.cb.playChime?.("mode");
      if (this.currentStep.id === "hl_exit") {
        this._completeCurrentStep("Hoàn hảo! Bạn đã thoát Highlight về chế độ Đọc.");
      }
    } else if (data?.action === "LOCK" && sc.id === "lock") {
      this._sandboxState.locked = true;
      this._sandboxState.lockedAt = Date.now();
      this._updateLockSandbox();
      this.cb.playChime?.("lock");
      if (this.currentStep.id === "lock_on") {
        this._completeCurrentStep("Đã khóa tay thành công! Trang giờ hoàn toàn đứng yên.");
      }
    } else if (data?.action === "UNLOCK" && sc.id === "lock") {
      this._sandboxState.locked = false;
      this._updateLockSandbox();
      this.cb.playChime?.("unlock");
      if (this.currentStep.id === "lock_off") {
        this._completeCurrentStep("Tuyệt vời! Bạn đã mở khóa điều khiển tay.");
      }
    } else if (data?.action === "VOICE_TRIGGER" && sc.id === "voice") {
      this.cb.playChime?.("voice_open");
      this.cb.requestTriggerVoice?.();
      this._markVoiceMicOpened();
    }
  }

  handleNote(sample) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    if (this.currentScenario.id !== "highlight") return;
    const st = this._sandboxState;
    if (st.mode !== "note") return;

    if (sample?.state === "lost" || !Number.isFinite(sample?.x) || !Number.isFinite(sample?.y)) {
      if (st.activeStroke && st.activeStroke.length > 1) st.strokes.push(st.activeStroke);
      st.activeStroke = null;
      st.cursorVisible = false;
      st.drawing = false;
      this._updateHighlightSandbox();
      return;
    }

    const nx = clamp(sample.x, 0.04, 0.96);
    let ny = clamp(sample.y, 0.08, 0.92);
    const onTargetBand = Math.abs(ny - 0.48) < 0.18;
    if (sample.state === "draw" && onTargetBand) {
      ny = 0.48;
    }

    st.cursorX = nx;
    st.cursorY = ny;
    st.cursorVisible = true;

    if (sample.state === "draw") {
      st.drawing = true;
      if (!st.activeStroke) st.activeStroke = [[nx, ny]];
      else st.activeStroke.push([nx, ny]);

      st.coveredMinX = Math.min(st.coveredMinX, nx);
      st.coveredMaxX = Math.max(st.coveredMaxX, nx);
      const span = Math.max(0, st.coveredMaxX - st.coveredMinX);
      st.coveragePct = clamp((span / 0.52) * 100, 0, 100);
      this._setLiveFeedback("Đang tô sáng — kéo ngang qua câu rồi thả 2 ngón ra để nhấc bút!", "active");
      this._updateHighlightSandbox();

      if (this.currentStep.id === "hl_draw" && st.coveragePct >= 75) {
        st.strokes.push(st.activeStroke);
        st.activeStroke = null;
        st.drawing = false;
        this._updateHighlightSandbox();
        this._completeCurrentStep("Nét Highlight thẳng tắp! Bạn làm quá chuẩn.");
      }
    } else {
      if (st.activeStroke && st.activeStroke.length > 1) {
        st.strokes.push(st.activeStroke);
      }
      st.activeStroke = null;
      st.drawing = false;
      this._updateHighlightSandbox();

      if (this.currentStep.id === "hl_draw" && st.coveragePct >= 42) {
        this._completeCurrentStep("Đã tô sáng và nhấc bút gọn gàng!");
      } else if (this.currentStep.id === "hl_draw") {
        this._setLiveFeedback("Con trỏ vàng đã sẵn sàng — chụm ngón Cái & Trỏ rồi kéo ngang!", "neutral");
      }
    }
  }

  _markVoiceMicOpened() {
    if (this.currentScenario.id !== "voice" || this.stepPhase !== "practicing") return;
    this._sandboxState.micOpened = true;
    this._updateVoiceSandbox();
    if (this.currentStep.id === "voice_open") {
      this._completeCurrentStep("Micro đã bật thành công! Giờ chuyển sang Bước 2 để đọc thử lệnh.");
    }
  }

  handleVoiceState(state) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    if (this.currentScenario.id !== "voice") return;
    this._sandboxState.micState = state || "stopped";
    if (["listening", "speaking"].includes(state)) {
      this._markVoiceMicOpened();
    }
    this._updateVoiceSandbox();
  }

  handleVoiceTranscript(res) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    if (this.currentScenario.id !== "voice") return;
    const st = this._sandboxState;
    if (res?.transcript) {
      st.transcript = `“${res.transcript}”`;
    }
    if (res?.interim) {
      st.lastCommandLabel = "Đang nghe bạn nói…";
    } else if (res?.matched) {
      st.lastCommandLabel = res.corrected ? "✓ Đã hiểu & tự sửa lệnh!" : "✓ Đã nhận diện chính xác!";
    } else if (res?.reason === "missing_wake_word") {
      st.lastCommandLabel = "Thiếu từ mở đầu “Hệ thống”";
      this._setLiveFeedback("Gần đúng rồi! Nhớ nói “Hệ thống …” ở đầu câu rồi thử lại nhé.", "neutral");
    } else if (res?.reason) {
      st.lastCommandLabel = "Chưa rõ lệnh — thử đọc 1 câu mẫu bên dưới";
      this._setLiveFeedback("Thử đọc rõ: “Hệ thống sang trang 2” hoặc bấm phím V nói lại.", "neutral");
    }
    this._updateVoiceSandbox();
  }

  handleVoiceCommand(res) {
    if (!this.active || this.screen !== "practice" || this.stepPhase !== "practicing") return;
    if (this.currentScenario.id !== "voice") return;
    const act = res?.action;
    if (!act || act === "voice_retry" || act === "voice_cancel") return;

    const st = this._sandboxState;
    if (act === "goto_page" && res.page) {
      st.docPage = clamp(Number(res.page), 1, 3);
    } else if (act === "next_page") {
      st.docPage = clamp(st.docPage + 1, 1, 3);
    } else if (act === "prev_page") {
      st.docPage = clamp(st.docPage - 1, 1, 3);
    } else if (act === "summarize_page" || act === "open_summary") {
      st.summaryOpen = true;
    } else if (act === "zoom_in") {
      st.zoomPct = clamp(st.zoomPct + 25, 75, 175);
    } else if (act === "zoom_out") {
      st.zoomPct = clamp(st.zoomPct - 25, 75, 175);
    } else {
      st.docPage = 2;
    }

    st.lastCommandLabel = "✓ Đã thực thi lệnh từ giọng nói của bạn";
    this._updateVoiceSandbox();

    if (this.currentStep.id === "voice_speak") {
      this._completeCurrentStep("Xuất sắc! Trợ lý giọng nói đã hiểu và thực thi ngay.");
    }
  }
}
