// Interactive 60 FPS animated gesture & screen simulator for Onboarding and Guide views.
// Pure presentation module: zero fetch(), dual-theme aware, automatic Left/Right hand mirroring,
// step-by-step phase scrubbing, prefers-reduced-motion support, and optional Vietnamese voice sample TTS.

export const GUIDE_SCENARIOS = [
  {
    id: "scroll",
    number: "01",
    shortTitle: "Lướt đọc tài liệu",
    badge: "KỊCH BẢN 1 / 5 · LƯỚT ĐỌC TÀI LIỆU",
    title: "Để ngang tay & Lướt mượt bằng 2 ngón chập khít",
    summary: "Đưa bàn tay nằm ngang, chập sát ngón Trỏ và ngón Giữa như mũi tên rồi kéo nhẹ lên xuống; mở tách chữ V là trang dừng ngay.",
    tipGood: "Để ngang bàn tay thật tự nhiên, chập khít 2 ngón Trỏ & Giữa sát nhau rồi đưa lên xuống nhẹ nhàng cho đỡ mỏi vai.",
    tipAvoid: "Nếu mở rộng 2 ngón thành chữ V (hoặc xòe cả bàn tay), máy sẽ hiểu là bạn muốn dừng đọc chứ không cuộn tiếp.",
    phases: [
      {
        label: "Bước 1",
        title: "Để ngang tay & Chập khít 2 ngón Trỏ & Giữa",
        desc: "Đặt bàn tay nằm ngang trước camera, duỗi thẳng và khép sát 2 ngón Trỏ & Giữa chạm nhau như mũi tên, gập gọn 2 ngón còn lại.",
        duration: 2100,
      },
      {
        label: "Bước 2",
        title: "Đưa tay lên xuống để lướt mượt trang",
        desc: "Giữ 2 ngón chập sát nằm ngang, nhẹ nhàng đưa tay lên để đọc tiếp xuống dưới hoặc hạ xuống để lướt ngược lại thật êm.",
        duration: 3000,
      },
      {
        label: "Bước 3",
        title: "Tách nhẹ chữ V để phanh dừng ngay",
        desc: "Mở tách 2 ngón ra hình chữ V (hoặc xòe cả bàn tay) là trang đứng yên ngay đoạn bạn muốn đọc.",
        duration: 2200,
      },
    ],
  },
  {
    id: "swipe",
    number: "02",
    shortTitle: "Quẹt chuyển Slide",
    badge: "KỊCH BẢN 2 / 5 · CHUYỂN SLIDE / TRANG",
    title: "Xòe bàn tay phất ngang để lật Slide",
    summary: "Mở rộng cả 5 ngón tay giữ yên một tích tắc rồi phất ngang dứt khoát sang Trái hoặc Phải như lật trang sách.",
    tipGood: "Mở thoải mái cả bàn tay, phất một đường ngang gọn gàng rồi hạ tay nhẹ xuống.",
    tipAvoid: "Tránh vẩy tay quá nhanh khi các ngón còn đang khép hoặc đang nắm hờ vì máy sẽ bỏ qua để tránh nhảy nhầm.",
    phases: [
      {
        label: "Bước 1",
        title: "Xòe rộng cả 5 ngón tay",
        desc: "Đưa bàn tay mở rộng vào trước camera và giữ yên một nhịp ngắn để máy nhận biết bạn sắp lật trang.",
        duration: 1800,
      },
      {
        label: "Bước 2",
        title: "Quẹt từ Phải sang Trái ← Slide tiếp",
        desc: "Phất bàn tay dứt khoát từ Phải sang Trái như lật trang sách để nhảy gọn sang slide hoặc trang tiếp theo.",
        duration: 2500,
      },
      {
        label: "Bước 3",
        title: "Quẹt từ Trái sang Phải → Slide trước",
        desc: "Phất dứt khoát ngược từ Trái sang Phải để quay lại slide vừa xem mà không cần chạm bàn phím.",
        duration: 2500,
      },
    ],
  },
  {
    id: "highlight",
    number: "03",
    shortTitle: "Highlight & Chụm tô",
    badge: "KỊCH BẢN 3 / 5 · TÔ SÁNG HIGHLIGHT",
    title: "Bật Highlight & Chụm tay tô thẳng dòng",
    summary: "Giơ ngón Cái kiểu 'Thích' để bật bút tô sáng, dùng ngón Trỏ ngắm dòng rồi chụm Cái & Trỏ kéo vệt sáng vàng.",
    tipGood: "Cứ kéo ngang tự nhiên theo dòng chữ — hệ thống tự nắn nét vàng thẳng tắp giúp chữ luôn rõ đẹp.",
    tipAvoid: "Muốn dừng tô, chỉ cần thả nhẹ 2 đầu ngón Cái & Trỏ ra trước khi rút tay để không kéo lem nét.",
    phases: [
      {
        label: "Bước 1",
        title: "Giơ ngón Cái giữ một nhịp để bật Highlight",
        desc: "Giơ ngón Cái hướng lên (kiểu 'OK / Thích') giữ yên đến khi vòng sáng chạy đầy để chuyển sang chế độ tô sáng.",
        duration: 2400,
      },
      {
        label: "Bước 2",
        title: "Ngắm đầu dòng bằng đầu ngón Trỏ",
        desc: "Mở nhẹ ngón Cái và ngón Trỏ, di chuyển ngón Trỏ để đưa chấm tròn màu vàng tới đúng đầu câu muốn đánh dấu.",
        duration: 2200,
      },
      {
        label: "Bước 3",
        title: "Chụm Cái & Trỏ rồi kéo ngang để tô",
        desc: "Chụm nhẹ 2 đầu ngón Cái và Trỏ chạm nhau rồi kéo sang ngang — vệt sáng vàng sẽ tự bám thẳng theo dòng chữ.",
        duration: 2900,
      },
      {
        label: "Bước 4",
        title: "Thả lỏng 2 ngón để nhấc bút",
        desc: "Tách nhẹ 2 ngón ra để kết thúc nét tô. Xong hết, xòe tay một nhịp rồi giơ ngón Cái lần nữa để quay về chế độ Đọc.",
        duration: 2300,
      },
    ],
  },
  {
    id: "lock",
    number: "04",
    shortTitle: "Khóa / Mở khóa tay",
    badge: "KỊCH BẢN 4 / 5 · KHÓA AN TOÀN",
    title: "Xòe bàn tay rồi nắm đấm để Khóa / Mở",
    summary: "Khi cần dừng lại nói chuyện hoặc vung tay thoải mái, chỉ cần xòe mở bàn tay rồi nắm chặt thành nắm đấm giữ một nhịp là khóa an toàn ngay.",
    tipGood: "Xòe tay rồi nắm gọn thành nắm đấm ở tư thế tự nhiên, thoải mái — không cần cố giữ cổ tay thẳng cứng.",
    tipAvoid: "Sau khi khóa, nhớ xòe mở rộng bàn tay một nhịp rõ ràng rồi mới nắm lại để mở khóa.",
    phases: [
      {
        label: "Bước 1",
        title: "Xòe bàn tay rồi nắm chặt thành nắm đấm",
        desc: "Khi đang ở chế độ Đọc, xòe nhẹ bàn tay rồi nắm gọn lại thành nắm đấm giữ yên một nhịp ngắn cho vòng sáng đầy để Khóa.",
        duration: 2700,
      },
      {
        label: "Bước 2",
        title: "Vung tay thoải mái không lo trôi trang",
        desc: "Khi biểu tượng Ổ khóa hiện lên, bạn thoải mái chỉ tay, giải thích hay hạ tay xuống mà trang tài liệu vẫn đứng im hoàn toàn.",
        duration: 2400,
      },
      {
        label: "Bước 3",
        title: "Xòe tay một nhịp rồi nắm lại để Mở khóa",
        desc: "Mở rộng cả bàn tay ra một nhịp cho máy nhận biết, sau đó nắm chặt thành nắm đấm giữ một nhịp để Mở khóa tiếp tục đọc.",
        duration: 3000,
      },
    ],
  },
  {
    id: "voice",
    number: "05",
    shortTitle: "Ra lệnh Giọng nói",
    badge: "KỊCH BẢN 5 / 5 · RA LỆNH GIỌNG NÓI",
    title: "Gọi micro & nói “Hệ thống + điều bạn muốn”",
    summary: "Tạo tay kiểu nghe điện thoại (ngón Cái hướng lên tai, ngón Út hướng xuống miệng) hoặc bấm phím V, rồi bắt đầu câu nói bằng chữ “Hệ thống…”.",
    tipGood: "Để nghiêng bàn tay tự nhiên như đang áp ống nghe điện thoại: ngón Cái hướng lên trên, ngón Út hướng xuống dưới và gập gọn 3 ngón giữa.",
    tipAvoid: "Lỡ nói nhầm số trang hoặc nội dung? Không sao, cứ nói tiếp “à nhầm…” là máy tự sửa theo ý sau cùng!",
    voiceSampleText: "Hệ thống tóm tắt trang này. Hoặc nếu lỡ nói nhầm, bạn chỉ cần nói: Hệ thống sang trang năm, à nhầm sang trang tám.",
    phases: [
      {
        label: "Bước 1",
        title: "Tạo tay kiểu nghe điện thoại (hoặc bấm phím V)",
        desc: "Nghiêng bàn tay như cầm ống nghe điện thoại — ngón Cái hướng lên tai, ngón Út hướng xuống miệng, 3 ngón giữa gập gọn — giữ yên một nhịp để bật micro.",
        duration: 2500,
      },
      {
        label: "Bước 2",
        title: "Nói rõ “Hệ thống” + hành động muốn làm",
        desc: "Ví dụ: “Hệ thống tóm tắt trang này”, “Hệ thống sang trang 5”, “Hệ thống tô highlight” — chữ lớn sẽ hiện rõ giữa màn hình.",
        duration: 3000,
      },
      {
        label: "Bước 3",
        title: "Tự sửa ngay khi lỡ nói nhầm hoặc hủy",
        desc: "Nếu lỡ nói sai, nói nối thêm “à nhầm sang trang 8” để sửa tức thì, hoặc nói “hủy lệnh” để dừng lượt nói nhẹ nhàng.",
        duration: 2900,
      },
    ],
  },
];

// Additional helper scenarios used exclusively by the first-run Onboarding Tour (Step 0 & Closing Step 6)
const EXTRA_TOUR_SCENARIOS = {
  hand: {
    id: "hand",
    title: "Chọn đúng 1 bàn tay thuận",
    summary: "Bàn tay minh họa sẽ tự đổi chiều theo lựa chọn Tay phải hoặc Tay trái của bạn.",
    phases: [
      {label: "Tay thuận", title: "Chỉ theo dõi 1 bàn tay bạn chọn", desc: "Tay còn lại được bỏ qua hoàn toàn để tránh nhận nhầm khi bạn cử động tự nhiên.", duration: 3000},
    ],
  },
  present: {
    id: "present",
    title: "Mở file PDF & Trình chiếu ngay",
    summary: "Nạp file PDF hoặc Slide thuyết trình, bật Camera và phóng to toàn màn hình để trình diễn mượt mà.",
    phases: [
      {label: "Bước 1", title: "Mở PDF hoặc Slide từ máy / kho", desc: "Bấm Đổi file PDF hoặc kéo thả tài liệu vào khung đọc (có sẵn file mẫu tiếng Việt trong thư mục samples).", duration: 2400},
      {label: "Bước 2", title: "Bật Camera & Trình chiếu toàn màn hình", desc: "Bấm Bật camera và Trình chiếu — mọi lệnh hoàn thành đều có chuông báo rõ ràng (bật/tắt tại nút Loa góc phải).", duration: 2600},
    ],
  },
};

export function getDemoScenario(id) {
  return GUIDE_SCENARIOS.find(s => s.id === id) || EXTRA_TOUR_SCENARIOS[id] || GUIDE_SCENARIOS[0];
}

// Speech Synthesis helper for Scenario 5 ("Nghe đọc mẫu")
let activeUtterance = null;
export function stopVoiceSample() {
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
  activeUtterance = null;
}

export function speakVoiceSample(text, {onStart, onEnd, onUnsupported} = {}) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onUnsupported?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      text || GUIDE_SCENARIOS[4].voiceSampleText
    );
    const voices = window.speechSynthesis.getVoices?.() || [];
    const viVoice = voices.find(v => /^vi\b/i.test(v.lang || "")) || voices.find(v => /vietnam/i.test(v.name || ""));
    if (viVoice) utter.voice = viVoice;
    utter.lang = "vi-VN";
    utter.rate = 0.98;
    utter.pitch = 1.0;
    utter.onstart = () => onStart?.();
    utter.onend = () => {
      if (activeUtterance === utter) activeUtterance = null;
      onEnd?.();
    };
    utter.onerror = () => {
      if (activeUtterance === utter) activeUtterance = null;
      onEnd?.();
    };
    activeUtterance = utter;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onUnsupported?.();
    return false;
  }
}

// ============================================================================
// Hand Anatomy & Pose Interpolation Helpers
// ============================================================================
// Finger order: [thumb, index, middle, ring, pinky]
// Each finger parameter: { curl: 0 (straight) .. 1 (folded into palm), spread: angle offset in rad }
const POSES = {
  open: {
    forearmTilt: -0.05,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.05, spread: -0.62, len: 0.72},
      {curl: 0.04, spread: -0.22, len: 0.96},
      {curl: 0.03, spread: 0.0, len: 1.04},
      {curl: 0.05, spread: 0.21, len: 0.95},
      {curl: 0.08, spread: 0.42, len: 0.78},
    ],
  },
  openSideways: {
    flipPalm: true,
    forearmTilt: -1.48,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.05, spread: -0.62, len: 0.72},
      {curl: 0.04, spread: -0.22, len: 0.96},
      {curl: 0.03, spread: 0.0, len: 1.04},
      {curl: 0.05, spread: 0.21, len: 0.95},
      {curl: 0.08, spread: 0.42, len: 0.78},
    ],
  },
  twoClosed: {
    forearmTilt: -0.08,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.78, spread: -0.25, len: 0.65},
      {curl: 0.02, spread: -0.045, len: 0.98},
      {curl: 0.02, spread: 0.045, len: 1.04},
      {curl: 0.94, spread: 0.20, len: 0.92},
      {curl: 0.96, spread: 0.36, len: 0.76},
    ],
  },
  twoClosedSideways: {
    flipPalm: true,
    forearmTilt: -1.48,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.78, spread: -0.25, len: 0.65},
      {curl: 0.02, spread: -0.045, len: 0.98},
      {curl: 0.02, spread: 0.045, len: 1.04},
      {curl: 0.94, spread: 0.20, len: 0.92},
      {curl: 0.96, spread: 0.36, len: 0.76},
    ],
  },
  twoV: {
    forearmTilt: -0.06,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.76, spread: -0.28, len: 0.65},
      {curl: 0.02, spread: -0.27, len: 0.98},
      {curl: 0.02, spread: 0.23, len: 1.04},
      {curl: 0.94, spread: 0.26, len: 0.92},
      {curl: 0.96, spread: 0.40, len: 0.76},
    ],
  },
  twoVSideways: {
    flipPalm: true,
    forearmTilt: -1.48,
    palmScaleY: 1.0,
    fingers: [
      {curl: 0.76, spread: -0.28, len: 0.65},
      {curl: 0.02, spread: -0.32, len: 0.98},
      {curl: 0.02, spread: 0.28, len: 1.04},
      {curl: 0.94, spread: 0.26, len: 0.92},
      {curl: 0.96, spread: 0.40, len: 0.76},
    ],
  },
  thumbsUp: {
    forearmTilt: 0.0,
    palmScaleY: 0.94,
    fingers: [
      {curl: 0.0, spread: -0.78, len: 0.88},
      {curl: 0.95, spread: -0.14, len: 0.90},
      {curl: 0.96, spread: 0.02, len: 0.95},
      {curl: 0.97, spread: 0.16, len: 0.88},
      {curl: 0.97, spread: 0.30, len: 0.74},
    ],
  },
  aimIndex: {
    forearmTilt: -0.08,
    palmScaleY: 0.98,
    fingers: [
      {curl: 0.18, spread: -0.58, len: 0.74},
      {curl: 0.02, spread: -0.14, len: 1.02},
      {curl: 0.88, spread: 0.08, len: 0.96},
      {curl: 0.94, spread: 0.22, len: 0.90},
      {curl: 0.95, spread: 0.36, len: 0.75},
    ],
  },
  pinch: {
    forearmTilt: -0.06,
    palmScaleY: 0.98,
    pinchTouch: 1.0,
    fingers: [
      {curl: 0.32, spread: -0.34, len: 0.74},
      {curl: 0.38, spread: -0.22, len: 0.96},
      {curl: 0.72, spread: 0.08, len: 0.96},
      {curl: 0.86, spread: 0.22, len: 0.90},
      {curl: 0.90, spread: 0.36, len: 0.75},
    ],
  },
  fistUpright: {
    forearmTilt: 0.0,
    palmScaleY: 0.92,
    fingers: [
      {curl: 0.88, spread: -0.18, len: 0.64},
      {curl: 0.97, spread: -0.14, len: 0.90},
      {curl: 0.98, spread: 0.0, len: 0.94},
      {curl: 0.98, spread: 0.14, len: 0.88},
      {curl: 0.98, spread: 0.28, len: 0.74},
    ],
  },
  relaxedWave: {
    forearmTilt: 0.36,
    palmScaleY: 0.98,
    fingers: [
      {curl: 0.22, spread: -0.54, len: 0.72},
      {curl: 0.25, spread: -0.18, len: 0.94},
      {curl: 0.28, spread: 0.02, len: 1.00},
      {curl: 0.32, spread: 0.18, len: 0.92},
      {curl: 0.34, spread: 0.34, len: 0.76},
    ],
  },
  openPhoneReady: {
    flipPalm: true,
    forearmTilt: -1.16,
    palmScaleY: 0.98,
    fingers: [
      {curl: 0.05, spread: -0.62, len: 0.72},
      {curl: 0.04, spread: -0.22, len: 0.96},
      {curl: 0.03, spread: 0.0, len: 1.04},
      {curl: 0.05, spread: 0.21, len: 0.95},
      {curl: 0.08, spread: 0.42, len: 0.78},
    ],
  },
  voiceCall: {
    flipPalm: true,
    forearmTilt: -1.16,
    palmScaleY: 0.94,
    fingers: [
      {curl: 0.0, spread: -1.04, len: 0.90},
      {curl: 0.96, spread: -0.10, len: 0.90},
      {curl: 0.97, spread: 0.04, len: 0.94},
      {curl: 0.97, spread: 0.16, len: 0.88},
      {curl: 0.02, spread: 0.86, len: 0.88},
    ],
  },
};

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeInOut(t) {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blendPose(pA, pB, t) {
  const k = easeInOut(t);
  return {
    flipPalm: Boolean(pB.flipPalm ?? pA.flipPalm),
    forearmTilt: lerp(pA.forearmTilt, pB.forearmTilt, k),
    palmScaleY: lerp(pA.palmScaleY ?? 1, pB.palmScaleY ?? 1, k),
    pinchTouch: lerp(pA.pinchTouch ?? 0, pB.pinchTouch ?? 0, k),
    fingers: pA.fingers.map((f, idx) => {
      const g = pB.fingers[idx];
      return {
        curl: lerp(f.curl, g.curl, k),
        spread: lerp(f.spread, g.spread, k),
        len: lerp(f.len, g.len, k),
      };
    }),
  };
}

function getThemeColors() {
  const isLight = typeof document !== "undefined" && document.documentElement.dataset.theme === "light";
  if (isLight) {
    return {
      isLight: true,
      bgTop: "#F8F7F4",
      bgBottom: "#EFECE6",
      stageCard: "#FFFFFF",
      stageBorder: "rgba(24, 24, 27, 0.12)",
      divider: "rgba(24, 24, 27, 0.09)",
      textPrimary: "#18181B",
      textSecondary: "#52525B",
      textMuted: "#71717A",
      handFillTop: "#E8DDD0",
      handFillBot: "#D4C2AE",
      handStroke: "rgba(92, 68, 48, 0.42)",
      handFoldFill: "#C7B29C",
      boneLine: "rgba(37, 99, 235, 0.34)",
      jointDot: "#2563EB",
      accentBlue: "#2563EB",
      accentEmerald: "#059669",
      accentAmber: "#D97706",
      accentCrimson: "#DC2626",
      accentViolet: "#7C3AED",
      screenBg: "#F4F2ED",
      pageBg: "#FFFFFF",
      pageLine: "rgba(24, 24, 27, 0.16)",
      pageLineStrong: "rgba(24, 24, 27, 0.34)",
      pillBg: "rgba(24, 24, 27, 0.06)",
    };
  }
  return {
    isLight: false,
    bgTop: "#14161D",
    bgBottom: "#0B0D12",
    stageCard: "#12151C",
    stageBorder: "rgba(255, 255, 255, 0.10)",
    divider: "rgba(255, 255, 255, 0.08)",
    textPrimary: "#F4F4F5",
    textSecondary: "#A1A1AA",
    textMuted: "#71717A",
    handFillTop: "#3B4256",
    handFillBot: "#242938",
    handStroke: "rgba(226, 232, 240, 0.34)",
    handFoldFill: "#1C2130",
    boneLine: "rgba(96, 165, 250, 0.42)",
    jointDot: "#93C5FD",
    accentBlue: "#60A5FA",
    accentEmerald: "#34D399",
    accentAmber: "#FBBF24",
    accentCrimson: "#FB7185",
    accentViolet: "#A78BFA",
    screenBg: "#0D1017",
    pageBg: "#181C26",
    pageLine: "rgba(255, 255, 255, 0.16)",
    pageLineStrong: "rgba(255, 255, 255, 0.36)",
    pillBg: "rgba(255, 255, 255, 0.07)",
  };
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

function drawPillTag(ctx, x, y, text, fg, bg, border, maxWidth = 0) {
  ctx.save();
  let fontSize = 11.5;
  ctx.font = `600 ${fontSize}px "Inter", "Segoe UI", system-ui, sans-serif`;
  let tw = ctx.measureText(text).width;
  if (maxWidth > 40 && tw + 18 > maxWidth) {
    fontSize = Math.max(9.2, fontSize * ((maxWidth - 16) / Math.max(1, tw)));
    ctx.font = `600 ${fontSize.toFixed(1)}px "Inter", "Segoe UI", system-ui, sans-serif`;
    tw = ctx.measureText(text).width;
  }
  const pw = tw + 18;
  const ph = 24;
  drawRoundedRect(ctx, x - pw / 2, y - ph / 2, pw, ph, 999);
  ctx.fillStyle = bg;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawProgressRing(ctx, cx, cy, radius, progress, color, trackColor) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = 4;
  ctx.stroke();

  if (progress > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp01(progress));
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.restore();
}

// Draws an articulated, volumetric hand centered around (cx, cy) with scale S.
// Returns key screen-space joint positions (indexTip, thumbTip, palmCenter) for overlays.
function drawArticulatedHand(ctx, opts) {
  const {
    cx,
    cy,
    scale = 1.0,
    hand = "right",
    pose = POSES.open,
    activeFingers = [],
    accent = "#60A5FA",
    colors,
    showVerticalGuide = false,
    verticalGuideColor = "#34D399",
  } = opts;

  const mirror = hand === "left" ? -1 : 1;
  const s = scale;
  const activeSet = new Set(activeFingers);

  ctx.save();
  ctx.translate(cx, cy);

  // Optional upright alignment guide behind hand (figurative, no degree numbers!)
  if (showVerticalGuide) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = verticalGuideColor;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(0, -86 * s);
    ctx.lineTo(0, 72 * s);
    ctx.stroke();
    ctx.setLineDash([]);
    // Small top chevron
    ctx.beginPath();
    ctx.moveTo(-6 * s, -78 * s);
    ctx.lineTo(0, -88 * s);
    ctx.lineTo(6 * s, -78 * s);
    ctx.stroke();
    ctx.restore();
  }

  ctx.scale(mirror, 1);
  ctx.rotate(pose.forearmTilt || 0);
  if (pose.flipPalm) ctx.scale(-1, 1);

  // 1. Forearm & Wrist
  const armGrad = ctx.createLinearGradient(0, 26 * s, 0, 84 * s);
  armGrad.addColorStop(0, colors.handFillBot);
  armGrad.addColorStop(1, colors.isLight ? "rgba(212, 194, 174, 0.25)" : "rgba(36, 41, 56, 0.2)");
  ctx.fillStyle = armGrad;
  ctx.beginPath();
  ctx.moveTo(-19 * s, 26 * s);
  ctx.lineTo(-22 * s, 80 * s);
  ctx.quadraticCurveTo(0, 86 * s, 22 * s, 80 * s);
  ctx.lineTo(19 * s, 26 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = colors.handStroke;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Compute finger bases & joint chains
  const palmH = 52 * s * (pose.palmScaleY ?? 1);
  const bases = [
    {x: -24 * s, y: 12 * s, width: 13.5 * s},  // Thumb CMC/MCP
    {x: -18 * s, y: -22 * s, width: 11.8 * s}, // Index MCP
    {x: -4 * s, y: -25 * s, width: 12.2 * s},  // Middle MCP
    {x: 10 * s, y: -22 * s, width: 11.4 * s},  // Ring MCP
    {x: 22 * s, y: -15 * s, width: 10.0 * s},  // Pinky MCP
  ];

  const fingerChains = pose.fingers.map((f, idx) => {
    const b = bases[idx];
    const totalLen = 58 * s * f.len;
    const isThumb = idx === 0;
    const extendFactor = 1 - f.curl * (isThumb ? 0.68 : 0.80);
    const angle = -Math.PI / 2 + f.spread;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    // Three segments along finger; when curled, fold gently toward palm center
    const seg1 = totalLen * 0.42 * (1 - f.curl * 0.48);
    const seg2 = totalLen * 0.32 * extendFactor;
    const seg3 = totalLen * 0.26 * extendFactor;

    const p0 = {x: b.x, y: b.y};
    const p1 = {x: p0.x + dx * seg1, y: p0.y + dy * seg1 + f.curl * 6 * s};
    let p2 = {x: p1.x + dx * seg2, y: p1.y + dy * seg2 + f.curl * 12 * s};
    let p3 = {x: p2.x + dx * seg3, y: p2.y + dy * seg3 + f.curl * 16 * s};

    if (f.curl > 0.75) {
      // Neatly tuck curled fingertips onto front of palm
      const tuck = (f.curl - 0.75) / 0.25;
      const targetX = isThumb ? -4 * s : b.x * 0.82;
      const targetY = isThumb ? -2 * s : -4 * s + idx * 1.5 * s;
      p2 = {x: lerp(p2.x, (b.x + targetX) * 0.5, tuck), y: lerp(p2.y, b.y - 6 * s, tuck)};
      p3 = {x: lerp(p3.x, targetX, tuck), y: lerp(p3.y, targetY, tuck)};
    }
    return {idx, width: b.width, curl: f.curl, pts: [p0, p1, p2, p3]};
  });

  // Pull Thumb tip & Index tip cleanly together when pinching
  const pinchK = pose.pinchTouch || 0;
  if (pinchK > 0.02) {
    const thumbPts = fingerChains[0].pts;
    const indexPts = fingerChains[1].pts;
    const meetX = -22 * s;
    const meetY = -46 * s;
    thumbPts[3] = {x: lerp(thumbPts[3].x, meetX - 2 * s, pinchK), y: lerp(thumbPts[3].y, meetY + 2 * s, pinchK)};
    thumbPts[2] = {x: lerp(thumbPts[2].x, -31 * s, pinchK), y: lerp(thumbPts[2].y, -24 * s, pinchK)};
    indexPts[3] = {x: lerp(indexPts[3].x, meetX + 2 * s, pinchK), y: lerp(indexPts[3].y, meetY - 1 * s, pinchK)};
    indexPts[2] = {x: lerp(indexPts[2].x, -16 * s, pinchK), y: lerp(indexPts[2].y, -50 * s, pinchK)};
  }

  const drawFinger = chain => {
    const [p0, p1, p2, p3] = chain.pts;
    const isActive = activeSet.has(chain.idx);
    const isCurled = chain.curl > 0.65;

    ctx.save();
    if (isActive) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12;
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Outer finger body
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.strokeStyle = isCurled ? colors.handFoldFill : (isActive ? accent : colors.handFillTop);
    ctx.lineWidth = chain.width;
    ctx.stroke();

    // Soft inner highlight stroke for 3D cylindrical depth
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.strokeStyle = isActive
      ? "rgba(255, 255, 255, 0.34)"
      : (isCurled ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.14)");
    ctx.lineWidth = chain.width * 0.42;
    ctx.stroke();

    // Subtle landmark skeleton line + tip dot (signature MediaPipe aesthetic!)
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.strokeStyle = isActive ? "#FFFFFF" : colors.boneLine;
    ctx.globalAlpha = isActive ? 0.72 : 0.45;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    for (let j = 1; j <= 3; j++) {
      ctx.beginPath();
      ctx.arc(chain.pts[j].x, chain.pts[j].y, j === 3 ? (isActive ? 3.4 : 2.3) : 1.9, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? "#FFFFFF" : colors.jointDot;
      ctx.globalAlpha = isActive ? 0.95 : 0.55;
      ctx.fill();
    }
    ctx.restore();
  };

  // Draw extended fingers behind palm first
  for (const ch of fingerChains) {
    if (ch.curl <= 0.65 && ch.idx !== 0) drawFinger(ch);
  }

  // 2. Sculpted Palm
  const palmGrad = ctx.createLinearGradient(-26 * s, -28 * s, 26 * s, 28 * s);
  palmGrad.addColorStop(0, colors.handFillTop);
  palmGrad.addColorStop(1, colors.handFillBot);
  ctx.fillStyle = palmGrad;
  drawRoundedRect(ctx, -28 * s, -26 * s, 56 * s, palmH, 20 * s);
  ctx.fill();
  ctx.strokeStyle = colors.handStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Wrist center landmark
  ctx.beginPath();
  ctx.arc(0, 22 * s, 3 * s, 0, Math.PI * 2);
  ctx.fillStyle = colors.jointDot;
  ctx.globalAlpha = 0.65;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Draw curled fingers on front of palm + thumb last (natural foreground overlap)
  for (const ch of fingerChains) {
    if (ch.curl > 0.65 && ch.idx !== 0) drawFinger(ch);
  }
  drawFinger(fingerChains[0]);

  // Glowing pinch spark right where thumb & index touch
  if (pinchK > 0.55) {
    const tip = fingerChains[1].pts[3];
    ctx.save();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, (8 + 4 * Math.sin(performance.now() * 0.008)) * s, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.30 * pinchK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 4.5 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.globalAlpha = 0.95;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();

  // Transform tip coordinates back to canvas space for optional indicators
  const rot = pose.forearmTilt || 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const toWorld = pt => {
    const lx = pose.flipPalm ? -pt.x : pt.x;
    const ly = pt.y;
    const rx = lx * cosR - ly * sinR;
    const ry = lx * sinR + ly * cosR;
    return {
      x: cx + rx * mirror,
      y: cy + ry,
    };
  };

  return {
    thumbTip: toWorld(fingerChains[0].pts[3]),
    indexTip: toWorld(fingerChains[1].pts[3]),
    middleTip: toWorld(fingerChains[2].pts[3]),
    pinkyTip: toWorld(fingerChains[4].pts[3]),
  };
}

// Draws a clean mini document / slide / voice response screen on the right half
function drawMiniScreenFrame(ctx, x, y, w, h, title, statusText, statusColor, colors) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = colors.screenBg;
  ctx.fill();
  ctx.strokeStyle = colors.stageBorder;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Header chrome bar
  ctx.fillStyle = colors.pillBg;
  drawRoundedRect(ctx, x + 6, y + 6, w - 12, 24, 8);
  ctx.fill();

  ctx.font = '600 10.5px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = colors.textSecondary;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(title, x + 14, y + 18);

  if (statusText) {
    ctx.fillStyle = statusColor || colors.accentBlue;
    ctx.textAlign = "right";
    ctx.fillText(statusText, x + w - 14, y + 18);
  }
  ctx.restore();

  return {x: x + 10, y: y + 36, w: w - 20, h: h - 46};
}

function drawMiniTextLines(ctx, x, y, w, count, gap, colors, highlightRow = -1, highlightProgress = 0) {
  const widths = [0.76, 0.94, 0.88, 0.62, 0.92, 0.84, 0.70, 0.90, 0.78, 0.66];
  for (let i = 0; i < count; i++) {
    const ly = y + i * gap;
    const lw = w * widths[i % widths.length];
    const isHeading = i === 0 || i === 4;
    if (i === highlightRow && highlightProgress > 0.01) {
      ctx.save();
      drawRoundedRect(ctx, x - 3, ly - 3, lw * clamp01(highlightProgress) + 6, 12, 4);
      ctx.fillStyle = "rgba(250, 204, 21, 0.55)";
      ctx.fill();
      ctx.restore();
    }
    drawRoundedRect(ctx, x, ly, lw, isHeading ? 6.5 : 4.5, 2.5);
    ctx.fillStyle = isHeading ? colors.pageLineStrong : colors.pageLine;
    ctx.fill();
  }
}

// ============================================================================
// Main Animated Stage Controller
// ============================================================================
export class GestureDemoStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext?.("2d") || null;
    this.scenarioId = opts.scenarioId || "scroll";
    this.hand = opts.hand === "left" ? "left" : "right";
    this.compact = Boolean(opts.compact);
    this.lockPhase = Boolean(opts.lockPhase);
    this.onPhaseChange = opts.onPhaseChange || (() => {});
    this.playing = true;
    this.phaseIndex = 0;
    this.phaseElapsedMs = 0;
    this._raf = null;
    this._lastTs = 0;
    this._reducedMotion = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  }

  getScenario() {
    return getDemoScenario(this.scenarioId);
  }

  setScenario(scenarioId, {phaseIndex = 0, play = true} = {}) {
    this.scenarioId = scenarioId || "scroll";
    const sc = this.getScenario();
    this.phaseIndex = Math.max(0, Math.min(sc.phases.length - 1, phaseIndex));
    this.phaseElapsedMs = 0;
    this.playing = play;
    this.onPhaseChange(this.phaseIndex, sc);
    this.render();
  }

  setHand(hand) {
    this.hand = hand === "left" ? "left" : "right";
    this.render();
  }

  setPhase(index, {pause = false} = {}) {
    const sc = this.getScenario();
    this.phaseIndex = Math.max(0, Math.min(sc.phases.length - 1, Number(index) || 0));
    this.phaseElapsedMs = pause ? (sc.phases[this.phaseIndex]?.duration || 2000) * 0.62 : 0;
    if (pause) this.playing = false;
    this.onPhaseChange(this.phaseIndex, sc);
    this.render();
  }

  togglePlay() {
    this.playing = !this.playing;
    if (this.playing) this._lastTs = 0;
    this.render();
    return this.playing;
  }

  start() {
    if (this._raf || !this.ctx) {
      this.render();
      return;
    }
    this._lastTs = 0;
    const tick = ts => {
      if (!this._raf) return;
      const dt = this._lastTs ? Math.min(60, ts - this._lastTs) : 16;
      this._lastTs = ts;
      if (this.playing && !this._reducedMotion) {
        const sc = this.getScenario();
        const curPhase = sc.phases[this.phaseIndex] || sc.phases[0];
        this.phaseElapsedMs += dt;
        if (this.phaseElapsedMs >= (curPhase?.duration || 2200)) {
          this.phaseElapsedMs = 0;
          if (!this.lockPhase) {
            this.phaseIndex = (this.phaseIndex + 1) % sc.phases.length;
            this.onPhaseChange(this.phaseIndex, sc);
          }
        }
      }
      this.render();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
    this._lastTs = 0;
  }

  _resizeCanvas() {
    if (!this.canvas || !this.ctx) return {w: 560, h: 240};
    const rect = this.canvas.getBoundingClientRect?.();
    const cssW = Math.max(300, Math.round(rect?.width || (this.compact ? 540 : 620)));
    const cssH = Math.max(190, Math.round(rect?.height || (this.compact ? 225 : 295)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return {w: cssW, h: cssH};
  }

  render() {
    if (!this.ctx) return;
    const {w, h} = this._resizeCanvas();
    const ctx = this.ctx;
    const colors = getThemeColors();
    const sc = this.getScenario();
    const curPhase = sc.phases[this.phaseIndex] || sc.phases[0];
    const dur = curPhase?.duration || 2200;
    const t = this._reducedMotion ? 0.65 : clamp01(this.phaseElapsedMs / dur);

    // Background stage gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, colors.bgTop);
    bgGrad.addColorStop(1, colors.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle divider between Hand Pane (left) and Screen Response Pane (right)
    const splitX = Math.round(w * 0.47);
    ctx.strokeStyle = colors.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, 14);
    ctx.lineTo(splitX, h - 14);
    ctx.stroke();

    // Small pane captions
    ctx.font = '600 10px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = colors.textMuted;
    ctx.textAlign = "left";
    ctx.fillText(this.hand === "left" ? "TAY TRÁI LÀM MẪU" : "TAY PHẢI LÀM MẪU", 14, 19);
    ctx.fillText("MÀN HÌNH PHẢN HỒI", splitX + 14, 19);

    const handCx = Math.round(splitX * 0.50);
    const handCy = Math.round(h * 0.48);
    const handScale = Math.min(1.04, Math.max(0.72, h / 268));
    const pillY = Math.round(h - 21);
    const screenBox = {x: splitX + 14, y: 28, w: w - splitX - 28, h: h - 42};

    if (this.scenarioId === "hand") {
      this._renderHandPickerScene(ctx, handCx, handCy, handScale, pillY, screenBox, t, colors);
    } else if (this.scenarioId === "scroll") {
      this._renderScrollScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    } else if (this.scenarioId === "swipe") {
      this._renderSwipeScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    } else if (this.scenarioId === "highlight") {
      this._renderHighlightScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    } else if (this.scenarioId === "lock") {
      this._renderLockScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    } else if (this.scenarioId === "voice") {
      this._renderVoiceScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    } else if (this.scenarioId === "present") {
      this._renderPresentScene(ctx, handCx, handCy, handScale, pillY, screenBox, this.phaseIndex, t, colors);
    }

    // Bottom subtle progress bar for the current phase
    ctx.fillStyle = colors.divider;
    ctx.fillRect(0, h - 3, w, 3);
    ctx.fillStyle = colors.accentBlue;
    ctx.fillRect(0, h - 3, w * t, 3);
  }

  _renderHandPickerScene(ctx, hx, hy, hs, pillY, box, t, colors) {
    const wave = Math.sin(t * Math.PI * 2) * 0.14;
    const pose = {...POSES.open, forearmTilt: wave};
    drawArticulatedHand(ctx, {
      cx: hx, cy: hy, scale: hs * 0.96, hand: this.hand, pose,
      activeFingers: [0, 1, 2, 3, 4], accent: colors.accentBlue, colors,
    });
    drawPillTag(
      ctx, hx, pillY,
      this.hand === "left" ? "Đang chọn: Tay trái ✓" : "Đang chọn: Tay phải ✓",
      colors.accentBlue, "rgba(96,165,250,0.14)", "rgba(96,165,250,0.40)", hx * 1.88
    );

    const inner = drawMiniScreenFrame(ctx, box.x, box.y, box.w, box.h, "Camera nhận diện", "Chỉ theo 1 tay", colors.accentEmerald, colors);
    // Show active hand box + ignored other hand box
    const midX = inner.x + inner.w * 0.5;
    const activeLeft = this.hand === "left";
    const activeBoxX = activeLeft ? inner.x + 5 : midX + 5;
    const ghostBoxX = activeLeft ? midX + 5 : inner.x + 5;
    const bw = inner.w * 0.5 - 10;
    const bh = inner.h - 12;

    drawRoundedRect(ctx, activeBoxX, inner.y + 6, bw, bh, 10);
    ctx.fillStyle = "rgba(52, 211, 153, 0.12)";
    ctx.fill();
    ctx.strokeStyle = colors.accentEmerald;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.font = '700 11.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = colors.accentEmerald;
    ctx.textAlign = "center";
    ctx.fillText(activeLeft ? "TAY TRÁI" : "TAY PHẢI", activeBoxX + bw / 2, inner.y + bh * 0.43);
    ctx.font = '600 9.6px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = colors.textSecondary;
    ctx.fillText("Tay điều khiển ✓", activeBoxX + bw / 2, inner.y + bh * 0.62);

    ctx.save();
    ctx.setLineDash([4, 4]);
    drawRoundedRect(ctx, ghostBoxX, inner.y + 6, bw, bh, 10);
    ctx.strokeStyle = colors.textMuted;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colors.textMuted;
    ctx.font = '600 10.8px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(activeLeft ? "Tay phải" : "Tay trái", ghostBoxX + bw / 2, inner.y + bh * 0.43);
    ctx.font = '500 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Tự bỏ qua", ghostBoxX + bw / 2, inner.y + bh * 0.62);
    ctx.restore();
  }

  _renderScrollScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    let pose = POSES.twoClosedSideways;
    let dyHand = 0;
    let scrollOffset = 0;
    let statusText = "Sẵn sàng lướt";
    let statusColor = colors.accentBlue;
    let pill = "Để ngang tay · Chập 2 ngón ✓";
    let pillColor = colors.accentEmerald;

    if (phase === 0) {
      pose = blendPose(POSES.openSideways, POSES.twoClosedSideways, clamp01(t * 1.4));
      statusText = "Để ngang tay · Khép 2 ngón";
    } else if (phase === 1) {
      pose = POSES.twoClosedSideways;
      // Smooth vertical glide while keeping 2 fingers horizontal sideways
      const wave = Math.sin(t * Math.PI * 2);
      dyHand = 2 * hs - wave * 20 * hs;
      scrollOffset = (1 - Math.cos(t * Math.PI * 2)) * 28 + Math.max(0, wave) * 16;
      statusText = wave >= 0 ? "Đang cuộn xuống ↓" : "Đang cuộn lên ↑";
      statusColor = colors.accentEmerald;
      pill = wave >= 0 ? "Đưa lên · Đọc xuống ↓" : "Kéo xuống · Đọc lên ↑";
    } else {
      pose = blendPose(POSES.twoClosedSideways, POSES.twoVSideways, clamp01(t * 1.6));
      scrollOffset = 42;
      statusText = "Đã dừng đọc ✓";
      statusColor = colors.accentAmber;
      pill = "Tách chữ V ngang · Dừng ngay";
      pillColor = colors.accentAmber;
    }

    const mirror = this.hand === "left" ? -1 : 1;
    const handX = hx + 12 * hs * mirror;
    const handScale = hs * 0.90;

    // Vertical up/down motion guide rail cleanly beside the horizontal fingertips
    if (phase === 1) {
      const rx = Math.max(20, Math.min(hx * 2 - 20, handX - 88 * handScale * mirror));
      ctx.save();
      ctx.strokeStyle = colors.accentEmerald;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(rx, hy - 34 * hs);
      ctx.lineTo(rx, hy + 30 * hs);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(rx - 5, hy - 27 * hs); ctx.lineTo(rx, hy - 36 * hs); ctx.lineTo(rx + 5, hy - 27 * hs);
      ctx.moveTo(rx - 5, hy + 23 * hs); ctx.lineTo(rx, hy + 32 * hs); ctx.lineTo(rx + 5, hy + 23 * hs);
      ctx.stroke();
      ctx.restore();
    }

    drawArticulatedHand(ctx, {
      cx: handX, cy: hy + dyHand, scale: handScale, hand: this.hand, pose,
      activeFingers: [1, 2], accent: phase === 2 ? colors.accentAmber : colors.accentEmerald, colors,
    });

    drawPillTag(ctx, hx, pillY, pill, pillColor, colors.pillBg, pillColor, hx * 1.88);

    const inner = drawMiniScreenFrame(ctx, box.x, box.y, box.w, box.h, "Tài liệu PDF", statusText, statusColor, colors);
    ctx.save();
    drawRoundedRect(ctx, inner.x, inner.y, inner.w, inner.h, 8);
    ctx.clip();

    // Two stacked mini pages scrolling smoothly
    const pageW = inner.w - 16;
    const pageH = Math.max(96, inner.h * 0.74);
    for (let p = 0; p < 2; p++) {
      const py = inner.y + 8 + p * (pageH + 10) - scrollOffset;
      drawRoundedRect(ctx, inner.x + 8, py, pageW, pageH, 7);
      ctx.fillStyle = colors.pageBg;
      ctx.fill();
      ctx.strokeStyle = colors.stageBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      drawMiniTextLines(ctx, inner.x + 18, py + 12, pageW - 20, 6, 13, colors);
    }

    // Focus band when stopped cleanly in Phase 2
    if (phase === 2 && t > 0.35) {
      drawRoundedRect(ctx, inner.x + 12, inner.y + inner.h * 0.34, inner.w - 24, 30, 6);
      ctx.fillStyle = "rgba(251, 191, 36, 0.16)";
      ctx.fill();
      ctx.strokeStyle = colors.accentAmber;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderSwipeScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    let dxHand = 0;
    let slidePos = 0; // 0 = Slide 1, 1 = Slide 2
    let pill = "Xòe rộng cả bàn tay";
    let statusText = "Sẵn sàng lật";
    let trailDir = 0;

    if (phase === 0) {
      dxHand = 0;
      slidePos = 0;
      pill = "Xòe rộng · Giữ một nhịp";
    } else if (phase === 1) {
      const k = easeInOut(clamp01((t - 0.12) / 0.65));
      dxHand = lerp(44 * hs, -36 * hs, k);
      slidePos = k;
      trailDir = -1;
      pill = "← Quẹt Phải sang Trái";
      statusText = k > 0.5 ? "Slide 2 / 5" : "Đang lật →";
    } else {
      const k = easeInOut(clamp01((t - 0.12) / 0.65));
      dxHand = lerp(-36 * hs, 44 * hs, k);
      slidePos = 1 - k;
      trailDir = 1;
      pill = "Quẹt Trái sang Phải →";
      statusText = k > 0.5 ? "Slide 1 / 5" : "← Đang lùi";
    }

    // Sleek motion swoosh behind sweeping hand
    if (trailDir !== 0) {
      ctx.save();
      const grad = ctx.createLinearGradient(hx - 48 * hs * trailDir, hy, hx + 48 * hs * trailDir, hy);
      grad.addColorStop(0, "rgba(96, 165, 250, 0)");
      grad.addColorStop(1, "rgba(96, 165, 250, 0.42)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 14 * hs;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(hx - 42 * hs * trailDir, hy - 14 * hs);
      ctx.lineTo(hx + dxHand * 0.85, hy - 14 * hs);
      ctx.stroke();
      ctx.restore();
    } else {
      // Calm ready pulse ring in Phase 0
      ctx.save();
      ctx.beginPath();
      ctx.arc(hx, hy - 10 * hs, (44 + 8 * Math.sin(t * Math.PI * 2)) * hs, 0, Math.PI * 2);
      ctx.strokeStyle = colors.accentBlue;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    drawArticulatedHand(ctx, {
      cx: hx + dxHand, cy: hy, scale: hs, hand: this.hand, pose: POSES.open,
      activeFingers: [0, 1, 2, 3, 4], accent: colors.accentBlue, colors,
    });
    drawPillTag(ctx, hx, pillY, pill, colors.accentBlue, colors.pillBg, colors.accentBlue, hx * 1.88);

    const inner = drawMiniScreenFrame(ctx, box.x, box.y, box.w, box.h, "Slide thuyết trình", statusText, colors.accentBlue, colors);
    ctx.save();
    drawRoundedRect(ctx, inner.x, inner.y, inner.w, inner.h, 8);
    ctx.clip();

    const slideW = inner.w - 16;
    const slideH = inner.h - 16;
    const slides = [
      {title: "SLIDE 1", sub: "Giới thiệu bài học", accent: colors.accentBlue},
      {title: "SLIDE 2", sub: "Nội dung trọng tâm", accent: colors.accentEmerald},
    ];
    for (let i = 0; i < slides.length; i++) {
      const sx = inner.x + 8 + (i - slidePos) * (slideW + 18);
      drawRoundedRect(ctx, sx, inner.y + 8, slideW, slideH, 10);
      ctx.fillStyle = colors.pageBg;
      ctx.fill();
      ctx.strokeStyle = slides[i].accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '700 13px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = slides[i].accent;
      ctx.textAlign = "left";
      ctx.fillText(slides[i].title, sx + 14, inner.y + 30);

      ctx.font = '600 11px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.textPrimary;
      ctx.fillText(slides[i].sub, sx + 14, inner.y + 48);

      drawMiniTextLines(ctx, sx + 14, inner.y + 62, slideW - 28, 3, 14, colors);
    }
    ctx.restore();
  }

  _renderHighlightScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    let pose = POSES.thumbsUp;
    let dxHand = 0;
    let activeFingers = [0];
    let ringProgress = 0;
    let modeLabel = "Chế độ Đọc";
    let modeColor = colors.textSecondary;
    let cursorX = 0.20;
    let cursorY = 0.42;
    let showCursor = false;
    let highlightProgress = 0;
    let pill = "Giơ ngón Cái giữ một nhịp";

    if (phase === 0) {
      pose = blendPose(POSES.open, POSES.thumbsUp, clamp01(t * 2.2));
      ringProgress = clamp01((t - 0.15) / 0.72);
      activeFingers = [0];
      if (ringProgress > 0.92) {
        modeLabel = "Đang bật Highlight ✓";
        modeColor = colors.accentAmber;
      } else {
        modeLabel = "Đang chuyển chế độ…";
        modeColor = colors.accentAmber;
      }
      pill = ringProgress > 0.92 ? "Đã bật Highlight ✓" : "Giơ ngón Cái · Giữ đầy vòng";
    } else if (phase === 1) {
      pose = blendPose(POSES.thumbsUp, POSES.aimIndex, clamp01(t * 1.8));
      const k = easeInOut(clamp01((t - 0.2) / 0.8));
      dxHand = lerp(-12 * hs, -24 * hs, k);
      activeFingers = [1];
      modeLabel = "Chế độ Highlight";
      modeColor = colors.accentAmber;
      showCursor = true;
      cursorX = lerp(0.55, 0.12, k);
      cursorY = lerp(0.66, 0.43, k);
      pill = "Ngắm đầu dòng bằng ngón Trỏ";
    } else if (phase === 2) {
      pose = blendPose(POSES.aimIndex, POSES.pinch, clamp01(t * 3.0));
      const k = easeInOut(clamp01((t - 0.16) / 0.78));
      dxHand = lerp(-24 * hs, 28 * hs, k);
      activeFingers = [0, 1];
      modeLabel = "Đang tô thẳng dòng…";
      modeColor = colors.accentAmber;
      showCursor = true;
      cursorX = lerp(0.12, 0.86, k);
      cursorY = 0.43;
      highlightProgress = k;
      pill = "Chụm Cái & Trỏ · Kéo ngang";
    } else {
      pose = blendPose(POSES.pinch, POSES.aimIndex, clamp01(t * 2.0));
      dxHand = 28 * hs;
      activeFingers = [0, 1];
      modeLabel = "Đã lưu nét vàng ✓";
      modeColor = colors.accentEmerald;
      showCursor = true;
      cursorX = 0.86;
      cursorY = 0.36;
      highlightProgress = 1.0;
      pill = "Thả lỏng 2 ngón · Nhấc bút";
    }

    drawArticulatedHand(ctx, {
      cx: hx + dxHand, cy: hy, scale: hs, hand: this.hand, pose,
      activeFingers, accent: colors.accentAmber, colors,
    });
    if (phase === 0 && ringProgress > 0) {
      drawProgressRing(ctx, hx, hy - 14 * hs, 48 * hs, ringProgress, colors.accentAmber, colors.divider);
    }
    drawPillTag(ctx, hx, pillY, pill, colors.accentAmber, colors.pillBg, colors.accentAmber, hx * 1.88);

    const inner = drawMiniScreenFrame(ctx, box.x, box.y, box.w, box.h, "Trang PDF", modeLabel, modeColor, colors);
    // Golden border glow when Highlight mode is active
    if (phase > 0 || ringProgress > 0.92) {
      drawRoundedRect(ctx, inner.x + 6, inner.y + 6, inner.w - 12, inner.h - 12, 8);
      ctx.fillStyle = colors.pageBg;
      ctx.fill();
      ctx.strokeStyle = colors.accentAmber;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      drawRoundedRect(ctx, inner.x + 6, inner.y + 6, inner.w - 12, inner.h - 12, 8);
      ctx.fillStyle = colors.pageBg;
      ctx.fill();
      ctx.strokeStyle = colors.stageBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const lineStartX = inner.x + 18;
    const lineStartY = inner.y + 18;
    const lineAreaW = inner.w - 36;
    const targetRowY = lineStartY + 2 * 16 + 2.5;
    drawMiniTextLines(ctx, lineStartX, lineStartY, lineAreaW, 6, 16, colors, 2, highlightProgress);

    if (showCursor) {
      const targetLineW = lineAreaW * 0.88;
      const px = phase === 2 || phase === 3
        ? lineStartX + targetLineW * clamp01(highlightProgress)
        : lineStartX + lineAreaW * cursorX;
      const py = phase === 2
        ? targetRowY
        : (phase === 3 ? targetRowY - 12 : lerp(inner.y + inner.h * 0.72, targetRowY, easeInOut(clamp01((t - 0.2) / 0.8))));
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, phase === 2 ? 6.5 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = phase === 2 ? colors.accentAmber : "rgba(251, 191, 36, 0.26)";
      ctx.fill();
      ctx.strokeStyle = colors.accentAmber;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderLockScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    let pose = POSES.fistUpright;
    let dxHand = 0;
    let showGuide = false;
    let guideColor = colors.accentEmerald;
    let ringProgress = 0;
    let ringColor = colors.accentCrimson;
    let isLockedScreen = false;
    let pill = "Xòe tay rồi nắm đấm";
    let pillColor = colors.accentCrimson;

    if (phase === 0) {
      showGuide = false;
      pose = blendPose(POSES.open, POSES.fistUpright, clamp01(t * 2.4));
      ringProgress = clamp01((t - 0.18) / 0.72);
      isLockedScreen = ringProgress > 0.92;
      pill = isLockedScreen ? "Đã khóa an toàn ✓" : "Xòe tay → Nắm đấm";
    } else if (phase === 1) {
      isLockedScreen = true;
      const sway = Math.sin(t * Math.PI * 3);
      pose = {...POSES.relaxedWave, forearmTilt: 0.32 + sway * 0.22};
      dxHand = sway * 24 * hs;
      pill = "Vung tay tự nhiên · Không trôi";
      pillColor = colors.accentBlue;
    } else {
      // Phase 2: First open palm wide (t < 0.36), then close fist again to unlock!
      if (t < 0.36) {
        pose = blendPose(POSES.fistUpright, POSES.open, clamp01(t / 0.28));
        isLockedScreen = true;
        pill = "Xòe rộng bàn tay một nhịp";
        pillColor = colors.accentBlue;
      } else {
        showGuide = false;
        const k = clamp01((t - 0.36) / 0.64);
        pose = blendPose(POSES.open, POSES.fistUpright, clamp01(k * 2.6));
        ringProgress = clamp01((k - 0.16) / 0.74);
        ringColor = colors.accentEmerald;
        isLockedScreen = ringProgress <= 0.92;
        pill = isLockedScreen ? "Nắm lại để mở khóa" : "Đã mở khóa ✓";
        pillColor = colors.accentEmerald;
      }
    }

    drawArticulatedHand(ctx, {
      cx: hx + dxHand, cy: hy, scale: hs, hand: this.hand, pose,
      activeFingers: phase === 1 ? [] : [0, 1, 2, 3, 4],
      accent: phase === 2 && t >= 0.36 ? colors.accentEmerald : colors.accentCrimson,
      colors,
      showVerticalGuide: showGuide,
      verticalGuideColor: guideColor,
    });
    if (ringProgress > 0) {
      drawProgressRing(ctx, hx, hy - 8 * hs, 49 * hs, ringProgress, ringColor, colors.divider);
    }
    drawPillTag(ctx, hx, pillY, pill, pillColor, colors.pillBg, pillColor, hx * 1.88);

    const inner = drawMiniScreenFrame(
      ctx, box.x, box.y, box.w, box.h, "Trạng thái đọc",
      isLockedScreen ? "ĐANG KHÓA" : "ĐANG MỞ",
      isLockedScreen ? colors.accentCrimson : colors.accentEmerald,
      colors
    );

    // Mini static PDF behind shield
    drawRoundedRect(ctx, inner.x + 8, inner.y + 6, inner.w - 16, inner.h - 12, 8);
    ctx.fillStyle = colors.pageBg;
    ctx.fill();
    ctx.strokeStyle = isLockedScreen ? colors.accentCrimson : colors.accentEmerald;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawMiniTextLines(ctx, inner.x + 18, inner.y + 18, inner.w - 36, 5, 16, colors);

    // Center lock badge overlay
    const bx = inner.x + inner.w / 2;
    const by = inner.y + inner.h / 2;
    ctx.save();
    drawRoundedRect(ctx, bx - 64, by - 26, 128, 52, 12);
    ctx.fillStyle = isLockedScreen
      ? (colors.isLight ? "rgba(254, 226, 226, 0.94)" : "rgba(69, 10, 10, 0.88)")
      : (colors.isLight ? "rgba(209, 250, 229, 0.94)" : "rgba(6, 78, 59, 0.88)");
    ctx.fill();
    ctx.strokeStyle = isLockedScreen ? colors.accentCrimson : colors.accentEmerald;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Draw vector padlock icon (clean, no emoji dependency!)
    const lockCol = isLockedScreen ? colors.accentCrimson : colors.accentEmerald;
    ctx.strokeStyle = lockCol;
    ctx.fillStyle = lockCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (isLockedScreen) {
      ctx.arc(bx - 36, by - 4, 6, Math.PI, 0);
      ctx.lineTo(bx - 30, by + 2);
      ctx.moveTo(bx - 42, by - 4);
      ctx.lineTo(bx - 42, by + 2);
    } else {
      ctx.arc(bx - 36, by - 7, 6, Math.PI, 0.15);
      ctx.moveTo(bx - 42, by - 7);
      ctx.lineTo(bx - 42, by + 2);
    }
    ctx.stroke();
    drawRoundedRect(ctx, bx - 44, by + 1, 16, 12, 3);
    ctx.fill();

    ctx.font = '700 11.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = lockCol;
    ctx.textAlign = "left";
    ctx.fillText(isLockedScreen ? "ĐÃ KHÓA" : "ĐÃ MỞ", bx - 20, by - 2);
    ctx.font = '500 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = colors.textSecondary;
    ctx.fillText(isLockedScreen ? "Trang đứng yên" : "Sẵn sàng lướt", bx - 20, by + 12);
    ctx.restore();
  }

  _renderVoiceScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    let pose = POSES.voiceCall;
    let ringProgress = 0;
    let micActive = false;
    let pill = "Tạo tay nghe điện thoại";

    if (phase === 0) {
      pose = blendPose(POSES.openPhoneReady, POSES.voiceCall, clamp01(t * 2.2));
      ringProgress = clamp01((t - 0.16) / 0.72);
      micActive = ringProgress > 0.90;
      pill = micActive ? "Micro đã bật ✓" : "Kiểu nghe điện thoại (phím V)";
    } else {
      pose = POSES.open;
      micActive = true;
      pill = phase === 1 ? "Mở đầu bằng “Hệ thống…”" : "Nói nhầm → “à nhầm…”";
    }

    if (phase === 0) {
      const mirror = this.hand === "left" ? -1 : 1;
      const handX = hx + 10 * hs * mirror;
      const handY = hy + 6 * hs;
      const handScale = hs * 0.88;
      const tips = drawArticulatedHand(ctx, {
        cx: handX, cy: handY, scale: handScale, hand: this.hand, pose,
        activeFingers: [0, 4], accent: colors.accentViolet, colors,
      });

      // Telephone handset arc + animated acoustic waves between thumb (ear) and pinky (mouth)
      if (t > 0.12 && tips?.thumbTip && tips?.pinkyTip) {
        ctx.save();
        const midX = (tips.thumbTip.x + tips.pinkyTip.x) * 0.5 - 32 * handScale * mirror;
        const midY = (tips.thumbTip.y + tips.pinkyTip.y) * 0.5 - 8 * handScale;
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = colors.accentViolet;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tips.thumbTip.x, tips.thumbTip.y);
        ctx.quadraticCurveTo(midX, midY, tips.pinkyTip.x, tips.pinkyTip.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Sound wave arcs near thumb (ear) & pinky (mouth)
        const pulse = (t * 2.4) % 1;
        for (const anchor of [tips.thumbTip, tips.pinkyTip]) {
          for (let rIdx = 0; rIdx < 2; rIdx++) {
            const p = (pulse + rIdx * 0.5) % 1;
            const rad = (7 + p * 11) * handScale;
            const arcAngle = mirror > 0 ? Math.PI : 0;
            ctx.beginPath();
            ctx.arc(anchor.x - 4 * mirror * handScale, anchor.y, rad, arcAngle - 0.65, arcAngle + 0.65);
            ctx.strokeStyle = colors.accentViolet;
            ctx.globalAlpha = (1 - p) * 0.58;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        }

        if (!this.compact) {
          ctx.globalAlpha = 0.88;
          ctx.font = '600 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = colors.accentViolet;
          const leftBound = 16;
          const rightBound = hx * 2 - 16;
          const thumbLblX = Math.max(leftBound + 30, Math.min(rightBound - 30, tips.thumbTip.x - 36 * mirror));
          const thumbLblY = Math.max(30, tips.thumbTip.y - 6);
          const pinkyLblX = Math.max(leftBound + 26, Math.min(rightBound - 26, tips.pinkyTip.x - 20 * mirror));
          const pinkyLblY = Math.min(pillY - 22, tips.pinkyTip.y + 16);
          ctx.textAlign = "center";
          ctx.fillText("Ngón Cái ↑", thumbLblX, thumbLblY);
          ctx.fillText("Ngón Út", pinkyLblX, pinkyLblY);
        }
        ctx.restore();
      }

      if (ringProgress > 0) {
        drawProgressRing(ctx, hx + 4 * hs * mirror, hy + 4 * hs, 52 * hs, ringProgress, colors.accentViolet, colors.divider);
      }
    } else {
      // Animated glowing microphone + sound wave rings on left pane during speaking phases!
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const wave = ((t * 1.8 + i * 0.33) % 1);
        ctx.beginPath();
        ctx.arc(hx, hy - 10 * hs, (26 + wave * 38) * hs, 0, Math.PI * 2);
        ctx.strokeStyle = colors.accentViolet;
        ctx.globalAlpha = (1 - wave) * 0.55;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(hx, hy - 10 * hs, 28 * hs, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(167, 139, 250, 0.18)";
      ctx.fill();
      ctx.strokeStyle = colors.accentViolet;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Microphone capsule icon
      drawRoundedRect(ctx, hx - 7 * hs, hy - 25 * hs, 14 * hs, 22 * hs, 7 * hs);
      ctx.fillStyle = colors.accentViolet;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy - 10 * hs, 13 * hs, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.strokeStyle = colors.accentViolet;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx, hy + 3 * hs);
      ctx.lineTo(hx, hy + 11 * hs);
      ctx.moveTo(hx - 7 * hs, hy + 11 * hs);
      ctx.lineTo(hx + 7 * hs, hy + 11 * hs);
      ctx.stroke();

      // Animated equalizer bars beneath mic
      for (let b = -4; b <= 4; b++) {
        const bh = (6 + 14 * Math.abs(Math.sin(t * Math.PI * 4 + b * 0.7))) * hs;
        drawRoundedRect(ctx, hx + b * 7 * hs - 2, hy + 28 * hs - bh / 2, 4, bh, 2);
        ctx.fillStyle = colors.accentViolet;
        ctx.globalAlpha = 0.85;
        ctx.fill();
      }
      ctx.restore();
    }

    drawPillTag(ctx, hx, pillY, pill, colors.accentViolet, colors.pillBg, colors.accentViolet, hx * 1.88);

    const inner = drawMiniScreenFrame(
      ctx, box.x, box.y, box.w, box.h, "Phụ đề giọng nói",
      micActive ? "Đang nghe…" : "Chờ kích hoạt",
      micActive ? colors.accentViolet : colors.textMuted,
      colors
    );

    // Subtitle pill + live result card
    const subY = inner.y + 10;
    const subH = 44;
    drawRoundedRect(ctx, inner.x + 6, subY, inner.w - 12, subH, 10);
    ctx.fillStyle = colors.pageBg;
    ctx.fill();
    ctx.strokeStyle = micActive ? colors.accentViolet : colors.stageBorder;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (phase === 0) {
      ctx.font = '600 11px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = micActive ? colors.accentViolet : colors.textSecondary;
      ctx.fillText(
        micActive ? "Micro đã sẵn sàng — Mời nói!" : "Tạo tay nghe điện thoại / phím V",
        inner.x + inner.w / 2,
        subY + subH / 2,
        inner.w - 22
      );
    } else if (phase === 1) {
      const fullCmd = "Hệ thống tóm tắt trang này";
      const shown = fullCmd.slice(0, Math.max(8, Math.round(fullCmd.length * clamp01(t * 1.7))));
      ctx.font = '700 11.5px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.textPrimary;
      ctx.fillText(`“${shown}”`, inner.x + inner.w / 2, subY + subH / 2, inner.w - 22);

      // Summary card pops in once phrase completes
      if (t > 0.55) {
        const pop = easeInOut((t - 0.55) / 0.35);
        const cardY = subY + subH + 10;
        const cardH = Math.max(46, inner.h - subH - 22);
        ctx.save();
        ctx.globalAlpha = pop;
        drawRoundedRect(ctx, inner.x + 6, cardY, inner.w - 12, cardH, 9);
        ctx.fillStyle = "rgba(52, 211, 153, 0.12)";
        ctx.fill();
        ctx.strokeStyle = colors.accentEmerald;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.font = '700 11px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = colors.accentEmerald;
        ctx.textAlign = "left";
        ctx.fillText("✓ Đã mở Tóm tắt ý chính", inner.x + 14, cardY + 18, inner.w - 28);
        drawMiniTextLines(ctx, inner.x + 14, cardY + 30, inner.w - 28, 2, 11, colors);
        ctx.restore();
      }
    } else {
      ctx.font = '600 10.8px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.textMuted;
      ctx.fillText("“Hệ thống sang trang 5…”", inner.x + inner.w / 2, subY + 14, inner.w - 22);
      if (t > 0.30) {
        ctx.font = '700 11.2px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = colors.accentEmerald;
        ctx.fillText("→ “…à nhầm sang trang 8”", inner.x + inner.w / 2, subY + 31, inner.w - 22);
      }
      if (t > 0.58) {
        const pop = easeInOut((t - 0.58) / 0.30);
        const cardY = subY + subH + 10;
        const cardH = Math.max(46, inner.h - subH - 22);
        ctx.save();
        ctx.globalAlpha = pop;
        drawRoundedRect(ctx, inner.x + 6, cardY, inner.w - 12, cardH, 9);
        ctx.fillStyle = "rgba(96, 165, 250, 0.14)";
        ctx.fill();
        ctx.strokeStyle = colors.accentBlue;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.font = '700 11.2px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = colors.accentBlue;
        ctx.textAlign = "center";
        ctx.fillText("✓ Tự sửa → Nhảy tới Trang 8", inner.x + inner.w / 2, cardY + cardH / 2, inner.w - 24);
        ctx.restore();
      }
    }
  }

  _renderPresentScene(ctx, hx, hy, hs, pillY, box, phase, t, colors) {
    // Left pane: crisp visual badge of opening PDF + turning on Camera
    ctx.save();
    const cardW = 148 * hs;
    const cardH = 114 * hs;
    const cx = hx - cardW / 2;
    const cy = hy - cardH / 2 - 10 * hs;
    drawRoundedRect(ctx, cx, cy, cardW, cardH, 14);
    ctx.fillStyle = colors.pageBg;
    ctx.fill();
    ctx.strokeStyle = phase === 0 ? colors.accentBlue : colors.accentEmerald;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (phase === 0) {
      const dropY = lerp(-18, 0, easeInOut(clamp01(t * 1.6)));
      drawRoundedRect(ctx, hx - 24 * hs, cy + 20 * hs + dropY, 48 * hs, 54 * hs, 8);
      ctx.fillStyle = "rgba(96, 165, 250, 0.16)";
      ctx.fill();
      ctx.strokeStyle = colors.accentBlue;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.font = '700 12px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.accentBlue;
      ctx.fillText("PDF", hx, cy + 47 * hs + dropY);
      ctx.font = '600 11px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.textSecondary;
      ctx.fillText("Chọn hoặc kéo thả file", hx, cy + cardH - 18 * hs);
    } else {
      const pulse = 1 + 0.08 * Math.sin(t * Math.PI * 4);
      ctx.beginPath();
      ctx.arc(hx, cy + 44 * hs, 24 * hs * pulse, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(52, 211, 153, 0.18)";
      ctx.fill();
      ctx.strokeStyle = colors.accentEmerald;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = '700 12px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.accentEmerald;
      ctx.fillText("LIVE", hx, cy + 44 * hs);
      ctx.font = '600 11px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.textSecondary;
      ctx.fillText("Camera & Chuông báo bật", hx, cy + cardH - 18 * hs);
    }
    ctx.restore();

    drawPillTag(
      ctx, hx, pillY,
      phase === 0 ? "1. Mở tài liệu PDF / Slide" : "2. Bật Camera & Trình chiếu ✓",
      phase === 0 ? colors.accentBlue : colors.accentEmerald,
      colors.pillBg,
      phase === 0 ? colors.accentBlue : colors.accentEmerald,
      hx * 1.88
    );

    const inner = drawMiniScreenFrame(
      ctx, box.x, box.y, box.w, box.h,
      phase === 0 ? "Không gian Đọc PDF" : "Chế độ Trình chiếu",
      phase === 0 ? "Sẵn sàng" : "Toàn màn hình ✓",
      phase === 0 ? colors.accentBlue : colors.accentEmerald,
      colors
    );

    const expand = phase === 1 ? easeInOut(clamp01(t * 1.6)) : 0;
    const pad = lerp(14, 4, expand);
    drawRoundedRect(ctx, inner.x + pad, inner.y + pad, inner.w - pad * 2, inner.h - pad * 2, 9);
    ctx.fillStyle = colors.pageBg;
    ctx.fill();
    ctx.strokeStyle = phase === 1 ? colors.accentEmerald : colors.accentBlue;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawMiniTextLines(ctx, inner.x + pad + 14, inner.y + pad + 16, inner.w - (pad + 14) * 2, 4, 15, colors);
  }
}
