import {PdfViewer} from "./pdf_viewer.js?v=hci-26";
import {CameraClient} from "./camera_client.js?v=hci-26";
import {ScrollRenderer} from "./scroll_renderer.js?v=hci-26";
import {AnnotationStore, exportAnnotatedPdf} from "./annotation_store.js?v=hci-26";
import {NoteController} from "./note_controller.js?v=hci-26";
import {VoiceController} from "./voice_controller.js?v=hci-26";
import {SummaryStore} from "./summary_store.js?v=hci-26";
import {AccountClient} from "./account_client.js?v=hci-26";
import {UiShell} from "./ui_shell.js?v=hci-26";
import {StudyClient, STUDY_TASKS, SUS_QUESTIONS, computeSusScore} from "./study_client.js?v=hci-26";
import {GestureSimulator} from "./gesture_simulator.js?v=hci-26";

const $ = id => document.getElementById(id);
const CAL_STORAGE_PREFIX = "gesture-calibration-v1";
const SUMMARY_DOCK_KEY = "gesture-summary-dock-v1";
const DOMINANT_HAND_KEY = "gesture-dominant-hand-v1";
const SOUND_MUTE_KEY = "gesture-sound-muted-v1";
const CAMERA_ENGINE_KEY = "hmi_camera_engine";

const DEFAULT_PREFS_CLIENT = {
  handedness: "right",
  scroll_gain: 3000,
  scroll_deadzone: 0.0012,
  swipe_min_dx: 0.58,
  pinch_on: 0.28,
  preset: "balanced",
  sound_enabled: true,
};

const GESTURE_PRESETS = {
  near_desk: {scroll_gain: 2400, scroll_deadzone: 0.0010, swipe_min_dx: 0.52, pinch_on: 0.28},
  balanced: {scroll_gain: 3000, scroll_deadzone: 0.0012, swipe_min_dx: 0.58, pinch_on: 0.28},
  far_stage: {scroll_gain: 4400, scroll_deadzone: 0.0014, swipe_min_dx: 0.48, pinch_on: 0.30},
  steady_hand: {scroll_gain: 2200, scroll_deadzone: 0.0028, swipe_min_dx: 0.78, pinch_on: 0.24},
};

const PRESET_DESCRIPTIONS = {
  near_desk: "Ngồi gần webcam: cuộn vừa phải, quẹt tay gọn, ít vọt trang.",
  balanced: "Phù hợp đa số buổi đọc tài liệu và thuyết trình thông thường.",
  far_stage: "Đứng thuyết trình xa webcam: tăng độ nhạy cuộn và nhận quẹt nhanh.",
  steady_hand: "Chống rung mạnh: lọc nhiễu rung tay tốt hơn khi cuộn hoặc chụm nét.",
  custom: "Thông số tùy chỉnh riêng theo thanh kéo bên dưới.",
};

const viewer = new PdfViewer($("pdfStage"), $("canvasHost"));
const account = new AccountClient();
let shell = null;
let simulator = null;
let savedWorkspaceScroll = 0;
let skipWorkspaceScrollRestore = false;
let importBusy = false, cameraBusy = false, serverReady = false, cameraState = "stopped", localCameraAvailable = true;
let previewSession = null;
let noteMode = false, locked = false, interactionBusy = false, exporting = false, interactionTicket = 0;
let selectedSummaryPage = null, summaryLayout = "right";
let currentUser = null, authMode = "login", authBusy = false, prefBusy = false;
let currentFileName = "", notesSyncTicket = 0, summarySyncTicket = 0, lastNotesPush = Promise.resolve();
let libraryDocuments = [], openedFromLibrary = false, progressTimer = null;
let hasUnsavedChanges = false, savingChanges = false, lastSavedPagesSnapshot = {};
let pendingConfirmResolver = null;
let pageChangeUiTimer = null;
let soundEnabled = true;
let selectedPreset = "balanced";
let guestGesturePrefs = {...DEFAULT_PREFS_CLIENT};
let calSyncTimer = null;
let lastStudySampleAt = 0;
let lastScrollStudyAt = 0;
let studyTimerInterval = null;
let studyHistory = [];
const docNames = new Map();
let soundMuted = (() => {
  try { return localStorage.getItem(SOUND_MUTE_KEY) === "1"; }
  catch { return false; }
})();
soundEnabled = !soundMuted;

function getDominantHand() {
  try {
    return localStorage.getItem(DOMINANT_HAND_KEY) === "left" ? "left" : "right";
  } catch {
    return "right";
  }
}

async function setDominantHand(hand, {syncServer = true, persistPref = false} = {}) {
  const chosen = hand === "left" ? "left" : "right";
  try { localStorage.setItem(DOMINANT_HAND_KEY, chosen); } catch {}
  if ($("prefHandedness")) $("prefHandedness").value = chosen;
  if ($("cameraHandSelect")) $("cameraHandSelect").value = chosen;
  shell?.setDominantHandUi?.(chosen);
  simulator?.setDominantHand?.(chosen);
  if (syncServer && camera.sessionId) {
    try { await camera.setHandedness(chosen); } catch {}
  }
  if (persistPref && currentUser && !prefBusy) {
    try {
      const updated = await account.updatePreferences({handedness: chosen});
      applyPrefsToForm(updated);
      setPrefBadge("Đã lưu", true);
    } catch (error) {
      showError(error.message);
    }
  }
  return chosen;
}

function updateSoundMuteUi() {
  const btn = $("soundMuteButton");
  if (!btn) return;
  btn.classList.toggle("is-muted", soundMuted);
  btn.setAttribute("aria-pressed", String(soundMuted));
  btn.title = soundMuted
    ? "Đang tắt âm thanh (Mute) · Bấm để bật âm báo"
    : "Tắt / bật âm thanh thông báo lệnh";
}

function setSoundMuted(muted, {announce = true, persist = true} = {}) {
  soundMuted = Boolean(muted);
  soundEnabled = !soundMuted;
  try { localStorage.setItem(SOUND_MUTE_KEY, soundMuted ? "1" : "0"); } catch {}
  if ($("prefSoundEnabled")) $("prefSoundEnabled").checked = soundEnabled;
  updateSoundMuteUi();
  if (persist) {
    if (currentUser && !prefBusy) {
      account.updatePreferences({sound_enabled: soundEnabled})
        .then(() => setPrefBadge("Đã lưu", true))
        .catch(error => showError(error.message));
    } else {
      guestGesturePrefs = {...guestGesturePrefs, sound_enabled: soundEnabled};
    }
  }
  if (!soundMuted && announce) playChime("done");
  if (announce) {
    showGestureFeedback(
      soundMuted ? "🔇 Đã tắt âm thanh thông báo (Mute)" : "🔊 Đã bật âm thanh thông báo rõ ràng"
    );
  }
}

function measureWsLatency(event) {
  const raw = Number(event?.emitted_at_ms);
  if (!Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(2000, Math.round(Date.now() - raw)));
}

function getCalStorageKey() {
  return currentUser ? `${CAL_STORAGE_PREFIX}:user:${currentUser.id}` : `${CAL_STORAGE_PREFIX}:guest`;
}

function loadSavedCalibration() {
  try { return JSON.parse(localStorage.getItem(getCalStorageKey()) || "null"); }
  catch { return null; }
}

function saveCalibration(profile, {syncRemote = false} = {}) {
  if (!profile) return;
  try { localStorage.setItem(getCalStorageKey(), JSON.stringify(profile)); } catch {}
  if (currentUser && syncRemote) {
    clearTimeout(calSyncTimer);
    if (syncRemote === "debounced") {
      calSyncTimer = setTimeout(() => {
        if (currentUser) account.updatePreferences({calibration_profile: profile}).catch(() => {});
      }, 1200);
    } else {
      account.updatePreferences({calibration_profile: profile}).catch(() => {});
    }
  }
}

let audioCtx = null;
function playChime(kind) {
  if (soundMuted || !soundEnabled) return;
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const toneSequences = {
      done: [[587.33, 0, 0.11, 0.20], [880, 0.08, 0.18, 0.22]],
      page: [[523.25, 0, 0.08, 0.16], [783.99, 0.06, 0.13, 0.18]],
      mode: [[523.25, 0, 0.09, 0.17], [783.99, 0.07, 0.14, 0.19]],
      lock: [[440, 0, 0.09, 0.18], [293.66, 0.08, 0.16, 0.20]],
      unlock: [[392, 0, 0.08, 0.17], [659.25, 0.07, 0.15, 0.20]],
      calibration: [[523.25, 0, 0.08, 0.16], [659.25, 0.07, 0.09, 0.17], [1046.5, 0.14, 0.18, 0.22]],
      voice_open: [[622.25, 0, 0.08, 0.18], [932.33, 0.06, 0.14, 0.20]],
      voice_retry: [[659.25, 0, 0.08, 0.16], [493.88, 0.07, 0.14, 0.16]],
      voice_cancel: [[392, 0, 0.08, 0.15], [261.63, 0.07, 0.15, 0.16]],
    };
    const seq = toneSequences[kind] || [[523.25, 0, 0.10, 0.16], [659.25, 0.08, 0.14, 0.18]];
    for (const [freq, offset, dur, peak] of seq) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(peak, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    }
  } catch {}
}

let lastTrackedDrawStrokes = 0;
function countDrawStrokes(pages = {}) {
  let total = 0;
  for (const strokes of Object.values(pages || {})) {
    if (!Array.isArray(strokes)) continue;
    for (const s of strokes) {
      if (s?.tool !== "text") total += 1;
    }
  }
  return total;
}

const annotations = new AnnotationStore(
  () => {
    const drawCount = countDrawStrokes(annotations.pages);
    if (annotations.dirty) {
      if (drawCount > lastTrackedDrawStrokes) {
        study.logEvent("highlight", {detail: `Trang ${viewer.currentPage || 1}`});
      }
      hasUnsavedChanges = JSON.stringify(annotations.pages) !== JSON.stringify(lastSavedPagesSnapshot);
      updateUnsavedUi();
    }
    lastTrackedDrawStrokes = drawCount;
    renderNoteList();
    syncNotesHubSnapshot();
    controls();
  },
  message => showError(message),
);
const summaries = new SummaryStore(() => renderSummaries());
const study = new StudyClient(() => renderStudyPanel());
const notes = new NoteController($("pdfStage"), annotations, message => {
  if ($("noteStatus").textContent !== message) $("noteStatus").textContent = message;
});

function performUndo(page = viewer.currentPage) {
  const before = Object.values(annotations.pages).reduce((n, arr) => n + arr.length, 0);
  notes.undo(page);
  const after = Object.values(annotations.pages).reduce((n, arr) => n + arr.length, 0);
  if (after !== before) study.logEvent("undo", {detail: `Trang ${page || 1}`});
}

function renderNoteList() {
  const bar = $("noteListBar");
  if (!bar) return;
  const page = viewer.currentPage || notes.activePage || 1;
  const items = viewer.document ? annotations.listTextNotes(page) : [];
  if (!items.length) {
    bar.hidden = true;
    bar.replaceChildren();
    return;
  }
  bar.hidden = false;
  const label = document.createElement("span");
  label.className = "note-list-label";
  label.textContent = `Ghi chú trang ${page}:`;
  const chips = items.map(item => {
    const chip = document.createElement("span");
    chip.className = "note-chip";
    const num = document.createElement("span");
    num.className = "note-chip-num";
    num.textContent = `#${item.noteIndex}`;
    const txt = document.createElement("span");
    txt.className = "note-chip-text";
    txt.textContent = item.text;
    txt.title = item.text;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "note-chip-del";
    del.textContent = "✕";
    del.title = `Xóa ghi chú #${item.noteIndex}`;
    del.setAttribute("aria-label", `Xóa ghi chú số ${item.noteIndex} trang ${page}`);
    del.addEventListener("click", () => {
      const outcome = notes.deleteStickyNote({page, target: "index", noteIndex: item.noteIndex});
      if (outcome.deleted) {
        playChime("voice_cancel");
        showGestureFeedback(`🗑 Đã xóa ghi chú #${item.noteIndex} trang ${page} (nói "Hệ thống hoàn tác" để khôi phục)`);
        controls();
      }
    });
    chip.append(num, txt, del);
    return chip;
  });
  bar.replaceChildren(label, ...chips);
}

viewer.onDocument = ({documentId, pageCount}) => {
  if (currentFileName) docNames.set(documentId, currentFileName);
  selectedSummaryPage = null;
  summaries.setScope(currentUser ? `user:${currentUser.id}` : "guest");
  annotations.load(documentId, pageCount);
  summaries.load(documentId, pageCount);
  lastSavedPagesSnapshot = structuredClone(annotations.pages);
  hasUnsavedChanges = false;
  updateUnsavedUi();
  syncNotesHubSnapshot();
  if (currentUser) {
    syncDocumentNotesFromServer(documentId);
    syncDocumentSummariesFromServer(documentId);
  } else {
    renderSavedDocuments([]);
  }
};
viewer.onBeforeRender = () => {
  notes.clearPages();
  camera.controlReady = false;
  interactionBusy = !!camera.sessionId;
  interactionTicket++;
};
viewer.onPageRendered = page => {
  notes.mountPage(page);
};
viewer.onPageUnmounted = pageNumber => {
  notes.unmountPage(pageNumber);
};
viewer.onRendered = () => {
  queueMicrotask(() => syncInteraction());
};
viewer.onPageChange = pageNumber => {
  notes.activePage = pageNumber;
  const loaded = viewer.currentPage > 0;
  if ($("pageCounter")) $("pageCounter").textContent = loaded ? `${pageNumber} / ${viewer.totalPages}` : "— / —";
  if ($("dockMiniPage")) $("dockMiniPage").textContent = loaded ? `${pageNumber}/${viewer.totalPages}` : "";
  if ($("previousPage")) $("previousPage").disabled = importBusy || viewer.busy || !loaded || pageNumber <= 1;
  if ($("nextPage")) $("nextPage").disabled = importBusy || viewer.busy || !loaded || pageNumber >= viewer.totalPages;
  clearTimeout(pageChangeUiTimer);
  pageChangeUiTimer = setTimeout(() => {
    renderNoteList();
    renderSummaries();
    if (currentUser && viewer.documentId && isInLibrary(viewer.documentId)) {
      scheduleProgressSync(viewer.documentId, viewer.currentPage, viewer.totalPages);
    }
    controls();
  }, 90);
};

function showError(message = "") {
  $("errorBanner").textContent = message;
  $("errorBanner").hidden = !message;
}

function updateGainBadge(multiplier = 1.0, calibrated = false) {
  const el = $("adaptiveGainBadge");
  if (!el) return;
  const val = Number.isFinite(multiplier) ? multiplier.toFixed(2) : "1.00";
  el.textContent = calibrated ? `✓ Gain x${val}` : `Gain x${val}`;
}

function controls() {
  const loaded = viewer.currentPage > 0;
  const blocked = !loaded || importBusy || viewer.busy || exporting;
  const running = cameraState === "running";
  $("readModeButton").disabled = blocked;
  $("noteModeButton").disabled = blocked;
  $("readModeButton").setAttribute("aria-pressed", String(!noteMode));
  $("noteModeButton").setAttribute("aria-pressed", String(noteMode));
  $("lockToggleButton").disabled = !running;
  $("lockToggleButton").setAttribute("aria-pressed", String(locked));
  $("lockToggleButton").textContent = locked ? "🔓 Đang khóa" : "🔒 Khóa tay";
  $("calibrateButton").disabled = !running;
  if ($("summaryAddButton")) $("summaryAddButton").disabled = blocked;
  if ($("summaryToggleButton")) {
    $("summaryToggleButton").disabled = !loaded;
    $("summaryToggleButton").textContent = `📋 Tóm tắt (${summaries.count()})`;
    $("summaryToggleButton").setAttribute("aria-pressed", String(!$("summarySection")?.hidden));
  }

  $("noteTools").hidden = !noteMode;
  for (const id of ["noteHighlight", "notePen", "noteEraser", "noteColor", "noteWidth"]) $(id).disabled = blocked;
  $("noteUndo").disabled = blocked || !annotations.canUndoAny();
  $("noteExport").disabled = blocked || !annotations.hasNotes;
  const saveBlocked = blocked || savingChanges || !hasUnsavedChanges;
  $("saveChangesButton").hidden = !loaded;
  $("saveChangesButton").disabled = saveBlocked;
  $("saveChangesButton").textContent = savingChanges
    ? "Đang lưu…"
    : hasUnsavedChanges ? "💾 Lưu thay đổi ●" : "✓ Đã lưu";
  $("noteSaveButton").disabled = saveBlocked;
  $("noteSaveButton").textContent = savingChanges
    ? "Đang lưu…"
    : hasUnsavedChanges ? "Lưu thay đổi ●" : "Đã lưu";
  if ($("notesHubSaveBtn")) {
    $("notesHubSaveBtn").hidden = !loaded;
    $("notesHubSaveBtn").disabled = saveBlocked;
    $("notesHubSaveBtn").textContent = savingChanges
      ? "Đang lưu…"
      : hasUnsavedChanges ? "💾 Lưu thay đổi ●" : "✓ Đã lưu";
  }
  for (const btn of document.querySelectorAll("#savedDocumentsList .doc-open")) {
    btn.disabled = importBusy || exporting || savingChanges;
  }
  if ($("quickDocSelect")) $("quickDocSelect").disabled = importBusy || exporting || savingChanges;
  $("viewMode").disabled = blocked;
  $("presentationButton").disabled = blocked && !document.body.classList.contains("presentation-mode");
  $("zoomOut").disabled = blocked || viewer.scale <= 0.25;
  $("zoomIn").disabled = blocked || viewer.scale >= 3;
  $("viewMode").value = viewer.mode;
  $("zoomLevel").textContent = loaded ? `${Math.round(viewer.scale * 100)}%` : "—";

  if (!loaded) {
    $("viewHint").textContent = "Mở PDF hoặc PowerPoint (.pptx) để bắt đầu.";
  } else if (locked) {
    $("viewHint").textContent = "Đang khóa · Xòe tay rồi nắm lại 0,7 giây hoặc bấm Mở khóa.";
  } else if (noteMode) {
    $("viewHint").textContent = "Highlight · Chụm Cái & Trỏ để tô vàng (tự nắn thẳng dòng). Giơ ngón Cái 0.6s để về Đọc.";
  } else if (viewer.isSlideDeck) {
    $("viewHint").textContent = "Slide thuyết trình ngang · Tự vừa khít 1 trang · Xòe tay quẹt trái/phải để chuyển dứt khoát từng slide.";
  } else {
    $("viewHint").textContent = "Cuộn liên tục · Khép sát 2 ngón Trỏ & Giữa để lướt · Xòe tay rồi nắm đấm giữ 1 nhịp để Khóa.";
  }

  $("pdfInput").disabled = importBusy || exporting;
  $("previousPage").disabled = importBusy || viewer.busy || !loaded || viewer.currentPage <= 1;
  $("nextPage").disabled = importBusy || viewer.busy || !loaded || viewer.currentPage >= viewer.totalPages;
  $("cameraButton").disabled = cameraBusy || importBusy || !loaded || !serverReady;
  $("cameraButton").textContent = cameraBusy ? "Đang xử lý…" : camera.sessionId ? "Tắt camera" : "Bật camera";
  if ($("cameraEngine")) $("cameraEngine").disabled = cameraBusy || !!camera.sessionId || !localCameraAvailable;
  $("cameraIndex").disabled = cameraBusy || !!camera.sessionId;
  $("pageCounter").textContent = loaded ? `${viewer.currentPage} / ${viewer.totalPages}` : "— / —";
  if ($("dockMiniPage")) $("dockMiniPage").textContent = loaded ? `${viewer.currentPage}/${viewer.totalPages}` : "";
  $("stepCamera").classList.toggle("active", loaded);
  $("stepHand").classList.toggle("active", running);
  updateSaveCurrentDocButton();
}

function updateCalibrationUi(calData) {
  const banner = $("calibrationBanner");
  if (!banner) return;
  if (!calData) { banner.hidden = true; return; }
  banner.hidden = !calData.active;
  if (calData.active) {
    $("calibrationTitle").textContent = `Hiệu chỉnh 5 giây · Bước ${calData.step_index}/${calData.total_steps}`;
    $("calibrationPrompt").textContent = calData.hand_detected
      ? calData.prompt
      : `${calData.prompt} (Đang chờ thấy tay trong khung hình…)`;
    $("calibrationFill").style.width = `${Math.round((calData.overall_progress || 0) * 100)}%`;
  }
  if (calData.profile) {
    saveCalibration(calData.profile);
    updateGainBadge(calData.profile.gain_multiplier, calData.profile.calibrated);
  }
}

function status(data) {
  const prevCameraState = cameraState;
  cameraState = data.state;
  shell?.setCameraLiveState(data.state === "running");
  if (data.state !== "running") {
    locked = false;
    resetScroll();
    notes.pauseLive();
    $("dwellOverlay").hidden = true;
    $("calibrationBanner").hidden = true;
  } else {
    if (camera.sessionId && camera.controlReady && !interactionBusy && data.interaction_mode
        && (data.control_context ?? '') === camera.context
        && (data.meta_sequence ?? 0) >= camera.lastMetaSequence) {
      locked = !!data.locked;
      const serverNote = data.interaction_mode === "note";
      if (serverNote !== noteMode) {
        noteMode = serverNote;
        camera.mode = data.interaction_mode;
      }
      notes.setEnabled(noteMode && !locked && !exporting);
    }
    if (data.gain_multiplier != null) {
      updateGainBadge(data.gain_multiplier, !!data.calibration?.profile?.calibrated);
    }
    if (data.calibration) updateCalibrationUi(data.calibration);
  }

  const labels = {stopped: "Đã tắt", starting: "Đang mở", running: "Đang chạy", stopping: "Đang tắt", error: "Có lỗi"};
  $("cameraBadge").textContent = labels[data.state] || data.state;
  $("cameraBadge").className = `badge ${data.state}`;
  if (data.state === "running") {
    const isBrowserEngine = (data.engine || camera.getEngine()) === "browser";
    $("cameraEmpty").hidden = true;
    if (isBrowserEngine) {
      $("cameraPreview").removeAttribute("src");
      $("cameraPreview").hidden = true;
      if ($("cameraCanvas")) $("cameraCanvas").hidden = false;
    } else {
      if ($("cameraCanvas")) $("cameraCanvas").hidden = true;
      $("cameraPreview").hidden = false;
    }
    const touchHints = {
      HOVER: "Đã thấy tay · Khép sát 2 ngón (Trỏ & Giữa) chạm nhau, gập Nhẫn & Út để cuộn liên tục.",
      TOUCH_DOWN: "Đã chạm 2 ngón khép sát · Đẩy/kéo tay để cuộn có gia tốc.",
      SCROLLING: data.is_coasting
        ? "Đang giữ nhịp cuộn mượt qua mất khung ngắn…"
        : "Đang cuộn 2 ngón khép sát · Tách 2 ngón để dừng, xòe tay rồi nắm đấm để khóa.",
      LIFT_OFF: "Đang trượt quán tính · Chạm 2 ngón khép giữ yên để phanh.",
    };
    $("cameraMessage").textContent = data.waiting_for_open && data.hand_count && !data.calibration?.active
      ? "Đã đổi chế độ. Xòe tay một nhịp để có thể ra lệnh chuyển chế độ tiếp."
      : locked
      ? "Đang khóa tay · Xòe tay rồi nắm lại 0,7 giây để mở khóa."
      : data.calibration?.active
        ? data.calibration.prompt
        : !data.hand_count
          ? "Đang tìm bàn tay. Hãy đưa tay vào khung hình."
          : noteMode
            ? "Chế độ Highlight · Chụm Cái & Trỏ để tô vàng. Giơ ngón Cái 0.6s → Đọc."
            : touchHints[data.touchpad_state] || "Đã thấy tay · Đang chọn bàn tay điều khiển.";
  } else if (data.state === "starting") {
    $("cameraPlaceholder").textContent = "Đang mở camera và nạp MediaPipe…";
    $("cameraMessage").textContent = "Lần bật đầu tiên có thể mất vài giây.";
  } else if (["stopped", "error"].includes(data.state)) {
    $("cameraPreview").removeAttribute("src");
    $("cameraPreview").hidden = true;
    if ($("cameraCanvas")) $("cameraCanvas").hidden = true;
    $("cameraEmpty").hidden = false;
    previewSession = null;
    $("cameraPlaceholder").textContent = data.state === "error" ? "Chưa kết nối được camera" : viewer.document ? "Camera đã tắt" : "Mở PDF để bật camera";
    $("cameraMessage").textContent = viewer.document ? "Bấm Bật camera để bắt đầu nhận diện." : "Chọn PDF trước khi bắt đầu nhận diện.";
    if (data.error && !simulator?.active) {
      showError(data.error);
      if (data.state === "error" && prevCameraState !== "error") {
        study.logAutoError(`camera: ${data.error}`);
      }
    }
  }
  simulator?.handleCameraStatus?.(data);
  $("handCount").textContent = data.state === "running" ? data.hand_count : "—";
  $("cameraFps").textContent = data.fps > 0 ? data.fps.toFixed(1) : "—";
  $("processingTime").textContent = data.processing_ms > 0 ? data.processing_ms.toFixed(0) : "—";
  if (study.active && data.state === "running") {
    const now = Date.now();
    if (now - lastStudySampleAt >= 2000) {
      lastStudySampleAt = now;
      study.logEvent("camera_sample", {
        fps: data.fps > 0 ? Number(data.fps.toFixed(2)) : null,
        processing_ms: data.processing_ms > 0 ? Number(data.processing_ms.toFixed(2)) : null,
        gain_multiplier: data.gain_multiplier != null ? Number(data.gain_multiplier) : null,
      });
    }
  }
  const rows = (data.hands || []).map((hand, index) => {
    const row = document.createElement("div"); row.className = "hand-row";
    const hLabel = hand.handedness === "Left"
      ? "Tay trái"
      : hand.handedness === "Right"
        ? "Tay phải"
        : `Bàn tay ${index + 1}`;
    const name = document.createElement("span"); name.textContent = hLabel;
    const count = document.createElement("span");
    const lmCount = hand.landmark_count ?? hand.landmarks?.length ?? 21;
    count.textContent = `${lmCount} khớp đang theo dõi`;
    row.append(name, count); return row;
  });
  $("handDetails").replaceChildren(...rows);
  controls();
}

let hudTimer = null;
function showGestureFeedback(message, durationMs = 2300) {
  const hud = $("gestureHud");
  if (!hud) return;
  hud.textContent = message;
  hud.hidden = false;
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => { hud.hidden = true; }, durationMs);
}

let voiceSubtitleTimer = null;
let voiceSubtitleHold = false;
function showVoiceSubtitle({state = "listening", status = "", text = "", action = "", ignored = false, holdMs = 0} = {}) {
  const overlay = $("voiceSubtitleOverlay");
  const statusEl = $("voiceSubtitleStatus");
  const textEl = $("voiceSubtitleText");
  const actionEl = $("voiceSubtitleAction");
  if (!overlay) return;
  clearTimeout(voiceSubtitleTimer);
  overlay.classList.toggle("is-speaking", state === "speaking" || state === "listening" || state === "transcribing");
  overlay.classList.toggle("is-error", state === "error" || ignored);
  if (statusEl && status) statusEl.textContent = status;
  if (textEl && text) textEl.textContent = text;
  if (actionEl) {
    actionEl.textContent = action || "";
    actionEl.hidden = !action;
    actionEl.classList.toggle("is-ignored", Boolean(ignored));
  }
  overlay.hidden = false;
  voiceSubtitleHold = holdMs > 0;
  if (holdMs > 0) {
    voiceSubtitleTimer = setTimeout(() => {
      voiceSubtitleHold = false;
      overlay.hidden = true;
    }, holdMs);
  }
}

function hideVoiceSubtitleIfIdle() {
  if (voiceSubtitleHold) return;
  const overlay = $("voiceSubtitleOverlay");
  if (overlay) overlay.hidden = true;
}

function handleMeta(data) {
  if (simulator?.active) {
    simulator.handleMeta(data);
    return;
  }
  const dwellOverlay = $("dwellOverlay");
  if (data.action === "DWELL" && data.dwell_gesture && data.dwell_progress > 0) {
    dwellOverlay.hidden = false;
    let text;
    if (data.dwell_gesture === "FIST") {
      text = locked ? "Đang giữ nắm đấm → Mở khóa" : "Đang giữ nắm đấm → Khóa tay";
    } else if (data.dwell_gesture === "VOICE_CALL") {
      text = voice.turnOpen ? "🤙 Đang giữ cử chỉ Gọi → Nói lại từ đầu" : "🤙 Đang giữ cử chỉ Gọi → Mở mic nói lệnh";
    } else {
      text = noteMode ? "Đang giữ ngón Cái → Chế độ Đọc" : "Đang giữ ngón Cái → Chế độ Highlight";
    }
    $("dwellLabel").textContent = `${text} (${Math.round(data.dwell_progress * 100)}%)`;
    $("dwellFill").style.width = `${Math.round(data.dwell_progress * 100)}%`;
    return;
  }

  dwellOverlay.hidden = true;
  if (data.action === "VOICE_TRIGGER") {
    if (voice.turnOpen) {
      voice.restartTurn();
      playChime("voice_retry");
      showGestureFeedback("🔄 Đã xóa câu cũ — mời nói lại từ đầu");
    } else {
      voice.triggerOnce();
      playChime("voice_open");
      showGestureFeedback("🤙 Đã mở mic — nói 'Hệ thống <lệnh>' (hoặc 'nói lại' / 'hủy lệnh')");
    }
    return;
  }
  if (data.action === "MODE_TO_HIGHLIGHT") {
    noteMode = true;
    locked = false;
    notes.setEnabled(!exporting && viewer.currentPage > 0);
    resetScroll();
    playChime("mode");
    showGestureFeedback("🖍 Đã chuyển sang Highlight vàng");
    study.logEvent("mode_switch", {latency_ms: measureWsLatency(data), detail: "MODE_TO_HIGHLIGHT"});
    controls();
  } else if (data.action === "MODE_TO_READ") {
    noteMode = false;
    locked = false;
    notes.setEnabled(false);
    resetScroll();
    playChime("mode");
    showGestureFeedback("📖 Đã chuyển sang chế độ Đọc");
    study.logEvent("mode_switch", {latency_ms: measureWsLatency(data), detail: "MODE_TO_READ"});
    controls();
  } else if (data.action === "LOCK") {
    locked = true;
    notes.setEnabled(false);
    resetScroll();
    playChime("lock");
    showGestureFeedback("🔒 Đã khóa điều khiển tay");
    study.logEvent("lock", {latency_ms: measureWsLatency(data)});
    controls();
  } else if (data.action === "UNLOCK") {
    locked = false;
    noteMode = data.interaction_mode === "note";
    notes.setEnabled(noteMode && !exporting && viewer.currentPage > 0);
    playChime("unlock");
    showGestureFeedback("🔓 Đã mở khóa điều khiển tay");
    study.logEvent("unlock", {latency_ms: measureWsLatency(data)});
    controls();
  }
}

function handleCalibration(data) {
  updateCalibrationUi(data);
  if (data.completed) {
    if (data.profile) saveCalibration(data.profile, {syncRemote: true});
    playChime("calibration");
    showGestureFeedback("✅ Đã lưu hiệu chỉnh tay cá nhân!");
    study.logEvent("calibrate", {gain_multiplier: data.profile?.gain_multiplier, detail: "completed"});
    controls();
  } else if (data.adaptive_update === "overshoot_reduced") {
    if (data.profile) saveCalibration(data.profile, {syncRemote: "debounced"});
    showGestureFeedback(`⚡ Tự giảm nhẹ độ nhạy (Gain x${data.profile?.gain_multiplier?.toFixed(2)})`);
    study.logEvent("adaptive_gain", {gain_multiplier: data.profile?.gain_multiplier, detail: "overshoot_reduced"});
  } else if (data.adaptive_update === "underscroll_boosted") {
    if (data.profile) saveCalibration(data.profile, {syncRemote: "debounced"});
    showGestureFeedback(`⚡ Tự tăng tốc độ cuộn (Gain x${data.profile?.gain_multiplier?.toFixed(2)})`);
    study.logEvent("adaptive_gain", {gain_multiplier: data.profile?.gain_multiplier, detail: "underscroll_boosted"});
  }
}

async function handleGesture(event) {
  if (simulator?.active) {
    simulator.handleGesture(event);
    return;
  }
  if (!viewer.document || noteMode || locked || interactionBusy || exporting || document.hidden) return;
  if (event.gesture === "SWIPE_LEFT") {
    study.logEvent("gesture", {latency_ms: measureWsLatency(event), detail: "SWIPE_LEFT"});
    const wasSlideDeck = viewer.isSlideDeck;
    if (await navigate(1)) {
      if (!wasSlideDeck) playChime("page");
      showGestureFeedback(
        viewer.isSlideDeck
          ? `▶ Slide ${viewer.currentPage}/${viewer.totalPages} (Quẹt Phải → Trái)`
          : "👉 Trang tiếp theo (Quẹt Phải → Trái)"
      );
    }
  } else if (event.gesture === "SWIPE_RIGHT") {
    study.logEvent("gesture", {latency_ms: measureWsLatency(event), detail: "SWIPE_RIGHT"});
    const wasSlideDeck = viewer.isSlideDeck;
    if (await navigate(-1)) {
      if (!wasSlideDeck) playChime("page");
      showGestureFeedback(
        viewer.isSlideDeck
          ? `◀ Slide ${viewer.currentPage}/${viewer.totalPages} (Quẹt Trái → Phải)`
          : "👈 Trang trước (Quẹt Trái → Phải)"
      );
    }
  }
}

function resetScroll() {
  touchpadScroll.reset();
}

function applyScroll(dy) {
  $("pdfStage").scrollBy({top: dy, behavior: "instant"});
}

const touchpadScroll = new ScrollRenderer(
  applyScroll,
  () => !!viewer.document && !viewer.busy && !importBusy && !document.hidden && cameraState === "running" && !noteMode && !locked && !interactionBusy && !exporting,
);
viewer.isScrollActive = () => touchpadScroll.frame != null;

function handleScroll(data) {
  if (simulator?.active) {
    simulator.handleScroll(data);
    return;
  }
  if (noteMode || locked || interactionBusy || exporting) return;
  if (Math.abs(data.scroll_delta) > 0.1 || data.state === "TOUCH_DOWN") {
    viewer.cancelProgrammaticScroll();
  }
  if (data.state === "TOUCH_DOWN") touchpadScroll.softBrake();
  touchpadScroll.push(-data.scroll_delta);
  if (study.active && Math.abs(data.scroll_delta) > 0.2) {
    const now = Date.now();
    if (study.isMidasTouchActive) {
      study.logEvent("scroll", {latency_ms: measureWsLatency(data), detail: "Cuộn nhầm khi khua tay"});
    } else if (now - lastScrollStudyAt >= 1000) {
      lastScrollStudyAt = now;
      study.logEvent("scroll", {latency_ms: measureWsLatency(data)});
    }
  }
}

const camera = new CameraClient(
  status,
  showError,
  handleGesture,
  handleScroll,
  () => { resetScroll(); notes.pauseLive(); },
  sample => {
    if (simulator?.active) {
      simulator.handleNote(sample);
      return;
    }
    if (noteMode && !locked && !interactionBusy && !viewer.busy && !importBusy && !exporting && !document.hidden) {
      notes.receive(sample);
    }
  },
  handleMeta,
  handleCalibration,
);
camera.setPreviewCanvases($("cameraCanvas"), $("simCameraCanvas"));

async function refreshCameraDeviceOptions() {
  const select = $("cameraIndex");
  if (!select) return;
  const prevValue = select.value;
  if (camera.getEngine() === "browser") {
    let devices = [];
    try { devices = await camera.listBrowserDevices(); } catch {}
    select.replaceChildren();
    if (!devices.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Webcam mặc định trình duyệt";
      select.appendChild(opt);
      return;
    }
    devices.forEach((dev, idx) => {
      const opt = document.createElement("option");
      opt.value = dev.deviceId || "";
      opt.textContent = dev.label || `Webcam ${idx + 1}`;
      select.appendChild(opt);
    });
    if (prevValue && [...select.options].some(o => o.value === prevValue)) {
      select.value = prevValue;
    }
    return;
  }
  select.replaceChildren();
  for (let i = 0; i <= 4; i++) {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = i === 0 ? "Camera 0 · mặc định" : `Camera ${i}`;
    select.appendChild(opt);
  }
  if (/^[0-4]$/.test(prevValue)) select.value = prevValue;
}

$("cameraEngine")?.addEventListener("change", async () => {
  const sel = $("cameraEngine");
  if (!sel) return;
  const chosen = (!localCameraAvailable || sel.value === "browser") ? "browser" : "local";
  sel.value = chosen;
  try { localStorage.setItem(CAMERA_ENGINE_KEY, chosen); } catch {}
  if (camera.sessionId) {
    try { await camera.stop(); } catch {}
  }
  camera.setEngine(chosen);
  await refreshCameraDeviceOptions();
  controls();
});

async function syncInteraction() {
  const ticket = ++interactionTicket;
  resetScroll(); notes.pauseLive();
  notes.setEnabled(noteMode && !locked && !exporting);
  if (!camera.sessionId) { interactionBusy = false; controls(); return; }
  interactionBusy = true;
  try { await camera.setInteraction(noteMode ? "note" : "read"); }
  catch (error) { showError(error.message); }
  finally { if (ticket === interactionTicket) { interactionBusy = false; controls(); } }
}

async function setMode(mode) {
  if (!viewer.document || viewer.busy || exporting) return;
  noteMode = mode === "note";
  controls();
  await syncInteraction();
}

$("readModeButton").addEventListener("click", () => setMode("read"));
$("noteModeButton").addEventListener("click", () => setMode("note"));

$("lockToggleButton").addEventListener("click", async () => {
  if (!camera.sessionId) return;
  try { await camera.setLock(!locked); }
  catch (error) { showError(error.message); }
});

$("calibrateButton").addEventListener("click", async () => {
  if (!camera.sessionId) return;
  try { await camera.startCalibration(); }
  catch (error) { showError(error.message); }
});
$("calibrationCancel").addEventListener("click", async () => {
  if (!camera.sessionId) return;
  try { await camera.cancelCalibration(); $("calibrationBanner").hidden = true; }
  catch (error) { showError(error.message); }
});
$("calibrationReset").addEventListener("click", async () => {
  try {
    clearTimeout(calSyncTimer);
    localStorage.removeItem(getCalStorageKey());
    if (currentUser) await account.updatePreferences({clear_calibration: true}).catch(() => {});
    if (camera.sessionId) await camera.resetCalibration();
    updateGainBadge(1.0, false);
    $("calibrationBanner").hidden = true;
    showGestureFeedback("↺ Đã đặt lại thông số mặc định");
  } catch (error) { showError(error.message); }
});

function chooseTool(tool, customColor = null, customWidth = null) {
  notes.setTool(tool, customColor, customWidth);
  if (tool === "highlight" || tool === "pen") {
    $("noteColor").value = notes.color;
    $("noteWidth").value = String(notes.width);
  }
  $("noteHighlight").setAttribute("aria-pressed", String(tool === "highlight"));
  $("notePen").setAttribute("aria-pressed", String(tool === "pen"));
  $("noteEraser").setAttribute("aria-pressed", String(tool === "eraser"));
}
$("noteHighlight").addEventListener("click", () => chooseTool("highlight"));
$("notePen").addEventListener("click", () => chooseTool("pen"));
$("noteEraser").addEventListener("click", () => chooseTool("eraser"));
$("noteColor").addEventListener("input", () => {
  const activeDrawTool = notes.tool === "pen" ? "pen" : "highlight";
  chooseTool(activeDrawTool, $("noteColor").value, notes.toolSettings[activeDrawTool].width);
});
$("noteWidth").addEventListener("change", () => {
  const activeDrawTool = notes.tool === "pen" ? "pen" : "highlight";
  chooseTool(activeDrawTool, notes.toolSettings[activeDrawTool].color, Number($("noteWidth").value));
});
$("noteUndo").addEventListener("click", () => performUndo(viewer.currentPage));
$("noteSaveButton").addEventListener("click", () => { saveCurrentDocumentChanges(); });
$("saveChangesButton").addEventListener("click", () => { saveCurrentDocumentChanges(); });
async function exportNotesPdf() {
  if (exporting || !viewer.sourceBytes) return;
  notes.pauseLive(); annotations.save({syncRemote: false});
  const source = viewer.sourceBytes.slice();
  const pages = structuredClone(annotations.pages);
  const filename = $("fileName").textContent.replace(/\.pdf$/i, "") + "_noted.pdf";
  exporting = true; notes.setEnabled(false); controls(); showError();
  try {
    const bytes = await exportAnnotatedPdf(source, pages);
    const url = URL.createObjectURL(new Blob([bytes], {type: "application/pdf"}));
    const link = document.createElement("a"); link.href = url; link.download = filename;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showError(`Không xuất được PDF: ${error.message}`); }
  finally { exporting = false; notes.setEnabled(noteMode && !locked); controls(); }
}
$("noteExport").addEventListener("click", exportNotesPdf);

window.addEventListener("keydown", event => {
  if (event.target.matches("input,select,textarea")) return;
  if ($("authDialog")?.open || $("unsavedDialog")?.open || $("commandDialog")?.open || $("susDialog")?.open) return;
  if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.code === "KeyT" && study.active) {
      event.preventDefault();
      triggerStudyTaskToggle();
      return;
    }
    if (event.code === "KeyX" && study.active) {
      event.preventDefault();
      triggerStudyTaskFail();
      return;
    }
    if (event.code === "KeyE" && study.active) {
      event.preventDefault();
      triggerStudyObservedError();
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    if (viewer.document) {
      event.preventDefault();
      if (hasUnsavedChanges && !savingChanges) saveCurrentDocumentChanges();
    }
    return;
  }
  if (noteMode && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault(); performUndo(viewer.currentPage);
  }
  if (noteMode && event.key === "Escape") setMode("read");
});

function setDocumentTypeBadge(name = "") {
  const badge = document.querySelector(".document-title .file-badge");
  if (!badge) return;
  const lower = String(name || "").toLowerCase();
  badge.textContent = (lower.endsWith(".pptx") || lower.includes("(slide).pdf")) ? "PPTX" : "PDF";
}

function toLibraryUploadName(name = "") {
  const raw = String(name || "").trim();
  if (raw.toLowerCase().endsWith(".pptx")) {
    return raw.replace(/\.pptx$/i, " (Slide).pdf");
  }
  return raw || "document.pdf";
}

async function openPdfFile(file) {
  if (!file || importBusy || exporting || savingChanges) return;
  notes.pauseLive();
  const proceed = await confirmBeforeLeavingDocument(`"${file.name}"`);
  if (!proceed) return;
  annotations.save({syncRemote: false});
  importBusy = true; showError(); controls();
  shell?.activateView("workspace", {skipCallback: true});
  void $("pdfStage")?.offsetWidth;
  const isPptx = file.name.toLowerCase().endsWith(".pptx");
  $("pdfStatus").textContent = isPptx ? "Đang chuyển PowerPoint sang Slide…" : "Đang đọc PDF…";
  const previousName = currentFileName;
  currentFileName = file.name;
  savedWorkspaceScroll = 0;
  clearTimeout(progressTimer);
  try {
    await camera.stop();
    $("pdfEmpty").hidden = true;
    $("canvasHost").hidden = false;
    viewer.onImportProgress = msg => {
      if (msg) $("pdfStatus").textContent = msg;
    };
    await viewer.open(file);
    openedFromLibrary = false;
    $("fileName").textContent = file.name;
    setDocumentTypeBadge(file.name);
    $("pdfStatus").textContent = viewer.isSlideDeck ? `${viewer.totalPages} slide` : `${viewer.totalPages} trang`;
    $("cameraPlaceholder").textContent = "Sẵn sàng bật camera";
    $("cameraMessage").textContent = "Bấm Bật camera và đưa tay vào khung hình.";
    if (currentUser) {
      await uploadCurrentPdfToLibrary(file.name);
    }
    syncNotesHubSnapshot();
  } catch (error) {
    currentFileName = viewer.document ? previousName : "";
    showError(error.message);
    if (!viewer.document) {
      summaries.clear();
      $("fileName").textContent = "Chưa có tài liệu";
      setDocumentTypeBadge("");
      $("canvasHost").hidden = true;
      $("pdfEmpty").hidden = false;
    }
    $("pdfStatus").textContent = viewer.document
      ? (viewer.isSlideDeck ? `${viewer.totalPages} slide` : `${viewer.totalPages} trang`)
      : "Chọn lại tài liệu";
  } finally {
    viewer.onImportProgress = null;
    importBusy = false; controls();
  }
}

$("pdfInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  try {
    if (file) await openPdfFile(file);
  } finally {
    event.target.value = "";
  }
});

async function navigate(delta, fromScroll = false) {
  if (importBusy || viewer.busy || !viewer.document || exporting) return false;
  const target = viewer.currentPage + delta;
  if (target < 1 || target > viewer.totalPages) return false;
  notes.pauseLive();
  resetScroll();
  try {
    const behavior = viewer.isSlideDeck ? "auto" : "smooth";
    const ok = await viewer.scrollToPage(target, behavior);
    if ((fromScroll || viewer.isSlideDeck) && viewer.currentPage === target) {
      playChime("page");
      showGestureFeedback(
        delta > 0
          ? (viewer.isSlideDeck ? `▶ Slide ${target}/${viewer.totalPages}` : "👉 Trang tiếp theo")
          : (viewer.isSlideDeck ? `◀ Slide ${target}/${viewer.totalPages}` : "👈 Trang trước")
      );
    }
    if (viewer.currentPage === target && currentUser && viewer.documentId && isInLibrary(viewer.documentId)) {
      scheduleProgressSync(viewer.documentId, viewer.currentPage, viewer.totalPages);
    }
    controls();
    return ok;
  } catch (error) {
    showError(`Không hiển thị được trang: ${error.message}`);
    return false;
  }
}

$("previousPage").addEventListener("click", () => navigate(-1));
$("nextPage").addEventListener("click", () => navigate(1));
window.addEventListener("keydown", event => {
  if (event.target.matches("input,select,textarea") || !viewer.document) return;
  if ($("authDialog")?.open || $("unsavedDialog")?.open || $("commandDialog")?.open || $("susDialog")?.open) return;
  if (simulator?.active) return;
  if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault(); navigate(event.key === "ArrowRight" ? 1 : -1);
  }
});

$("cameraButton").addEventListener("click", async () => {
  if (cameraBusy || !viewer.document) return;
  cameraBusy = true; showError(); controls();
  try {
    if (camera.sessionId) await camera.stop();
    else {
      const dominantHand = getDominantHand();
      const camDev = camera.getEngine() === "browser"
        ? ($("cameraIndex").value || "")
        : Number($("cameraIndex").value);
      const session = await camera.start(camDev, dominantHand);
      if (!currentUser) {
        try { await camera.applyPreferences({...guestGesturePrefs, handedness: dominantHand}); } catch {}
      }
      const saved = loadSavedCalibration();
      if (saved) {
        const calPayload = {...saved};
        if (Math.abs(Number($("prefPinchOn").value) - 0.28) > 1e-4) {
          delete calPayload.pinch_on;
          delete calPayload.pinch_off;
        }
        try { await camera.applyCalibrationProfile(calPayload); } catch {}
      }
      await syncInteraction();
      previewSession = session;
      if (camera.getEngine() === "browser") {
        $("cameraPreview").removeAttribute("src");
        $("cameraPreview").hidden = true;
        if ($("cameraCanvas")) $("cameraCanvas").hidden = false;
        await refreshCameraDeviceOptions();
      } else {
        if ($("cameraCanvas")) $("cameraCanvas").hidden = true;
        $("cameraPreview").src = `/api/camera/${session}/preview`;
      }
    }
  } catch (error) { showError(error.message); }
  finally { cameraBusy = false; controls(); $("cameraButton").blur(); }
});
$("cameraPreview").addEventListener("error", () => {
  if (previewSession && camera.sessionId === previewSession && cameraState === "running") {
    $("cameraMessage").textContent = "Luồng xem trước bị ngắt. Hãy tắt camera rồi bật lại.";
  }
});
window.addEventListener("beforeunload", event => {
  if (viewer.document && hasUnsavedChanges) {
    event.preventDefault();
    event.returnValue = "";
  }
});
window.addEventListener("pagehide", () => { voice.stop(); notes.pauseLive(); annotations.save(); resetScroll(); study.flush(); camera.beaconStop(); });
document.addEventListener("visibilitychange", () => {
  notes.pauseLive(); annotations.save();
  resetScroll();
  if (!document.hidden && camera.sessionId) camera.pingHeartbeat();
});

$("pdfStage")?.addEventListener("scroll", () => {
  if (shell?.currentView === "workspace" && $("pdfStage").clientHeight > 0) {
    savedWorkspaceScroll = $("pdfStage").scrollTop;
  }
}, {passive: true});

let resizeTimer, lastStageW = 0, lastStageH = 0;
const resizeObserver = new ResizeObserver(entries => {
  const rect = entries[0]?.contentRect;
  if (!rect) return;
  const w = Math.round(rect.width), h = Math.round(rect.height);
  if (w <= 0 || h <= 0) return;
  if (lastStageW === 0 && lastStageH === 0) {
    lastStageW = w;
    lastStageH = h;
    return;
  }
  const widthChanged = Math.abs(w - lastStageW) > 4;
  const pageFitHeightChanged = (viewer.isSlideDeck || viewer.effectiveMode === "page") && Math.abs(h - lastStageH) > 12;
  if (!widthChanged && !pageFitHeightChanged) return;
  lastStageW = w;
  lastStageH = h;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(async () => {
    if (importBusy || !viewer.document) return;
    try { await viewer.refresh(); } catch (error) { showError(error.message); }
    finally { controls(); }
  }, 140);
});
resizeObserver.observe($("pdfStage"));

async function changeView(mode, scale = viewer.scale) {
  if (!viewer.document || importBusy || viewer.busy || exporting) return;
  resetScroll();
  viewer.mode = mode;
  if (mode === "custom") viewer.customScale = Math.min(3, Math.max(0.25, scale));
  try {
    await viewer.refresh();
  } catch (error) { showError(error.message); }
  finally { controls(); }
}
$("viewMode").addEventListener("change", e => changeView(e.target.value));
$("zoomIn").addEventListener("click", () => changeView("custom", viewer.scale * 1.2));
$("zoomOut").addEventListener("click", () => changeView("custom", viewer.scale / 1.2));

let fullscreenActive = false, presentationBusy = false;
function setPresentation(enabled) {
  if (enabled) {
    shell?.activateView("workspace", {skipCallback: true});
    if (shell?.pipActive) shell.setCameraPip(false);
  }
  document.body.classList.toggle("presentation-mode", enabled);
  $("presentationButton").textContent = enabled ? "Thoát trình chiếu" : "Trình chiếu";
  $("presentationButton").setAttribute("aria-pressed", String(enabled));
  controls();
}
async function applyPresentation(enabled) {
  if (presentationBusy) return;
  presentationBusy = true;
  try {
    if (!enabled) {
      setPresentation(false);
      if (document.fullscreenElement) await document.exitFullscreen();
    } else {
      setPresentation(true);
      try { await document.documentElement.requestFullscreen(); }
      catch { $("viewHint").textContent = "Đang trình chiếu trong cửa sổ · Esc để thoát."; }
    }
  } catch (error) { showError(error.message); }
  finally { presentationBusy = false; }
}
$("presentationButton").addEventListener("click", () => applyPresentation(!document.body.classList.contains("presentation-mode")));
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) fullscreenActive = true;
  else if (fullscreenActive) { fullscreenActive = false; setPresentation(false); }
});
window.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if ($("authDialog")?.open || $("unsavedDialog")?.open || $("commandDialog")?.open || $("susDialog")?.open) return;
  if (voice.turnOpen) {
    voice.cancelTurn();
    playChime("voice_cancel");
    showGestureFeedback("✖ Đã hủy lượt nói");
    return;
  }
  if (!document.fullscreenElement) setPresentation(false);
});

const voice = new VoiceController({
  getLocked: () => (simulator?.active ? false : locked),
  getRequireWakeWord: () => $("voiceWakeToggle").checked,
  onState: (st, eff) => {
    if (simulator?.active) {
      simulator.handleVoiceState(st);
      return;
    }
    const effLabel = eff === "deepgram" ? "Siêu nhanh" : eff === "groq" ? "Trực tuyến" : eff === "gemini" ? "AI" : "Nhanh";
    const listeningNow = ["listening", "speaking", "transcribing"].includes(st);
    $("voiceButton").setAttribute("aria-pressed", String(listeningNow));
    $("voiceButton").textContent = listeningNow ? "Đang nghe" : st === "armed" ? "Mic chờ" : "Giọng nói";
    $("voiceBar").hidden = st === "stopped";
    $("voiceSpeakBtn").hidden = listeningNow;
    $("voiceRetryBtn").hidden = !listeningNow;
    $("voiceCancelBtn").hidden = !listeningNow;
    $("voiceStopBtn").hidden = !voice.active;
    if (st === "stopped") {
      $("voiceTranscript").textContent = "Giơ Cái & Út hoặc nhấn V để mở mic nói 1 lệnh…";
      $("voiceActionStatus").textContent = "";
      $("voiceActionStatus").className = "voice-action-status";
    }
    const labels = {
      stopped: "Đã tắt",
      armed: `Sẵn sàng (${effLabel}) · Giơ Cái & Út hoặc V`,
      listening: `Đang nghe 1 lệnh (${effLabel})…`,
      speaking: "Đang thu lời nói…",
      transcribing: `Đang dịch (${effLabel})…`,
      error: "Lỗi micro",
    };
    $("voiceStateBadge").textContent = labels[st] || st;
    $("voiceStateBadge").className = `voice-state ${st}`;

    if (st === "listening") {
      const curText = $("voiceSubtitleText")?.textContent;
      showVoiceSubtitle({
        state: "listening",
        status: `Đang nghe từ xa (${effLabel})…`,
        text: curText && !curText.startsWith("Hãy nói") && !$("voiceSubtitleOverlay")?.hidden
          ? curText
          : "Hãy nói “Hệ thống <lệnh>”…",
      });
    } else if (st === "speaking") {
      showVoiceSubtitle({state: "speaking", status: `Đang thu lời nói (${effLabel})…`});
    } else if (st === "transcribing") {
      showVoiceSubtitle({state: "transcribing", status: `Đang nhận diện siêu tốc (${effLabel})…`});
    } else if (st === "error") {
      showVoiceSubtitle({
        state: "error",
        status: "Lỗi micro / kết nối giọng nói",
        text: "Vui lòng kiểm tra quyền micro hoặc thử lại",
        ignored: true,
        holdMs: 2600,
      });
    } else {
      hideVoiceSubtitleIfIdle();
    }
  },
  onRetry: () => {
    playChime("voice_retry");
    $("voiceTranscript").textContent = "Đang nghe lại từ đầu…";
    $("voiceActionStatus").textContent = "↺ Nói lại";
    $("voiceActionStatus").className = "voice-action-status";
    showVoiceSubtitle({
      state: "listening",
      status: "Đang nghe lại từ đầu…",
      text: "Mời nói câu lệnh mới…",
    });
  },
  onTimeout: () => {
    showGestureFeedback("⏱ Hết giờ nghe · Giơ 🤙 hoặc bấm V để nói lệnh");
    showVoiceSubtitle({
      state: "error",
      status: "Hết giờ nghe lệnh",
      text: "Giơ Cái & Út hoặc nhấn V để nói lại",
      ignored: true,
      holdMs: 2400,
    });
  },
  onTranscript: res => {
    if (simulator?.active) {
      simulator.handleVoiceTranscript(res);
      return;
    }
    $("voiceBar").hidden = false;
    const msPart = res.stt_ms ? ` · ${res.stt_ms}ms` : "";
    $("voiceTranscript").textContent = `“${res.transcript || ""}”${msPart}`;
    const statusEl = $("voiceActionStatus");
    const reasonMap = {
      missing_wake_word: 'Bỏ qua (thiếu từ "Hệ thống")',
      empty_command: 'Mời nói tiếp lệnh sau "Hệ thống"',
      locked: "Đang khóa",
      unknown_command: "Chưa rõ lệnh",
    };
    if (res.interim) {
      statusEl.textContent = "…";
      statusEl.className = "voice-action-status";
      showVoiceSubtitle({
        state: "speaking",
        status: "Phụ đề trực tiếp…",
        text: res.transcript ? `“${res.transcript}”` : "Đang nghe…",
        action: "…",
      });
    } else if (res.matched) {
      const actText = res.corrected ? `✓ ${res.action} (đã sửa)` : `✓ ${res.action}`;
      statusEl.textContent = actText;
      statusEl.className = "voice-action-status";
      showVoiceSubtitle({
        state: "matched",
        status: `Đã nhận lệnh${msPart}`,
        text: `“${res.transcript || ""}”`,
        action: actText,
        holdMs: 2800,
      });
    } else {
      const ignText = reasonMap[res.reason] || "Bỏ qua";
      statusEl.textContent = ignText;
      statusEl.className = "voice-action-status ignored";
      if (res.reason !== "empty_command") {
        study.logVoiceMiss(`${res.reason || "unknown"}: ${res.transcript || ""}`.slice(0, 120));
      }
      showVoiceSubtitle({
        state: "error",
        status: `Chưa thực thi${msPart}`,
        text: `“${res.transcript || ""}”`,
        action: ignText,
        ignored: true,
        holdMs: 2800,
      });
    }
  },
  onError: msg => {
    if (msg) {
      showError(msg);
      study.logAutoError(`voice: ${msg}`);
    }
  },
  onCommand: async res => {
    if (simulator?.active) {
      simulator.handleVoiceCommand(res);
      return;
    }
    const act = res.action;
    if (!["voice_retry", "voice_cancel"].includes(act)) {
      study.logEvent("voice", {latency_ms: res.stt_ms, detail: act});
    }
    if (act === "voice_retry") {
      showGestureFeedback("🔄 Đã hủy câu vừa rồi — mời nói lại từ đầu");
      return;
    }
    if (act === "voice_cancel") {
      playChime("voice_cancel");
      showGestureFeedback("✖ Đã hủy lượt nói");
      return;
    }
    if (act === "unlock") {
      if (camera.sessionId) await camera.setLock(false);
      else {
        locked = false;
        notes.setEnabled(noteMode && !exporting && viewer.currentPage > 0);
        playChime("unlock");
        showGestureFeedback("🔓 Đã mở khóa bằng giọng nói");
        controls();
      }
      return;
    }
    if (act === "lock") {
      if (camera.sessionId) await camera.setLock(true);
      else {
        locked = true;
        notes.setEnabled(false);
        resetScroll();
        playChime("lock");
        showGestureFeedback("🔒 Đã khóa bằng giọng nói");
        controls();
      }
      return;
    }
    if (act === "mode_highlight") {
      await setMode("note");
      playChime("mode");
      showGestureFeedback("🖍 Highlight (Giọng nói)");
    } else if (act === "mode_read") {
      await setMode("read");
      playChime("mode");
      showGestureFeedback("📖 Chế độ Đọc (Giọng nói)");
    } else if (act === "tool_highlight" || act === "tool_pen" || act === "tool_eraser") {
      if (!viewer.document) return;
      if (!noteMode) await setMode("note");
      chooseTool(act.replace("tool_", ""));
      playChime("mode");
      showGestureFeedback(`✓ Công cụ: ${act.replace("tool_", "")}`);
    } else if (act === "undo") {
      notes.pauseLive();
      performUndo(viewer.currentPage);
      playChime("mode");
      showGestureFeedback("↺ Hoàn tác");
    } else if (act === "export_pdf") {
      if (annotations.hasNotes) await exportNotesPdf();
      else showGestureFeedback("Chưa có ghi chú để xuất");
    } else if (act === "next_page") {
      if (await navigate(1)) {
        playChime("page");
        showGestureFeedback(viewer.isSlideDeck ? `▶ Slide ${viewer.currentPage}/${viewer.totalPages}` : `👉 Trang ${viewer.currentPage}`);
      }
    } else if (act === "prev_page") {
      if (await navigate(-1)) {
        playChime("page");
        showGestureFeedback(viewer.isSlideDeck ? `◀ Slide ${viewer.currentPage}/${viewer.totalPages}` : `👈 Trang ${viewer.currentPage}`);
      }
    } else if (act === "goto_page" && res.page) {
      if (!viewer.document) return;
      const target = Math.max(1, Math.min(viewer.totalPages, res.page));
      resetScroll();
      await viewer.scrollToPage(target, viewer.isSlideDeck ? "auto" : "smooth");
      controls();
      playChime("done");
      showGestureFeedback(`📄 Đã chuyển tới trang ${target}`);
    } else if (act === "zoom_in") {
      await changeView("custom", viewer.scale * 1.2);
      playChime("done");
      showGestureFeedback(`🔎 Phóng to (${Math.round(viewer.scale * 100)}%)`);
    } else if (act === "zoom_out") {
      await changeView("custom", viewer.scale / 1.2);
      playChime("done");
      showGestureFeedback(`🔍 Thu nhỏ (${Math.round(viewer.scale * 100)}%)`);
    } else if (act === "presentation_on") {
      await applyPresentation(true);
      playChime("done");
      showGestureFeedback("🖥 Đã bật chế độ Trình chiếu");
    } else if (act === "presentation_off") {
      await applyPresentation(false);
      playChime("done");
      showGestureFeedback("❐ Đã thoát chế độ Trình chiếu");
    } else if (act === "calibrate") {
      if (camera.sessionId) await camera.startCalibration();
    } else if (act === "find_text" && res.query) {
      if (!viewer.document) { showGestureFeedback("Hãy mở file PDF trước khi tìm kiếm"); return; }
      const hit = await viewer.searchText(res.query);
      if (hit.total > 0) {
        controls();
        playChime("done");
        showGestureFeedback(`🔎 Tìm thấy ${hit.index + 1}/${hit.total} · Trang ${hit.match.pageNumber}`);
      } else {
        showGestureFeedback(`Không tìm thấy “${res.query}”`);
      }
    } else if (act === "find_next" || act === "find_prev") {
      if (!viewer.document) return;
      const hit = await viewer.stepSearchResult(act === "find_next" ? 1 : -1);
      if (hit.total > 0) {
        controls();
        playChime("done");
        showGestureFeedback(`🔎 Kết quả ${hit.index + 1}/${hit.total} · Trang ${hit.match.pageNumber}`);
      } else {
        showGestureFeedback("Chưa có kết quả tìm kiếm nào");
      }
    } else if (act === "first_page") {
      if (!viewer.document) return;
      resetScroll();
      await viewer.scrollToPage(1, viewer.isSlideDeck ? "auto" : "smooth");
      controls();
      playChime("done");
      showGestureFeedback("📄 Đã về trang đầu tiên");
    } else if (act === "last_page") {
      if (!viewer.document) return;
      resetScroll();
      await viewer.scrollToPage(viewer.totalPages, viewer.isSlideDeck ? "auto" : "smooth");
      controls();
      playChime("done");
      showGestureFeedback(`📄 Đã tới trang cuối (${viewer.totalPages})`);
    } else if (act === "view_page") {
      await changeView("page");
      playChime("done");
      showGestureFeedback("🖼 Vừa toàn bộ trang");
    } else if (act === "view_width") {
      await changeView("width");
      playChime("done");
      showGestureFeedback("↔ Vừa chiều rộng");
    } else if (act === "view_reset") {
      await changeView("auto");
      playChime("done");
      showGestureFeedback("↺ Đã đặt lại hiển thị tự động");
    } else if (act === "set_color" && res.color) {
      if (!viewer.document) return;
      if (!noteMode) await setMode("note");
      const activeDrawTool = notes.tool === "pen" ? "pen" : "highlight";
      chooseTool(activeDrawTool, res.color, notes.toolSettings[activeDrawTool].width);
      playChime("mode");
      showGestureFeedback(`Đã đổi màu ${res.color_name || ""}`.trim());
    } else if (act === "set_width") {
      if (!viewer.document) return;
      const WIDTH_STEPS = [1, 2, 4, 6, 12, 16, 22];
      let nextW = Number(res.width);
      if (!WIDTH_STEPS.includes(nextW)) {
        const curIdx = Math.max(0, WIDTH_STEPS.indexOf(Number($("noteWidth").value) || 16));
        const delta = Number(res.step) || 0;
        const targetIdx = Math.max(0, Math.min(WIDTH_STEPS.length - 1, curIdx + delta));
        nextW = WIDTH_STEPS[targetIdx];
      }
      const targetTool = nextW >= 12 ? "highlight" : "pen";
      if (!noteMode) await setMode("note");
      $("noteWidth").value = String(nextW);
      chooseTool(targetTool, notes.toolSettings[targetTool].color, nextW);
      playChime("mode");
      showGestureFeedback(`Cỡ nét ${nextW} (${targetTool === "highlight" ? "Highlight" : "Bút"})`);
    } else if (act === "save_changes") {
      if (viewer.document && hasUnsavedChanges && !savingChanges) {
        await saveCurrentDocumentChanges();
      } else {
        showGestureFeedback("Không có thay đổi mới cần lưu");
      }
    } else if (act === "dock_open" || act === "dock_close") {
      shell?.setWorkspaceDock(act === "dock_open");
      playChime("mode");
    } else if (act === "camera_start") {
      if (!viewer.document) { showGestureFeedback("Hãy mở file PDF trước khi bật camera"); return; }
      if (!camera.sessionId) $("cameraButton")?.click();
    } else if (act === "camera_stop") {
      if (camera.sessionId) $("cameraButton")?.click();
    } else if (act === "camera_pip_on" || act === "camera_pip_off") {
      shell?.setCameraPip(act === "camera_pip_on");
      playChime("mode");
    } else if (act === "inspector_hide" || act === "inspector_show") {
      shell?.setInspectorCollapsed(act === "inspector_hide");
      playChime("mode");
    } else if (act === "inspector_tab" && res.tab) {
      shell?.setInspectorCollapsed(false);
      shell?.setInspectorTab(res.tab);
      playChime("mode");
    } else if (act === "set_handedness" && res.handedness) {
      const chosen = await setDominantHand(res.handedness, {syncServer: true, persistPref: true});
      if (!currentUser) {
        guestGesturePrefs = {...guestGesturePrefs, handedness: chosen};
        setPrefBadge("Phiên tạm", false);
      }
      const handLabel = chosen === "left" ? "Tay trái" : "Tay phải";
      playChime("done");
      showGestureFeedback(`✋ Chỉ nhận 1 tay: ${handLabel}`);
    } else if (act === "set_sound_mute") {
      setSoundMuted(Boolean(res.muted ?? res.enabled), {announce: true});
    } else if (act === "voice_stop") {
      voice.stop();
      playChime("voice_cancel");
    } else if (act === "set_voice_provider" && res.provider) {
      if ($("voiceProvider")) $("voiceProvider").value = res.provider;
      await voice.setProvider(res.provider);
      playChime("done");
      showGestureFeedback(`🎙 Đã chuyển bộ giọng nói: ${res.provider}`);
    } else if (act === "set_wake_word") {
      if ($("voiceWakeToggle")) $("voiceWakeToggle").checked = !!res.enabled;
      playChime("mode");
      showGestureFeedback(res.enabled ? 'Đã bật từ khóa "Hệ thống"' : 'Đã tắt bắt buộc từ "Hệ thống"');
    } else if (act === "calibrate_cancel") {
      if (!$("calibrationBanner")?.hidden) $("calibrationCancel")?.click();
    } else if (act === "calibrate_reset") {
      $("calibrationReset")?.click();
    } else if (act === "set_zoom" && res.percent) {
      if (!viewer.document) return;
      await changeView("custom", Math.min(3, Math.max(0.25, Number(res.percent) / 100)));
      playChime("mode");
      showGestureFeedback(`Thu phóng ${res.percent}%`);
    } else if (act === "open_pdf_picker") {
      $("pdfInput")?.click();
    } else if (act === "next_document" || act === "prev_document") {
      const openable = libraryDocuments.filter(d => d.has_file);
      if (!openable.length) {
        showGestureFeedback("Chưa có tài liệu nào trong kho");
        return;
      }
      const curIdx = openable.findIndex(d => d.document_id === viewer.documentId);
      const step = act === "next_document" ? 1 : -1;
      const targetIdx = curIdx === -1 ? 0 : (curIdx + step + openable.length) % openable.length;
      await openDocumentFromLibrary(openable[targetIdx]);
    } else if (act === "go_view" && res.view) {
      shell?.activateView(res.view);
      playChime("mode");
    } else if (act === "set_theme" && res.theme) {
      shell?.setTheme(res.theme);
      playChime("mode");
    } else if (act === "clear_page_notes") {
      if (!viewer.document) return;
      const p = res.page ? Math.max(1, Math.min(viewer.totalPages, res.page)) : (viewer.currentPage || 1);
      if (notes.clearPage(p)) {
        playChime("mode");
        showGestureFeedback(`🧹 Đã xóa toàn bộ ghi chú trang ${p} (nói "Hệ thống hoàn tác" để khôi phục)`);
        controls();
      } else {
        showGestureFeedback(`Trang ${p} chưa có ghi chú`);
      }
    } else if (act === "delete_note") {
      if (!viewer.document) return;
      const targetPage = res.page ? Math.max(1, Math.min(viewer.totalPages, res.page)) : null;
      const outcome = notes.deleteStickyNote({
        page: targetPage,
        target: res.target || "prompt",
        noteIndex: res.note_index ?? null,
        keyword: res.keyword || "",
      });
      if (outcome.deleted) {
        playChime("voice_cancel");
        showGestureFeedback(`🗑 Đã xóa ghi chú #${outcome.note.noteIndex} trang ${outcome.page}: “${outcome.note.text.slice(0, 32)}” (nói "Hệ thống hoàn tác" để khôi phục)`);
        controls();
      } else if (outcome.reason === "empty") {
        showGestureFeedback(`Trang ${outcome.page} chưa có ghi chú chữ nào`);
      } else if (outcome.reason === "out_of_range") {
        const avail = outcome.notes.map(n => `#${n.noteIndex}`).join(", ");
        showGestureFeedback(`Trang ${outcome.page} không có ghi chú #${outcome.noteIndex} (hiện có: ${avail})`);
      } else if (outcome.reason === "ambiguous") {
        const list = outcome.notes.map(n => `#${n.noteIndex} "${n.text.slice(0, 18)}"`).join(", ");
        showGestureFeedback(`Có ${outcome.notes.length} ghi chú khớp “${res.keyword}”: ${list}. Hãy nói rõ số ghi chú.`);
      } else if (outcome.reason === "not_found") {
        showGestureFeedback(`Không tìm thấy ghi chú nào chứa “${res.keyword || ""}”`);
      } else {
        const list = outcome.notes.map(n => `#${n.noteIndex} "${n.text.slice(0, 18)}"`).join(", ");
        showGestureFeedback(`Trang ${outcome.page} có ${outcome.notes.length} ghi chú: ${list}. Nói "Hệ thống xóa ghi chú số ..." để chọn.`);
      }
    } else if (act === "next_annotated_page") {
      const annotatedPages = Object.entries(annotations.pages)
        .filter(([, strokes]) => Array.isArray(strokes) && strokes.length > 0)
        .map(([p]) => Number(p))
        .sort((a, b) => a - b);
      if (!annotatedPages.length) { showGestureFeedback("Tài liệu chưa có ghi chú nào"); return; }
      const target = annotatedPages.find(p => p > viewer.currentPage) ?? annotatedPages[0];
      resetScroll();
      await viewer.scrollToPage(target, "smooth");
      controls();
      showGestureFeedback(`🔖 Trang có ghi chú: ${target}`);
    } else if (act === "clear_all_summaries") {
      if (!viewer.document) return;
      if (clearAllSummariesForDoc()) {
        playChime("voice_cancel");
        showGestureFeedback("🗑 Đã xóa toàn bộ tóm tắt đã lưu");
        controls();
      } else {
        showGestureFeedback("Chưa có tóm tắt nào để xóa");
      }
    } else if (act === "delete_summary_page") {
      if (!viewer.document) return;
      const p = res.page ? Math.max(1, Math.min(viewer.totalPages, res.page)) : (viewer.currentPage || 1);
      if (deleteSummaryForPage(p)) {
        playChime("voice_cancel");
        showGestureFeedback(`🗑 Đã xóa tóm tắt trang ${p}`);
        controls();
      } else {
        showGestureFeedback(`Trang ${p} chưa có tóm tắt`);
      }
    } else if (act === "next_summary") {
      stepSelectedSummary(1);
    } else if (act === "prev_summary") {
      stepSelectedSummary(-1);
    } else if (act === "select_summary_page") {
      const items = summaries.list();
      if (!items.length) {
        openSummarySection();
        showGestureFeedback("Chưa có tóm tắt nào được lưu");
        controls();
        return;
      }
      if (res.page === "all") {
        selectedSummaryPage = "all";
        openSummarySection();
        renderSummaries();
        playChime("mode");
        showGestureFeedback(`📋 Đang xem tất cả ${items.length} tóm tắt`);
        controls();
        return;
      }
      let chosen = null;
      if (res.page === "first") chosen = items[0].page;
      else if (res.page === "last") chosen = items[items.length - 1].page;
      else if (res.page === "current") {
        const cur = viewer.currentPage || 1;
        if (!summaries.get(cur)) {
          openSummarySection();
          showGestureFeedback(`Trang ${cur} chưa có tóm tắt. Nói "Hệ thống tóm tắt trang này" để tạo.`);
          controls();
          return;
        }
        chosen = cur;
      } else if (typeof res.page === "number") {
        if (!summaries.get(res.page)) {
          openSummarySection();
          const avail = items.map(it => it.page).join(", ");
          showGestureFeedback(`Trang ${res.page} chưa có tóm tắt (đã lưu trang: ${avail})`);
          controls();
          return;
        }
        chosen = res.page;
      }
      if (chosen != null) {
        selectedSummaryPage = chosen;
        openSummarySection();
        renderSummaries();
        playChime("mode");
        showGestureFeedback(`📋 Đang mở tóm tắt trang ${chosen}`);
        controls();
      }
    } else if (act === "close_summary") {
      const sec = $("summarySection");
      if (!sec || sec.hidden) {
        showGestureFeedback("Khung tóm tắt đang ẩn");
      } else {
        sec.hidden = true;
        playChime("voice_cancel");
        showGestureFeedback("✕ Đã đóng khung tóm tắt (dữ liệu vẫn được giữ)");
        controls();
      }
    } else if (act === "open_summary") {
      openSummarySection();
      renderSummaries();
      playChime("mode");
      showGestureFeedback("📋 Đã mở khung tóm tắt độc lập");
      controls();
    } else if (act === "summary_dock_right") {
      setSummaryLayout("right");
      openSummarySection(false);
      playChime("mode");
      showGestureFeedback("◧ Đã mở khung tóm tắt lớn bên phải");
      controls();
    } else if (act === "summary_dock_top") {
      setSummaryLayout("bottom");
      openSummarySection(true);
      playChime("mode");
      showGestureFeedback("⬓ Đã tách khung tóm tắt thành mục lớn riêng");
      controls();
    } else if (act === "pin_summary") {
      await pinPageSummary(res.page || selectedSummaryPage || viewer.currentPage || 1);
    } else if (act === "summarize_page") {
      const targetPage = res.page && viewer.document
        ? Math.max(1, Math.min(viewer.totalPages, res.page))
        : (viewer.currentPage || 1);
      await summarizePageByNumber(targetPage);
    } else if (act === "sticky_note" && res.text) {
      if (!viewer.document) {
        showGestureFeedback("Hãy mở file PDF trước khi gắn ghi chú");
        return;
      }
      if (!noteMode) await setMode("note");
      if (notes.addStickyNote(res.text, viewer.currentPage)) {
        playChime("calibration");
        showGestureFeedback(`🎙 Đã ghim ghi chú: “${res.text.slice(0, 32)}”`);
        study.logEvent("sticky_note", {detail: `Trang ${viewer.currentPage || 1}`});
        controls();
      }
    }
  },
});

try {
  const savedLayout = localStorage.getItem(SUMMARY_DOCK_KEY);
  if (savedLayout === "top" || savedLayout === "bottom") summaryLayout = "bottom";
} catch {}

function deleteSummaryForPage(pageNum) {
  if (!summaries.deletePage(pageNum)) return false;
  if (selectedSummaryPage === pageNum) selectedSummaryPage = null;
  renderSummaries();
  if (currentUser && viewer.documentId) {
    account.deleteSummaryPage(viewer.documentId, pageNum).catch(() => {});
  }
  return true;
}

function clearAllSummariesForDoc() {
  if (!summaries.clearAll()) return false;
  selectedSummaryPage = null;
  if (currentUser && viewer.documentId) {
    account.clearSummaries(viewer.documentId).catch(() => {});
  }
  return true;
}

async function syncDocumentSummariesFromServer(documentId) {
  if (!currentUser || !documentId) return;
  const ticket = ++summarySyncTicket;
  try {
    const data = await account.getSummaries(documentId);
    if (ticket !== summarySyncTicket || !currentUser || viewer.documentId !== documentId) return;
    if (data && data.count > 0) {
      summaries.hydrate(data.pages || {}, {persistLocal: false});
    } else {
      summaries.hydrate({}, {persistLocal: false});
    }
    controls();
  } catch {}
}

function setSummaryLayout(pos, persist = true) {
  summaryLayout = (pos === "top" || pos === "bottom") ? "bottom" : "right";
  if (persist) {
    try { localStorage.setItem(SUMMARY_DOCK_KEY, summaryLayout); } catch {}
    if (currentUser) {
      account.updatePreferences({summary_dock: summaryLayout}).catch(() => {});
    }
  }
  const sec = $("summarySection");
  const dockBtn = $("summaryDockButton");
  if (sec) sec.classList.toggle("summary-drawer-right", summaryLayout === "right");
  if (dockBtn) {
    dockBtn.textContent = summaryLayout === "right" ? "⬓ Xuống dưới" : "◧ Khung phải";
  }
}

function openSummarySection(scrollIfBottom = true) {
  const sec = $("summarySection");
  if (!sec) return;
  sec.hidden = false;
  if (scrollIfBottom && summaryLayout === "bottom" && !document.body.classList.contains("presentation-mode")) {
    sec.scrollIntoView({behavior: "smooth", block: "nearest"});
  }
}

function stepSelectedSummary(delta) {
  const items = summaries.list();
  if (!items.length) {
    openSummarySection();
    showGestureFeedback("Chưa có tóm tắt nào được lưu");
    return false;
  }
  let idx = items.findIndex(it => it.page === selectedSummaryPage);
  if (idx === -1) idx = delta > 0 ? 0 : items.length - 1;
  else idx = (idx + delta + items.length) % items.length;
  selectedSummaryPage = items[idx].page;
  openSummarySection();
  renderSummaries();
  playChime("mode");
  showGestureFeedback(`📋 Tóm tắt trang ${selectedSummaryPage} (${idx + 1}/${items.length})`);
  controls();
  return true;
}

function formatSummaryMeta(item) {
  const prov = item.provider === "gemini" ? "Gemini" : item.provider === "groq" ? "Groq" : "Cục bộ";
  return item.latencyMs ? `${prov} · ${item.latencyMs}ms` : prov;
}

function renderSummaries() {
  const tabsEl = $("summaryTabs");
  const readerEl = $("summaryReader");
  const countEl = $("summaryCountBadge");
  const clearBtn = $("summaryClearAllButton");
  const prevBtn = $("summaryPrevBtn");
  const nextBtn = $("summaryNextBtn");
  if (!tabsEl || !readerEl) return;

  const items = summaries.list();
  syncNotesHubSnapshot();
  if (countEl) countEl.textContent = `${items.length} trang`;
  if (clearBtn) clearBtn.hidden = items.length === 0;
  if ($("summaryToggleButton")) {
    $("summaryToggleButton").textContent = `📋 Tóm tắt (${items.length})`;
  }

  if (!items.length) {
    selectedSummaryPage = null;
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    tabsEl.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "summary-empty";
    empty.innerHTML = 'Chưa có tóm tắt nào. Nói <i>"Hệ thống tóm tắt trang này"</i> hoặc bấm <b>+ Tóm tắt</b>.';
    readerEl.replaceChildren(empty);
    return;
  }

  let activeKey = selectedSummaryPage;
  if (activeKey !== "all" && !(typeof activeKey === "number" && items.some(it => it.page === activeKey))) {
    const curItem = items.find(it => it.page === viewer.currentPage);
    activeKey = curItem ? curItem.page : items[0].page;
    selectedSummaryPage = activeKey;
  }

  const canStep = items.length > 1 || activeKey === "all";
  if (prevBtn) prevBtn.disabled = !canStep;
  if (nextBtn) nextBtn.disabled = !canStep;

  const allTab = document.createElement("button");
  allTab.type = "button";
  allTab.className = `summary-tab${activeKey === "all" ? " active" : ""}`;
  allTab.textContent = `📚 Tất cả (${items.length})`;
  allTab.addEventListener("click", () => {
    selectedSummaryPage = "all";
    renderSummaries();
  });

  const pageTabs = items.map(item => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = `summary-tab${activeKey === item.page ? " active" : ""}`;
    tab.dataset.summaryPage = String(item.page);
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `Trang ${item.page}`;
    tab.appendChild(titleSpan);
    if (item.page === viewer.currentPage) {
      const tag = document.createElement("span");
      tag.className = "summary-tab-tag";
      tag.textContent = "• đang đọc";
      tab.appendChild(tag);
    }
    tab.addEventListener("click", () => {
      selectedSummaryPage = item.page;
      renderSummaries();
    });
    return tab;
  });
  tabsEl.replaceChildren(allTab, ...pageTabs);

  if (activeKey === "all") {
    const grid = document.createElement("div");
    grid.className = "summary-all-grid";
    for (const item of items) {
      const card = document.createElement("article");
      card.className = `summary-item${item.page === viewer.currentPage ? " active-page" : ""}`;
      card.dataset.summaryPage = String(item.page);

      const head = document.createElement("div");
      head.className = "summary-item-head";

      const left = document.createElement("div");
      const jumpBtn = document.createElement("button");
      jumpBtn.type = "button";
      jumpBtn.className = "summary-page-jump";
      jumpBtn.textContent = `Trang ${item.page}`;
      jumpBtn.title = `Chuyển tới trang ${item.page}`;
      jumpBtn.addEventListener("click", async () => {
        if (!viewer.document) return;
        resetScroll();
        await viewer.scrollToPage(item.page, "smooth");
        controls();
      });
      const meta = document.createElement("span");
      meta.className = "summary-meta";
      meta.textContent = formatSummaryMeta(item);
      left.append(jumpBtn, meta);

      const actions = document.createElement("div");
      actions.className = "summary-item-actions";
      const focusBtn = document.createElement("button");
      focusBtn.type = "button";
      focusBtn.className = "button secondary compact-btn";
      focusBtn.textContent = "👁 Xem to";
      focusBtn.addEventListener("click", () => {
        selectedSummaryPage = item.page;
        renderSummaries();
      });
      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = "button secondary compact-btn";
      pinBtn.textContent = "📌";
      pinBtn.title = `Ghim tóm tắt trang ${item.page}`;
      pinBtn.addEventListener("click", () => pinPageSummary(item.page));
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "button secondary compact-btn";
      delBtn.textContent = "🗑";
      delBtn.title = `Xóa tóm tắt trang ${item.page}`;
      delBtn.setAttribute("aria-label", `Xóa tóm tắt trang ${item.page}`);
      delBtn.addEventListener("click", () => {
        if (deleteSummaryForPage(item.page)) {
          playChime("voice_cancel");
          showGestureFeedback(`🗑 Đã xóa tóm tắt trang ${item.page}`);
          controls();
        }
      });
      actions.append(focusBtn, pinBtn, delBtn);
      head.append(left, actions);

      const ul = document.createElement("ul");
      ul.className = "summary-item-bullets";
      for (const bullet of item.bullets) {
        const li = document.createElement("li");
        li.textContent = bullet;
        ul.appendChild(li);
      }
      card.append(head, ul);
      grid.appendChild(card);
    }
    readerEl.replaceChildren(grid);
    return;
  }

  const activeItem = items.find(it => it.page === activeKey) || items[0];
  const activeIdx = items.indexOf(activeItem);
  const detail = document.createElement("div");
  detail.className = "summary-detail";

  const head = document.createElement("div");
  head.className = "summary-detail-head";

  const titleWrap = document.createElement("div");
  const h3 = document.createElement("h3");
  h3.className = "summary-detail-title";
  h3.textContent = `Tóm tắt trang ${activeItem.page}${activeItem.page === viewer.currentPage ? " (đang đọc)" : ""}`;
  const meta = document.createElement("div");
  meta.className = "summary-detail-meta";
  meta.textContent = `${formatSummaryMeta(activeItem)} · Mục ${activeIdx + 1}/${items.length}`;
  titleWrap.append(h3, meta);

  const actions = document.createElement("div");
  actions.className = "summary-detail-actions";

  const goBtn = document.createElement("button");
  goBtn.type = "button";
  goBtn.className = "button secondary compact-btn";
  goBtn.textContent = `📄 Tới trang ${activeItem.page}`;
  goBtn.addEventListener("click", async () => {
    if (!viewer.document) return;
    resetScroll();
    await viewer.scrollToPage(activeItem.page, "smooth");
    controls();
  });

  const regenBtn = document.createElement("button");
  regenBtn.type = "button";
  regenBtn.className = "button secondary compact-btn";
  regenBtn.textContent = "↻ Tóm tắt lại";
  regenBtn.addEventListener("click", () => summarizePageByNumber(activeItem.page));

  const pinBtn = document.createElement("button");
  pinBtn.type = "button";
  pinBtn.className = "button secondary compact-btn";
  pinBtn.textContent = "📌 Ghim lên PDF";
  pinBtn.addEventListener("click", () => pinPageSummary(activeItem.page));

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "button secondary compact-btn";
  delBtn.textContent = "🗑 Xóa";
  delBtn.setAttribute("aria-label", `Xóa tóm tắt trang ${activeItem.page}`);
  delBtn.addEventListener("click", () => {
    if (deleteSummaryForPage(activeItem.page)) {
      playChime("voice_cancel");
      showGestureFeedback(`🗑 Đã xóa tóm tắt trang ${activeItem.page}`);
      controls();
    }
  });

  actions.append(goBtn, regenBtn, pinBtn, delBtn);
  head.append(titleWrap, actions);

  const ul = document.createElement("ul");
  ul.className = "summary-detail-bullets";
  for (const bullet of activeItem.bullets) {
    const li = document.createElement("li");
    li.textContent = bullet;
    ul.appendChild(li);
  }
  detail.append(head, ul);
  readerEl.replaceChildren(detail);
}

async function summarizePageByNumber(pageNum) {
  if (!viewer.document) {
    showGestureFeedback("Hãy mở file PDF trước khi tóm tắt");
    return false;
  }
  const target = Math.max(1, Math.min(viewer.totalPages, pageNum || viewer.currentPage || 1));
  showGestureFeedback(`🤖 Đang tóm tắt trang ${target}…`);
  try {
    const pageInfo = await viewer.getPageText(target);
    const sumProvider = (voice.provider === "groq" || voice.provider === "gemini") ? voice.provider : "auto";
    const resp = await fetch("/api/voice/summarize", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({text: pageInfo.fullText, page: target, provider: sumProvider}),
      signal: AbortSignal.timeout(15000),
    });
    const data = await resp.json();
    if (!resp.ok) {
      showGestureFeedback(data.detail || "Không tóm tắt được trang này");
      return false;
    }
    selectedSummaryPage = target;
    const savedEntry = summaries.set(target, {
      bullets: data.bullets || [],
      summary: data.summary || "",
      provider: data.provider || "local",
      latencyMs: data.latency_ms || 0,
    });
    if (currentUser && savedEntry) {
      account.saveSummaryPage(viewer.documentId, target, {
        bullets: savedEntry.bullets,
        summary: savedEntry.summary,
        provider: savedEntry.provider,
        latency_ms: savedEntry.latencyMs,
      }).catch(() => {});
    }
    openSummarySection();
    controls();
    $("summaryTabs")?.querySelector(`[data-summary-page="${target}"]`)?.scrollIntoView({inline: "nearest", block: "nearest", behavior: "smooth"});
    playChime("calibration");
    showGestureFeedback(`✓ Đã lưu & mở tóm tắt trang ${target}`);
    return true;
  } catch (err) {
    showGestureFeedback(`Lỗi tóm tắt: ${err.message}`);
    return false;
  }
}

async function pinPageSummary(pageNum) {
  if (!viewer.document) return false;
  const fallbackPage = typeof selectedSummaryPage === "number" ? selectedSummaryPage : viewer.currentPage;
  const item = summaries.get(pageNum) || summaries.get(fallbackPage) || summaries.list().slice(-1)[0];
  if (!item) {
    showGestureFeedback("Chưa có tóm tắt nào để ghim");
    return false;
  }
  if (!noteMode) await setMode("note");
  if (notes.addStickyNote(item.summary.replace(/^•\s*/gm, ""), item.page)) {
    playChime("calibration");
    showGestureFeedback(`📌 Đã ghim tóm tắt lên trang ${item.page}`);
    controls();
    return true;
  }
  return false;
}

setSummaryLayout(summaryLayout, false);
renderSummaries();
$("summaryToggleButton")?.addEventListener("click", () => {
  const sec = $("summarySection");
  if (!sec) return;
  if (sec.hidden) {
    openSummarySection();
    renderSummaries();
  } else {
    sec.hidden = true;
  }
  controls();
});
$("summaryAddButton")?.addEventListener("click", () => summarizePageByNumber(viewer.currentPage || 1));
$("summaryPrevBtn")?.addEventListener("click", () => stepSelectedSummary(-1));
$("summaryNextBtn")?.addEventListener("click", () => stepSelectedSummary(1));
$("summaryDockButton")?.addEventListener("click", () => {
  setSummaryLayout(summaryLayout === "right" ? "bottom" : "right");
  openSummarySection(summaryLayout === "bottom");
});
$("summaryClearAllButton")?.addEventListener("click", () => {
  if (clearAllSummariesForDoc()) {
    playChime("voice_cancel");
    showGestureFeedback("🗑 Đã xóa toàn bộ tóm tắt đã lưu");
    controls();
  }
});
$("summaryCloseButton")?.addEventListener("click", () => {
  const sec = $("summarySection");
  if (sec) sec.hidden = true;
  controls();
});

$("voiceButton").addEventListener("click", () => voice.toggle());
$("voiceSpeakBtn")?.addEventListener("click", () => voice.triggerOnce());
$("voiceRetryBtn")?.addEventListener("click", () => voice.restartTurn());
$("voiceCancelBtn")?.addEventListener("click", () => {
  voice.cancelTurn();
  playChime("voice_cancel");
  showGestureFeedback("✖ Đã hủy lượt nói");
});
$("voiceStopBtn")?.addEventListener("click", () => voice.stop());
$("voiceProvider").addEventListener("change", e => voice.setProvider(e.target.value));
window.addEventListener("keydown", event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.matches("input,select,textarea")) return;
  if ($("authDialog")?.open || $("unsavedDialog")?.open || $("commandDialog")?.open || $("susDialog")?.open) return;
  if (event.code === "KeyV") voice.startPushToTalk();
  else if (event.code === "KeyR" && voice.turnOpen) {
    event.preventDefault();
    voice.restartTurn();
  }
});
window.addEventListener("keyup", event => {
  if (event.code === "KeyV") voice.stopPushToTalk();
});

const initialCal = loadSavedCalibration();
if (initialCal) updateGainBadge(initialCal.gain_multiplier, initialCal.calibrated);

// --- Module 2 (Auth), Module 3 (Preferences) & Module 4 (Server Notes) ---

function setNoteSyncBadge(label, state = "default") {
  const badge = $("noteSyncBadge");
  if (!badge) return;
  badge.textContent = label;
  badge.className = state === true || state === "synced"
    ? "badge synced"
    : state === "unsaved"
      ? "badge unsaved"
      : "badge";
}

function updateUnsavedUi() {
  if (!viewer.document) return;
  if (hasUnsavedChanges) {
    setNoteSyncBadge("Chưa lưu thay đổi", "unsaved");
  } else if (currentUser) {
    setNoteSyncBadge(isInLibrary(viewer.documentId) ? "Đã lưu" : "Chưa có trên server", isInLibrary(viewer.documentId));
  } else {
    setNoteSyncBadge("Khách · Đã lưu", false);
  }
}

function syncQuickDocSelect() {
  const sel = $("quickDocSelect");
  if (!sel) return;
  const playable = currentUser ? libraryDocuments.filter(d => d.has_file) : [];
  if (!playable.length) {
    sel.hidden = true;
    sel.replaceChildren();
    return;
  }
  sel.hidden = false;
  const options = [];
  const hasCurrentInList = playable.some(d => d.document_id === viewer.documentId);
  if (!hasCurrentInList) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "📂 Chọn nhanh từ kho…";
    placeholder.selected = true;
    options.push(placeholder);
  }
  for (const doc of playable) {
    const opt = document.createElement("option");
    opt.value = doc.document_id;
    opt.textContent = `📄 ${doc.document_name || doc.document_id.slice(0, 12)}`;
    opt.selected = doc.document_id === viewer.documentId;
    options.push(opt);
  }
  sel.replaceChildren(...options);
  sel.disabled = importBusy || exporting || savingChanges;
}

async function saveCurrentDocumentChanges() {
  if (!viewer.document || !viewer.documentId || savingChanges) return false;
  notes.pauseLive();
  annotations.save({syncRemote: false});
  savingChanges = true;
  controls();
  showError();
  try {
    if (currentUser) {
      if (!isInLibrary(viewer.documentId) && viewer.sourceBytes) {
        const uploadedOk = await uploadCurrentPdfToLibrary(currentFileName);
        if (!uploadedOk) return false;
      }
      if (annotations.hasNotes || Object.keys(lastSavedPagesSnapshot).length > 0) {
        lastNotesPush = pushNotesToServer({
          documentId: viewer.documentId,
          pages: structuredClone(annotations.pages),
        });
        const savedOk = await lastNotesPush;
        if (!savedOk) return false;
      }
      await account.updateDocumentProgress(viewer.documentId, {
        last_page: Math.max(1, viewer.currentPage || 1),
        page_count: viewer.totalPages || 0,
      }).catch(() => {});
      await loadSavedDocuments();
    }
    lastSavedPagesSnapshot = structuredClone(annotations.pages);
    hasUnsavedChanges = false;
    updateUnsavedUi();
    showGestureFeedback(currentUser ? "💾 Đã lưu thay đổi lên máy chủ" : "💾 Đã lưu thay đổi trong trình duyệt");
    return true;
  } finally {
    savingChanges = false;
    controls();
  }
}

function resolveUnsavedDialog(result) {
  const dialog = $("unsavedDialog");
  if (dialog?.open) dialog.close();
  const resolver = pendingConfirmResolver;
  pendingConfirmResolver = null;
  if (resolver) resolver(result);
}

function confirmBeforeLeavingDocument(targetLabel = "tài liệu mới") {
  if (!viewer.document || !hasUnsavedChanges) return Promise.resolve(true);
  const currentTitle = currentFileName || $("fileName")?.textContent || "tài liệu hiện tại";
  $("unsavedMessage").textContent =
    `Tài liệu "${currentTitle}" đang có ghi chú hoặc thay đổi chưa lưu. Bạn có muốn lưu lại trước khi chuyển sang ${targetLabel} không?`;
  const dialog = $("unsavedDialog");
  if (!dialog.open) dialog.showModal();
  return new Promise(resolve => {
    pendingConfirmResolver = resolve;
  });
}

function setPrefBadge(label, synced = false) {
  const badge = $("prefStatus");
  if (!badge) return;
  badge.textContent = label;
  badge.className = synced ? "badge synced" : "badge";
}

function updatePrefOutputs() {
  $("prefScrollGainValue").textContent = String(Math.round(Number($("prefScrollGain").value)));
  $("prefScrollDeadzoneValue").textContent = Number($("prefScrollDeadzone").value).toFixed(4);
  $("prefSwipeMinDxValue").textContent = Number($("prefSwipeMinDx").value).toFixed(2);
  $("prefPinchOnValue").textContent = Number($("prefPinchOn").value).toFixed(2);
}

function setPresetUi(presetKey) {
  const key = PRESET_DESCRIPTIONS[presetKey] ? presetKey : "balanced";
  selectedPreset = key;
  for (const btn of document.querySelectorAll("#prefPresets [data-pref-preset]")) {
    btn.classList.toggle("is-active", btn.dataset.prefPreset === key);
  }
  if ($("prefPresetDesc")) $("prefPresetDesc").textContent = PRESET_DESCRIPTIONS[key];
}

function applyPrefsToForm(prefs) {
  let hand = prefs.handedness === "left" ? "left" : "right";
  if (!currentUser) {
    try {
      const savedGuestHand = localStorage.getItem(DOMINANT_HAND_KEY);
      if (savedGuestHand === "left" || savedGuestHand === "right") hand = savedGuestHand;
    } catch {}
  }
  $("prefHandedness").value = hand;
  if ($("cameraHandSelect")) $("cameraHandSelect").value = hand;
  try { localStorage.setItem(DOMINANT_HAND_KEY, hand); } catch {}
  shell?.setDominantHandUi?.(hand);
  $("prefScrollGain").value = String(prefs.scroll_gain ?? 3000);
  $("prefScrollDeadzone").value = String(prefs.scroll_deadzone ?? 0.0012);
  $("prefSwipeMinDx").value = String(prefs.swipe_min_dx ?? 0.58);
  $("prefPinchOn").value = String(prefs.pinch_on ?? 0.28);
  soundEnabled = prefs.sound_enabled !== false;
  soundMuted = !soundEnabled;
  if ($("prefSoundEnabled")) $("prefSoundEnabled").checked = soundEnabled;
  updateSoundMuteUi();
  setPresetUi(prefs.preset || "balanced");
  updatePrefOutputs();
}

function updateAccountUi() {
  const loggedIn = !!currentUser;
  $("openAuthButton").hidden = loggedIn;
  $("userChip").hidden = !loggedIn;
  $("userDisplayName").textContent = loggedIn
    ? `${currentUser.display_name} (@${currentUser.username})`
    : "";
  $("prefSaveButton").disabled = prefBusy;
  $("prefResetButton").disabled = prefBusy;
  $("prefSaveButton").textContent = loggedIn ? "Lưu cài đặt" : "Áp dụng phiên";
  $("prefHint").textContent = loggedIn
    ? "Lưu vào tài khoản (cử chỉ, âm thanh, giao diện, hiệu chỉnh) và áp dụng ngay cho camera."
    : "Khách có thể áp dụng ngay cho phiên hiện tại; đăng nhập để lưu lâu dài theo tài khoản.";
  const storageHint = $("noteStorageHint");
  if (storageHint) {
    storageHint.textContent = loggedIn
      ? "Ghi chú lưu theo tài khoản khi bấm Lưu thay đổi (Ctrl+S) · Esc để về Đọc · Bản PDF gốc giữ nguyên."
      : "Ghi chú tạm lưu trong trình duyệt hiện tại · Đăng nhập để lưu lên máy chủ · Bản PDF gốc giữ nguyên.";
  }
}

function formatUpdatedAt(timestamp) {
  if (!timestamp) return "";
  const d = new Date(timestamp * 1000);
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isInLibrary(documentId) {
  return !!documentId && libraryDocuments.some(d => d.document_id === documentId && d.has_file);
}

function updateSaveCurrentDocButton() {
  const btn = $("saveCurrentDocButton");
  if (!btn) return;
  const alreadySaved = isInLibrary(viewer.documentId);
  btn.hidden = !currentUser || !viewer.documentId || !viewer.sourceBytes || alreadySaved;
  btn.disabled = importBusy || exporting;
}

function resetEmptyViewer() {
  clearTimeout(progressTimer);
  currentFileName = "";
  openedFromLibrary = false;
  hasUnsavedChanges = false;
  lastSavedPagesSnapshot = {};
  selectedSummaryPage = null;
  summaries.clear();
  if ($("summarySection")) $("summarySection").hidden = true;
  noteMode = false;
  $("fileName").textContent = "Chưa có tài liệu";
  setDocumentTypeBadge("");
  $("pdfStatus").textContent = "Chọn một file để bắt đầu";
  $("canvasHost").hidden = true;
  $("pdfEmpty").hidden = false;
  $("cameraPlaceholder").textContent = "Mở PDF để bật camera";
  $("cameraMessage").textContent = "Chọn PDF trước khi bắt đầu nhận diện.";
  renderNoteList();
  renderSummaries();
  syncNotesHubSnapshot();
  syncQuickDocSelect();
  controls();
}

function scheduleProgressSync(documentId, lastPage, pageCount) {
  clearTimeout(progressTimer);
  progressTimer = setTimeout(async () => {
    if (!currentUser || viewer.documentId !== documentId) return;
    try {
      await account.updateDocumentProgress(documentId, {last_page: lastPage, page_count: pageCount});
      await loadSavedDocuments();
    } catch {}
  }, 600);
}

async function uploadCurrentPdfToLibrary(name) {
  if (!currentUser || !viewer.documentId || !viewer.sourceBytes) return false;
  setNoteSyncBadge("Đang lưu tài liệu…", false);
  const btn = $("saveCurrentDocButton");
  if (btn) btn.disabled = true;
  try {
    const item = await account.uploadDocument(viewer.sourceBytes, {
      name: toLibraryUploadName(name || currentFileName),
      pageCount: viewer.totalPages || 0,
    });
    openedFromLibrary = true;
    if (item?.document_name) docNames.set(item.document_id, item.document_name);
    await loadSavedDocuments();
    setNoteSyncBadge("Đã lưu vào kho", true);
    showGestureFeedback("☁️ Đã lưu PDF vào kho tài liệu");
    return true;
  } catch (error) {
    setNoteSyncBadge("Lưu PDF lỗi", false);
    showError(`Không lưu được file PDF vào kho: ${error.message}`);
    return false;
  } finally {
    updateSaveCurrentDocButton();
  }
}

async function openDocumentFromLibrary(doc) {
  if (importBusy || exporting || savingChanges || !currentUser || !doc?.has_file) return;
  clearTimeout(progressTimer);
  notes.pauseLive();
  const proceed = await confirmBeforeLeavingDocument(`"${doc.document_name || "tài liệu đã chọn"}"`);
  if (!proceed) {
    syncQuickDocSelect();
    return;
  }
  annotations.save({syncRemote: false});
  await lastNotesPush;
  importBusy = true;
  showError();
  controls();
  $("pdfStatus").textContent = "Đang tải PDF từ kho…";
  const previousName = currentFileName;
  const previousOpenedFromLibrary = openedFromLibrary;
  currentFileName = doc.document_name || `${doc.document_id.slice(0, 12)}.pdf`;
  openedFromLibrary = true;
  savedWorkspaceScroll = 0;
  try {
    await camera.stop();
    shell?.activateView("workspace", {skipCallback: true});
    void $("pdfStage")?.offsetWidth;
    const bytes = await account.downloadDocumentBytes(doc.document_id);
    $("pdfEmpty").hidden = true;
    $("canvasHost").hidden = false;
    await viewer.openBytes(bytes, {
      documentId: doc.document_id,
      initialPage: doc.last_page || 1,
    });
    $("fileName").textContent = currentFileName;
    setDocumentTypeBadge(currentFileName);
    $("pdfStatus").textContent = viewer.isSlideDeck ? `${viewer.totalPages} slide` : `${viewer.totalPages} trang`;
    $("cameraPlaceholder").textContent = "Sẵn sàng bật camera";
    $("cameraMessage").textContent = "Bấm Bật camera và đưa tay vào khung hình.";
    await account.updateDocumentProgress(doc.document_id, {
      last_page: viewer.currentPage,
      page_count: viewer.totalPages,
    }).catch(() => {});
    await loadSavedDocuments();
    syncNotesHubSnapshot();
    showGestureFeedback("📂 Đã mở từ kho tài liệu");
  } catch (error) {
    currentFileName = viewer.document ? previousName : "";
    openedFromLibrary = viewer.document ? previousOpenedFromLibrary : false;
    showError(error.message);
    if (!viewer.document) {
      resetEmptyViewer();
    } else {
      $("pdfStatus").textContent = `${viewer.totalPages} trang`;
    }
  } finally {
    importBusy = false;
    controls();
  }
}

function renderSavedDocuments(documents) {
  libraryDocuments = documents || [];
  updateSaveCurrentDocButton();
  syncQuickDocSelect();
  const container = $("savedDocumentsList");
  if (!container) return;
  if (!currentUser) {
    setNoteSyncBadge("Khách", false);
    const p = document.createElement("p");
    p.className = "side-hint";
    p.textContent = "Đăng nhập để tự động lưu các file PDF đã import vào kho tài liệu theo tài khoản.";
    container.replaceChildren(p);
    return;
  }
  if (!viewer.document) {
    setNoteSyncBadge(libraryDocuments.length ? `${libraryDocuments.length} tài liệu` : "Đã đồng bộ", true);
  }
  if (!libraryDocuments.length) {
    const p = document.createElement("p");
    p.className = "side-hint";
    p.textContent = "Kho tài liệu của bạn đang trống. Hãy bấm + Import PDF để lưu tài liệu đầu tiên.";
    container.replaceChildren(p);
    syncNotesHubSnapshot();
    return;
  }
  const filteredDocs = shell ? shell.filterDocuments(libraryDocuments) : libraryDocuments;
  if (!filteredDocs.length) {
    const p = document.createElement("p");
    p.className = "side-hint";
    p.textContent = "Không có tài liệu nào khớp bộ lọc hiện tại.";
    container.replaceChildren(p);
    syncNotesHubSnapshot();
    return;
  }
  const items = filteredDocs.map(doc => {
    const row = document.createElement("div");
    const isCurrent = doc.document_id === viewer.documentId;
    row.className = isCurrent ? "doc-item current" : "doc-item";

    const meta = document.createElement("div");
    meta.className = "doc-meta";
    const title = document.createElement("span");
    title.className = doc.has_file ? "doc-title clickable" : "doc-title";
    title.textContent = doc.document_name || `${doc.document_id.slice(0, 12)}…`;
    title.title = doc.document_name || doc.document_id;
    if (doc.has_file) {
      title.addEventListener("click", () => openDocumentFromLibrary(doc));
    }

    const sub = document.createElement("div");
    sub.className = "doc-sub";
    const parts = [];
    parts.push(doc.page_count ? `Trang ${doc.last_page}/${doc.page_count}` : `Trang ${doc.last_page}`);
    if (doc.file_size) parts.push(formatBytes(doc.file_size));
    const updatedText = formatUpdatedAt(doc.updated_at);
    if (updatedText) parts.push(updatedText);
    if (isCurrent) parts.push("Đang mở");
    const infoSpan = document.createElement("span");
    infoSpan.textContent = parts.join(" · ");
    sub.append(infoSpan);
    if (doc.has_notes) {
      const tag = document.createElement("span");
      tag.className = "doc-note-tag";
      tag.textContent = "Ghi chú";
      sub.append(tag);
    }
    meta.append(title, sub);
    if (doc.page_count > 0) {
      const track = document.createElement("div");
      track.className = "doc-progress-track";
      const bar = document.createElement("div");
      bar.className = "doc-progress-bar";
      const pct = Math.max(4, Math.min(100, Math.round((doc.last_page / doc.page_count) * 100)));
      bar.style.width = `${pct}%`;
      track.append(bar);
      meta.append(track);
    }

    const actions = document.createElement("div");
    actions.className = "doc-actions";
    if (doc.has_file) {
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "doc-open";
      openBtn.textContent = isCurrent ? "Đọc tiếp" : "Mở";
      openBtn.disabled = importBusy || exporting;
      openBtn.addEventListener("click", () => openDocumentFromLibrary(doc));
      actions.append(openBtn);
    }
    if (doc.has_notes || isCurrent) {
      const noteBtn = document.createElement("button");
      noteBtn.type = "button";
      noteBtn.className = "button secondary compact-btn";
      noteBtn.textContent = "Ghi chú";
      noteBtn.addEventListener("click", async () => {
        if (!isCurrent && doc.has_file) await openDocumentFromLibrary(doc);
        if (viewer.documentId === doc.document_id || isCurrent) shell?.openNotesForDocument(doc.document_id);
      });
      actions.append(noteBtn);
    }

    const del = document.createElement("button");
    del.type = "button";
    del.className = "doc-delete";
    del.textContent = "Xóa";
    del.addEventListener("click", async () => {
      del.disabled = true;
      showError();
      try {
        await account.deleteDocument(doc.document_id);
        if (doc.document_id === viewer.documentId) {
          openedFromLibrary = false;
          annotations.hydrate({}, {persistLocal: false});
          lastSavedPagesSnapshot = {};
          hasUnsavedChanges = false;
          summaries.clearAll();
          selectedSummaryPage = null;
          renderSummaries();
          notes.redraw();
          updateUnsavedUi();
          setNoteSyncBadge("Đã xóa khỏi kho", false);
          controls();
        }
        await loadSavedDocuments();
        showGestureFeedback("🗑 Đã xóa tài liệu khỏi kho");
      } catch (error) {
        showError(error.message);
        del.disabled = false;
      }
    });
    actions.append(del);

    row.append(meta, actions);
    return row;
  });
  container.replaceChildren(...items);
  syncNotesHubSnapshot();
}

$("saveCurrentDocButton")?.addEventListener("click", async () => {
  if (importBusy || exporting || savingChanges) return;
  await saveCurrentDocumentChanges();
});

$("quickDocSelect")?.addEventListener("change", async event => {
  const targetId = event.target.value;
  if (!targetId || targetId === viewer.documentId) return;
  const doc = libraryDocuments.find(d => d.document_id === targetId && d.has_file);
  if (doc) await openDocumentFromLibrary(doc);
  else syncQuickDocSelect();
});

$("unsavedSaveButton")?.addEventListener("click", async () => {
  for (const id of ["unsavedSaveButton", "unsavedDiscardButton", "unsavedCancelButton", "closeUnsavedButton"]) {
    $(id).disabled = true;
  }
  try {
    const ok = await saveCurrentDocumentChanges();
    resolveUnsavedDialog(ok);
  } finally {
    for (const id of ["unsavedSaveButton", "unsavedDiscardButton", "unsavedCancelButton", "closeUnsavedButton"]) {
      $(id).disabled = false;
    }
  }
});

$("unsavedDiscardButton")?.addEventListener("click", () => {
  annotations.hydrate(structuredClone(lastSavedPagesSnapshot), {persistLocal: true});
  notes.redraw();
  hasUnsavedChanges = false;
  updateUnsavedUi();
  controls();
  resolveUnsavedDialog(true);
});

$("unsavedCancelButton")?.addEventListener("click", () => resolveUnsavedDialog(false));
$("closeUnsavedButton")?.addEventListener("click", () => resolveUnsavedDialog(false));
$("unsavedDialog")?.addEventListener("cancel", event => {
  event.preventDefault();
  resolveUnsavedDialog(false);
});

async function loadPreferences() {
  try {
    const prefs = await account.getPreferences();
    if (currentUser) {
      applyPrefsToForm(prefs);
      if (prefs.theme) shell?.setTheme(prefs.theme, {notify: false, persist: false});
      if (prefs.summary_dock) setSummaryLayout(prefs.summary_dock, false);
      if (prefs.calibration_profile) {
        saveCalibration(prefs.calibration_profile, {syncRemote: false});
        updateGainBadge(prefs.calibration_profile.gain_multiplier, prefs.calibration_profile.calibrated);
      } else {
        updateGainBadge(1.0, false);
      }
      setPrefBadge(prefs.updated_at ? "Đã đồng bộ" : "Mặc định", true);
    } else {
      applyPrefsToForm(guestGesturePrefs);
      const guestCal = loadSavedCalibration();
      if (guestCal) updateGainBadge(guestCal.gain_multiplier, guestCal.calibrated);
      else updateGainBadge(1.0, false);
      setPrefBadge("Mặc định", false);
    }
  } catch (error) {
    setPrefBadge("Lỗi tải", false);
  }
}

async function loadSavedDocuments() {
  if (!currentUser) {
    renderSavedDocuments([]);
    return;
  }
  try {
    const data = await account.listDocuments();
    renderSavedDocuments(data.documents || []);
  } catch (error) {
    showError(error.message);
  }
}

async function syncDocumentNotesFromServer(documentId) {
  if (!currentUser || !documentId) return;
  const ticket = ++notesSyncTicket;
  setNoteSyncBadge("Đang tải…", false);
  try {
    const data = await account.getNotes(documentId);
    if (ticket !== notesSyncTicket || !currentUser || viewer.documentId !== documentId) return;
    if (data.exists) {
      annotations.hydrate(data.pages || {}, {persistLocal: false});
      lastSavedPagesSnapshot = structuredClone(annotations.pages);
      hasUnsavedChanges = false;
      setNoteSyncBadge("Đã đồng bộ", true);
    } else if (annotations.hasNotes && !openedFromLibrary) {
      lastSavedPagesSnapshot = {};
      hasUnsavedChanges = true;
      setNoteSyncBadge("Chưa lưu thay đổi", "unsaved");
    } else {
      annotations.hydrate({}, {persistLocal: false});
      lastSavedPagesSnapshot = {};
      hasUnsavedChanges = false;
      setNoteSyncBadge(isInLibrary(documentId) ? "Đã lưu PDF" : "Chưa có trên server", isInLibrary(documentId));
    }
    notes.redraw();
    controls();
    await loadSavedDocuments();
  } catch (error) {
    if (ticket === notesSyncTicket) {
      setNoteSyncBadge("Lỗi đồng bộ", false);
      showError(error.message);
    }
  }
}

async function pushNotesToServer({documentId, pages}) {
  if (!currentUser || !documentId) return false;
  setNoteSyncBadge("Đang lưu…", false);
  try {
    await account.saveNotes(documentId, {
      document_name: docNames.get(documentId) || currentFileName || "",
      last_page: Math.max(1, viewer.currentPage || 1),
      pages,
    });
    if (currentUser) {
      setNoteSyncBadge("Đã đồng bộ", true);
      await loadSavedDocuments();
    }
    return true;
  } catch (error) {
    setNoteSyncBadge("Lưu lỗi", false);
    showError(`Không đồng bộ được ghi chú lên máy chủ: ${error.message}`);
    return false;
  }
}

async function refreshAccountSession({reloadDocumentNotes = false} = {}) {
  try {
    const session = await account.me();
    currentUser = session.authenticated ? session.user : null;
  } catch {
    currentUser = null;
  }
  summaries.setScope(currentUser ? `user:${currentUser.id}` : "guest");
  updateAccountUi();
  await loadPreferences();
  await loadSavedDocuments();
  if (reloadDocumentNotes && viewer.documentId) {
    summaries.load(viewer.documentId, viewer.totalPages);
    if (currentUser) {
      await syncDocumentNotesFromServer(viewer.documentId);
      await syncDocumentSummariesFromServer(viewer.documentId);
    } else {
      annotations.load(viewer.documentId, viewer.totalPages);
      notes.redraw();
    }
  }
}

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  const isRegister = authMode === "register";
  $("tabLogin").setAttribute("aria-selected", String(!isRegister));
  $("tabRegister").setAttribute("aria-selected", String(isRegister));
  $("authDisplayNameRow").hidden = !isRegister;
  $("authRememberRow").hidden = isRegister;
  $("authPassword").autocomplete = isRegister ? "new-password" : "current-password";
  $("authSubmitButton").textContent = isRegister ? "Tạo tài khoản & Đăng nhập" : "Đăng nhập";
  $("authError").hidden = true;
}

function showAuthError(message = "") {
  $("authError").textContent = message;
  $("authError").hidden = !message;
}

$("openAuthButton").addEventListener("click", () => {
  setAuthMode("login");
  $("authForm").reset();
  showAuthError("");
  $("authDialog").showModal();
  $("authUsername").focus();
});
$("closeAuthButton").addEventListener("click", () => $("authDialog").close());
$("tabLogin").addEventListener("click", () => setAuthMode("login"));
$("tabRegister").addEventListener("click", () => setAuthMode("register"));

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (authBusy) return;
  const username = $("authUsername").value.trim();
  const password = $("authPassword").value;
  const displayName = $("authDisplayName").value.trim();
  const rememberMe = $("authRemember").checked;
  const isNewAccount = authMode === "register";

  authBusy = true;
  $("authSubmitButton").disabled = true;
  showAuthError("");
  try {
    if (isNewAccount) {
      await account.register({username, password, display_name: displayName || null});
      await account.login({username, password, remember_me: true});
    } else {
      await account.login({username, password, remember_me: rememberMe});
    }
    $("authDialog").close();
    $("authForm").reset();
    await refreshAccountSession({reloadDocumentNotes: true});
    showGestureFeedback(`👋 Xin chào ${currentUser?.display_name || username}`);
    if (currentUser && (isNewAccount || !shell?.hasSeenOnboarding())) {
      if (isNewAccount) {
        try { localStorage.removeItem(`gesture-onboarding-user-${currentUser.id}`); } catch {}
      }
      openLiveSimulation({scenarioId: null, fromStart: true});
    }
  } catch (error) {
    showAuthError(error.message);
  } finally {
    authBusy = false;
    $("authSubmitButton").disabled = false;
  }
});

$("logoutButton").addEventListener("click", async () => {
  showError();
  notes.pauseLive();
  const proceed = await confirmBeforeLeavingDocument("đăng xuất");
  if (!proceed) return;
  clearTimeout(progressTimer);
  annotations.save({syncRemote: false});
  await lastNotesPush;
  const shouldCloseLibraryDoc = openedFromLibrary;
  try {
    await account.logout();
  } catch (error) {
    showError(error.message);
  }
  guestGesturePrefs = {...DEFAULT_PREFS_CLIENT};
  soundEnabled = true;
  soundMuted = false;
  updateSoundMuteUi();
  if (shouldCloseLibraryDoc) {
    await camera.stop().catch(() => {});
    await viewer.close();
    resetEmptyViewer();
  }
  await refreshAccountSession({reloadDocumentNotes: !shouldCloseLibraryDoc});
  showGestureFeedback("Đã đăng xuất");
});

for (const btn of document.querySelectorAll("#prefPresets [data-pref-preset]")) {
  btn.addEventListener("click", () => {
    const key = btn.dataset.prefPreset;
    const presetValues = GESTURE_PRESETS[key];
    if (!presetValues) return;
    $("prefScrollGain").value = String(presetValues.scroll_gain);
    $("prefScrollDeadzone").value = String(presetValues.scroll_deadzone);
    $("prefSwipeMinDx").value = String(presetValues.swipe_min_dx);
    $("prefPinchOn").value = String(presetValues.pinch_on);
    updatePrefOutputs();
    setPresetUi(key);
    setPrefBadge(currentUser ? "Chưa lưu" : "Chưa áp dụng", false);
  });
}

$("prefSoundEnabled")?.addEventListener("change", () => {
  setSoundMuted(!$("prefSoundEnabled").checked, {announce: false, persist: true});
});

for (const id of ["prefScrollGain", "prefScrollDeadzone", "prefSwipeMinDx", "prefPinchOn"]) {
  $(id).addEventListener("input", () => {
    updatePrefOutputs();
    setPresetUi("custom");
    setPrefBadge(currentUser ? "Chưa lưu" : "Chưa áp dụng", false);
  });
}

$("prefHandedness")?.addEventListener("change", async () => {
  const chosen = await setDominantHand($("prefHandedness").value, {syncServer: true, persistPref: false});
  if (!currentUser) guestGesturePrefs = {...guestGesturePrefs, handedness: chosen};
  setPrefBadge(currentUser ? "Chưa lưu" : "Phiên tạm", false);
  playChime("done");
  showGestureFeedback(chosen === "left" ? "✋ Chỉ nhận 1 tay: Tay trái" : "✋ Chỉ nhận 1 tay: Tay phải");
});

$("cameraHandSelect")?.addEventListener("change", async () => {
  const chosen = await setDominantHand($("cameraHandSelect").value, {syncServer: true, persistPref: !!currentUser});
  playChime("done");
  showGestureFeedback(chosen === "left" ? "✋ Chỉ nhận 1 tay: Tay trái" : "✋ Chỉ nhận 1 tay: Tay phải");
});

for (const btn of [$("quickHandLeft"), $("quickHandRight")]) {
  btn?.addEventListener("click", async () => {
    const picked = btn.dataset.quickHand === "left" ? "left" : "right";
    const chosen = await setDominantHand(picked, {syncServer: true, persistPref: !!currentUser});
    playChime("done");
    showGestureFeedback(chosen === "left" ? "✋ Chỉ nhận 1 tay: Tay trái" : "✋ Chỉ nhận 1 tay: Tay phải");
  });
}

updateSoundMuteUi();
$("soundMuteButton")?.addEventListener("click", () => setSoundMuted(!soundMuted));
if ($("prefHandedness")) $("prefHandedness").value = getDominantHand();
if ($("cameraHandSelect")) $("cameraHandSelect").value = getDominantHand();

$("preferencesForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (prefBusy) return;
  const payload = {
    handedness: $("prefHandedness").value,
    preset: selectedPreset,
    sound_enabled: !!$("prefSoundEnabled")?.checked,
    scroll_gain: Number($("prefScrollGain").value),
    scroll_deadzone: Number($("prefScrollDeadzone").value),
    swipe_min_dx: Number($("prefSwipeMinDx").value),
    pinch_on: Number($("prefPinchOn").value),
  };
  prefBusy = true;
  updateAccountUi();
  showError();
  try {
    if (currentUser) {
      const updated = await account.updatePreferences(payload);
      applyPrefsToForm(updated);
      setPrefBadge("Đã lưu", true);
      showGestureFeedback("✅ Đã lưu & áp dụng cài đặt cá nhân");
    } else {
      guestGesturePrefs = {...guestGesturePrefs, ...payload};
      soundEnabled = payload.sound_enabled;
      if (camera.sessionId) await camera.applyPreferences(payload);
      setPrefBadge("Phiên tạm", false);
      showGestureFeedback("✅ Đã áp dụng cài đặt cho phiên hiện tại");
    }
  } catch (error) {
    showError(error.message);
  } finally {
    prefBusy = false;
    updateAccountUi();
  }
});

$("prefResetButton").addEventListener("click", async () => {
  if (prefBusy) return;
  prefBusy = true;
  updateAccountUi();
  showError();
  try {
    if (currentUser) {
      const reset = await account.resetPreferences();
      localStorage.removeItem(getCalStorageKey());
      applyPrefsToForm(reset);
      updateGainBadge(1.0, false);
      setPrefBadge("Mặc định", true);
      showGestureFeedback("↺ Đã khôi phục cài đặt mặc định");
    } else {
      guestGesturePrefs = {...DEFAULT_PREFS_CLIENT};
      applyPrefsToForm(guestGesturePrefs);
      if (camera.sessionId) await camera.applyPreferences(guestGesturePrefs);
      setPrefBadge("Mặc định", false);
      showGestureFeedback("↺ Đã khôi phục cấu hình mặc định");
    }
  } catch (error) {
    showError(error.message);
  } finally {
    prefBusy = false;
    updateAccountUi();
  }
});

try {
  const response = await fetch("/api/health", {signal: AbortSignal.timeout(5000)});
  const health = await response.json();
  serverReady = response.ok && health.ok && health.model_ready;
  localCameraAvailable = Boolean(health.local_camera_available);
  let savedEngine = "browser";
  try {
    const rawEng = localStorage.getItem(CAMERA_ENGINE_KEY);
    if (rawEng === "local" || rawEng === "browser") savedEngine = rawEng;
  } catch {}
  const initialEngine = localCameraAvailable ? savedEngine : "browser";
  camera.setEngine(initialEngine);
  if ($("cameraEngine")) {
    $("cameraEngine").value = initialEngine;
    const localOpt = $("cameraEngine").querySelector('option[value="local"]');
    if (localOpt) localOpt.disabled = !localCameraAvailable;
    $("cameraEngine").disabled = !localCameraAvailable;
  }
  await refreshCameraDeviceOptions();
  $("serverStatus").textContent = serverReady
    ? (health.mode === "cloud-edge" ? "Cloud · WebGL" : "Sẵn sàng")
    : "Thiếu model";
  $("serverStatus").classList.toggle("ready", serverReady);
  if (!serverReady) showError("Thiếu model nhận diện. Chạy lại install.bat rồi khởi động server.");
} catch { showError("Không kết nối được backend. Hãy chạy run.bat và mở http://127.0.0.1:8000."); }

const vCfg = await voice.loadConfig();
if (vCfg?.providers?.length) {
  for (const opt of $("voiceProvider").options) {
    if (opt.value === "deepgram" && !vCfg.deepgram_ready) opt.textContent = "Deepgram Nova-2 (chưa có key)";
    if (opt.value === "groq" && !vCfg.groq_ready) opt.textContent = "Giọng nói trực tuyến (chưa có key)";
    if (opt.value === "gemini" && !vCfg.gemini_ready) opt.textContent = "Giọng nói AI (chưa có key)";
    if (opt.value === "auto") {
      const def = vCfg.default_provider === "deepgram"
        ? "Deepgram"
        : vCfg.default_provider === "groq"
          ? "Trực tuyến"
          : vCfg.default_provider === "gemini"
            ? "AI"
            : "Nhanh";
      const sum = vCfg.summarize_provider === "gemini" ? "AI" : vCfg.summarize_provider === "groq" ? "Trực tuyến" : "Trên máy";
      opt.textContent = `Tự động (${def}/${sum})`;
    }
  }
}
function syncNotesHubSnapshot() {
  shell?.updateNotesSnapshot({
    documentId: viewer.documentId,
    documentName: currentFileName || $("fileName")?.textContent || "",
    totalPages: viewer.totalPages || 0,
    currentPage: viewer.currentPage || 1,
    pages: annotations.pages || {},
    summaryItems: summaries.list(),
    libraryDocuments,
  });
}

simulator = new GestureSimulator({
  getCameraEngine: () => camera.getEngine(),
  onPickDominantHand: hand => setDominantHand(hand, {syncServer: true, persistPref: !!currentUser}),
  playChime: kind => playChime(kind),
  requestStartCamera: async hand => {
    if (camera.sessionId) return camera.sessionId;
    const dominantHand = hand === "left" ? "left" : getDominantHand();
    const camDev = camera.getEngine() === "browser"
      ? ($("cameraIndex")?.value || "")
      : Number($("cameraIndex")?.value || 0);
    const session = await camera.start(camDev, dominantHand);
    if (!currentUser) {
      try { await camera.applyPreferences({...guestGesturePrefs, handedness: dominantHand}); } catch {}
    }
    const saved = loadSavedCalibration();
    if (saved) {
      const calPayload = {...saved};
      if (Math.abs(Number($("prefPinchOn")?.value || 0.28) - 0.28) > 1e-4) {
        delete calPayload.pinch_on;
        delete calPayload.pinch_off;
      }
      try { await camera.applyCalibrationProfile(calPayload); } catch {}
    }
    await camera.setInteraction("read");
    previewSession = session;
    return session;
  },
  requestSetMode: async mode => {
    if (!camera.sessionId) return;
    try { await camera.setInteraction(mode === "note" ? "note" : "read"); } catch {}
  },
  requestSetLock: async isLocked => {
    if (!camera.sessionId) return;
    try { await camera.setLock(Boolean(isLocked)); } catch {}
  },
  requestTriggerVoice: () => {
    if (voice.turnOpen) voice.restartTurn();
    else voice.triggerOnce();
  },
  onFinishAndOpenPdf: () => {
    shell?.activateView("workspace");
    setTimeout(() => $("pdfInput")?.click(), 140);
  },
  onClose: async ({markSeen, hadCameraBefore, prevNoteMode, prevLocked}) => {
    if (markSeen) shell?.markOnboardingSeen?.();
    if (voice.turnOpen) voice.cancelTurn();
    if (!hadCameraBefore && camera.sessionId && !viewer.document) {
      try { await camera.stop(); } catch {}
    } else if (camera.sessionId) {
      try { await camera.setLock(Boolean(prevLocked)); } catch {}
      locked = Boolean(prevLocked);
      noteMode = Boolean(prevNoteMode);
      await syncInteraction();
      previewSession = camera.sessionId;
      if (camera.getEngine() === "browser") {
        $("cameraPreview").removeAttribute("src");
        $("cameraPreview").hidden = true;
        if ($("cameraCanvas")) $("cameraCanvas").hidden = false;
      } else {
        if ($("cameraCanvas")) $("cameraCanvas").hidden = true;
        $("cameraPreview").src = `/api/camera/${camera.sessionId}/preview`;
      }
    }
    controls();
  },
});

function openLiveSimulation({scenarioId = null, fromStart = true} = {}) {
  simulator?.open({
    scenarioId,
    fromStart,
    dominantHand: getDominantHand(),
    cameraRunning: cameraState === "running" && !!camera.sessionId,
    sessionId: camera.sessionId,
    prevNoteMode: noteMode,
    prevLocked: locked,
  });
}

shell = new UiShell({
  onViewChange: viewName => {
    if (viewName !== "workspace" && document.body.classList.contains("presentation-mode")) {
      applyPresentation(false);
    }
    if (viewName === "workspace" && viewer.document && !importBusy) {
      requestAnimationFrame(() => {
        const stage = $("pdfStage");
        if (!stage || stage.clientWidth <= 0) return;
        if (Math.abs(stage.clientWidth - lastStageW) > 4) {
          viewer.refresh().catch(() => {});
        } else if (!skipWorkspaceScrollRestore && savedWorkspaceScroll > 0) {
          stage.scrollTop = savedWorkspaceScroll;
        }
        skipWorkspaceScrollRestore = false;
      });
    }
  },
  onThemeChange: theme => {
    simulator?.renderThemeRefresh?.();
    if (currentUser) account.updatePreferences({theme}).catch(() => {});
  },
  onWorkspaceLayoutChange: () => {
    if (viewer.document && !importBusy && $("pdfStage")?.clientWidth > 0) {
      requestAnimationFrame(() => viewer.refresh().catch(() => {}));
    }
  },
  onOpenFile: file => openPdfFile(file),
  onFilterLibrary: () => renderSavedDocuments(libraryDocuments),
  getCommandContext: () => ({
    hasDoc: !!viewer.document,
    fileName: currentFileName,
    currentPage: viewer.currentPage || 1,
    totalPages: viewer.totalPages || 0,
    cameraRunning: !!camera.sessionId,
    noteMode,
    locked,
    soundMuted,
    dominantHand: getDominantHand(),
    user: currentUser,
    documents: libraryDocuments,
    dockOpen: shell?.dockOpen,
  }),
  onRunCommand: async (actionId, item) => {
    if (actionId === "action:open-pdf") $("pdfInput")?.click();
    else if (actionId === "action:toggle-theme") shell?.toggleTheme();
    else if (actionId === "action:switch-hand") {
      const nextHand = getDominantHand() === "left" ? "right" : "left";
      const chosen = await setDominantHand(nextHand, {syncServer: true, persistPref: !!currentUser});
      playChime("done");
      showGestureFeedback(chosen === "left" ? "✋ Chỉ nhận 1 tay: Tay trái" : "✋ Chỉ nhận 1 tay: Tay phải");
    }
    else if (actionId === "action:toggle-mute") setSoundMuted(!soundMuted);
    else if (actionId === "action:start-tour") openLiveSimulation({scenarioId: null, fromStart: true});
    else if (actionId === "action:toggle-camera") $("cameraButton")?.click();
    else if (actionId === "action:toggle-dock") shell?.toggleWorkspaceDock();
    else if (actionId === "action:toggle-pip") shell?.setCameraPip(!shell.pipActive);
    else if (actionId === "action:toggle-mode") await setMode(noteMode ? "read" : "note");
    else if (actionId === "action:toggle-lock") $("lockToggleButton")?.click();
    else if (actionId === "action:calibrate") $("calibrateButton")?.click();
    else if (actionId === "action:summarize-page") await summarizePageByNumber(viewer.currentPage || 1);
    else if (actionId === "action:save-changes") await saveCurrentDocumentChanges();
    else if (actionId === "action:export-pdf") await exportNotesPdf();
    else if (actionId === "action:open-study") {
      shell?.activateView("workspace");
      shell?.setInspectorCollapsed(false);
      shell?.setInspectorTab("study");
    }
    else if (actionId === "action:open-auth") $("openAuthButton")?.click();
    else if (actionId === "action:logout") $("logoutButton")?.click();
    else if (actionId.startsWith("doc:") && item?.doc) await openDocumentFromLibrary(item.doc);
  },
  getOnboardingStorageKey: () => (
    currentUser ? `gesture-onboarding-user-${currentUser.id}` : "gesture-onboarding-v1"
  ),
  onPickDominantHand: hand => setDominantHand(hand, {syncServer: true, persistPref: !!currentUser}),
  onStartSimulation: opts => openLiveSimulation(opts),
  onPrepareTourStep: step => {
    if (!step) return;
    if (step.prepare === "overview") {
      shell?.activateView("overview", {skipCallback: true});
    } else if (step.prepare === "workspace") {
      shell?.activateView("workspace", {skipCallback: true});
      shell?.setWorkspaceDock(false);
    } else if (step.prepare === "camera") {
      shell?.activateView("workspace", {skipCallback: true});
      shell?.setInspectorCollapsed(false);
      shell?.setInspectorTab("camera");
      shell?.setWorkspaceDock(false);
    } else if (step.prepare === "dock") {
      shell?.activateView("workspace", {skipCallback: true});
      shell?.setWorkspaceDock(true);
    }
  },
  onNotesHubJumpPage: async pageNum => {
    if (!viewer.document) return;
    skipWorkspaceScrollRestore = true;
    shell?.activateView("workspace", {skipCallback: true});
    void $("pdfStage")?.offsetWidth;
    resetScroll();
    await viewer.scrollToPage(pageNum, "smooth");
    controls();
  },
  onNotesHubDeleteSticky: ({page, noteIndex}) => {
    const outcome = notes.deleteStickyNote({page, target: "index", noteIndex});
    if (outcome.deleted) {
      playChime("voice_cancel");
      showGestureFeedback(`🗑 Đã xóa ghi chú #${noteIndex} trang ${page}`);
      syncNotesHubSnapshot();
      controls();
    }
  },
  onNotesHubDeleteSummary: pageNum => {
    if (deleteSummaryForPage(pageNum)) {
      playChime("voice_cancel");
      showGestureFeedback(`🗑 Đã xóa tóm tắt trang ${pageNum}`);
      controls();
    }
  },
  onNotesHubPinSummary: pageNum => pinPageSummary(pageNum),
  onNotesHubQuickAdd: ({page, text}) => {
    if (!viewer.document) return false;
    notes.pauseLive();
    notes.lastHandTarget = null;
    if (!notes.addStickyNote(text, page)) return false;
    study.logEvent("sticky_note", {detail: `Trang ${page}`});
    syncNotesHubSnapshot();
    playChime("calibration");
    showGestureFeedback(`📝 Đã ghim ghi chú trang ${page}`);
    controls();
    return true;
  },
  onNotesHubOpenLibraryDoc: async doc => {
    await openDocumentFromLibrary(doc);
    if (viewer.documentId === doc.document_id) shell?.openNotesForDocument(doc.document_id);
  },
  onNotesHubSaveChanges: () => saveCurrentDocumentChanges(),
  onNotesHubNeedDoc: () => showGestureFeedback("Hãy mở file PDF trước khi ghim ghi chú"),
  onNotesHubExportPdf: () => exportNotesPdf(),
  onNotesHubSummarize: () => summarizePageByNumber(viewer.currentPage || 1),
  onCopyPhrase: phrase => showGestureFeedback(`📋 Đã chép: “${phrase}”`),
});
syncNotesHubSnapshot();

// --- Study Telemetry Panel (Đánh giá thực nghiệm 5–10 người dùng & xuất CSV) ---

function formatDurationClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function updateStudyClockText() {
  if (!study.active) return;
  const clock = formatDurationClock(study.elapsedMs());
  if ($("studyElapsed")) $("studyElapsed").textContent = clock;
  if ($("studyMiniLabel")) {
    $("studyMiniLabel").textContent = `${study.session?.participant_id || "P?"} · ${clock}`;
  }
}

function getStudyTaskLabel(taskId) {
  return (study.tasks || STUDY_TASKS).find(t => t.id === taskId)?.label
    || STUDY_TASKS.find(t => t.id === taskId)?.label
    || taskId
    || "";
}

function syncStudyTaskSelectOptions(taskSelect) {
  if (!taskSelect) return;
  const tasks = study.tasks || STUDY_TASKS;
  const prevValue = taskSelect.value;
  taskSelect.replaceChildren();
  for (const t of tasks) {
    const opt = document.createElement("option");
    opt.value = t.id;
    const prefix = study.activeTask === t.id
      ? "▶ "
      : study.completedTasks.has(t.id)
        ? "✓ "
        : study.failedTasks.has(t.id)
          ? "✗ "
          : "";
    opt.textContent = `${prefix}${t.label}`;
    taskSelect.appendChild(opt);
  }
  if (tasks.some(t => t.id === prevValue)) {
    taskSelect.value = prevValue;
  } else if (tasks.length) {
    taskSelect.value = tasks[0].id;
  }
}

function renderStudyPanel() {
  const badge = $("studyBadge");
  const startForm = $("studyStartForm");
  const activeBox = $("studyActiveBox");
  const listEl = $("studySessionsList");
  const taskSelect = $("studyTaskSelect");
  const taskToggleBtn = $("studyTaskToggleButton");
  const taskFailBtn = $("studyTaskFailButton");
  const miniFailBtn = $("studyMiniFailBtn");
  const miniBar = $("studyMiniBar");
  if (!badge || !startForm || !activeBox || !listEl) return;

  syncStudyTaskSelectOptions(taskSelect);

  const active = study.active;
  const errCount = study.totalErrors;
  badge.textContent = active ? `Đang ghi · ${study.session?.participant_id || ""}` : `${studyHistory.length} phiên`;
  badge.className = active ? "badge synced" : "badge";
  startForm.hidden = active;
  activeBox.hidden = !active;
  if (miniBar) miniBar.hidden = !active;

  if (active) {
    updateStudyClockText();
    if ($("studyEventCount")) $("studyEventCount").textContent = String(study.counters.events);
    if ($("studyErrorCount")) $("studyErrorCount").textContent = String(errCount);
    const curTask = taskSelect?.value || study.tasks[0]?.id || STUDY_TASKS[0].id;
    const runningThis = study.activeTask && study.activeTask === curTask;
    if (taskToggleBtn) {
      taskToggleBtn.textContent = runningThis
        ? "✓ Hoàn thành"
        : study.completedTasks.has(curTask) || study.failedTasks.has(curTask)
          ? "▶ Chạy lại"
          : "▶ Bắt đầu";
    }
    if (taskFailBtn) taskFailBtn.disabled = !study.activeTask;
    if (miniFailBtn) miniFailBtn.disabled = !study.activeTask;
    if ($("studyMiniErrBadge")) {
      $("studyMiniErrBadge").textContent = `${errCount} lỗi`;
      $("studyMiniErrBadge").className = errCount > 0 ? "badge unsaved" : "badge";
    }
    if ($("studyMiniTaskName")) {
      const doneTotal = study.completedTasks.size + study.failedTasks.size;
      $("studyMiniTaskName").textContent = study.activeTask
        ? `Đang đo: ${getStudyTaskLabel(study.activeTask)}`
        : `Sẵn sàng: ${getStudyTaskLabel(curTask)} (${doneTotal}/${study.totalTasks})`;
    }
    if ($("studyMiniTaskBtn")) {
      $("studyMiniTaskBtn").textContent = study.activeTask
        ? "✓ Xong (Alt+T)"
        : `▶ ${curTask.split("_")[0]} (Alt+T)`;
    }
  }

  if (!studyHistory.length) {
    const p = document.createElement("p");
    p.className = "side-hint";
    p.textContent = "Chưa có phiên đánh giá nào. Bấm Bắt đầu để đo thời gian, độ trễ, FPS và xuất CSV.";
    listEl.replaceChildren(p);
    return;
  }

  const rows = studyHistory.map(item => {
    const row = document.createElement("div");
    row.className = "study-session-row";
    const meta = document.createElement("div");
    meta.className = "study-session-meta";
    const title = document.createElement("strong");
    title.textContent = `${item.participant_id} · ${item.condition}`;
    const subParts = [];
    if (item.duration_sec != null) subParts.push(`${item.duration_sec}s`);
    if (item.total_tasks > 0) subParts.push(`${item.completed_tasks}/${item.total_tasks} tác vụ`);
    if (item.sus_score != null) subParts.push(`SUS ${item.sus_score}`);
    if (item.fatigue_score != null) subParts.push(`Mỏi ${item.fatigue_score}/5`);
    if (item.avg_fps != null) subParts.push(`${item.avg_fps} FPS`);
    subParts.push(`${item.error_count} lỗi${item.false_trigger_count ? ` (${item.false_trigger_count} nhầm)` : ""}`);
    const sub = document.createElement("span");
    sub.textContent = subParts.join(" · ");
    meta.append(title, sub);

    const actions = document.createElement("div");
    actions.className = "study-session-actions";
    const csvBtn = document.createElement("button");
    csvBtn.type = "button";
    csvBtn.className = "button secondary compact-btn";
    csvBtn.textContent = "CSV";
    csvBtn.title = `Tải CSV chi tiết phiên ${item.participant_id}`;
    csvBtn.addEventListener("click", () => {
      window.open(study.sessionCsvUrl(item.id), "_blank", "noopener");
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "doc-delete";
    delBtn.textContent = "Xóa";
    delBtn.addEventListener("click", async () => {
      delBtn.disabled = true;
      try {
        await study.deleteSession(item.id);
        await loadStudySessions();
      } catch (err) {
        showError(err.message);
        delBtn.disabled = false;
      }
    });
    actions.append(csvBtn, delBtn);
    row.append(meta, actions);
    return row;
  });
  listEl.replaceChildren(...rows);
}

function triggerStudyTaskToggle() {
  if (!study.active) return;
  const taskSelect = $("studyTaskSelect");
  const outcome = study.toggleOrAdvanceTask(taskSelect?.value || study.tasks[0]?.id || STUDY_TASKS[0].id);
  if (taskSelect && outcome.nextTaskId) {
    taskSelect.value = outcome.nextTaskId;
  }
  renderStudyPanel();
  if (outcome.action === "started") {
    showGestureFeedback(`▶ Đang đo ${outcome.taskId}`);
  } else if (outcome.action === "completed") {
    showGestureFeedback(`✓ Xong ${outcome.taskId}`);
  }
}

function triggerStudyTaskFail() {
  if (!study.active || !study.activeTask) return;
  const taskSelect = $("studyTaskSelect");
  const outcome = study.failActiveTask(taskSelect?.value || study.activeTask);
  if (taskSelect && outcome.nextTaskId) {
    taskSelect.value = outcome.nextTaskId;
  }
  renderStudyPanel();
  if (outcome.action === "failed") {
    showGestureFeedback(`✗ Đánh dấu không đạt: ${outcome.taskId}`);
  }
}

function collectFatigueScore() {
  const checked = document.querySelector('input[name="study_fatigue"]:checked');
  return checked ? Number(checked.value) : null;
}

function clearFatigueSelection() {
  document.querySelectorAll('input[name="study_fatigue"]').forEach(el => { el.checked = false; });
}

function triggerStudyObservedError() {
  if (!study.active) return;
  study.logObservedError("Lỗi quan sát: cử chỉ bỏ sót hoặc nhận sai");
  renderStudyPanel();
  showGestureFeedback(`⚠ Đã ghi lỗi quan sát (${study.totalErrors} lỗi)`);
}

function collectSusAnswers() {
  const answers = [];
  for (let i = 0; i < SUS_QUESTIONS.length; i++) {
    const checked = document.querySelector(`input[name="sus_q_${i}"]:checked`);
    if (!checked) return null;
    answers.push(Number(checked.value));
  }
  return answers;
}

function updateSusPreview() {
  const pill = $("susLiveScore");
  if (!pill) return;
  const answers = collectSusAnswers();
  const score = computeSusScore(answers);
  pill.textContent = score != null ? `Điểm SUS: ${score} / 100` : "Điểm SUS: — / 100";
}

function renderSusQuestions() {
  const listEl = $("susQuestionsList");
  if (!listEl) return;
  const items = SUS_QUESTIONS.map((text, idx) => {
    const card = document.createElement("div");
    card.className = "sus-item";
    const q = document.createElement("div");
    q.className = "sus-q";
    q.textContent = text;
    const scale = document.createElement("div");
    scale.className = "sus-scale";
    for (let val = 1; val <= 5; val++) {
      const label = document.createElement("label");
      label.className = "sus-pill";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `sus_q_${idx}`;
      input.value = String(val);
      input.addEventListener("change", () => {
        if ($("susError")) $("susError").hidden = true;
        updateSusPreview();
      });
      const num = document.createElement("span");
      num.textContent = String(val);
      label.append(input, num);
      scale.append(label);
    }
    const legend = document.createElement("div");
    legend.className = "sus-scale-legend";
    legend.innerHTML = "<span>1 · Rất không đồng ý</span><span>5 · Rất đồng ý</span>";
    card.append(q, scale, legend);
    return card;
  });
  listEl.replaceChildren(...items);
  updateSusPreview();
}

function openSusDialogForFinish() {
  if (!study.active) return;
  study.pauseTimer();
  renderSusQuestions();
  clearFatigueSelection();
  if ($("susNotesInput")) $("susNotesInput").value = "";
  if ($("susError")) {
    $("susError").textContent = "";
    $("susError").hidden = true;
  }
  if ($("susSummaryMeta")) {
    const clock = formatDurationClock(study.elapsedMs());
    const failNote = study.failedTasks.size ? `, ${study.failedTasks.size} không đạt` : "";
    $("susSummaryMeta").textContent =
      `Phiên ${study.session?.participant_id || ""} đã tạm dừng đồng hồ (${clock}, ${study.completedTasks.size}/${study.totalTasks} đạt${failNote}, ${study.totalErrors} lỗi). Mời người thử đánh giá 10 câu SUS & mức mỏi tay:`;
  }
  const dialog = $("susDialog");
  if (dialog && !dialog.open) dialog.showModal();
}

async function finalizeStudyFromDialog({skipSus = false} = {}) {
  if (!study.active) return;
  let susAnswers = null;
  if (!skipSus) {
    susAnswers = collectSusAnswers();
    if (!susAnswers) {
      if ($("susError")) {
        $("susError").textContent = "Vui lòng chọn đủ cả 10 câu (hoặc bấm 'Lưu bỏ qua SUS').";
        $("susError").hidden = false;
      }
      return;
    }
  }
  const fatigueScore = collectFatigueScore();
  const notesText = $("susNotesInput")?.value || "";
  for (const id of ["susSubmitButton", "susSkipButton", "susCancelButton", "closeSusButton"]) {
    if ($(id)) $(id).disabled = true;
  }
  try {
    const summary = await study.finish({susAnswers, fatigueScore, notes: notesText});
    clearInterval(studyTimerInterval);
    studyTimerInterval = null;
    if ($("susDialog")?.open) $("susDialog").close();
    if ($("studyParticipantId")) $("studyParticipantId").value = "";
    await loadStudySessions();
    showGestureFeedback(`💾 Đã lưu phiên ${summary?.participant_id || ""}${summary?.sus_score != null ? ` · SUS ${summary.sus_score}` : ""}`);
  } catch (err) {
    if ($("susError")) {
      $("susError").textContent = err.message;
      $("susError").hidden = false;
    } else {
      showError(err.message);
    }
  } finally {
    for (const id of ["susSubmitButton", "susSkipButton", "susCancelButton", "closeSusButton"]) {
      if ($(id)) $(id).disabled = false;
    }
  }
}

function cancelSusDialog() {
  if ($("susDialog")?.open) $("susDialog").close();
  study.resumeTimer();
  renderStudyPanel();
}

async function loadStudySessions() {
  try {
    studyHistory = await study.listSessions();
  } catch {
    studyHistory = [];
  }
  renderStudyPanel();
}

$("studyStartForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const participantId = $("studyParticipantId")?.value?.trim();
  const condition = $("studyCondition")?.value || "gesture_calibrated";
  const consentConfirmed = $("studyConsentCheck") ? $("studyConsentCheck").checked : true;
  if (!participantId) return;
  if (!consentConfirmed) {
    showError("Vui lòng xác nhận người thử đồng ý tham gia ẩn danh trước khi bắt đầu.");
    return;
  }
  showError();
  try {
    await study.start({participantId, condition, consentConfirmed});
    clearInterval(studyTimerInterval);
    studyTimerInterval = setInterval(() => updateStudyClockText(), 1000);
    if ($("studyTaskSelect") && study.tasks.length) {
      renderStudyPanel();
      $("studyTaskSelect").value = study.tasks[0].id;
    }
    if (condition !== "mouse_baseline") {
      shell?.setInspectorTab("camera");
    }
    renderStudyPanel();
    showGestureFeedback(`📊 Bắt đầu ghi ${participantId} (${study.totalTasks} tác vụ · Alt+T / Alt+X / Alt+E)`);
  } catch (err) {
    showError(err.message);
  }
});

$("studyTaskSelect")?.addEventListener("change", () => renderStudyPanel());
$("studyTaskToggleButton")?.addEventListener("click", () => triggerStudyTaskToggle());
$("studyMiniTaskBtn")?.addEventListener("click", () => triggerStudyTaskToggle());
$("studyTaskFailButton")?.addEventListener("click", () => triggerStudyTaskFail());
$("studyMiniFailBtn")?.addEventListener("click", () => triggerStudyTaskFail());
$("studyLogErrorButton")?.addEventListener("click", () => triggerStudyObservedError());
$("studyMiniErrBtn")?.addEventListener("click", () => triggerStudyObservedError());
$("studyStopButton")?.addEventListener("click", () => openSusDialogForFinish());
$("studyMiniFinishBtn")?.addEventListener("click", () => openSusDialogForFinish());

$("susForm")?.addEventListener("submit", event => {
  event.preventDefault();
  finalizeStudyFromDialog({skipSus: false});
});
$("susSkipButton")?.addEventListener("click", () => finalizeStudyFromDialog({skipSus: true}));
$("susCancelButton")?.addEventListener("click", () => cancelSusDialog());
$("closeSusButton")?.addEventListener("click", () => cancelSusDialog());
$("susDialog")?.addEventListener("cancel", event => {
  event.preventDefault();
  cancelSusDialog();
});

$("studyExportSummaryButton")?.addEventListener("click", () => {
  window.open(study.summaryCsvUrl(), "_blank", "noopener");
});

await refreshAccountSession();
await loadStudySessions();
controls();
shell?.setDominantHandUi?.(getDominantHand());
if (!shell?.hasSeenOnboarding()) {
  openLiveSimulation({scenarioId: null, fromStart: true});
}
