// Pure UI shell controller for Raycast-style 5-view navigation, Scroll-Story animations,
// Ctrl+K Command Palette, Camera PiP, Library filters, Notes Hub, and Interactive 5-Scenario Guide.
import {
  GUIDE_SCENARIOS,
  GestureDemoStage,
  getDemoScenario,
  speakVoiceSample,
  stopVoiceSample,
} from "./gesture_demo_stage.js?v=hci-26";

export { GUIDE_SCENARIOS };
export const VALID_VIEWS = ["overview", "workspace", "library", "notes", "guide"];

export const ONBOARDING_STEPS = [
  {
    id: "hand",
    demoScenario: "hand",
    badge: "THIẾT LẬP BAN ĐẦU · 1/7",
    title: "Chọn đúng 1 bàn tay điều khiển",
    desc: "Hệ thống chỉ nhìn theo bàn tay thuận bạn chọn và bỏ qua tay còn lại để tránh nhận nhầm khi bạn cử động tự nhiên.",
    example: "Mọi hình động hướng dẫn sẽ tự lật đúng bên Tay phải hoặc Tay trái bạn chọn. Bạn luôn có thể đổi lại ở góc trên phải.",
    targetId: null,
    prepare: "overview",
  },
  {
    id: "scroll",
    demoScenario: "scroll",
    badge: "BƯỚC 1 / 6 · LƯỚT ĐỌC TÀI LIỆU",
    title: "Để ngang tay & Lướt mượt bằng 2 ngón chập khít",
    desc: "Đặt bàn tay nằm ngang, chập sát ngón Trỏ và ngón Giữa như mũi tên rồi kéo lên hoặc hạ xuống để lướt bài; tách nhẹ hình chữ V là trang dừng ngay.",
    example: "Bấm Bật camera, đưa bàn tay thuận nằm ngang vào khung hình và làm theo từng nhịp mô phỏng ở trên.",
    targetId: "cameraButton",
    prepare: "camera",
  },
  {
    id: "swipe",
    demoScenario: "swipe",
    badge: "BƯỚC 2 / 6 · QUẸT CHUYỂN SLIDE",
    title: "Xòe bàn tay phất ngang để lật Slide",
    desc: "Mở rộng cả bàn tay giữ yên một tích tắc rồi quẹt từ Phải sang Trái để sang trang tiếp, hoặc từ Trái sang Phải để quay lại.",
    example: "Mở PDF hoặc Slide thuyết trình tại nút Đổi file PDF để trải nghiệm nhảy dứt khoát từng trang.",
    targetId: "switchPdfLabel",
    prepare: "workspace",
  },
  {
    id: "highlight",
    demoScenario: "highlight",
    badge: "BƯỚC 3 / 6 · TÔ SÁNG HIGHLIGHT",
    title: "Bật Highlight & Chụm tay tô thẳng dòng",
    desc: "Giơ ngón Cái kiểu “Thích” giữ một nhịp để bật bút tô sáng, ngắm đầu dòng bằng ngón Trỏ rồi chụm Cái & Trỏ kéo vệt vàng.",
    example: "Thả nhẹ 2 ngón là nhấc bút; giơ ngón Cái thêm một nhịp để quay về chế độ Đọc.",
    targetId: "noteModeButton",
    prepare: "dock",
  },
  {
    id: "lock",
    demoScenario: "lock",
    badge: "BƯỚC 4 / 6 · KHÓA & MỞ KHÓA AN TOÀN",
    title: "Xòe tay rồi nắm đấm để Khóa / Mở",
    desc: "Xòe mở bàn tay rồi nắm chặt thành nắm đấm giữ một nhịp để khóa an toàn; xòe tay rồi nắm lại để mở.",
    example: "Khi tay nghiêng thoải mái lúc đang lướt bài, hệ thống sẽ không bao giờ bị khóa nhầm.",
    targetId: "lockToggleButton",
    prepare: "dock",
  },
  {
    id: "voice",
    demoScenario: "voice",
    badge: "BƯỚC 5 / 6 · RA LỆNH GIỌNG NÓI",
    title: "Gọi micro & nói “Hệ thống + điều bạn muốn”",
    desc: "Tạo tay kiểu nghe điện thoại (ngón Cái hướng lên tai, ngón Út hướng xuống miệng) hoặc bấm phím V, mở đầu câu bằng chữ “Hệ thống…” — lỡ nói nhầm chỉ cần bảo “à nhầm…”.",
    example: "Bấm nút “Nghe mẫu” ở trên để nghe cách đọc tự nhiên, hoặc xem trọn bộ câu lệnh tại mục Hướng dẫn.",
    targetId: "voiceButton",
    prepare: "dock",
  },
  {
    id: "present",
    demoScenario: "present",
    badge: "BƯỚC 6 / 6 · SẴN SÀNG THỰC HÀNH",
    title: "Mở file PDF hoặc PowerPoint & Trình chiếu!",
    desc: "Chọn file PDF hoặc PowerPoint, bật Camera rồi bấm Trình chiếu để phóng to toàn màn hình. Bất cứ lúc nào quên cử chỉ, hãy mở lại mục Hướng dẫn.",
    example: "Mọi thao tác hoàn thành đều có chuông báo rõ ràng (bật hoặc tắt tại nút Loa góc trên bên phải).",
    targetId: "presentationButton",
    prepare: "dock",
  },
];

export const VOICE_COMMANDS_CATALOG = [
  { cat: "nav", phrase: "Hệ thống sang trang 12", desc: "Cuộn mượt trực tiếp tới trang số 12 của PDF." },
  { cat: "nav", phrase: "Hệ thống trang tiếp theo / trang trước", desc: "Chuyển nhanh sang trang kế tiếp hoặc trang liền trước." },
  { cat: "nav", phrase: "Hệ thống trang đầu / trang cuối", desc: "Nhảy về trang đầu tiên hoặc trang cuối cùng." },
  { cat: "nav", phrase: "Hệ thống tìm <từ khóa>", desc: "Tìm và đánh dấu vị trí từ khóa trong văn bản PDF." },
  { cat: "nav", phrase: "Hệ thống kết quả tiếp / trước", desc: "Di chuyển qua các kết quả tìm kiếm vừa tìm." },
  { cat: "nav", phrase: "Hệ thống phóng to / thu nhỏ / zoom 150%", desc: "Điều chỉnh mức thu phóng hoặc vừa toàn bộ trang, vừa chiều rộng, mặc định." },
  { cat: "nav", phrase: "Hệ thống trình chiếu / thoát trình chiếu", desc: "Bật toàn màn hình hoặc nói \"thoát khỏi chế độ trình chiếu\" để thu gọn." },
  { cat: "nav", phrase: "Hệ thống mở kho tài liệu / đọc ghi chú / hướng dẫn", desc: "Chuyển nhanh giữa Trang chủ, Đọc PDF, Kho tài liệu, Ghi chú và Hướng dẫn." },
  { cat: "note", phrase: "Hệ thống highlight / chế độ đọc", desc: "Chuyển qua lại giữa chế độ Tô sáng và chế độ Đọc." },
  { cat: "note", phrase: "Hệ thống bút vàng / chọn bút / tẩy nét", desc: "Chuyển nhanh công cụ Highlight, Bút viết hoặc Tẩy nét." },
  { cat: "note", phrase: "Hệ thống highlight lớn / vừa / chuẩn / nét đậm / nét mảnh", desc: "Chọn nhanh từng cỡ nét (1, 2, 4, 6, 12, 16, 22) hoặc nói tăng/giảm cỡ nét." },
  { cat: "note", phrase: "Hệ thống màu vàng / đỏ / xanh lá / xanh dương / cam / tím", desc: "Đổi màu bút hoặc màu highlight hiện tại." },
  { cat: "note", phrase: "Hệ thống ghi chú: <nội dung>", desc: "Ghim thẻ ghi chú tại vị trí con trỏ tay gần nhất." },
  { cat: "note", phrase: "Hệ thống xóa ghi chú số 1 / <từ khóa> trang 3", desc: "Xóa đích danh thẻ ghi chú theo số thứ tự (#1, #2...) hoặc theo từ khóa." },
  { cat: "note", phrase: "Hệ thống xóa ghi chú trang này / hoàn tác", desc: "Xóa hết nét trên trang hiện tại hoặc khôi phục bước vừa làm." },
  { cat: "note", phrase: "Hệ thống lưu thay đổi / tải PDF", desc: "Lưu ghi chú lên tài khoản hoặc xuất tệp PDF đã nhúng nét vẽ." },
  { cat: "tools", phrase: "Hệ thống mở thanh công cụ / ẩn thanh công cụ", desc: "Bật hoặc thu gọn bảng công cụ nổi phía dưới khung đọc PDF." },
  { cat: "tools", phrase: "Hệ thống bật camera / tắt camera", desc: "Khởi động hoặc dừng nhận diện bàn tay bằng webcam." },
  { cat: "tools", phrase: "Hệ thống thu nhỏ camera / phóng to camera", desc: "Thu gọn camera thành cửa sổ nổi góc màn hình hoặc đưa về cột phải." },
  { cat: "tools", phrase: "Hệ thống ẩn bảng bên / mở cấu hình cử chỉ", desc: "Ẩn/hiện cột bên phải hoặc chuyển thẳng tới tab Camera và Cử chỉ." },
  { cat: "tools", phrase: "Hệ thống chọn tay phải / tay trái", desc: "Chọn 1 bàn tay thuận duy nhất; hệ thống bỏ qua tay còn lại để tránh nhận nhầm." },
  { cat: "tools", phrase: "Hệ thống hiệu chỉnh 5 giây / hủy hiệu chỉnh / đặt lại hiệu chỉnh", desc: "Bắt đầu, đóng hoặc khôi phục thông số đo cỡ tay mặc định." },
  { cat: "tools", phrase: "Hệ thống đổi file PDF / tài liệu tiếp theo / trước", desc: "Mở hộp chọn PDF mới hoặc chuyển nhanh qua các tài liệu trong kho." },
  { cat: "tools", phrase: "Hệ thống giao diện sáng / giao diện tối / đổi giao diện", desc: "Chuyển nhanh giữa nền Tối và chế độ Đọc Sáng." },
  { cat: "summary", phrase: "Hệ thống tóm tắt trang này / trang 5", desc: "Gọi trợ lý AI tóm tắt trang chỉ định và lưu vào khung đọc." },
  { cat: "summary", phrase: "Hệ thống xem tóm tắt trang 5 / tất cả", desc: "Mở và chọn xem bản tóm tắt đã lưu của trang 5 hoặc tất cả." },
  { cat: "summary", phrase: "Hệ thống tóm tắt tiếp / trước", desc: "Lật qua lại giữa các trang tóm tắt đã lưu." },
  { cat: "summary", phrase: "Hệ thống ghim tóm tắt / bỏ tóm tắt", desc: "Ghim bản tóm tắt thành thẻ ghi chú hoặc đóng khung đọc." },
  { cat: "summary", phrase: "Hệ thống để tóm tắt sang phải / xuống dưới", desc: "Chuyển vị trí khung đọc tóm tắt độc lập." },
  { cat: "summary", phrase: "Hệ thống xóa tóm tắt trang 5 / xóa hết tóm tắt", desc: "Xóa bản tóm tắt trang chỉ định hoặc toàn bộ tài liệu." },
  { cat: "voice", phrase: "Hệ thống giọng nói tự động / siêu nhanh / trình duyệt / trực tuyến / AI", desc: "Chọn bộ nhận diện giọng nói (Deepgram Nova-2 siêu nhanh, trình duyệt hoặc đám mây)." },
  { cat: "voice", phrase: "Hệ thống bật / tắt âm thanh thông báo", desc: "Bật hoặc tắt tiếng chuông báo hoàn thành lệnh (Mute) ở góc phải thanh trên cùng." },
  { cat: "voice", phrase: "Hệ thống bật / tắt từ khóa hệ thống · tắt mic", desc: "Bật/tắt yêu cầu gọi \"Hệ thống\" hoặc tắt hẳn micro." },
  { cat: "voice", phrase: "Nói lại từ đầu / Hủy lệnh", desc: "Hủy câu nói dở khi đang thu âm hoặc đóng lượt nghe hiện tại." },
  { cat: "voice", phrase: "Hệ thống khóa tay / mở khóa", desc: "Xòe bàn tay rồi nắm chặt thành nắm đấm giữ một nhịp để khóa/mở, hoặc ra lệnh bằng giọng nói." },
];

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, m => (m === "Đ" ? "D" : "d"))
    .toLowerCase()
    .trim();
}

export function filterVoiceCommands(query = "", category = "all") {
  const needle = normalizeText(query);
  const cat = category || "all";
  return VOICE_COMMANDS_CATALOG.filter(item => {
    if (cat !== "all" && item.cat !== cat) return false;
    if (!needle) return true;
    return normalizeText(`${item.phrase} ${item.desc}`).includes(needle);
  });
}

export function buildCommandItems(ctx = {}) {
  const items = [
    { id: "view:overview", title: "Trang chủ giới thiệu", sub: "Xem tổng quan các tính năng & hướng dẫn nhanh", shortcut: "View", group: "Điều hướng" },
    { id: "view:workspace", title: "Không gian Đọc PDF", sub: ctx.fileName ? `Đang mở: ${ctx.fileName}` : "Chưa có PDF đang mở", shortcut: "View", group: "Điều hướng" },
    { id: "view:library", title: "Kho tài liệu cá nhân", sub: `${(ctx.documents || []).length} tài liệu trong kho`, shortcut: "View", group: "Điều hướng" },
    { id: "view:notes", title: "Ghi chú & Tóm tắt tập trung", sub: "Đọc lại tất cả thẻ ghi chú và tóm tắt AI", shortcut: "View", group: "Điều hướng" },
    { id: "view:guide", title: "Hướng dẫn 5 kịch bản hình động", sub: "Xem lại mô phỏng từng bước cử chỉ tay và lệnh Hệ thống", shortcut: "View", group: "Điều hướng" },
    { id: "action:open-pdf", title: "Import / Đổi file PDF hoặc PowerPoint", sub: "Chọn file PDF hoặc PowerPoint (.pptx) từ máy (tối đa 50 MB)", shortcut: "File", group: "Tài liệu" },
    { id: "action:toggle-theme", title: ctx.theme === "light" ? "Chuyển sang giao diện Tối" : "Chuyển sang chế độ Đọc Sáng", sub: "Thay đổi giao diện sáng / tối cho mắt", shortcut: "Theme", group: "Giao diện" },
    { id: "action:switch-hand", title: ctx.dominantHand === "left" ? "Đổi tay điều khiển sang Tay phải" : "Đổi tay điều khiển sang Tay trái", sub: "Chỉ bám duy nhất bàn tay thuận đã chọn", shortcut: "Hand", group: "Điều khiển" },
    { id: "action:toggle-mute", title: ctx.soundMuted ? "Bật âm thanh thông báo" : "Tắt âm thanh thông báo (Mute)", sub: "Bật hoặc tắt tiếng chuông xác nhận hoàn thành lệnh", shortcut: "Mute", group: "Âm thanh" },
    { id: "action:start-tour", title: "Hướng dẫn nhanh từng bước (Hình động)", sub: "Chọn tay thuận và xem mô phỏng động 5 thao tác cốt lõi", shortcut: "Tour", group: "Trợ giúp" },
  ];

  if (ctx.hasDoc) {
    items.push(
      { id: "action:toggle-camera", title: ctx.cameraRunning ? "Tắt Camera nhận diện" : "Bật Camera nhận diện bàn tay", sub: "Khởi động hoặc dừng nhận diện bàn tay trên máy", shortcut: "Cam", group: "Điều khiển" },
      { id: "action:toggle-dock", title: ctx.dockOpen ? "Ẩn thanh công cụ đọc PDF" : "Mở thanh công cụ đọc PDF", sub: "Thu gọn hoặc mở rộng bảng công cụ phía dưới trang đọc", shortcut: "Dock", group: "Giao diện" },
      { id: "action:toggle-pip", title: ctx.pipActive ? "Đưa Camera về cột phải" : "Thu nhỏ Camera nổi (PiP)", sub: "Mở rộng tối đa khung đọc PDF", shortcut: "PiP", group: "Giao diện" },
      { id: "action:toggle-mode", title: ctx.noteMode ? "Chuyển sang chế độ Đọc" : "Chuyển sang chế độ Highlight", sub: "Tô sáng tự nắn dòng hoặc cuộn 2 ngón", shortcut: "Note", group: "Điều khiển" },
      { id: "action:toggle-lock", title: ctx.locked ? "Mở khóa điều khiển tay" : "Khóa an toàn điều khiển tay", sub: "Chống chạm nhầm khi thuyết trình", shortcut: "Lock", group: "Điều khiển" },
      { id: "action:calibrate", title: "Chạy hiệu chỉnh bàn tay 5 giây", sub: "Đo cỡ tay cá nhân 3 bước", shortcut: "Cal", group: "Điều khiển" },
      { id: "action:summarize-page", title: `Tóm tắt AI trang ${ctx.currentPage || 1}`, sub: "Tự động tóm tắt nội dung trang đang đọc", shortcut: "AI", group: "AI & Note" },
      { id: "action:save-changes", title: "Lưu thay đổi ghi chú & tiến độ", sub: "Lưu ghi chú và tiến độ vào tài khoản hoặc trình duyệt", shortcut: "Ctrl S", group: "Tài liệu" },
      { id: "action:export-pdf", title: "Xuất file PDF kèm ghi chú", sub: "Tải xuống bản PDF đã nhúng highlight & thẻ ghi chú", shortcut: "Export", group: "Tài liệu" },
    );
  }

  items.push(
    { id: "action:open-study", title: "Mở bảng Ghi đánh giá thực nghiệm (CSV)", sub: "Ghi thời gian tác vụ, độ trễ, điểm SUS và xuất CSV", shortcut: "Study", group: "Đánh giá" },
    ctx.user
      ? { id: "action:logout", title: `Đăng xuất (@${ctx.user.username})`, sub: "Đóng phiên tài khoản hiện tại", shortcut: "Auth", group: "Tài khoản" }
      : { id: "action:open-auth", title: "Đăng nhập / Đăng ký tài khoản", sub: "Mở khóa đồng bộ Kho tài liệu & Cấu hình cử chỉ", shortcut: "Auth", group: "Tài khoản" },
  );

  for (const doc of ctx.documents || []) {
    if (!doc?.has_file) continue;
    items.push({
      id: `doc:${doc.document_id}`,
      title: `Mở PDF: ${doc.document_name || doc.document_id.slice(0, 12)}`,
      sub: doc.page_count ? `Trang ${doc.last_page}/${doc.page_count}` : `Trang ${doc.last_page || 1}`,
      shortcut: "Mở",
      group: "Kho tài liệu",
      doc,
    });
  }
  return items;
}

export function filterCommandItems(items, query = "") {
  const needle = normalizeText(query);
  if (!needle) return items;
  const score = it => {
    const t = normalizeText(it.title);
    const words = t.split(/\s+/);
    if (words.includes(needle)) return 4;
    if (t.startsWith(needle)) return 3;
    if (words.some(w => w.startsWith(needle))) return 2;
    if (t.includes(needle)) return 1;
    return 0;
  };
  return items
    .map((it, idx) => ({ it, idx, hay: normalizeText(`${it.title} ${it.sub} ${it.group}`) }))
    .filter(x => x.hay.includes(needle))
    .sort((a, b) => (score(b.it) - score(a.it)) || (a.idx - b.idx))
    .map(x => x.it);
}

export function groupNotesByPage(pages = {}, summaryPages = {}) {
  const pageNums = new Set([
    ...Object.keys(pages || {}).map(Number).filter(n => Number.isInteger(n) && n > 0),
    ...Object.keys(summaryPages || {}).map(Number).filter(n => Number.isInteger(n) && n > 0),
  ]);
  const sorted = [...pageNums].sort((a, b) => a - b);
  return sorted.map(page => {
    const strokes = Array.isArray(pages?.[page]) ? pages[page] : [];
    const stickyNotes = [];
    let highlightCount = 0;
    let penCount = 0;
    let noteIndex = 0;
    for (const s of strokes) {
      if (s?.tool === "text") {
        noteIndex += 1;
        stickyNotes.push({ noteIndex, text: s.text || "" });
      } else if (s?.tool === "highlight" || (Number.isFinite(s?.alpha) && s.alpha < 1)) {
        highlightCount += 1;
      } else {
        penCount += 1;
      }
    }
    return {
      page,
      stickyNotes,
      highlightCount,
      penCount,
      summary: summaryPages?.[page] || null,
    };
  });
}

const THEME_STORAGE_KEY = "gesture-theme-v1";

export class UiShell {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.currentView = "overview";
    this.theme = this._loadTheme();
    this.inspectorTab = "camera";
    this.inspectorCollapsed = false;
    this.pipActive = false;
    this.dockOpen = false;
    this.libraryQuery = "";
    this.libraryFilter = "all";
    this.notesHubTab = "notes";
    this.notesHubQuery = "";
    this.voiceGuideQuery = "";
    this.voiceGuideCategory = "all";
    this.activeGuideScenario = GUIDE_SCENARIOS[0].id;
    this.tourActive = false;
    this.tourIndex = 0;
    this.dominantHand = this._loadDominantHand();
    this._tourRepositionTimer = null;
    this._tourDemoStage = null;
    this._guideDemoStage = null;
    this._cmdItems = [];
    this._cmdFiltered = [];
    this._cmdIndex = 0;
    this._notesSnapshot = {
      documentId: null,
      documentName: "",
      totalPages: 0,
      currentPage: 1,
      pages: {},
      summaryItems: [],
      libraryDocuments: [],
      selectedDocId: null,
    };

    this._applyTheme(this.theme, false);
    this._bindNavigation();
    this._bindOverviewStory();
    this._bindCursorSpotlight();
    this._bindInspectorAndPip();
    this._bindWorkspaceDock();
    this._bindDropzones();
    this._bindLibraryFilters();
    this._bindNotesHub();
    this._bindGuide();
    this._bindCommandPalette();
    this._bindOnboarding();

    const hashView = String(window.location.hash || "").replace(/^#/, "");
    const initialView = VALID_VIEWS.includes(hashView) ? hashView : "overview";
    this.activateView(initialView, { updateHash: false, skipCallback: true });
    document.fonts?.ready?.then(() => this.syncNavPill());
  }

  _el(id) { return document.getElementById(id); }

  _loadTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  }

  _applyTheme(theme, persist = true, notify = true) {
    this.theme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = this.theme;
    if (persist) {
      try { localStorage.setItem(THEME_STORAGE_KEY, this.theme); } catch { }
    }
    const btn = this._el("themeToggleButton");
    if (btn) {
      btn.title = this.theme === "light" ? "Chuyển sang giao diện Tối" : "Chuyển sang chế độ Đọc Sáng";
    }
    this._tourDemoStage?.render?.();
    this._guideDemoStage?.render?.();
    if (notify) this.cb.onThemeChange?.(this.theme);
  }

  toggleTheme() {
    this._applyTheme(this.theme === "light" ? "dark" : "light", true, true);
  }

  setTheme(mode, { notify = true, persist = true } = {}) {
    if (mode === "light" || mode === "dark") this._applyTheme(mode, persist, notify);
    else this.toggleTheme();
  }

  activateView(viewName, { updateHash = true, skipCallback = false } = {}) {
    const target = VALID_VIEWS.includes(viewName) ? viewName : "overview";
    this.currentView = target;

    for (const panel of document.querySelectorAll("[data-view-panel]")) {
      const match = panel.dataset.viewPanel === target;
      panel.hidden = !match;
      panel.classList.toggle("is-active", match);
    }
    for (const tab of document.querySelectorAll("#mainNav [data-view]")) {
      const active = tab.dataset.view === target;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-current", active ? "page" : "false");
    }

    if (updateHash) {
      try { history.replaceState(null, "", `#${target}`); } catch { }
    }
    requestAnimationFrame(() => this.syncNavPill());
    if (target === "notes") this.renderNotesHub();
    if (target === "guide") {
      this._guideDemoStage?.setHand(this.dominantHand);
      this._guideDemoStage?.start();
    } else {
      this._guideDemoStage?.stop();
      if (!this.tourActive) stopVoiceSample();
    }
    if (!skipCallback) this.cb.onViewChange?.(target);
  }

  syncNavPill() {
    const nav = this._el("mainNav");
    const pill = this._el("navPillIndicator");
    const activeTab = nav?.querySelector(".nav-tab.is-active");
    if (!nav || !pill || !activeTab) {
      if (pill) pill.style.opacity = "0";
      return;
    }
    const w = activeTab.offsetWidth;
    const x = activeTab.offsetLeft;
    pill.style.opacity = w > 0 ? "1" : "0";
    pill.style.width = `${w}px`;
    pill.style.transform = `translate3d(${x}px, 0, 0)`;
  }

  _bindNavigation() {
    for (const tab of document.querySelectorAll("#mainNav [data-view]")) {
      tab.addEventListener("click", () => this.activateView(tab.dataset.view));
    }
    for (const link of document.querySelectorAll("[data-nav-view]")) {
      link.addEventListener("click", event => {
        event.preventDefault();
        this.activateView(link.dataset.navView);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    for (const btn of document.querySelectorAll("[data-go-view]")) {
      btn.addEventListener("click", () => this.activateView(btn.dataset.goView));
    }
    this._el("themeToggleButton")?.addEventListener("click", () => this.toggleTheme());
    this._el("heroOpenWorkspaceBtn")?.addEventListener("click", () => this.activateView("workspace"));
    this._el("heroExploreGuideBtn")?.addEventListener("click", () => this.activateView("guide"));

    window.addEventListener("resize", () => this.syncNavPill(), { passive: true });
    window.addEventListener("hashchange", () => {
      const h = String(window.location.hash || "").replace(/^#/, "");
      if (VALID_VIEWS.includes(h) && h !== this.currentView) this.activateView(h);
    });
  }

  _bindOverviewStory() {
    const overview = this._el("viewOverview");
    if (!overview) return;

    // 4-tab Interactive Showcase
    const tabs = [...overview.querySelectorAll("[data-showcase-tab]")];
    const panes = [...overview.querySelectorAll("[data-showcase-pane]")];
    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        const key = tab.dataset.showcaseTab;
        for (const t of tabs) {
          const active = t.dataset.showcaseTab === key;
          t.classList.toggle("is-active", active);
          t.setAttribute("aria-selected", String(active));
        }
        for (const p of panes) {
          const match = p.dataset.showcasePane === key;
          p.hidden = !match;
          p.classList.toggle("is-active", match);
        }
      });
    }

    // 6-screen Story Dots click & active tracking
    const screens = [...overview.querySelectorAll("[data-story-index]")];
    const dots = [...overview.querySelectorAll("[data-story-dot]")];
    for (const dot of dots) {
      dot.addEventListener("click", () => {
        const idx = dot.dataset.storyDot;
        const targetScreen = screens.find(s => s.dataset.storyIndex === idx);
        targetScreen?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    if (typeof IntersectionObserver !== "undefined") {
      const revealNodes = [...overview.querySelectorAll("[data-reveal]")];
      for (const el of revealNodes) {
        const rect = el.getBoundingClientRect();
        if (rect.top > window.innerHeight * 0.92) el.classList.add("is-pending");
        else el.classList.add("is-visible");
      }
      const revealObs = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove("is-pending");
            entry.target.classList.add("is-visible");
            revealObs.unobserve(entry.target);
          }
        }
      }, { threshold: 0.12 });
      for (const el of revealNodes) revealObs.observe(el);

      const dotObs = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = entry.target.dataset.storyIndex;
            for (const d of dots) d.classList.toggle("is-active", d.dataset.storyDot === idx);
          }
        }
      }, { threshold: 0.45 });
      for (const s of screens) dotObs.observe(s);
    }

    this._bindAiSpotlightDemo();
  }

  _bindAiSpotlightDemo() {
    const overview = this._el("viewOverview");
    if (!overview) return;
    const badgeEl = this._el("aiDemoBadge");
    const transcriptEl = this._el("aiDemoTranscript");
    const stateEl = this._el("aiDemoState");
    const bulletsEl = this._el("aiDemoBullets");
    const footerEl = this._el("aiDemoFooterStatus");
    const swapWrap = this._el("aiDemoSwapWrap");
    const slideDots = [...overview.querySelectorAll("[data-ai-slide]")];
    if (!badgeEl || !transcriptEl || !stateEl || !bulletsEl || !footerEl || !slideDots.length) return;

    const slides = [
      {
        badge: "TÓM TẮT AI · TRANG 5",
        transcript: "“Hệ thống tóm tắt trang 5”",
        state: "Đã nhận lệnh",
        bullets: [
          "Cô đọng 3 ý trọng tâm của trang đang chiếu để trình bày mạch lạc.",
          "Tách riêng phần đọc tóm tắt bên cạnh giúp bạn không bị rối mặt giấy chính.",
          "Mọi bản tóm tắt và ghi chú được sắp theo từng số trang để ôn lại nhanh.",
        ],
        footer: "Đã lưu vào Khung Tóm tắt",
      },
      {
        badge: "ĐIỀU HƯỚNG NHANH · TRANG 12",
        transcript: "“Hệ thống sang trang 12”",
        state: "Phản hồi ngay",
        bullets: [
          "Cuộn mượt tức thì tới đúng trang 12 đang cần trình bày.",
          "Giữ nguyên vị trí thu phóng và chế độ đọc hiện tại.",
          "Có thể nói “trang tiếp theo” hoặc vẫy tay để lật trang kế.",
        ],
        footer: "Đang hiển thị Trang 12",
      },
      {
        badge: "GHIM GHI CHÚ · TRANG 5",
        transcript: "“Hệ thống ghi chú: Ý trọng tâm phần đánh giá”",
        state: "Đã ghim #1",
        bullets: [
          "Tự động gắn thẻ ghi chú ngay tại vị trí ngón trỏ đang ngắm.",
          "Đồng bộ tức thì vào danh sách Ghi chú theo từng trang.",
          "Dễ dàng xuất ra tệp PDF mới khi kết thúc buổi giảng.",
        ],
        footer: "Đã lưu vào Kho Ghi chú",
      },
    ];

    let activeSlide = 0;
    const applySlide = idx => {
      activeSlide = ((idx % slides.length) + slides.length) % slides.length;
      const slide = slides[activeSlide];
      for (const dot of slideDots) {
        dot.classList.toggle("is-active", Number(dot.dataset.aiSlide) === activeSlide);
      }
      const commit = () => {
        badgeEl.textContent = slide.badge;
        transcriptEl.textContent = slide.transcript;
        stateEl.textContent = slide.state;
        const lis = slide.bullets.map(text => {
          const li = document.createElement("li");
          li.textContent = text;
          return li;
        });
        bulletsEl.replaceChildren(...lis);
        footerEl.textContent = slide.footer;
        swapWrap?.classList.remove("is-swapping");
      };
      if (swapWrap) {
        swapWrap.classList.add("is-swapping");
        setTimeout(commit, 160);
      } else {
        commit();
      }
    };

    for (const dot of slideDots) {
      dot.addEventListener("click", () => applySlide(Number(dot.dataset.aiSlide || 0)));
    }

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!reducedMotion) {
      setInterval(() => {
        if (this.currentView !== "overview" || document.hidden || document.body.classList.contains("camera-live")) {
          return;
        }
        applySlide(activeSlide + 1);
      }, 4600);
    }
  }

  _bindCursorSpotlight() {
    let activeCard = null;
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const flush = () => {
      rafId = 0;
      if (!activeCard) return;
      const rect = activeCard.getBoundingClientRect();
      activeCard.style.setProperty("--mx", `${Math.round(lastX - rect.left)}px`);
      activeCard.style.setProperty("--my", `${Math.round(lastY - rect.top)}px`);
    };

    document.addEventListener("pointermove", event => {
      const card = event.target?.closest?.("[data-spotlight]");
      if (!card) { activeCard = null; return; }
      activeCard = card;
      lastX = event.clientX;
      lastY = event.clientY;
      if (!rafId) rafId = requestAnimationFrame(flush);
    }, { passive: true });
  }

  setInspectorTab(tab) {
    const allowed = ["camera", "prefs", "study"];
    this.inspectorTab = allowed.includes(tab) ? tab : "camera";
    const map = {
      camera: { btn: this._el("inspectorTabCamera"), panel: this._el("cameraInspectorPanel") },
      prefs: { btn: this._el("inspectorTabPrefs"), panel: this._el("preferencesPanel") },
      study: { btn: this._el("inspectorTabStudy"), panel: this._el("studyPanel") },
    };
    for (const [key, entry] of Object.entries(map)) {
      const active = key === this.inspectorTab;
      entry.btn?.classList.toggle("is-active", active);
      entry.btn?.setAttribute("aria-selected", String(active));
      entry.panel?.classList.toggle("inspector-hidden", !active);
    }
  }

  setInspectorCollapsed(collapsed) {
    this.inspectorCollapsed = Boolean(collapsed);
    if (this.inspectorCollapsed && this.pipActive) this.setCameraPip(false);
    this._el("workspaceGrid")?.classList.toggle("inspector-collapsed", this.inspectorCollapsed);
    this._el("inspectorToggleButton")?.setAttribute("aria-expanded", String(!this.inspectorCollapsed));
    this.cb.onWorkspaceLayoutChange?.();
  }

  _bindInspectorAndPip() {
    this._el("inspectorTabCamera")?.addEventListener("click", () => this.setInspectorTab("camera"));
    this._el("inspectorTabPrefs")?.addEventListener("click", () => this.setInspectorTab("prefs"));
    this._el("inspectorTabStudy")?.addEventListener("click", () => this.setInspectorTab("study"));
    this._el("inspectorToggleButton")?.addEventListener("click", () => {
      this.setInspectorCollapsed(!this.inspectorCollapsed);
    });

    this._el("cameraPipButton")?.addEventListener("click", () => this.setCameraPip(!this.pipActive));
    this._el("pipExpandButton")?.addEventListener("click", () => this.setCameraPip(false));
  }

  _bindWorkspaceDock() {
    this._el("dockToggleButton")?.addEventListener("click", () => this.toggleWorkspaceDock());
    this.setWorkspaceDock(false);
  }

  setWorkspaceDock(open) {
    this.dockOpen = Boolean(open);
    const panel = this._el("workspaceDockPanel");
    const btn = this._el("dockToggleButton");
    const label = this._el("dockToggleLabel");
    panel?.classList.toggle("is-open", this.dockOpen);
    btn?.setAttribute("aria-expanded", String(this.dockOpen));
    btn?.classList.toggle("is-active", this.dockOpen);
    if (label) label.textContent = this.dockOpen ? "Thu gọn" : "Thanh công cụ";
  }

  toggleWorkspaceDock() {
    this.setWorkspaceDock(!this.dockOpen);
  }

  setCameraPip(enabled) {
    this.pipActive = !!enabled;
    if (this.pipActive && this.inspectorCollapsed) {
      this.inspectorCollapsed = false;
      this._el("workspaceGrid")?.classList.remove("inspector-collapsed");
    }
    this._el("workspaceGrid")?.classList.toggle("pip-active", this.pipActive);
    this._el("cameraColumn")?.classList.toggle("pip-mode", this.pipActive);
    const pipBtn = this._el("cameraPipButton");
    if (pipBtn) {
      pipBtn.classList.toggle("is-active", this.pipActive);
      pipBtn.textContent = this.pipActive ? "◳ Thu hồi Camera" : "◳ Camera PiP";
    }
    this.cb.onWorkspaceLayoutChange?.();
  }

  setCameraLiveState(isLive) {
    document.body.classList.toggle("camera-live", !!isLive);
  }

  _bindDropzones() {
    for (const zone of [this._el("pdfStage"), this._el("libraryDropzone")]) {
      if (!zone) continue;
      zone.addEventListener("dragover", event => {
        event.preventDefault();
        zone.classList.add("drag-over", "dropzone-active");
      });
      zone.addEventListener("dragleave", () => {
        zone.classList.remove("drag-over", "dropzone-active");
      });
      zone.addEventListener("drop", event => {
        event.preventDefault();
        zone.classList.remove("drag-over", "dropzone-active");
        const file = event.dataTransfer?.files?.[0];
        if (file) this.cb.onOpenFile?.(file);
      });
    }
  }

  _bindLibraryFilters() {
    this._el("librarySearchInput")?.addEventListener("input", event => {
      this.libraryQuery = event.target.value || "";
      this.cb.onFilterLibrary?.();
    });
    for (const btn of document.querySelectorAll("[data-lib-filter]")) {
      btn.addEventListener("click", () => {
        this.libraryFilter = btn.dataset.libFilter || "all";
        for (const b of document.querySelectorAll("[data-lib-filter]")) {
          b.classList.toggle("is-active", b === btn);
        }
        this.cb.onFilterLibrary?.();
      });
    }
  }

  filterDocuments(documents = []) {
    const q = normalizeText(this.libraryQuery);
    return documents.filter(doc => {
      if (this.libraryFilter === "notes" && !doc.has_notes) return false;
      if (!q) return true;
      return normalizeText(doc.document_name || doc.document_id).includes(q);
    });
  }

  _bindNotesHub() {
    for (const btn of document.querySelectorAll("[data-notes-tab]")) {
      btn.addEventListener("click", () => {
        this.notesHubTab = btn.dataset.notesTab || "notes";
        for (const b of document.querySelectorAll("[data-notes-tab]")) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        }
        const isNotes = this.notesHubTab === "notes";
        if (this._el("notesHubContent")) this._el("notesHubContent").hidden = !isNotes;
        if (this._el("notesHubSummaryContent")) this._el("notesHubSummaryContent").hidden = isNotes;
      });
    }

    this._el("notesHubSearch")?.addEventListener("input", event => {
      this.notesHubQuery = event.target.value || "";
      this.renderNotesHub();
    });

    this._el("notesHubQuickForm")?.addEventListener("submit", event => {
      event.preventDefault();
      if (!this._notesSnapshot.documentId) {
        this.cb.onNotesHubNeedDoc?.();
        return;
      }
      const input = this._el("notesHubQuickInput");
      const pageEl = this._el("notesHubQuickPage");
      const text = input?.value?.trim() || "";
      const page = Math.max(1, Number(pageEl?.value) || this._notesSnapshot.currentPage || 1);
      if (!text) return;
      if (this.cb.onNotesHubQuickAdd?.({ page, text })) {
        input.value = "";
      }
    });

    this._el("notesHubSaveBtn")?.addEventListener("click", () => this.cb.onNotesHubSaveChanges?.());
    this._el("notesHubExportBtn")?.addEventListener("click", () => this.cb.onNotesHubExportPdf?.());
    this._el("notesHubSummarizeBtn")?.addEventListener("click", () => this.cb.onNotesHubSummarize?.());
  }

  updateNotesSnapshot(partial = {}) {
    Object.assign(this._notesSnapshot, partial);
    if (this._el("notesHubQuickPage") && !document.activeElement?.isSameNode(this._el("notesHubQuickPage"))) {
      this._el("notesHubQuickPage").value = String(this._notesSnapshot.currentPage || 1);
    }
    if (this.currentView === "notes") this.renderNotesHub();
  }

  openNotesForDocument(docId) {
    this._notesSnapshot.selectedDocId = docId;
    this.activateView("notes");
  }

  renderNotesHub() {
    const docListEl = this._el("notesHubDocList");
    const contentEl = this._el("notesHubContent");
    const summaryEl = this._el("notesHubSummaryContent");
    if (!docListEl || !contentEl || !summaryEl) return;

    const snap = this._notesSnapshot;
    const docs = [];
    if (snap.documentId) {
      docs.push({
        document_id: snap.documentId,
        document_name: snap.documentName || "Tài liệu đang mở",
        isOpen: true,
        last_page: snap.currentPage || 1,
        page_count: snap.totalPages || 0,
      });
    }
    for (const d of snap.libraryDocuments || []) {
      if (d.document_id !== snap.documentId) {
        docs.push({ ...d, isOpen: false });
      }
    }

    if (!docs.length) {
      const hint = document.createElement("p");
      hint.className = "side-hint";
      hint.textContent = "Chưa có tài liệu nào. Hãy Import PDF hoặc đăng nhập để xem ghi chú.";
      docListEl.replaceChildren(hint);
    } else {
      const buttons = docs.map(d => {
        const btn = document.createElement("button");
        btn.type = "button";
        const isCurrent = d.isOpen;
        btn.className = `hub-doc-btn${isCurrent ? " is-active" : ""}`;
        const title = document.createElement("strong");
        title.textContent = d.document_name || d.document_id.slice(0, 12);
        const sub = document.createElement("span");
        sub.textContent = d.isOpen
          ? `Đang mở · Trang ${d.last_page}/${d.page_count || "?"}`
          : `${d.has_notes ? "Có ghi chú · " : ""}Bấm để mở đọc`;
        btn.append(title, sub);
        btn.addEventListener("click", () => {
          if (d.isOpen) return;
          this.cb.onNotesHubOpenLibraryDoc?.(d);
        });
        return btn;
      });
      docListEl.replaceChildren(...buttons);
    }

    const hasDoc = !!snap.documentId;
    if (this._el("notesHubSummarizeBtn")) this._el("notesHubSummarizeBtn").disabled = !hasDoc;
    if (this._el("notesHubExportBtn")) this._el("notesHubExportBtn").disabled = !hasDoc;
    if (this._el("notesHubQuickPage")) this._el("notesHubQuickPage").disabled = !hasDoc;
    if (this._el("notesHubQuickInput")) this._el("notesHubQuickInput").disabled = !hasDoc;
    if (this._el("notesHubQuickSubmitBtn")) this._el("notesHubQuickSubmitBtn").disabled = !hasDoc;

    if (!hasDoc) {
      const createEmptyState = () => {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        const h2 = document.createElement("h2");
        h2.textContent = "Chưa có tài liệu nào đang mở";
        const p = document.createElement("p");
        p.textContent = "Mở một file PDF từ Kho tài liệu hoặc máy tính để xem toàn bộ ghi chú & tóm tắt AI tại đây.";
        const cta = document.createElement("button");
        cta.type = "button";
        cta.className = "button primary";
        cta.textContent = "Vào Đọc PDF";
        cta.addEventListener("click", () => this.activateView("workspace"));
        empty.append(h2, p, cta);
        return empty;
      };
      contentEl.replaceChildren(createEmptyState());
      summaryEl.replaceChildren(createEmptyState());
      return;
    }

    const needle = normalizeText(this.notesHubQuery);
    const summaryMap = {};
    for (const item of snap.summaryItems || []) summaryMap[item.page] = item;
    const grouped = groupNotesByPage(snap.pages, summaryMap);

    const noteCards = [];
    for (const g of grouped) {
      if (!g.stickyNotes.length && !g.highlightCount && !g.penCount) continue;
      const filteredStickies = needle
        ? g.stickyNotes.filter(n => normalizeText(n.text).includes(needle))
        : g.stickyNotes;
      if (needle && !filteredStickies.length) continue;

      const card = document.createElement("article");
      card.className = "hub-page-card";
      const head = document.createElement("div");
      head.className = "hub-page-head";
      const title = document.createElement("div");
      title.className = "hub-page-title";
      title.textContent = `Trang ${g.page}`;
      if (g.highlightCount) {
        const b = document.createElement("span");
        b.className = "badge";
        b.textContent = `${g.highlightCount} Highlight`;
        title.appendChild(b);
      }
      if (g.penCount) {
        const b = document.createElement("span");
        b.className = "badge";
        b.textContent = `${g.penCount} nét bút`;
        title.appendChild(b);
      }
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "button secondary compact-btn";
      goBtn.textContent = `Mở trang ${g.page}`;
      goBtn.addEventListener("click", () => this.cb.onNotesHubJumpPage?.(g.page));
      head.append(title, goBtn);
      card.appendChild(head);

      for (const note of filteredStickies) {
        const row = document.createElement("div");
        row.className = "hub-note-row";
        const body = document.createElement("div");
        body.className = "hub-note-body";
        const num = document.createElement("span");
        num.className = "note-chip-num";
        num.textContent = `#${note.noteIndex}`;
        const txt = document.createElement("span");
        txt.textContent = note.text;
        body.append(num, txt);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "button danger-outline compact-btn";
        delBtn.textContent = "Xóa";
        delBtn.addEventListener("click", () => {
          this.cb.onNotesHubDeleteSticky?.({ page: g.page, noteIndex: note.noteIndex });
        });
        row.append(body, delBtn);
        card.appendChild(row);
      }
      noteCards.push(card);
    }

    if (!noteCards.length) {
      const p = document.createElement("p");
      p.className = "side-hint";
      p.textContent = needle
        ? `Không tìm thấy ghi chú nào khớp “${this.notesHubQuery}”.`
        : "Tài liệu đang mở chưa có ghi chú nào. Dùng form bên trên hoặc chế độ Highlight / Giọng nói để thêm.";
      contentEl.replaceChildren(p);
    } else {
      contentEl.replaceChildren(...noteCards);
    }

    // Summaries Hub tab
    const sumCards = [];
    for (const item of snap.summaryItems || []) {
      const bulletText = (item.bullets || []).join(" ");
      if (needle && !normalizeText(`trang ${item.page} ${bulletText}`).includes(needle)) continue;

      const card = document.createElement("article");
      card.className = "summary-detail";
      const head = document.createElement("div");
      head.className = "summary-detail-head";
      const title = document.createElement("h3");
      title.className = "summary-detail-title";
      title.textContent = `Tóm tắt trang ${item.page}`;
      const actions = document.createElement("div");
      actions.className = "summary-detail-actions";

      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "button secondary compact-btn";
      goBtn.textContent = `Mở trang ${item.page}`;
      goBtn.addEventListener("click", () => this.cb.onNotesHubJumpPage?.(item.page));

      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = "button secondary compact-btn";
      pinBtn.textContent = "Ghim lên PDF";
      pinBtn.addEventListener("click", () => this.cb.onNotesHubPinSummary?.(item.page));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "button danger-outline compact-btn";
      delBtn.textContent = "Xóa";
      delBtn.addEventListener("click", () => this.cb.onNotesHubDeleteSummary?.(item.page));

      actions.append(goBtn, pinBtn, delBtn);
      head.append(title, actions);
      const ul = document.createElement("ul");
      ul.className = "summary-detail-bullets";
      for (const b of item.bullets || []) {
        const li = document.createElement("li");
        li.textContent = b;
        ul.appendChild(li);
      }
      card.append(head, ul);
      sumCards.push(card);
    }

    if (!sumCards.length) {
      const p = document.createElement("p");
      p.className = "side-hint";
      p.textContent = needle
        ? `Không tìm thấy tóm tắt nào khớp “${this.notesHubQuery}”.`
        : "Chưa có bản tóm tắt AI nào cho tài liệu này. Bấm \"+ Tóm tắt trang đang đọc\" để tạo.";
      summaryEl.replaceChildren(p);
    } else {
      summaryEl.replaceChildren(...sumCards);
    }
  }

  _bindVoiceSampleButton(btn, getText) {
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (btn.dataset.speaking === "1") {
        stopVoiceSample();
        btn.dataset.speaking = "0";
        btn.textContent = btn.dataset.idleLabel || "🔊 Nghe đọc mẫu";
        return;
      }
      const idleLabel = btn.dataset.idleLabel || btn.textContent || "🔊 Nghe đọc mẫu";
      btn.dataset.idleLabel = idleLabel;
      const ok = speakVoiceSample(getText(), {
        onStart: () => {
          btn.dataset.speaking = "1";
          btn.textContent = "⏹ Dừng đọc";
        },
        onEnd: () => {
          btn.dataset.speaking = "0";
          btn.textContent = idleLabel;
        },
        onUnsupported: () => {
          btn.dataset.speaking = "0";
          btn.textContent = "Trình duyệt chưa hỗ trợ giọng đọc";
          setTimeout(() => { btn.textContent = idleLabel; }, 2200);
        },
      });
      if (!ok) {
        btn.dataset.speaking = "0";
      }
    });
  }

  _renderPhasePills(container, stage, activeIndex) {
    if (!container || !stage) return;
    const sc = stage.getScenario();
    const pills = sc.phases.map((ph, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `demo-phase-pill${idx === activeIndex ? " is-active" : ""}`;
      b.textContent = ph.label;
      b.setAttribute("aria-pressed", String(idx === activeIndex));
      b.addEventListener("click", () => {
        stage.setPhase(idx, { pause: false });
      });
      return b;
    });
    container.replaceChildren(...pills);
  }

  _syncPlayButton(btn, playing) {
    if (!btn) return;
    btn.textContent = playing ? "⏸ Tạm dừng" : "▶ Phát tiếp";
    btn.setAttribute("aria-pressed", String(playing));
  }

  _bindGuide() {
    const searchEl = this._el("guideVoiceSearch");
    const catBtns = [...document.querySelectorAll("[data-voice-cat]")];
    const render = () => this.renderVoiceGuide();

    searchEl?.addEventListener("input", event => {
      this.voiceGuideQuery = event.target.value || "";
      render();
    });
    for (const btn of catBtns) {
      btn.addEventListener("click", () => {
        this.voiceGuideCategory = btn.dataset.voiceCat || "all";
        for (const b of catBtns) b.classList.toggle("is-active", b === btn);
        render();
      });
    }
    this.renderVoiceGuide();
    this._bindGuideStudio();
  }

  _bindGuideStudio() {
    const tabsWrap = this._el("guideScenarioTabs");
    const canvas = this._el("guideDemoCanvas");
    if (!tabsWrap || !canvas) return;

    this._guideDemoStage = new GestureDemoStage(canvas, {
      scenarioId: this.activeGuideScenario,
      hand: this.dominantHand,
      compact: false,
      onPhaseChange: (phaseIdx, sc) => this._syncGuidePhaseUi(phaseIdx, sc),
    });

    const tabEls = GUIDE_SCENARIOS.map(sc => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `guide-scenario-tab${sc.id === this.activeGuideScenario ? " is-active" : ""}`;
      btn.dataset.guideScenario = sc.id;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(sc.id === this.activeGuideScenario));

      const num = document.createElement("span");
      num.className = "guide-scenario-num";
      num.textContent = sc.number;
      const lbl = document.createElement("span");
      lbl.className = "guide-scenario-label";
      lbl.textContent = sc.shortTitle;
      btn.append(num, lbl);
      btn.addEventListener("click", () => this.selectGuideScenario(sc.id));
      return btn;
    });
    tabsWrap.replaceChildren(...tabEls);

    for (const btn of [this._el("guideHandLeft"), this._el("guideHandRight")]) {
      btn?.addEventListener("click", () => {
        const picked = btn.dataset.guideHand === "left" ? "left" : "right";
        this.setDominantHandUi(picked);
        this.cb.onPickDominantHand?.(picked);
      });
    }

    const playBtn = this._el("guidePlayBtn");
    playBtn?.addEventListener("click", () => {
      const playing = this._guideDemoStage?.togglePlay();
      this._syncPlayButton(playBtn, Boolean(playing));
    });

    this._bindVoiceSampleButton(this._el("guideVoiceSampleBtn"), () => (
      getDemoScenario(this.activeGuideScenario).voiceSampleText || GUIDE_SCENARIOS[4].voiceSampleText
    ));

    this._el("guideOpenScenarioTourBtn")?.addEventListener("click", () => {
      if (this.cb.onStartSimulation) {
        this.cb.onStartSimulation({ scenarioId: this.activeGuideScenario, fromStart: false });
        return;
      }
      const idx = ONBOARDING_STEPS.findIndex(s => s.demoScenario === this.activeGuideScenario);
      this.startOnboardingTour(idx >= 0 ? idx : 1);
    });

    this.selectGuideScenario(this.activeGuideScenario, { autoplay: false });
  }

  selectGuideScenario(scenarioId, { autoplay = true } = {}) {
    const sc = GUIDE_SCENARIOS.find(s => s.id === scenarioId) || GUIDE_SCENARIOS[0];
    this.activeGuideScenario = sc.id;
    stopVoiceSample();

    for (const btn of document.querySelectorAll("#guideScenarioTabs [data-guide-scenario]")) {
      const active = btn.dataset.guideScenario === sc.id;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }

    if (this._el("guideStageBadge")) this._el("guideStageBadge").textContent = sc.badge;
    if (this._el("guideScenarioTitle")) this._el("guideScenarioTitle").textContent = sc.title;
    if (this._el("guideScenarioSummary")) this._el("guideScenarioSummary").textContent = sc.summary;
    if (this._el("guideTipGood")) this._el("guideTipGood").textContent = sc.tipGood;
    if (this._el("guideTipAvoid")) this._el("guideTipAvoid").textContent = sc.tipAvoid;

    const voiceBtn = this._el("guideVoiceSampleBtn");
    if (voiceBtn) {
      voiceBtn.hidden = !sc.voiceSampleText;
      voiceBtn.dataset.speaking = "0";
      voiceBtn.textContent = "🔊 Nghe đọc mẫu";
    }

    const stepList = this._el("guideStepList");
    if (stepList) {
      const items = sc.phases.map((ph, idx) => {
        const li = document.createElement("li");
        li.className = `guide-step-item${idx === 0 ? " is-active" : ""}`;
        li.dataset.stepIndex = String(idx);
        li.tabIndex = 0;

        const badge = document.createElement("span");
        badge.className = "guide-step-num";
        badge.textContent = String(idx + 1);

        const body = document.createElement("div");
        body.className = "guide-step-body";
        const strong = document.createElement("strong");
        strong.textContent = ph.title;
        const p = document.createElement("p");
        p.textContent = ph.desc;
        body.append(strong, p);

        li.append(badge, body);
        const activate = () => {
          this._guideDemoStage?.setPhase(idx, { pause: false });
          this._syncPlayButton(this._el("guidePlayBtn"), Boolean(this._guideDemoStage?.playing));
        };
        li.addEventListener("click", activate);
        li.addEventListener("keydown", ev => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            activate();
          }
        });
        return li;
      });
      stepList.replaceChildren(...items);
    }

    if (this._guideDemoStage) {
      this._guideDemoStage.setHand(this.dominantHand);
      this._guideDemoStage.setScenario(sc.id, { phaseIndex: 0, play: true });
      this._syncPlayButton(this._el("guidePlayBtn"), true);
      if (autoplay && this.currentView === "guide") this._guideDemoStage.start();
    }
  }

  _syncGuidePhaseUi(phaseIdx, sc) {
    this._renderPhasePills(this._el("guidePhasePills"), this._guideDemoStage, phaseIdx);
    for (const item of document.querySelectorAll("#guideStepList .guide-step-item")) {
      item.classList.toggle("is-active", Number(item.dataset.stepIndex) === phaseIdx);
    }
    this._syncPlayButton(this._el("guidePlayBtn"), Boolean(this._guideDemoStage?.playing));
  }

  renderVoiceGuide() {
    const container = this._el("guideVoiceList");
    if (!container) return;
    const items = filterVoiceCommands(this.voiceGuideQuery, this.voiceGuideCategory);
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "side-hint";
      p.textContent = "Không tìm thấy lệnh giọng nói phù hợp.";
      container.replaceChildren(p);
      return;
    }
    const cards = items.map(item => {
      const card = document.createElement("div");
      card.className = "voice-cmd-card";
      const head = document.createElement("div");
      head.className = "voice-cmd-head";
      const phrase = document.createElement("span");
      phrase.className = "voice-cmd-phrase";
      phrase.textContent = `“${item.phrase}”`;
      head.append(phrase);
      const desc = document.createElement("div");
      desc.className = "voice-cmd-desc";
      desc.textContent = item.desc;
      card.append(head, desc);
      return card;
    });
    container.replaceChildren(...cards);
  }

  _bindCommandPalette() {
    const dialog = this._el("commandDialog");
    const input = this._el("cmdSearchInput");
    const openBtn = this._el("cmdPaletteButton");

    openBtn?.addEventListener("click", () => this.openCommandPalette());
    dialog?.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    input?.addEventListener("input", () => {
      this._cmdFiltered = filterCommandItems(this._cmdItems, input.value);
      this._cmdIndex = 0;
      this._renderCommandResults();
    });
    input?.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (this._cmdFiltered.length) {
          this._cmdIndex = (this._cmdIndex + 1) % this._cmdFiltered.length;
          this._renderCommandResults();
        }
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (this._cmdFiltered.length) {
          this._cmdIndex = (this._cmdIndex - 1 + this._cmdFiltered.length) % this._cmdFiltered.length;
          this._renderCommandResults();
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        const chosen = this._cmdFiltered[this._cmdIndex];
        if (chosen) this._executeCommand(chosen);
      }
    });

    window.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog?.open) dialog.close();
        else this.openCommandPalette();
      }
    });
  }

  openCommandPalette() {
    const dialog = this._el("commandDialog");
    const input = this._el("cmdSearchInput");
    if (!dialog || !input) return;
    if (this._el("authDialog")?.open || this._el("unsavedDialog")?.open) return;
    const baseCtx = this.cb.getCommandContext?.() || {};
    this._cmdItems = buildCommandItems({
      ...baseCtx,
      theme: this.theme,
      pipActive: this.pipActive,
      dockOpen: this.dockOpen,
    });
    input.value = "";
    this._cmdFiltered = this._cmdItems;
    this._cmdIndex = 0;
    this._renderCommandResults();
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  _executeCommand(item) {
    this._el("commandDialog")?.close();
    if (item.id.startsWith("view:")) {
      this.activateView(item.id.slice(5));
      return;
    }
    this.cb.onRunCommand?.(item.id, item);
  }

  _renderCommandResults() {
    const list = this._el("cmdResultsList");
    if (!list) return;
    if (!this._cmdFiltered.length) {
      const empty = document.createElement("p");
      empty.className = "side-hint";
      empty.style.padding = "14px";
      empty.textContent = "Không tìm thấy lệnh phù hợp.";
      list.replaceChildren(empty);
      return;
    }
    const buttons = this._cmdFiltered.map((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cmd-item${idx === this._cmdIndex ? " is-selected" : ""}`;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(idx === this._cmdIndex));
      const left = document.createElement("div");
      left.className = "cmd-item-left";
      const title = document.createElement("span");
      title.className = "cmd-item-title";
      title.textContent = item.title;
      const sub = document.createElement("span");
      sub.className = "cmd-item-sub";
      sub.textContent = `${item.group} · ${item.sub}`;
      left.append(title, sub);
      const kbd = document.createElement("kbd");
      kbd.className = "keycap";
      kbd.textContent = item.shortcut;
      btn.append(left, kbd);
      btn.addEventListener("click", () => this._executeCommand(item));
      return btn;
    });
    list.replaceChildren(...buttons);
    list.children[this._cmdIndex]?.scrollIntoView?.({ block: "nearest" });
  }

  _loadDominantHand() {
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem("gesture-dominant-hand-v1") : null;
      return saved === "left" ? "left" : "right";
    } catch {
      return "right";
    }
  }

  setDominantHandUi(hand) {
    this.dominantHand = hand === "left" ? "left" : "right";
    this._el("onboardingHandRight")?.classList.toggle("is-active", this.dominantHand === "right");
    this._el("onboardingHandLeft")?.classList.toggle("is-active", this.dominantHand === "left");
    const qLeft = this._el("quickHandLeft");
    const qRight = this._el("quickHandRight");
    qLeft?.classList.toggle("is-active", this.dominantHand === "left");
    qRight?.classList.toggle("is-active", this.dominantHand === "right");
    qLeft?.setAttribute("aria-pressed", String(this.dominantHand === "left"));
    qRight?.setAttribute("aria-pressed", String(this.dominantHand === "right"));
    const gLeft = this._el("guideHandLeft");
    const gRight = this._el("guideHandRight");
    gLeft?.classList.toggle("is-active", this.dominantHand === "left");
    gRight?.classList.toggle("is-active", this.dominantHand === "right");
    gLeft?.setAttribute("aria-pressed", String(this.dominantHand === "left"));
    gRight?.setAttribute("aria-pressed", String(this.dominantHand === "right"));
    const camSel = this._el("cameraHandSelect");
    if (camSel) camSel.value = this.dominantHand;
    this._tourDemoStage?.setHand(this.dominantHand);
    this._guideDemoStage?.setHand(this.dominantHand);
  }

  getOnboardingStorageKey() {
    try {
      return this.cb.getOnboardingStorageKey?.() || "gesture-onboarding-v1";
    } catch {
      return "gesture-onboarding-v1";
    }
  }

  hasSeenOnboarding() {
    try {
      if (typeof localStorage === "undefined") return false;
      return localStorage.getItem(this.getOnboardingStorageKey()) === "1";
    } catch {
      return false;
    }
  }

  _bindOnboarding() {
    this._el("startTourButton")?.addEventListener("click", () => {
      if (this.cb.onStartSimulation) {
        this.cb.onStartSimulation({ scenarioId: null, fromStart: true });
      } else {
        this.startOnboardingTour(0);
      }
    });
    this._el("guideStartTourBtn")?.addEventListener("click", () => {
      if (this.cb.onStartSimulation) {
        this.cb.onStartSimulation({ scenarioId: null, fromStart: true });
      } else {
        this.startOnboardingTour(0);
      }
    });
    const tourCanvas = this._el("onboardingDemoCanvas");
    if (tourCanvas) {
      this._tourDemoStage = new GestureDemoStage(tourCanvas, {
        scenarioId: "hand",
        hand: this.dominantHand,
        compact: true,
        onPhaseChange: (phaseIdx, sc) => this._syncTourPhaseUi(phaseIdx, sc),
      });
    }
    const tourPlayBtn = this._el("onboardingPlayBtn");
    tourPlayBtn?.addEventListener("click", () => {
      const playing = this._tourDemoStage?.togglePlay();
      this._syncPlayButton(tourPlayBtn, Boolean(playing));
    });
    this._bindVoiceSampleButton(this._el("onboardingVoiceSampleBtn"), () => GUIDE_SCENARIOS[4].voiceSampleText);

    this.setDominantHandUi(this.dominantHand);
    this._el("onboardingSkipBtn")?.addEventListener("click", () => this.closeOnboardingTour(true));
    this._el("onboardingPrevBtn")?.addEventListener("click", () => {
      this.goOnboardingStep(Math.max(0, this.tourIndex - 1));
    });
    this._el("onboardingNextBtn")?.addEventListener("click", () => {
      if (this.tourIndex >= ONBOARDING_STEPS.length - 1) {
        this.closeOnboardingTour(true);
      } else {
        this.goOnboardingStep(this.tourIndex + 1);
      }
    });
    for (const btn of [this._el("onboardingHandRight"), this._el("onboardingHandLeft")]) {
      btn?.addEventListener("click", () => {
        const picked = btn.dataset.pickHand === "left" ? "left" : "right";
        this.setDominantHandUi(picked);
        this.cb.onPickDominantHand?.(picked);
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => {
        if (this.tourActive) this._positionOnboarding();
      });
      window.addEventListener("keydown", event => {
        if (!this.tourActive) return;
        if (event.key === "Escape") {
          event.preventDefault();
          this.closeOnboardingTour(true);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          if (this.tourIndex < ONBOARDING_STEPS.length - 1) this.goOnboardingStep(this.tourIndex + 1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          if (this.tourIndex > 0) this.goOnboardingStep(this.tourIndex - 1);
        }
      });
    }
  }

  _syncTourPhaseUi(phaseIdx, sc) {
    const playBtn = this._el("onboardingPlayBtn");
    const pillsWrap = this._el("onboardingPhasePills");
    const showControls = (sc?.phases?.length || 0) > 1 || Boolean(sc?.voiceSampleText);
    if (playBtn) playBtn.hidden = !showControls;
    if (pillsWrap) pillsWrap.hidden = !showControls;
    if (showControls) {
      this._renderPhasePills(pillsWrap, this._tourDemoStage, phaseIdx);
      this._syncPlayButton(playBtn, Boolean(this._tourDemoStage?.playing));
    }
    const caption = this._el("onboardingPhaseCaption");
    const phase = sc?.phases?.[phaseIdx];
    if (caption && phase) {
      const strong = document.createElement("strong");
      strong.textContent = `${phase.label} · ${phase.title}: `;
      const span = document.createElement("span");
      span.textContent = phase.desc;
      caption.replaceChildren(strong, span);
    }
  }

  startOnboardingTour(startIndex = 0) {
    if (!this._el("onboardingOverlay")) return;
    this.tourActive = true;
    this._el("onboardingOverlay").hidden = false;
    this.setDominantHandUi(this.dominantHand);
    this.goOnboardingStep(startIndex);
    this._tourDemoStage?.start();
  }

  markOnboardingSeen() {
    try {
      localStorage.setItem(this.getOnboardingStorageKey(), "1");
      localStorage.setItem("gesture-onboarding-v1", "1");
    } catch { }
  }

  closeOnboardingTour(markSeen = true) {
    this.tourActive = false;
    clearTimeout(this._tourRepositionTimer);
    this._tourDemoStage?.stop();
    stopVoiceSample();
    const overlay = this._el("onboardingOverlay");
    if (overlay) overlay.hidden = true;
    if (markSeen) this.markOnboardingSeen();
  }

  goOnboardingStep(index) {
    const clamped = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, Number(index) || 0));
    this.tourIndex = clamped;
    const step = ONBOARDING_STEPS[clamped];
    stopVoiceSample();
    this.cb.onPrepareTourStep?.(step, clamped);

    const badge = this._el("onboardingStepBadge");
    const title = this._el("onboardingTitle");
    const desc = this._el("onboardingDesc");
    const example = this._el("onboardingExample");
    const handPicker = this._el("onboardingHandPicker");
    const voiceSampleBtn = this._el("onboardingVoiceSampleBtn");
    const prevBtn = this._el("onboardingPrevBtn");
    const nextBtn = this._el("onboardingNextBtn");

    if (badge) badge.textContent = step.badge;
    if (title) title.textContent = step.title;
    if (desc) desc.textContent = step.desc;
    if (example) {
      example.textContent = step.example || "";
      example.hidden = true;
    }
    if (handPicker) handPicker.hidden = step.id !== "hand";
    if (voiceSampleBtn) {
      voiceSampleBtn.hidden = step.demoScenario !== "voice";
      voiceSampleBtn.dataset.speaking = "0";
      voiceSampleBtn.textContent = "🔊 Nghe mẫu";
    }
    if (prevBtn) prevBtn.hidden = clamped === 0;
    if (nextBtn) {
      if (clamped === 0) nextBtn.textContent = "Bắt đầu xem 6 bước →";
      else if (clamped >= ONBOARDING_STEPS.length - 1) nextBtn.textContent = "Bắt đầu dùng ngay ✓";
      else nextBtn.textContent = "Bước tiếp theo →";
    }
    this.setDominantHandUi(this.dominantHand);

    if (this._tourDemoStage) {
      this._tourDemoStage.setHand(this.dominantHand);
      this._tourDemoStage.setScenario(step.demoScenario || "scroll", { phaseIndex: 0, play: true });
      if (this.tourActive) this._tourDemoStage.start();
    }

    clearTimeout(this._tourRepositionTimer);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => this._positionOnboarding());
    } else {
      this._positionOnboarding();
    }
    this._tourRepositionTimer = setTimeout(() => {
      if (this.tourActive) this._positionOnboarding();
    }, 280);
  }

  _positionOnboarding() {
    const step = ONBOARDING_STEPS[this.tourIndex];
    const dim = this._el("onboardingDim");
    const spotlight = this._el("onboardingSpotlight");
    const arrow = this._el("onboardingArrow");
    const card = this._el("onboardingCard");
    if (!step || !card) return;

    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const target = step.targetId ? this._el(step.targetId) : null;
    const rect = target?.getBoundingClientRect?.();
    const visible = Boolean(rect && rect.width > 0 && rect.height > 0);
    const cw = Math.min(580, vw - 28);

    if (!visible) {
      if (dim) dim.hidden = false;
      if (spotlight) spotlight.hidden = true;
      if (arrow) arrow.hidden = true;
      const ch = card.offsetHeight || 420;
      card.style.left = `${Math.max(14, Math.round((vw - cw) / 2))}px`;
      card.style.top = `${Math.max(14, Math.round((vh - ch) / 2))}px`;
      return;
    }

    const pad = 6;
    const sx = Math.max(4, Math.round(rect.left - pad));
    const sy = Math.max(4, Math.round(rect.top - pad));
    const sw = Math.min(vw - sx - 4, Math.round(rect.width + pad * 2));
    const sh = Math.min(vh - sy - 4, Math.round(rect.height + pad * 2));

    if (dim) dim.hidden = true;
    if (spotlight) {
      spotlight.hidden = false;
      spotlight.style.left = `${sx}px`;
      spotlight.style.top = `${sy}px`;
      spotlight.style.width = `${sw}px`;
      spotlight.style.height = `${sh}px`;
    }

    const ch = card.offsetHeight || 420;
    const spaceBelow = vh - (sy + sh) - 58;
    const spaceAbove = sy - 58;
    const placeCardBelow = spaceBelow >= ch || spaceBelow >= spaceAbove;
    if (arrow) {
      arrow.hidden = false;
      const ax = Math.max(16, Math.min(vw - 52, Math.round(sx + sw / 2 - 18)));
      if (placeCardBelow) {
        arrow.classList.add("point-up");
        arrow.style.left = `${ax}px`;
        arrow.style.top = `${Math.min(vh - 46, sy + sh + 8)}px`;
      } else {
        arrow.classList.remove("point-up");
        arrow.style.left = `${ax}px`;
        arrow.style.top = `${Math.max(8, sy - 44)}px`;
      }
    }

    let cx = Math.round(sx + sw / 2 - cw / 2);
    cx = Math.max(14, Math.min(vw - cw - 14, cx));
    let cy = placeCardBelow ? sy + sh + 48 : sy - ch - 48;
    cy = Math.max(12, Math.min(vh - ch - 12, cy));
    card.style.left = `${cx}px`;
    card.style.top = `${cy}px`;
    this._tourDemoStage?.render?.();
  }
}
