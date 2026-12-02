import {PdfViewer} from "./pdf_viewer.js?v=presentation-1";
import {CameraClient} from "./camera_client.js";
import {ScrollRenderer} from "./scroll_renderer.js";
import {AnnotationStore, exportAnnotatedPdf} from './annotation_store.js';
import {NoteController} from './note_controller.js';

const $ = id => document.getElementById(id);
const viewer = new PdfViewer($("pdfStage"), $("canvasHost"));
let importBusy = false, cameraBusy = false, serverReady = false, cameraState = "stopped";
let previewSession = null;
let noteMode = false, interactionBusy = false, exporting = false, interactionTicket = 0;
const annotations = new AnnotationStore(() => controls(), message => showError(message));
const notes = new NoteController($("pdfStage"), annotations, message => {
  if ($("noteStatus").textContent !== message) $("noteStatus").textContent = message;
});
viewer.onDocument = ({documentId, pageCount}) => annotations.load(documentId, pageCount);
viewer.onBeforeRender = () => {
  notes.setEnabled(false);
  camera.controlReady = false;
  interactionBusy = !!camera.sessionId;
  interactionTicket++;
};
viewer.onRendered = page => {
  notes.mount(page);
  queueMicrotask(() => syncInteraction());
};

function showError(message = "") {
  $("errorBanner").textContent = message;
  $("errorBanner").hidden = !message;
}
function controls() {
  const loaded = viewer.currentPage > 0;
  const blocked = !loaded || importBusy || viewer.busy || exporting;
  $("readModeButton").disabled = blocked;
  $("noteModeButton").disabled = blocked;
  $("readModeButton").setAttribute('aria-pressed', String(!noteMode));
  $("noteModeButton").setAttribute('aria-pressed', String(noteMode));
  $("noteTools").hidden = !noteMode;
  for (const id of ['notePen', 'noteEraser', 'noteColor', 'noteWidth']) $(id).disabled = blocked;
  $("noteUndo").disabled = blocked || !annotations.canUndo(viewer.currentPage);
  $("noteExport").disabled = blocked || !annotations.hasNotes;
  $("viewMode").disabled = blocked;
  $("presentationButton").disabled = blocked && !document.body.classList.contains("presentation-mode");
  $("zoomOut").disabled = blocked || viewer.scale <= 0.25;
  $("zoomIn").disabled = blocked || viewer.scale >= 3;
  $("viewMode").value = viewer.mode;
  $("zoomLevel").textContent = loaded ? `${Math.round(viewer.scale * 100)}%` : "—";
  $("viewHint").textContent = !loaded ? "Mở PDF để chọn cách hiển thị." : viewer.effectiveMode === "width"
    ? "Vừa chiều rộng · Cuộn dọc để đọc hết trang; ← → để đổi trang."
    : viewer.effectiveMode === "custom" ? "Thu/phóng tùy chỉnh · Cuộn để xem phần ngoài khung."
    : "Vừa toàn bộ trang · ← → để đổi trang.";
  if (loaded && noteMode) $("viewHint").textContent = "Note · Cử chỉ cuộn đã tắt. Dùng thanh cuộn/nút đổi trang hoặc chọn Đọc để cuộn bằng tay.";
  $("pdfInput").disabled = importBusy || exporting;
  $("previousPage").disabled = importBusy || viewer.busy || !loaded || viewer.currentPage <= 1;
  $("nextPage").disabled = importBusy || viewer.busy || !loaded || viewer.currentPage >= viewer.totalPages;
  $("cameraButton").disabled = cameraBusy || importBusy || !loaded || !serverReady;
  $("cameraButton").textContent = cameraBusy ? "Đang xử lý…" : camera.sessionId ? "Tắt camera" : "Bật camera";
  $("cameraIndex").disabled = cameraBusy || !!camera.sessionId;
  $("pageCounter").textContent = loaded ? `${viewer.currentPage} / ${viewer.totalPages}` : "— / —";
  $("stepCamera").classList.toggle("active", loaded);
  $("stepHand").classList.toggle("active", cameraState === "running");
}
function status(data) {
  cameraState = data.state;
  if (data.state !== "running") { resetScroll(); notes.pauseLive(); }
  const labels = {stopped: "Đã tắt", starting: "Đang mở", running: "Đang chạy", stopping: "Đang tắt", error: "Có lỗi"};
  $("cameraBadge").textContent = labels[data.state] || data.state;
  $("cameraBadge").className = `badge ${data.state}`;
  if (data.state === "running") {
    $("cameraEmpty").hidden = true;
    $("cameraPreview").hidden = false;
    const touchHints = {
      HOVER: "Đã thấy tay · Duỗi ngón trỏ và giữa, gập ngón nhẫn và út để bắt đầu cuộn.",
      TOUCH_DOWN: "Đã nhận hai ngón · Di chuyển cả bàn tay lên/xuống để cuộn PDF.",
      SCROLLING: "Đang nhận cuộn hai ngón · Đẩy tay lên để đọc xuống, kéo tay xuống để đọc lên.",
      LIFT_OFF: "Đã nhấc tay · Đưa hai ngón về tư thế cuộn để chạm lại.",
    };
    $("cameraMessage").textContent = !data.hand_count
      ? "Đang tìm bàn tay. Hãy đưa tay vào khung hình."
      : noteMode ? "Chế độ Note · Theo dõi ngón trỏ. Chụm ngón cái và trỏ để viết."
      : touchHints[data.touchpad_state] || "Đã thấy tay · Đang chọn bàn tay điều khiển.";
  } else if (data.state === "starting") {
    $("cameraPlaceholder").textContent = "Đang mở camera và nạp MediaPipe…";
    $("cameraMessage").textContent = "Lần bật đầu tiên có thể mất vài giây.";
  } else if (["stopped", "error"].includes(data.state)) {
    $("cameraPreview").removeAttribute("src");
    $("cameraPreview").hidden = true;
    $("cameraEmpty").hidden = false;
    previewSession = null;
    $("cameraPlaceholder").textContent = data.state === "error" ? "Chưa kết nối được camera" : viewer.document ? "Camera đã tắt" : "Mở PDF để bật camera";
    $("cameraMessage").textContent = viewer.document ? "Bấm Bật camera để bắt đầu nhận diện." : "Chọn PDF trước khi bắt đầu nhận diện.";
    if (data.error) showError(data.error);
  }
  $("handCount").textContent = data.state === "running" ? data.hand_count : "—";
  $("cameraFps").textContent = data.fps > 0 ? data.fps.toFixed(1) : "—";
  $("processingTime").textContent = data.processing_ms > 0 ? data.processing_ms.toFixed(0) : "—";
  const rows = (data.hands || []).map((hand, index) => {
    const row = document.createElement("div"); row.className = "hand-row";
    const name = document.createElement("span"); name.textContent = `Bàn tay ${index + 1}`;
    const count = document.createElement("span"); count.textContent = `${hand.landmarks.length} khớp đang theo dõi`;
    row.append(name, count); return row;
  });
  $("handDetails").replaceChildren(...rows);
  controls();
}
let hudTimer = null;
function showGestureFeedback(message) {
  const hud = $("gestureHud");
  if (!hud) return;
  hud.textContent = message;
  hud.hidden = false;
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => {
    hud.hidden = true;
  }, 1200);
}

async function handleGesture(event) {
  if (!viewer.document || noteMode || interactionBusy || exporting || document.hidden) return;
  if (event.gesture === "SWIPE_RIGHT") {
    if (await navigate(1)) showGestureFeedback("👉 Trang tiếp theo (Swipe Right)");
  } else if (event.gesture === "SWIPE_LEFT") {
    if (await navigate(-1)) showGestureFeedback("👈 Trang trước (Swipe Left)");
  }
}

let overscrollAccumulator = 0;
let overscrollTimer = null;

function resetScroll() {
  touchpadScroll.reset();
  overscrollAccumulator = 0;
  clearTimeout(overscrollTimer);
}

function applyScroll(dy) {
  const stage = $("pdfStage");
  const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
  const before = stage.scrollTop;
  stage.scrollBy({top: dy, behavior: "instant"});
  const remaining = dy - (stage.scrollTop - before);
  const atEdge = (dy > 0 && stage.scrollTop >= maxScroll - 1) || (dy < 0 && stage.scrollTop <= 1);
  if (!atEdge) { overscrollAccumulator = 0; return; }
  if (overscrollAccumulator * remaining < 0) overscrollAccumulator = 0;
  overscrollAccumulator += remaining;
  clearTimeout(overscrollTimer);
  overscrollTimer = setTimeout(() => { overscrollAccumulator = 0; }, 350);
  if (Math.abs(overscrollAccumulator) > 80) {
    const direction = Math.sign(overscrollAccumulator);
    resetScroll();
    navigate(direction, true);
  }
}

const touchpadScroll = new ScrollRenderer(applyScroll,
  () => !!viewer.document && !viewer.busy && !importBusy && !document.hidden && cameraState === "running" && !noteMode && !interactionBusy && !exporting);

function handleScroll(data) {
  if (noteMode || interactionBusy || exporting) return;
  if (data.state === "TOUCH_DOWN") resetScroll();
  touchpadScroll.push(-data.scroll_delta * 0.85);
}

const camera = new CameraClient(status, showError, handleGesture, handleScroll,
  () => { resetScroll(); notes.pauseLive(); },
  sample => {
    if (noteMode && !interactionBusy && !viewer.busy && !importBusy && !exporting && !document.hidden) notes.receive(sample);
  });

async function syncInteraction() {
  const ticket = ++interactionTicket;
  resetScroll(); notes.pauseLive();
  notes.setEnabled(noteMode && !exporting);
  if (!camera.sessionId) { interactionBusy = false; controls(); return; }
  interactionBusy = true;
  try { await camera.setInteraction(noteMode ? 'note' : 'read'); }
  catch (error) { showError(error.message); }
  finally { if (ticket === interactionTicket) { interactionBusy = false; controls(); } }
}

async function setMode(mode) {
  if (!viewer.document || viewer.busy || exporting) return;
  noteMode = mode === 'note';
  controls();
  await syncInteraction();
}
$("readModeButton").addEventListener('click', () => setMode('read'));
$("noteModeButton").addEventListener('click', () => setMode('note'));
function chooseTool(tool) {
  notes.setTool(tool, $("noteColor").value, Number($("noteWidth").value));
  $("notePen").setAttribute('aria-pressed', String(tool === 'pen'));
  $("noteEraser").setAttribute('aria-pressed', String(tool === 'eraser'));
}
$("notePen").addEventListener('click', () => chooseTool('pen'));
$("noteEraser").addEventListener('click', () => chooseTool('eraser'));
$("noteColor").addEventListener('input', () => chooseTool('pen'));
$("noteWidth").addEventListener('change', () => chooseTool(notes.tool));
$("noteUndo").addEventListener('click', () => notes.undo());
$("noteExport").addEventListener('click', async () => {
  if (exporting || !viewer.sourceBytes) return;
  notes.pauseLive(); annotations.save();
  const source = viewer.sourceBytes.slice();
  const pages = structuredClone(annotations.pages);
  const filename = $("fileName").textContent.replace(/\.pdf$/i, '') + '_noted.pdf';
  exporting = true; notes.setEnabled(false); controls(); showError();
  try {
    const bytes = await exportAnnotatedPdf(source, pages);
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/pdf'}));
    const link = document.createElement('a'); link.href = url; link.download = filename;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showError(`Không xuất được PDF: ${error.message}`); }
  finally { exporting = false; notes.setEnabled(noteMode); controls(); }
});
window.addEventListener('keydown', event => {
  if (event.target.matches('input,select,textarea')) return;
  if (noteMode && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault(); notes.undo();
  }
  if (noteMode && event.key === 'Escape') setMode('read');
});

$("pdfInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file || importBusy || exporting) return;
  notes.pauseLive(); annotations.save();
  importBusy = true; showError(); controls();
  $("pdfStatus").textContent = "Đang đọc PDF…";
  try {
    await camera.stop();
    await viewer.open(file);
    $("fileName").textContent = file.name;
    $("pdfEmpty").hidden = true;
    $("canvasHost").hidden = false;
    $("pdfStatus").textContent = `${viewer.totalPages} trang`;
    $("cameraPlaceholder").textContent = "Sẵn sàng bật camera";
    $("cameraMessage").textContent = "Bấm Bật camera và đưa tay vào khung hình.";
  } catch (error) {
    showError(error.message);
    if (!viewer.document) {
      $("fileName").textContent = "Chưa có tài liệu";
      $("canvasHost").hidden = true;
      $("pdfEmpty").hidden = false;
    }
    $("pdfStatus").textContent = viewer.document ? `${viewer.totalPages} trang` : "Chọn lại PDF";
  } finally {
    importBusy = false; event.target.value = ""; controls();
  }
});

async function navigate(delta, fromScroll = false) {
  if (importBusy || viewer.busy || !viewer.document || exporting) return false;
  const target = viewer.currentPage + delta;
  if (target < 1 || target > viewer.totalPages) return false;
  resetScroll();
  try {
    const job = viewer.renderPage(viewer.currentPage + delta); controls();
    await job;
    if (fromScroll && delta < 0) $("pdfStage").scrollTop = $("pdfStage").scrollHeight;
    if (fromScroll && viewer.currentPage === target) showGestureFeedback(delta > 0 ? "👉 Trang tiếp theo" : "👈 Trang trước");
    return viewer.currentPage === target;
  } catch (error) { showError(`Không hiển thị được trang: ${error.message}`); }
  finally { controls(); }
}
$("previousPage").addEventListener("click", () => navigate(-1));
$("nextPage").addEventListener("click", () => navigate(1));
window.addEventListener("keydown", event => {
  if (event.target.matches("input,select,textarea") || !viewer.document) return;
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
      const session = await camera.start(Number($("cameraIndex").value));
      await syncInteraction();
      previewSession = session;
      $("cameraPreview").src = `/api/camera/${session}/preview`;
    }
  } catch (error) { showError(error.message); }
  finally { cameraBusy = false; controls(); }
});
$("cameraPreview").addEventListener("error", () => {
  if (previewSession && camera.sessionId === previewSession && cameraState === "running") {
    $("cameraMessage").textContent = "Luồng xem trước bị ngắt. Hãy tắt camera rồi bật lại.";
  }
});
window.addEventListener("pagehide", () => { notes.pauseLive(); annotations.save(); resetScroll(); camera.beaconStop(); });
document.addEventListener("visibilitychange", () => {
  notes.pauseLive(); annotations.save();
  resetScroll();
  if (document.hidden && camera.sessionId) camera.stop().catch(error => showError(error.message));
});
// ResizeObserver theo dõi chính vùng PDF, kể cả khi chỉ đổi bố cục CSS.
let resizeTimer;
const resizeObserver = new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(async () => {
    if (importBusy) return;
    try { await viewer.refresh(); } catch (error) { showError(error.message); }
    finally { controls(); }
  }, 120);
});
resizeObserver.observe($("pdfStage"));

async function changeView(mode, scale = viewer.scale) {
  if (!viewer.document || importBusy || viewer.busy || exporting) return;
  resetScroll();
  viewer.mode = mode;
  if (mode === "custom") viewer.customScale = Math.min(3, Math.max(0.25, scale));
  try {
    const job = viewer.refresh(); controls();
    await job;
    $("pdfStage").scrollTo(0, 0);
  } catch (error) { showError(error.message); }
  finally { controls(); }
}
$("viewMode").addEventListener("change", e => changeView(e.target.value));
$("zoomIn").addEventListener("click", () => changeView("custom", viewer.scale * 1.2));
$("zoomOut").addEventListener("click", () => changeView("custom", viewer.scale / 1.2));

let fullscreenActive = false, presentationBusy = false;
function setPresentation(enabled) {
  document.body.classList.toggle("presentation-mode", enabled);
  $("presentationButton").textContent = enabled ? "Thoát trình chiếu" : "Trình chiếu";
  $("presentationButton").setAttribute("aria-pressed", String(enabled));
  controls();
}
$("presentationButton").addEventListener("click", async () => {
  if (presentationBusy) return;
  presentationBusy = true;
  try {
    if (document.body.classList.contains("presentation-mode")) {
      setPresentation(false);
      if (document.fullscreenElement) await document.exitFullscreen();
    } else {
      setPresentation(true);
      // Gọi trực tiếp từ click để đáp ứng yêu cầu thao tác người dùng.
      try { await document.documentElement.requestFullscreen(); }
      catch { $("viewHint").textContent = "Đang trình chiếu trong cửa sổ · Esc để thoát."; }
    }
  } catch (error) { showError(error.message); }
  finally { presentationBusy = false; }
});
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) fullscreenActive = true;
  else if (fullscreenActive) { fullscreenActive = false; setPresentation(false); }
});
window.addEventListener("keydown", event => {
  if (event.key === "Escape" && !document.fullscreenElement) setPresentation(false);
});

try {
  const response = await fetch("/api/health", {signal: AbortSignal.timeout(5000)});
  const health = await response.json();
  serverReady = response.ok && health.ok && health.model_ready;
  $("serverStatus").textContent = serverReady ? "Local · sẵn sàng" : "Thiếu model";
  $("serverStatus").classList.toggle("ready", serverReady);
  if (!serverReady) showError("Thiếu model nhận diện. Chạy lại install.bat rồi khởi động server.");
} catch { showError("Không kết nối được backend. Hãy chạy run.bat và mở http://127.0.0.1:8000."); }
controls();
