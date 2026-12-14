const WAKE_WORDS = [
  'này hệ thống',
  'hey hệ thống',
  'ê hệ thống',
  'ơi hệ thống',
  'hệ thống ơi',
  'hệ thống',
  'hê thống',
  'hệ thông',
  'hể thống',
];

const CANCEL_EXACT = [
  'hủy lệnh',
  'hủy bỏ',
  'hủy nói',
  'bỏ lệnh',
  'dừng nghe',
  'thôi không cần',
  'thôi bỏ qua',
  'không có gì',
  'hủy',
  'thôi',
];

const CANCEL_TRAILING = [
  'hủy lệnh',
  'hủy bỏ',
  'bỏ lệnh',
  'dừng nghe',
  'thôi không cần',
  'thôi bỏ qua',
  'không có gì',
];

const RESTART_MARKERS = [
  'nói lại từ đầu',
  'đọc lại từ đầu',
  'làm lại từ đầu',
  'bỏ câu vừa rồi',
  'à nhầm nói lại',
  'nhầm nói lại',
  'sai rồi nói lại',
  'sửa lại lệnh',
  'nói lại đi',
  'nói lại',
  'nhầm rồi',
  'sai rồi',
  'à nhầm',
  'à không',
  'khoan đã',
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const RESTART_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:${RESTART_MARKERS.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}_])`,
  'gui',
);

const VN_UNITS = {
  'không': 0, 'linh': 0, 'lẻ': 0,
  'một': 1, 'mốt': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'tư': 4,
  'năm': 5, 'lăm': 5, 'nhăm': 5, 'sáu': 6, 'bảy': 7, 'bẩy': 7, 'tám': 8, 'chín': 9,
};
const NUMBER_WORDS = new Set([...Object.keys(VN_UNITS), 'mười', 'mươi', 'trăm']);

function normalizeVoiceText(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[.,!?;:"'`~()[\]{}\-–—/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVnNumberLocal(text) {
  if (!text) return null;
  const digitMatch = String(text).match(/\b(\d{1,4})\b/);
  if (digitMatch) {
    const num = Number(digitMatch[1]);
    return num >= 1 ? num : null;
  }
  const tokens = normalizeVoiceText(text).split(' ').filter(Boolean);
  let best = [], cur = [];
  for (const tok of tokens) {
    if (NUMBER_WORDS.has(tok)) cur.push(tok);
    else if (cur.length) {
      if (cur.length > best.length) best = cur;
      cur = [];
    }
  }
  if (cur.length > best.length) best = cur;
  if (!best.length) return null;

  let total = 0, current = 0, hasDigit = false;
  for (let i = 0; i < best.length; i++) {
    const w = best[i];
    if (w === 'trăm') {
      total += (current >= 1 && current <= 9 ? current : 1) * 100;
      current = 0;
      hasDigit = true;
    } else if (w === 'mười') {
      total += 10;
      current = 0;
      hasDigit = true;
    } else if (w === 'mươi') {
      total += (current >= 2 && current <= 9 ? current : 1) * 10;
      current = 0;
      hasDigit = true;
    } else if (w === 'linh' || w === 'lẻ') {
      continue;
    } else if (w in VN_UNITS) {
      const val = VN_UNITS[w];
      const next = best[i + 1];
      if (next && next in VN_UNITS && !['không', 'linh', 'lẻ'].includes(next) && val >= 2 && val <= 9 && total % 100 === 0) {
        total += val * 10 + VN_UNITS[next];
        current = 0;
        hasDigit = true;
        i++;
        continue;
      }
      current = val;
      hasDigit = true;
    }
  }
  if (!hasDigit) return null;
  const result = total + current;
  return result >= 1 ? result : null;
}

function stripWakeWordLocal(raw) {
  const trimmed = String(raw || '').trim();
  for (const wake of WAKE_WORDS) {
    const re = new RegExp(`^[\\s"'.,!?;:\\-–—]*${escapeRegex(wake)}(?:$|[\\s:,!?;.\\-–—]+(.*)$)`, 'is');
    const match = trimmed.match(re);
    if (match) {
      return {hasWake: true, rest: (match[1] || '').trim()};
    }
  }
  return {hasWake: false, rest: trimmed};
}

function containsPhrase(cmd, phrases) {
  const padded = ` ${cmd} `;
  return phrases.some(p => padded.includes(` ${p} `));
}

function findLastRestartMarker(text) {
  const src = String(text || '');
  const matches = [...src.matchAll(RESTART_RE)];
  if (!matches.length) return {hasRestart: false, afterRestart: src};
  const last = matches[matches.length - 1];
  const tail = src
    .slice(last.index + last[0].length)
    .replace(/^[\s.,!?;:\-–—"']+|[\s.,!?;:\-–—"']+$/g, '');
  return {hasRestart: true, afterRestart: tail};
}

const VN_NUM_WORDS_RE = '(?:không|một|mốt|hai|ba|tư|bốn|năm|lăm|sáu|bảy|bẩy|tám|chín|mười|mươi|trăm|linh|lẻ)';
const DELETE_NOTE_RE = /(?:^|\s)(?:xóa|bỏ|gỡ|hủy)\s+(?:ghi\s+chú|note)(?:\s*[:\-–—.,]?\s*(.*))?$/is;
const DELETE_PAGE_CURRENT_RE = /(?:^|\s)(?:(?:ở|tại|trên|của|trong)\s+)?trang\s+(?:này|hiện\s+tại)(?=\s|$)/i;
const DELETE_PAGE_DIGITS_RE = /(?:^|\s)(?:(?:ở|tại|trên|của|trong)\s+)?trang\s+(\d{1,4})(?=\s|$)/i;
const DELETE_PAGE_WORDS_RE = new RegExp(
  `(?:^|\\s)(?:(?:ở|tại|trên|của|trong)\\s+)?trang\\s+((?:${VN_NUM_WORDS_RE})(?:\\s+${VN_NUM_WORDS_RE})*)(?=\\s|$)`,
  'i',
);
const DELETE_INDEX_RE = new RegExp(
  `^(?:(?:cái|mục)\\s+)?(?:số|thứ)\\s+(nhất|\\d{1,3}|(?:${VN_NUM_WORDS_RE})(?:\\s+${VN_NUM_WORDS_RE})*)(?:\\s+(?:giùm|hộ|đi|nhé|nha))?$`,
);
const DELETE_NUM_ONLY_RE = new RegExp(
  `^(\\d{1,3}|(?:${VN_NUM_WORDS_RE})(?:\\s+${VN_NUM_WORDS_RE})*)(?:\\s+(?:giùm|hộ|đi|nhé|nha))?$`,
);
const DELETE_KW_INTRO_RE = /^(?:có\s+(?:nội\s+dung|chữ|từ(?:\s+khóa)?|tiêu\s+đề)|chứa(?:\s+chữ|\s+từ)?|nội\s+dung|về|từ\s+khóa|mang\s+tên|tên\s+là|là)\s+/i;

function parseDeleteNoteLocal(raw, origCmd, cmd) {
  if (cmd.includes('tóm tắt')) return null;
  const m = origCmd.trim().match(DELETE_NOTE_RE);
  if (!m) return null;
  let tailWork = (m[1] || '').trim();
  let page = null;

  if (DELETE_PAGE_CURRENT_RE.test(tailWork)) {
    tailWork = tailWork.replace(DELETE_PAGE_CURRENT_RE, ' ').trim();
  } else {
    const pmDigit = tailWork.match(DELETE_PAGE_DIGITS_RE);
    if (pmDigit) {
      page = Number(pmDigit[1]);
      const idx = pmDigit.index ?? 0;
      tailWork = `${tailWork.slice(0, idx)} ${tailWork.slice(idx + pmDigit[0].length)}`.trim();
    } else {
      const pmWord = tailWork.match(DELETE_PAGE_WORDS_RE);
      if (pmWord) {
        const parsedP = parseVnNumberLocal(pmWord[1]);
        if (parsedP !== null) {
          page = parsedP;
          const idx = pmWord.index ?? 0;
          tailWork = `${tailWork.slice(0, idx)} ${tailWork.slice(idx + pmWord[0].length)}`.trim();
        }
      }
    }
  }

  tailWork = tailWork.replace(/\s+/g, ' ').trim();
  const tailNorm = normalizeVoiceText(tailWork).replace(/^(?:ở|tại|trên|của|trong)\s+/, '').trim();
  const out = {matched: true, action: 'delete_note', transcript: raw, command_text: cmd};
  if (page !== null) out.page = page;

  if (!tailNorm || tailNorm === 'này' || tailNorm === 'hiện tại' || tailNorm === 'nào') {
    out.target = 'prompt';
    return out;
  }
  if (['cuối', 'cuối cùng', 'mới nhất', 'gần nhất', 'vừa tạo', 'vừa thêm', 'sau cùng', 'cái cuối', 'cái mới nhất'].includes(tailNorm)) {
    out.target = 'last';
    return out;
  }
  if (['đầu', 'đầu tiên', 'cũ nhất', 'sớm nhất', 'cái đầu', 'cái đầu tiên'].includes(tailNorm)) {
    out.target = 'first';
    return out;
  }

  const idxMatch = tailNorm.match(DELETE_INDEX_RE) || tailNorm.match(DELETE_NUM_ONLY_RE);
  if (idxMatch) {
    const rawNum = idxMatch[1].trim();
    const noteIdx = rawNum === 'nhất' ? 1 : parseVnNumberLocal(rawNum);
    if (noteIdx !== null) {
      out.target = 'index';
      out.note_index = noteIdx;
      return out;
    }
  }

  let kw = tailWork.replace(/^(?:ở|tại|trên|của|trong)\s+/i, '').trim();
  kw = kw.replace(DELETE_KW_INTRO_RE, '').trim().replace(/[.,!?;:]+$/, '').trim();
  if (kw) {
    out.target = 'keyword';
    out.keyword = kw.slice(0, 80);
    return out;
  }

  out.target = 'prompt';
  return out;
}

function matchVoiceCommandLocal(raw, origCmd, cmd, locked) {
  const isUnlock = containsPhrase(cmd, ['mở khóa', 'mở tay', 'bật tay', 'tiếp tục']);
  if (locked) {
    if (isUnlock) return {matched: true, action: 'unlock', transcript: raw, command_text: cmd};
    return {matched: false, action: null, reason: 'locked', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['ghi chú tiếp', 'xem ghi chú', 'trang có ghi chú', 'tới trang có ghi chú'])) {
    return {matched: true, action: 'next_annotated_page', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['kết quả tiếp', 'kết quả sau', 'tìm tiếp'])) {
    return {matched: true, action: 'find_next', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['kết quả trước', 'tìm trước', 'tìm lại trước'])) {
    return {matched: true, action: 'find_prev', transcript: raw, command_text: cmd};
  }

  const noteMatch = origCmd.trim().match(/^(?:ghi\s+chú|nhớ|note)(?:\s*[:\-–—.,]?\s+|\s+)(.+)$/is);
  if (noteMatch && noteMatch[1].trim()) {
    return {matched: true, action: 'sticky_note', text: noteMatch[1].trim().slice(0, 240), transcript: raw, command_text: cmd};
  }

  const findMatch = origCmd.trim().match(/^(?:tìm\s+kiếm|tìm|tra)(?:\s*[:\-–—.,]?\s+|\s+)(.+)$/is);
  if (findMatch) {
    const query = findMatch[1].replace(/[.?!]+$/, '').trim();
    if (query) return {matched: true, action: 'find_text', query: query.slice(0, 120), transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['xóa hết tóm tắt', 'xóa tất cả tóm tắt', 'xóa toàn bộ tóm tắt', 'bỏ hết tóm tắt', 'bỏ tất cả tóm tắt'])) {
    return {matched: true, action: 'clear_all_summaries', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['xóa tóm tắt', 'bỏ tóm tắt', 'hủy tóm tắt'])) {
    if (containsPhrase(cmd, ['trang này', 'hiện tại'])) {
      return {matched: true, action: 'delete_summary_page', page: null, transcript: raw, command_text: cmd};
    }
    if (containsPhrase(cmd, ['trang'])) {
      const page = parseVnNumberLocal(cmd);
      if (page !== null) return {matched: true, action: 'delete_summary_page', page, transcript: raw, command_text: cmd};
    }
  }
  if (containsPhrase(cmd, ['tóm tắt sang phải', 'tóm tắt bên phải', 'tóm tắt bên tay phải', 'để tóm tắt sang phải', 'chuyển tóm tắt sang phải', 'đưa tóm tắt sang phải', 'để sang bên phải', 'để sang phải', 'sang bên phải', 'bên tay phải', 'khung phải'])) {
    return {matched: true, action: 'summary_dock_right', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tóm tắt lên trên', 'tóm tắt ở trên', 'để tóm tắt lên trên', 'chuyển tóm tắt lên trên', 'tóm tắt về giữa', 'tóm tắt ở giữa', 'về giữa', 'tóm tắt xuống dưới', 'tóm tắt ở dưới', 'tách khung tóm tắt', 'khung riêng tóm tắt', 'khung tóm tắt riêng', 'tách tóm tắt', 'mở rộng tóm tắt'])) {
    return {matched: true, action: 'summary_dock_top', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['xem tóm tắt tiếp', 'tóm tắt tiếp theo', 'tóm tắt tiếp', 'chuyển tóm tắt tiếp', 'mở tóm tắt tiếp', 'tóm tắt kế'])) {
    return {matched: true, action: 'next_summary', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['xem tóm tắt trước', 'tóm tắt trước', 'chuyển tóm tắt trước', 'mở tóm tắt trước', 'lùi tóm tắt'])) {
    return {matched: true, action: 'prev_summary', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['xem tất cả tóm tắt', 'xem toàn bộ tóm tắt', 'hiện tất cả tóm tắt', 'mở tất cả tóm tắt', 'hiển thị tất cả tóm tắt', 'xem hết tóm tắt'])) {
    return {matched: true, action: 'select_summary_page', page: 'all', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['xem tóm tắt', 'mở tóm tắt', 'chọn tóm tắt', 'đọc tóm tắt', 'hiển thị tóm tắt', 'hiện tóm tắt', 'bật tóm tắt', 'chuyển tóm tắt', 'chọn trang tóm tắt', 'xem trang tóm tắt', 'mở trang tóm tắt'])) {
    if (containsPhrase(cmd, ['tất cả', 'toàn bộ'])) {
      return {matched: true, action: 'select_summary_page', page: 'all', transcript: raw, command_text: cmd};
    }
    if (containsPhrase(cmd, ['trang này', 'hiện tại'])) {
      return {matched: true, action: 'select_summary_page', page: 'current', transcript: raw, command_text: cmd};
    }
    if (containsPhrase(cmd, ['đầu tiên', 'trang đầu', 'tóm tắt đầu', 'cái đầu'])) {
      return {matched: true, action: 'select_summary_page', page: 'first', transcript: raw, command_text: cmd};
    }
    if (containsPhrase(cmd, ['cuối cùng', 'trang cuối', 'tóm tắt cuối', 'cái cuối'])) {
      return {matched: true, action: 'select_summary_page', page: 'last', transcript: raw, command_text: cmd};
    }
    const selPage = parseVnNumberLocal(cmd);
    if (selPage !== null) return {matched: true, action: 'select_summary_page', page: selPage, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['đóng tóm tắt', 'tắt tóm tắt', 'ẩn tóm tắt', 'thu gọn tóm tắt', 'tắt bảng tóm tắt', 'đóng bảng tóm tắt', 'bỏ tóm tắt'])) {
    return {matched: true, action: 'close_summary', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở tóm tắt', 'hiện tóm tắt', 'xem tóm tắt', 'bật tóm tắt', 'hiển thị tóm tắt', 'mở bảng tóm tắt', 'xem các tóm tắt', 'mở khung tóm tắt'])) {
    return {matched: true, action: 'open_summary', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['ghim tóm tắt', 'lưu tóm tắt'])) {
    const page = containsPhrase(cmd, ['trang']) ? parseVnNumberLocal(cmd) : null;
    const out = {matched: true, action: 'pin_summary', transcript: raw, command_text: cmd};
    if (page !== null) out.page = page;
    return out;
  }
  if (containsPhrase(cmd, ['tóm tắt trang này', 'tóm tắt trang', 'tóm tắt slide', 'tóm tắt'])) {
    const page = containsPhrase(cmd, ['trang']) ? parseVnNumberLocal(cmd) : null;
    const out = {matched: true, action: 'summarize_page', transcript: raw, command_text: cmd};
    if (page !== null) out.page = page;
    return out;
  }
  if (containsPhrase(cmd, ['xóa hết ghi chú', 'xóa tất cả ghi chú', 'xóa toàn bộ ghi chú', 'xóa ghi chú trang này', 'xóa hết trang này', 'xóa trang này'])) {
    const out = {matched: true, action: 'clear_page_notes', transcript: raw, command_text: cmd};
    if (containsPhrase(cmd, ['trang']) && !containsPhrase(cmd, ['trang này', 'hiện tại'])) {
      const clearPage = parseVnNumberLocal(cmd);
      if (clearPage !== null) out.page = clearPage;
    }
    return out;
  }
  const deleteNote = parseDeleteNoteLocal(raw, origCmd, cmd);
  if (deleteNote) return deleteNote;
  if (containsPhrase(cmd, ['ẩn thanh công cụ', 'đóng thanh công cụ', 'tắt thanh công cụ', 'thu gọn thanh công cụ'])) {
    return {matched: true, action: 'dock_close', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở thanh công cụ', 'hiện thanh công cụ', 'bật thanh công cụ', 'mở công cụ'])) {
    return {matched: true, action: 'dock_open', transcript: raw, command_text: cmd};
  }

  if (
    /(?:^|\s)(?:thoát|tắt|dừng|rời|đóng|hủy|bỏ|ngừng)(?:\s+\S+){0,3}\s+(?:(?:trình|chình)\s+chiếu|toàn\s+màn\s+hình|full\s+màn\s+hình)(?=\s|$)/.test(cmd) ||
    containsPhrase(cmd, ['thoát trình chiếu', 'thoát chình chiếu', 'tắt trình chiếu', 'tắt chình chiếu', 'thoát toàn màn hình', 'tắt toàn màn hình', 'thu gọn'])
  ) {
    return {matched: true, action: 'presentation_off', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['bật trình chiếu', 'bật chình chiếu', 'vào trình chiếu', 'chế độ trình chiếu', 'trình chiếu', 'chình chiếu', 'toàn màn hình', 'full màn hình'])) {
    return {matched: true, action: 'presentation_on', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['phóng to camera', 'thu hồi camera', 'tắt camera nổi', 'tắt camera pip', 'tắt pip', 'đưa camera về cột phải'])) {
    return {matched: true, action: 'camera_pip_off', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['thu nhỏ camera', 'bật camera nổi', 'camera nổi', 'camera góc nhỏ', 'camera pip', 'bật pip'])) {
    return {matched: true, action: 'camera_pip_on', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['ẩn bảng bên', 'đóng bảng bên', 'tắt bảng bên', 'ẩn cột phải'])) {
    return {matched: true, action: 'inspector_hide', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['hiện bảng bên', 'mở bảng bên', 'bật bảng bên', 'hiện cột phải'])) {
    return {matched: true, action: 'inspector_show', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở cấu hình cử chỉ', 'cấu hình cử chỉ', 'cài đặt cử chỉ', 'tab cử chỉ', 'chỉnh cử chỉ'])) {
    return {matched: true, action: 'inspector_tab', tab: 'prefs', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở tab camera', 'tab camera', 'chuyển sang camera'])) {
    return {matched: true, action: 'inspector_tab', tab: 'camera', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['bật camera', 'mở camera', 'khởi động camera', 'bật cam'])) {
    return {matched: true, action: 'camera_start', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tắt camera', 'đóng camera', 'dừng camera', 'tắt cam'])) {
    return {matched: true, action: 'camera_stop', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['chọn tay trái', 'tay thuận trái', 'tay thuận tay trái', 'dùng tay trái', 'tay trái'])) {
    return {matched: true, action: 'set_handedness', handedness: 'left', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['chọn tay phải', 'tay thuận phải', 'tay thuận tay phải', 'dùng tay phải', 'tay phải'])) {
    return {matched: true, action: 'set_handedness', handedness: 'right', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tay thuận tự động', 'chọn tay tự động', 'tay tự động'])) {
    return {matched: true, action: 'set_handedness', handedness: 'auto', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['tắt tiếng', 'tắt âm thanh', 'tắt âm', 'tắt chuông', 'im lặng', 'chế độ im lặng'])) {
    return {matched: true, action: 'set_sound_mute', muted: true, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['bật tiếng', 'bật âm thanh', 'bật âm', 'mở tiếng', 'mở âm thanh', 'bỏ im lặng'])) {
    return {matched: true, action: 'set_sound_mute', muted: false, transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['tắt mic', 'tắt micro', 'đóng mic', 'tắt giọng nói', 'ngừng micro'])) {
    return {matched: true, action: 'voice_stop', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tắt từ khóa hệ thống', 'tắt từ hệ thống', 'bỏ từ hệ thống', 'tắt từ khóa'])) {
    return {matched: true, action: 'set_wake_word', enabled: false, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['bật từ khóa hệ thống', 'bật từ hệ thống', 'bắt buộc từ hệ thống', 'bật từ khóa'])) {
    return {matched: true, action: 'set_wake_word', enabled: true, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giọng nói tự động', 'công cụ giọng nói tự động'])) {
    return {matched: true, action: 'set_voice_provider', provider: 'auto', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giọng nói siêu nhanh', 'chọn deepgram', 'giọng nói deepgram', 'deepgram'])) {
    return {matched: true, action: 'set_voice_provider', provider: 'deepgram', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giọng nói trình duyệt', 'lệnh nhanh trình duyệt'])) {
    return {matched: true, action: 'set_voice_provider', provider: 'browser', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giọng nói trực tuyến', 'chọn giọng nói trực tuyến'])) {
    return {matched: true, action: 'set_voice_provider', provider: 'groq', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giọng nói ai', 'giọng nói dự phòng'])) {
    return {matched: true, action: 'set_voice_provider', provider: 'gemini', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['hủy hiệu chỉnh', 'đóng hiệu chỉnh', 'tắt hiệu chỉnh', 'dừng hiệu chỉnh'])) {
    return {matched: true, action: 'calibrate_cancel', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['đặt lại hiệu chỉnh', 'hiệu chỉnh mặc định', 'xóa hiệu chỉnh', 'khôi phục hiệu chỉnh'])) {
    return {matched: true, action: 'calibrate_reset', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['mở trang chủ', 'về trang chủ', 'trang chủ'])) {
    return {matched: true, action: 'go_view', view: 'overview', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở không gian đọc', 'mở đọc pdf', 'về đọc pdf', 'không gian đọc'])) {
    return {matched: true, action: 'go_view', view: 'workspace', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở kho tài liệu', 'xem kho tài liệu', 'vào kho tài liệu', 'kho tài liệu'])) {
    return {matched: true, action: 'go_view', view: 'library', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở chỗ đọc ghi chú', 'mở trang ghi chú', 'đọc ghi chú', 'mở kho ghi chú', 'kho ghi chú'])) {
    return {matched: true, action: 'go_view', view: 'notes', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['mở hướng dẫn', 'xem hướng dẫn', 'hướng dẫn sử dụng'])) {
    return {matched: true, action: 'go_view', view: 'guide', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['giao diện sáng', 'chế độ sáng', 'nền sáng'])) {
    return {matched: true, action: 'set_theme', theme: 'light', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giao diện tối', 'chế độ tối', 'nền tối'])) {
    return {matched: true, action: 'set_theme', theme: 'dark', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['đổi giao diện', 'chuyển giao diện'])) {
    return {matched: true, action: 'set_theme', theme: 'toggle', transcript: raw, command_text: cmd};
  }

  if (isUnlock) return {matched: true, action: 'unlock', transcript: raw, command_text: cmd};
  if (containsPhrase(cmd, ['khóa tay', 'tạm dừng', 'khóa'])) {
    return {matched: true, action: 'lock', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['chế độ đọc', 'thoát ghi chú', 'thoát highlight', 'về đọc', 'sang đọc']) || cmd === 'đọc' || cmd.startsWith('đọc ')) {
    return {matched: true, action: 'mode_read', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['màu vàng'])) {
    return {matched: true, action: 'set_color', color: '#ffe600', color_name: 'vàng', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu xanh dương', 'màu xanh lam', 'màu xanh nước biển', 'màu xanh da trời', 'màu xanh biển'])) {
    return {matched: true, action: 'set_color', color: '#38bdf8', color_name: 'xanh dương', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu xanh lá', 'màu xanh'])) {
    return {matched: true, action: 'set_color', color: '#69f0ae', color_name: 'xanh', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu đỏ'])) {
    return {matched: true, action: 'set_color', color: '#ff5252', color_name: 'đỏ', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu cam'])) {
    return {matched: true, action: 'set_color', color: '#fb923c', color_name: 'cam', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu tím'])) {
    return {matched: true, action: 'set_color', color: '#c084fc', color_name: 'tím', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu hồng'])) {
    return {matched: true, action: 'set_color', color: '#f472b6', color_name: 'hồng', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu đen'])) {
    return {matched: true, action: 'set_color', color: '#11181c', color_name: 'đen', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['màu trắng'])) {
    return {matched: true, action: 'set_color', color: '#ffffff', color_name: 'trắng', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['highlight lớn', 'highlight to', 'nét highlight lớn', 'tô sáng lớn', 'cỡ nét 22', 'nét 22'])) {
    return {matched: true, action: 'set_width', width: 22, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['highlight chuẩn', 'nét highlight chuẩn', 'tô sáng chuẩn', 'cỡ nét 16', 'nét 16'])) {
    return {matched: true, action: 'set_width', width: 16, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['highlight vừa', 'nét highlight vừa', 'tô sáng vừa', 'cỡ nét 12', 'nét 12'])) {
    return {matched: true, action: 'set_width', width: 12, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['nét rất đậm', 'cỡ nét rất đậm', 'rất đậm', 'cỡ nét 6', 'nét 6'])) {
    return {matched: true, action: 'set_width', width: 6, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['nét đậm', 'cỡ nét đậm', 'cỡ nét 4', 'nét 4'])) {
    return {matched: true, action: 'set_width', width: 4, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['nét vừa', 'cỡ nét vừa', 'cỡ nét 2', 'nét 2'])) {
    return {matched: true, action: 'set_width', width: 2, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['nét mảnh', 'cỡ nét mảnh', 'nét nhỏ', 'cỡ nét 1', 'nét 1'])) {
    return {matched: true, action: 'set_width', width: 1, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tăng cỡ nét', 'nét to hơn', 'nét dày hơn', 'tăng nét'])) {
    return {matched: true, action: 'set_width', step: 1, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['giảm cỡ nét', 'nét nhỏ hơn', 'nét mảnh hơn', 'giảm nét'])) {
    return {matched: true, action: 'set_width', step: -1, transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['bút vàng', 'bút nhớ', 'công cụ highlight', 'công cụ hai lai', 'công cụ hài lai', 'công cụ hai live'])) {
    return {matched: true, action: 'tool_highlight', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['chế độ highlight', 'chế độ ghi chú', 'chế độ hài lai', 'bật highlight', 'highlight', 'hai lai', 'hài lai', 'hai live', 'bôi vàng', 'tô vàng', 'đánh dấu'])) {
    return {matched: true, action: 'mode_highlight', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['bút viết', 'bút vẽ', 'chọn bút', 'bút mực', 'bút'])) {
    return {matched: true, action: 'tool_pen', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tẩy nét', 'xóa nét', 'cục tẩy', 'chọn tẩy', 'tẩy'])) {
    return {matched: true, action: 'tool_eraser', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['hoàn tác', 'hủy nét', 'quay lại nét', 'lùi lại', 'undo'])) {
    return {matched: true, action: 'undo', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['lưu thay đổi', 'lưu tài liệu', 'lưu ghi chú', 'lưu bài', 'lưu lại'])) {
    return {matched: true, action: 'save_changes', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['đổi file pdf', 'đổi tài liệu', 'chọn file pdf', 'chọn file mới', 'mở file mới', 'tải pdf lên'])) {
    return {matched: true, action: 'open_pdf_picker', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tải pdf', 'xuất pdf', 'xuất file', 'lưu pdf', 'tải file'])) {
    return {matched: true, action: 'export_pdf', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tài liệu tiếp theo', 'tài liệu tiếp', 'file tiếp theo', 'file tiếp'])) {
    return {matched: true, action: 'next_document', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['tài liệu trước', 'file trước'])) {
    return {matched: true, action: 'prev_document', transcript: raw, command_text: cmd};
  }

  if (containsPhrase(cmd, ['vừa toàn bộ trang', 'hiển thị vừa trang', 'vừa trang', 'xem cả trang'])) {
    return {matched: true, action: 'view_page', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['vừa chiều rộng', 'hiển thị vừa chiều rộng', 'vừa rộng', 'rộng màn hình'])) {
    return {matched: true, action: 'view_width', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['zoom mặc định', 'thu phóng mặc định', 'khung mặc định', 'hiển thị tự động', 'tự động', 'mặc định'])) {
    return {matched: true, action: 'view_reset', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['trang đầu tiên', 'trang đầu', 'về đầu', 'đầu tài liệu'])) {
    return {matched: true, action: 'first_page', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['trang cuối cùng', 'trang cuối', 'về cuối', 'cuối tài liệu'])) {
    return {matched: true, action: 'last_page', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['trang', 'tới trang', 'sang trang', 'chuyển trang', 'mở trang', 'qua trang', 'đến trang', 'về trang'])) {
    const page = parseVnNumberLocal(cmd);
    if (page !== null) return {matched: true, action: 'goto_page', page, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['trang tiếp', 'trang sau', 'tiếp theo', 'qua trang'])) {
    return {matched: true, action: 'next_page', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['trang trước', 'lùi trang', 'trang cũ'])) {
    return {matched: true, action: 'prev_page', transcript: raw, command_text: cmd};
  }

  const zoomM = cmd.match(/(?:^|\s)(?:thu\s+phóng|phóng\s+to|zoom)\s+(\d{2,3})\s*(?:%|phần\s+trăm)?(?=\s|$)/);
  if (zoomM) {
    const percent = Math.max(25, Math.min(300, Number(zoomM[1])));
    return {matched: true, action: 'set_zoom', percent, transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['phóng to', 'zoom to', 'to lên'])) {
    return {matched: true, action: 'zoom_in', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['thu nhỏ', 'zoom nhỏ', 'nhỏ lại'])) {
    return {matched: true, action: 'zoom_out', transcript: raw, command_text: cmd};
  }
  if (containsPhrase(cmd, ['hiệu chỉnh 5 giây', 'hiệu chỉnh tay', 'hiệu chỉnh', 'làm quen tay'])) {
    return {matched: true, action: 'calibrate', transcript: raw, command_text: cmd};
  }
  return {matched: false, action: null, reason: 'unknown_command', transcript: raw, command_text: cmd};
}

export function parseVoiceCommandLocal(transcript, requireWakeWord = true, locked = false) {
  const raw = String(transcript || '').trim();
  if (!raw) return {matched: false, action: null, reason: 'empty', transcript: '', command_text: ''};

  const normRaw = normalizeVoiceText(raw);
  const initWake = stripWakeWordLocal(raw);
  const normRest = normalizeVoiceText(initWake.rest);

  if (
    CANCEL_EXACT.includes(normRaw) ||
    (initWake.hasWake && CANCEL_EXACT.includes(normRest)) ||
    CANCEL_TRAILING.some(p => normRaw === p || normRaw.endsWith(` ${p}`))
  ) {
    return {matched: true, action: 'voice_cancel', transcript: raw, command_text: normRaw};
  }

  const {hasRestart, afterRestart} = findLastRestartMarker(raw);
  let corrected = false;
  let origCmd = initWake.rest;
  if (hasRestart) {
    if (!afterRestart) {
      return {matched: true, action: 'voice_retry', transcript: raw, command_text: normRaw};
    }
    const afterWake = stripWakeWordLocal(afterRestart);
    const effectiveHasWake = afterWake.hasWake || initWake.hasWake;
    if (requireWakeWord && !effectiveHasWake) {
      return {matched: false, action: null, reason: 'missing_wake_word', transcript: raw, command_text: ''};
    }
    origCmd = afterWake.rest;
    corrected = true;
  } else if (requireWakeWord && !initWake.hasWake) {
    return {matched: false, action: null, reason: 'missing_wake_word', transcript: raw, command_text: ''};
  }

  const cmd = normalizeVoiceText(origCmd);
  if (!cmd) return {matched: false, action: null, reason: 'empty_command', transcript: raw, command_text: ''};

  const result = matchVoiceCommandLocal(raw, origCmd, cmd, locked);
  if (corrected && result.matched) result.corrected = true;
  return result;
}

const EARLY_BROWSER_ACTIONS = new Set([
  'next_page', 'prev_page', 'first_page', 'last_page',
  'presentation_on', 'presentation_off', 'lock', 'unlock',
  'mode_read', 'mode_highlight', 'zoom_in', 'zoom_out',
  'view_page', 'view_width', 'view_reset', 'set_sound_mute',
  'dock_open', 'dock_close', 'camera_pip_on', 'camera_pip_off',
]);

export class VoiceController {
  constructor({
    onCommand = () => {},
    onState = () => {},
    onTranscript = () => {},
    onError = () => {},
    onRetry = () => {},
    onTimeout = () => {},
    getLocked = () => false,
    getRequireWakeWord = () => true,
    listenTimeoutMs = 9000,
  } = {}) {
    this.onCommand = onCommand;
    this.onState = onState;
    this.onTranscript = onTranscript;
    this.onError = onError;
    this.onRetry = onRetry;
    this.onTimeout = onTimeout;
    this.getLocked = getLocked;
    this.getRequireWakeWord = getRequireWakeWord;
    this.listenTimeoutMs = listenTimeoutMs;

    this.provider = 'auto';
    this.config = {providers: [], default_provider: 'browser', summarize_provider: 'local', deepgram_ready: false, groq_ready: false, gemini_ready: false, browser_fallback: true};
    this.active = false;
    this.state = 'stopped';
    this.pttActive = false;
    this.pttStartedAt = 0;

    this.turnGeneration = 0;
    this.turnOpen = false;
    this.discardSegment = false;
    this.listenTimer = null;

    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.vadTimer = null;
    this.recorder = null;
    this.chunks = [];
    this.recording = false;
    this.segmentStartAt = 0;
    this.lastVoiceAt = 0;
    this.uploading = false;
    this.uploadGeneration = 0;

    this.recognition = null;
    this.shadowRecognition = null;
    this._earlyTimer = null;
    this._earlySig = '';
    this.lastExecuted = {sig: '', at: 0};
  }

  async loadConfig() {
    try {
      const resp = await fetch('/api/voice/config', {cache: 'no-store', signal: AbortSignal.timeout(5000)});
      if (resp.ok) this.config = await resp.json();
    } catch (_) {}
    return this.config;
  }

  effectiveProvider() {
    if (this.provider === 'auto') {
      const def = this.config.default_provider || 'browser';
      if (
        def === 'browser' &&
        typeof window !== 'undefined' &&
        !(window.SpeechRecognition || window.webkitSpeechRecognition)
      ) {
        if (this.config.deepgram_ready) return 'deepgram';
        if (this.config.groq_ready) return 'groq';
        if (this.config.gemini_ready) return 'gemini';
      }
      return def;
    }
    return this.provider;
  }

  async setProvider(provider) {
    const next = ['auto', 'deepgram', 'groq', 'gemini', 'browser'].includes(provider) ? provider : 'auto';
    if (this.provider === next) return;
    const wasActive = this.active;
    if (wasActive) this.stop();
    this.provider = next;
    if (wasActive) await this.arm();
  }

  _setState(next) {
    this.state = next;
    this.onState(next, this.effectiveProvider());
  }

  async toggle() {
    if (this.turnOpen) this.cancelTurn();
    else await this.triggerOnce();
  }

  async start() {
    return this.arm();
  }

  async arm() {
    if (this.active && this.state !== 'stopped' && this.state !== 'error') return true;
    await this.loadConfig();
    const eff = this.effectiveProvider();
    this.onError('');

    if (eff === 'browser') {
      const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Rec) {
        this.active = false;
        this._setState('error');
        this.onError('Trình duyệt không hỗ trợ Web Speech API. Hãy dùng Chrome/Edge hoặc điền GEMINI_API_KEY/GROQ_API_KEY vào .env.');
        return false;
      }
      this.active = true;
      this._setState('armed');
      return true;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.active = false;
      this._setState('error');
      this.onError('Trình duyệt không hỗ trợ ghi âm micro.');
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true},
      });
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtor();
      if (this.audioCtx.state === 'suspended') await this.audioCtx.resume();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      source.connect(this.analyser);
      this.active = true;
      this._setState('armed');
      return true;
    } catch (error) {
      this.stop();
      this._setState('error');
      this.onError(`Không mở được micro: ${error.message}`);
      return false;
    }
  }

  async triggerOnce({ptt = false} = {}) {
    if (!this.active || this.state === 'stopped' || this.state === 'error') {
      const ok = await this.arm();
      if (!ok) return;
    }
    if (this.turnOpen) {
      this.restartTurn({ptt});
      return;
    }
    this._openTurn(this.effectiveProvider(), {ptt});
  }

  restartTurn({ptt = false} = {}) {
    if (!this.active) return;
    this._abortActiveTurn();
    this.onRetry();
    this._openTurn(this.effectiveProvider(), {ptt, isRetry: true});
  }

  cancelTurn() {
    if (!this.turnOpen && !this.recording && !this.recognition) return;
    this.turnGeneration++;
    this._abortActiveTurn();
    this.turnOpen = false;
    this.pttActive = false;
    if (this.active) this._setState('armed');
  }

  _abortShadowSubtitle() {
    if (this.shadowRecognition) {
      const sr = this.shadowRecognition;
      this.shadowRecognition = null;
      sr.onresult = null;
      sr.onerror = null;
      sr.onend = null;
      try { sr.abort(); } catch (_) {}
    }
  }

  _startShadowSubtitle(gen) {
    const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!Rec) return;
    this._abortShadowSubtitle();
    try {
      const sr = new Rec();
      sr.lang = 'vi-VN';
      sr.continuous = false;
      sr.interimResults = true;
      sr.maxAlternatives = 1;
      this.shadowRecognition = sr;
      sr.onresult = event => {
        if (gen !== this.turnGeneration || !this.active || !this.turnOpen || this.uploading) return;
        const res = event.results[event.results.length - 1];
        const transcript = res?.[0]?.transcript?.trim() || '';
        if (!transcript) return;
        this.onTranscript({transcript, interim: true, provider: 'shadow', matched: false});
      };
      sr.onerror = () => {};
      sr.onend = () => {
        if (this.shadowRecognition === sr) this.shadowRecognition = null;
      };
      sr.start();
    } catch (_) {
      this.shadowRecognition = null;
    }
  }

  _abortActiveTurn() {
    clearTimeout(this.listenTimer);
    this.listenTimer = null;
    clearTimeout(this._earlyTimer);
    this._earlyTimer = null;
    this._earlySig = '';
    clearInterval(this.vadTimer);
    this.vadTimer = null;
    this.discardSegment = true;
    this.uploading = false;
    this._abortShadowSubtitle();

    if (this.recognition) {
      const r = this.recognition;
      this.recognition = null;
      r.onstart = null;
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      try { r.abort(); } catch (_) {}
    }

    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch (_) {}
    }
    this.recorder = null;
    this.recording = false;
    this.chunks = [];
  }

  _armListenTimeout(gen) {
    clearTimeout(this.listenTimer);
    this.listenTimer = setTimeout(() => {
      if (gen !== this.turnGeneration || !this.active || !this.turnOpen || this.recording || this.uploading) return;
      this.cancelTurn();
      this.onTimeout();
    }, this.listenTimeoutMs);
  }

  _openTurn(effProvider, {ptt = false} = {}) {
    this._abortActiveTurn();
    const gen = ++this.turnGeneration;
    this.turnOpen = true;
    this.discardSegment = false;
    this.pttActive = !!ptt;
    if (ptt) this.pttStartedAt = performance.now();
    this._armListenTimeout(gen);

    if (effProvider === 'browser') {
      this._openBrowserTurn(gen);
    } else {
      this._openCloudTurn(effProvider, gen);
    }
  }

  _openCloudTurn(effProvider, gen) {
    if (!this.stream || !this.analyser) {
      this.turnOpen = false;
      this._setState('error');
      this.onError('Micro chưa sẵn sàng.');
      return;
    }
    const buf = new Float32Array(this.analyser.fftSize);
    let noiseFloor = 0.008;
    this._setState('listening');
    this._startShadowSubtitle(gen);
    if (this.pttActive) {
      clearTimeout(this.listenTimer);
      this._beginSegment(effProvider, gen);
    }

    this.vadTimer = setInterval(() => {
      if (!this.active || !this.turnOpen || gen !== this.turnGeneration || !this.analyser || this.uploading) return;
      this.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();

      if (!this.recording) {
        if (rms < 0.03) noiseFloor = 0.85 * noiseFloor + 0.15 * rms;
        const startThresh = Math.max(0.0085, noiseFloor * 2.3);
        if (this.pttActive || rms > startThresh) {
          clearTimeout(this.listenTimer);
          this._beginSegment(effProvider, gen);
        }
      } else {
        const contThresh = Math.max(0.0065, noiseFloor * 1.7);
        if (this.pttActive || rms > contThresh) this.lastVoiceAt = now;
        const elapsed = now - this.segmentStartAt;
        const silence = now - this.lastVoiceAt;
        if (!this.pttActive && ((elapsed >= 250 && silence >= 580) || elapsed >= 12000)) {
          clearInterval(this.vadTimer);
          this.vadTimer = null;
          this._abortShadowSubtitle();
          this._finishSegment();
        }
      }
    }, 60);
  }

  _pickBestBrowserParse(res) {
    const reqWake = !!this.getRequireWakeWord();
    const isLocked = !!this.getLocked();
    let fallbackParsed = null;
    let fallbackText = '';
    for (let i = 0; i < (res?.length || 0); i++) {
      const candidateText = res?.[i]?.transcript?.trim() || '';
      if (!candidateText) continue;
      const parsed = parseVoiceCommandLocal(candidateText, reqWake, isLocked);
      if (!fallbackParsed) {
        fallbackParsed = parsed;
        fallbackText = candidateText;
      }
      if (parsed.matched) {
        return {transcript: candidateText, parsed};
      }
    }
    return {
      transcript: fallbackText,
      parsed: fallbackParsed || {matched: false, action: null, reason: 'empty', transcript: fallbackText, command_text: ''},
    };
  }

  _openBrowserTurn(gen) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      this.turnOpen = false;
      this.active = false;
      this._setState('error');
      this.onError('Trình duyệt không hỗ trợ Web Speech API.');
      return;
    }
    const rec = new Rec();
    rec.lang = 'vi-VN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 4;
    this.recognition = rec;
    let gotFinal = false;

    const commitBrowserParsed = (transcript, parsed) => {
      if (gotFinal || gen !== this.turnGeneration || !this.active || !this.turnOpen) return;
      gotFinal = true;
      clearTimeout(this.listenTimer);
      clearTimeout(this._earlyTimer);
      this._earlyTimer = null;
      this._earlySig = '';
      const payload = {
        ok: true,
        provider: 'browser',
        stt_ms: 0,
        ...parsed,
        transcript: parsed.transcript || transcript,
      };
      const outcome = this._handleResult(payload, gen);
      if (outcome !== 'retry' && gen === this.turnGeneration && this.active) {
        this.turnOpen = false;
        this.pttActive = false;
        this._setState('armed');
        if (this.recognition === rec) {
          this.recognition = null;
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          try { rec.abort(); } catch (_) {}
        }
      }
    };

    rec.onstart = () => {
      if (gen === this.turnGeneration && this.active && this.turnOpen) this._setState('listening');
    };
    rec.onerror = event => {
      if (gen !== this.turnGeneration || !this.active) return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.onError('Chưa cấp quyền micro cho trình duyệt.');
        this.stop();
      } else if (event.error === 'no-speech') {
        clearTimeout(this.listenTimer);
        clearTimeout(this._earlyTimer);
        this.turnOpen = false;
        this.pttActive = false;
        this._setState('armed');
        this.onTimeout();
      } else if (event.error !== 'aborted') {
        this.onError(`Lỗi nhận diện trình duyệt: ${event.error}`);
      }
    };
    rec.onresult = async event => {
      if (gotFinal || gen !== this.turnGeneration || !this.active || !this.turnOpen) return;
      const res = event.results[event.results.length - 1];
      const {transcript, parsed} = this._pickBestBrowserParse(res);
      if (!transcript) return;
      if (!res.isFinal) {
        this._armListenTimeout(gen);
        this._setState('speaking');
        this.onTranscript({transcript, interim: true, provider: 'browser', matched: false});
        if (parsed.matched && EARLY_BROWSER_ACTIONS.has(parsed.action)) {
          const sig = `${parsed.action}:${parsed.theme || ''}:${parsed.muted ?? ''}:${parsed.page || ''}`;
          if (sig !== this._earlySig) {
            clearTimeout(this._earlyTimer);
            this._earlySig = sig;
            this._earlyTimer = setTimeout(() => commitBrowserParsed(transcript, parsed), 420);
          }
        } else if (this._earlyTimer) {
          clearTimeout(this._earlyTimer);
          this._earlyTimer = null;
          this._earlySig = '';
        }
        return;
      }
      commitBrowserParsed(transcript, parsed);
    };
    rec.onend = () => {
      if (this.recognition === rec) this.recognition = null;
      if (!gotFinal && gen === this.turnGeneration && this.active && this.turnOpen) {
        clearTimeout(this.listenTimer);
        clearTimeout(this._earlyTimer);
        this.turnOpen = false;
        this.pttActive = false;
        this._setState('armed');
      }
    };

    this._setState('listening');
    try {
      rec.start();
    } catch (error) {
      this.turnOpen = false;
      this.stop();
      this._setState('error');
      this.onError(`Không khởi động được nhận diện giọng nói: ${error.message}`);
    }
  }

  _beginSegment(effProvider, gen) {
    if (!this.stream || this.recording || gen !== this.turnGeneration) return;
    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported?.(m)) || '';
    this.chunks = [];
    const rec = (() => {
      try {
        return mimeType ? new MediaRecorder(this.stream, {mimeType}) : new MediaRecorder(this.stream);
      } catch (_) {
        return new MediaRecorder(this.stream);
      }
    })();
    this.recorder = rec;
    this.recording = true;
    this.segmentStartAt = performance.now();
    this.lastVoiceAt = this.segmentStartAt;
    this._setState('speaking');

    rec.ondataavailable = e => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    rec.onstop = async () => {
      if (this.recorder === rec) this.recorder = null;
      this.recording = false;
      const chunks = this.chunks;
      this.chunks = [];
      if (this.discardSegment || gen !== this.turnGeneration || !this.active) return;
      clearInterval(this.vadTimer);
      this.vadTimer = null;
      const blob = chunks.length ? new Blob(chunks, {type: chunks[0].type || 'audio/webm'}) : null;
      if (!blob || blob.size < 450) {
        this.turnOpen = false;
        this._setState('armed');
        return;
      }
      await this._uploadSegment(blob, effProvider, gen);
    };
    rec.start(100);
  }

  _finishSegment() {
    if (!this.recorder || this.recorder.state === 'inactive') return;
    try { this.recorder.stop(); } catch (_) { this.recording = false; }
  }

  async startPushToTalk() {
    this.pttStartedAt = performance.now();
    await this.triggerOnce({ptt: true});
  }

  stopPushToTalk() {
    if (!this.pttActive) return;
    const heldMs = performance.now() - this.pttStartedAt;
    this.pttActive = false;
    if (heldMs < 420) return;
    if (this.effectiveProvider() === 'browser') {
      if (this.recognition) {
        try { this.recognition.stop(); } catch (_) {}
      }
    } else if (this.recording) {
      setTimeout(() => { if (!this.pttActive) this._finishSegment(); }, 180);
    }
  }

  async _uploadSegment(blob, effProvider, gen) {
    this._abortShadowSubtitle();
    this.uploading = true;
    this.uploadGeneration = gen;
    this._setState('transcribing');
    let outcome = 'done';
    try {
      const params = new URLSearchParams({
        provider: effProvider,
        require_wake_word: String(!!this.getRequireWakeWord()),
        locked: String(!!this.getLocked()),
      });
      const resp = await fetch(`/api/voice/command?${params}`, {
        method: 'POST',
        headers: {'Content-Type': blob.type || 'audio/webm'},
        body: blob,
        signal: AbortSignal.timeout(15000),
      });
      const data = await resp.json().catch(() => ({}));
      if (gen !== this.turnGeneration || !this.active) return;
      if (this.uploadGeneration === gen) this.uploading = false;
      if (!resp.ok) {
        const msg = typeof data.detail === 'string' ? data.detail : `Lỗi Voice API (${resp.status})`;
        this.onError(msg);
        if (resp.status === 503 && this.provider === 'auto') {
          this.stop();
          return;
        }
      } else {
        outcome = this._handleResult(data, gen);
      }
    } catch (error) {
      if (gen === this.turnGeneration && this.active) this.onError(`Lỗi gửi âm thanh: ${error.message}`);
    } finally {
      if (this.uploadGeneration === gen) this.uploading = false;
      if (this.active && gen === this.turnGeneration && outcome !== 'retry') {
        this.turnOpen = false;
        this.pttActive = false;
        this._setState('armed');
      }
    }
  }

  _handleResult(result, gen) {
    if (gen !== this.turnGeneration || !this.active) return 'stale';
    this.onTranscript(result);
    if (result?.action === 'voice_retry' || result?.reason === 'empty_command') {
      if (result?.action === 'voice_retry') this.onCommand(result);
      this.onRetry();
      this._openTurn(this.effectiveProvider(), {isRetry: true});
      return 'retry';
    }
    if (result?.action === 'voice_cancel') {
      this.onCommand(result);
      return 'cancel';
    }
    if (!result?.matched || !result.action) return 'nomatch';
    const now = Date.now();
    const sig = `${result.action}:${result.page || ''}:${result.text || ''}:${result.query || ''}:${result.color || ''}`;
    if (this.lastExecuted.sig === sig && (now - this.lastExecuted.at) < 800) return 'dedup';
    this.lastExecuted = {sig, at: now};
    this.onCommand(result);
    return 'executed';
  }

  stop() {
    this.turnGeneration++;
    this._abortActiveTurn();
    this.active = false;
    this.turnOpen = false;
    this.pttActive = false;

    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
    }
    this.analyser = null;
    this._setState('stopped');
  }
}
