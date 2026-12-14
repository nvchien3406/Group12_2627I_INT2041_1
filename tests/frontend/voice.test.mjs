// Run with Node: node tests/frontend/voice.test.mjs
import {AnnotationStore, exportAnnotatedPdf, strokeHit} from '../../Frontend/annotation_store.js';
import {SummaryStore} from '../../Frontend/summary_store.js';
import {parseVoiceCommandLocal, parseVnNumberLocal} from '../../Frontend/voice_controller.js';

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const memStorage = new Map();
if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = {
    getItem: k => memStorage.get(k) ?? null,
    setItem: (k, v) => memStorage.set(k, String(v)),
    removeItem: k => memStorage.delete(k),
  };
}

async function runTests() {
  const results = [];

  // 1. Parser matches backend wake word ("Hệ thống"), lock safety, self-correction & cancel
  assert(parseVnNumberLocal('hai mươi lăm') === 25, 'should parse hai muoi lam');
  assert(!parseVoiceCommandLocal('câu giảng bài đọc phần này').matched, 'lecture speech without wake word ignored');
  assert(!parseVoiceCommandLocal('Slide trang tiếp').matched, 'old wake word Slide must be ignored');
  assert(!parseVoiceCommandLocal('trang tiếp').matched, 'bare command without wake word ignored');
  assert(!parseVoiceCommandLocal('phân tích hệ thống trang 12').matched, 'mid-sentence keyword must not trigger wake word');
  const noteCmd = parseVoiceCommandLocal('Hệ thống ghi chú: Trọng tâm thi cuối kỳ');
  assert(noteCmd.matched && noteCmd.action === 'sticky_note' && noteCmd.text === 'Trọng tâm thi cuối kỳ');
  const safeNote = parseVoiceCommandLocal('Hệ thống ghi chú nhớ đọc lại chương 2');
  assert(safeNote.matched && safeNote.action === 'sticky_note' && safeNote.text === 'nhớ đọc lại chương 2');
  const gotoCmd = parseVoiceCommandLocal('Này hệ thống tới trang mười hai');
  assert(gotoCmd.matched && gotoCmd.action === 'goto_page' && gotoCmd.page === 12);
  const correctedGoto = parseVoiceCommandLocal('Hệ thống trang 5 à nhầm nói lại trang 12');
  assert(correctedGoto.matched && correctedGoto.action === 'goto_page' && correctedGoto.page === 12 && correctedGoto.corrected === true);
  assert(parseVoiceCommandLocal('nói lại').action === 'voice_retry');
  assert(parseVoiceCommandLocal('Hệ thống trang 5 nói lại từ đầu').action === 'voice_retry');
  assert(parseVoiceCommandLocal('hủy lệnh').action === 'voice_cancel');
  assert(parseVoiceCommandLocal('Hệ thống hủy').action === 'voice_cancel');
  assert(parseVoiceCommandLocal('Hệ thống hủy nét').action === 'undo');
  assert(parseVoiceCommandLocal('Hệ thống highlight', true, true).reason === 'locked', 'locked suppresses non-unlock');
  assert(parseVoiceCommandLocal('Hệ thống mở khóa', true, true).action === 'unlock', 'unlock works when locked');
  assert(parseVoiceCommandLocal('hủy lệnh', true, true).action === 'voice_cancel', 'cancel works even while locked');
  assert(parseVoiceCommandLocal('Hệ thống ghi chú tiếp').action === 'next_annotated_page');
  assert(parseVoiceCommandLocal('Hệ thống tìm tiếp').action === 'find_next');
  assert(parseVoiceCommandLocal('Hệ thống kết quả trước').action === 'find_prev');
  const findCmd = parseVoiceCommandLocal('Hệ thống tìm trang thái đọc');
  assert(findCmd.action === 'find_text' && findCmd.query === 'trang thái đọc');
  assert(parseVoiceCommandLocal('Hệ thống trang đầu').action === 'first_page');
  assert(parseVoiceCommandLocal('Hệ thống trang cuối').action === 'last_page');
  assert(parseVoiceCommandLocal('Hệ thống vừa trang').action === 'view_page');
  assert(parseVoiceCommandLocal('Hệ thống vừa rộng').action === 'view_width');
  assert(parseVoiceCommandLocal('Hệ thống mặc định').action === 'view_reset');
  assert(parseVoiceCommandLocal('Hệ thống xóa trang này').action === 'clear_page_notes');
  const clearPage4 = parseVoiceCommandLocal('Hệ thống xóa hết ghi chú trang 4');
  assert(clearPage4.action === 'clear_page_notes' && clearPage4.page === 4);
  const dnIdx = parseVoiceCommandLocal('Hệ thống xóa ghi chú số 2');
  assert(dnIdx.action === 'delete_note' && dnIdx.target === 'index' && dnIdx.note_index === 2 && dnIdx.page === undefined);
  const dnIdxP = parseVoiceCommandLocal('Hệ thống xóa ghi chú số 1 trang 4');
  assert(dnIdxP.action === 'delete_note' && dnIdxP.target === 'index' && dnIdxP.note_index === 1 && dnIdxP.page === 4);
  const dnVn = parseVoiceCommandLocal('Hệ thống xóa ghi chú hai trang mười hai');
  assert(dnVn.action === 'delete_note' && dnVn.target === 'index' && dnVn.note_index === 2 && dnVn.page === 12);
  const dnLast = parseVoiceCommandLocal('Hệ thống xóa ghi chú mới nhất trang 3');
  assert(dnLast.action === 'delete_note' && dnLast.target === 'last' && dnLast.page === 3);
  const dnFirst = parseVoiceCommandLocal('Hệ thống xóa ghi chú đầu');
  assert(dnFirst.action === 'delete_note' && dnFirst.target === 'first');
  const dnKw = parseVoiceCommandLocal('Hệ thống xóa ghi chú về ma trận trang 6');
  assert(dnKw.action === 'delete_note' && dnKw.target === 'keyword' && dnKw.keyword === 'ma trận' && dnKw.page === 6);
  const dnKwNum = parseVoiceCommandLocal('Hệ thống xóa ghi chú ôn tập chương 2');
  assert(dnKwNum.action === 'delete_note' && dnKwNum.target === 'keyword' && dnKwNum.keyword === 'ôn tập chương 2');
  const dnPrompt = parseVoiceCommandLocal('Hệ thống xóa ghi chú');
  assert(dnPrompt.action === 'delete_note' && dnPrompt.target === 'prompt');
  const dnPromptP = parseVoiceCommandLocal('Hệ thống xóa ghi chú trang 4');
  assert(dnPromptP.action === 'delete_note' && dnPromptP.target === 'prompt' && dnPromptP.page === 4);
  assert(parseVoiceCommandLocal('Hệ thống xóa nét').action === 'tool_eraser');
  const delSum5 = parseVoiceCommandLocal('Hệ thống xóa tóm tắt trang 5');
  assert(delSum5.action === 'delete_summary_page' && delSum5.page === 5);
  const delSumCur = parseVoiceCommandLocal('Hệ thống xóa tóm tắt trang này');
  assert(delSumCur.action === 'delete_summary_page' && delSumCur.page === null);
  assert(parseVoiceCommandLocal('Hệ thống xóa hết tóm tắt').action === 'clear_all_summaries');
  const sel5 = parseVoiceCommandLocal('Hệ thống xem tóm tắt trang 5');
  assert(sel5.action === 'select_summary_page' && sel5.page === 5);
  const sel12 = parseVoiceCommandLocal('Hệ thống mở tóm tắt trang mười hai');
  assert(sel12.action === 'select_summary_page' && sel12.page === 12);
  assert(parseVoiceCommandLocal('Hệ thống chọn tóm tắt đầu').page === 'first');
  assert(parseVoiceCommandLocal('Hệ thống xem tóm tắt cuối').page === 'last');
  assert(parseVoiceCommandLocal('Hệ thống đọc tóm tắt trang này').page === 'current');
  assert(parseVoiceCommandLocal('Hệ thống xem tất cả tóm tắt').page === 'all');
  assert(parseVoiceCommandLocal('Hệ thống tóm tắt tiếp').action === 'next_summary');
  assert(parseVoiceCommandLocal('Hệ thống xem tóm tắt trước').action === 'prev_summary');
  assert(parseVoiceCommandLocal('Hệ thống tách khung tóm tắt').action === 'summary_dock_top');
  assert(parseVoiceCommandLocal('Hệ thống bỏ tóm tắt').action === 'close_summary');
  assert(parseVoiceCommandLocal('Hệ thống đóng tóm tắt').action === 'close_summary');
  assert(parseVoiceCommandLocal('Hệ thống mở tóm tắt').action === 'open_summary');
  assert(parseVoiceCommandLocal('Hệ thống để tóm tắt sang phải').action === 'summary_dock_right');
  assert(parseVoiceCommandLocal('Hệ thống tóm tắt lên trên').action === 'summary_dock_top');
  assert(parseVoiceCommandLocal('Hệ thống ghim tóm tắt').action === 'pin_summary');
  assert(parseVoiceCommandLocal('Hệ thống tóm tắt trang này').action === 'summarize_page');
  const sumPage4 = parseVoiceCommandLocal('Hệ thống tóm tắt trang 4');
  assert(sumPage4.action === 'summarize_page' && sumPage4.page === 4);
  const sang5 = parseVoiceCommandLocal('Hệ thống sang trang 5');
  assert(sang5.action === 'goto_page' && sang5.page === 5);
  const qua8 = parseVoiceCommandLocal('Hệ thống qua trang 8');
  assert(qua8.action === 'goto_page' && qua8.page === 8);
  assert(parseVoiceCommandLocal('Hệ thống qua trang').action === 'next_page');
  assert(parseVoiceCommandLocal('Hệ thống màu xanh').color === '#69f0ae');
  assert(parseVoiceCommandLocal('Hệ thống thoát khỏi chế độ trình chiếu').action === 'presentation_off');
  assert(parseVoiceCommandLocal('Hệ thống bật trình chiếu').action === 'presentation_on');
  assert(parseVoiceCommandLocal('Hệ thống màu xanh dương').color === '#38bdf8');
  assert(parseVoiceCommandLocal('Hệ thống màu cam').color === '#fb923c');
  assert(parseVoiceCommandLocal('Hệ thống màu tím').color === '#c084fc');
  assert(parseVoiceCommandLocal('Hệ thống màu hồng').color === '#f472b6');
  assert(parseVoiceCommandLocal('Hệ thống màu đen').color === '#11181c');
  assert(parseVoiceCommandLocal('Hệ thống màu trắng').color === '#ffffff');
  assert(parseVoiceCommandLocal('Hệ thống nét mảnh').width === 1);
  assert(parseVoiceCommandLocal('Hệ thống nét vừa').width === 2);
  assert(parseVoiceCommandLocal('Hệ thống nét đậm').width === 4);
  assert(parseVoiceCommandLocal('Hệ thống nét rất đậm').width === 6);
  assert(parseVoiceCommandLocal('Hệ thống highlight vừa').width === 12);
  assert(parseVoiceCommandLocal('Hệ thống highlight chuẩn').width === 16);
  assert(parseVoiceCommandLocal('Hệ thống highlight lớn').width === 22);
  assert(parseVoiceCommandLocal('Hệ thống tăng cỡ nét').step === 1);
  assert(parseVoiceCommandLocal('Hệ thống giảm cỡ nét').step === -1);
  assert(parseVoiceCommandLocal('Hệ thống lưu thay đổi').action === 'save_changes');
  assert(parseVoiceCommandLocal('Hệ thống mở thanh công cụ').action === 'dock_open');
  assert(parseVoiceCommandLocal('Hệ thống ẩn thanh công cụ').action === 'dock_close');
  assert(parseVoiceCommandLocal('Hệ thống bật camera').action === 'camera_start');
  assert(parseVoiceCommandLocal('Hệ thống tắt camera').action === 'camera_stop');
  assert(parseVoiceCommandLocal('Hệ thống bật camera nổi').action === 'camera_pip_on');
  assert(parseVoiceCommandLocal('Hệ thống tắt camera nổi').action === 'camera_pip_off');
  assert(parseVoiceCommandLocal('Hệ thống ẩn bảng bên').action === 'inspector_hide');
  assert(parseVoiceCommandLocal('Hệ thống hiện bảng bên').action === 'inspector_show');
  assert(parseVoiceCommandLocal('Hệ thống mở cấu hình cử chỉ').tab === 'prefs');
  assert(parseVoiceCommandLocal('Hệ thống mở tab camera').tab === 'camera');
  assert(parseVoiceCommandLocal('Hệ thống chọn tay trái').handedness === 'left');
  assert(parseVoiceCommandLocal('Hệ thống chọn tay phải').handedness === 'right');
  assert(parseVoiceCommandLocal('Hệ thống tay thuận tự động').handedness === 'auto');
  assert(parseVoiceCommandLocal('Hệ thống tắt micro').action === 'voice_stop');
  assert(parseVoiceCommandLocal('Hệ thống giọng nói tự động').provider === 'auto');
  assert(parseVoiceCommandLocal('Hệ thống giọng nói siêu nhanh').provider === 'deepgram');
  assert(parseVoiceCommandLocal('Hệ thống giọng nói trình duyệt').provider === 'browser');
  assert(parseVoiceCommandLocal('Hệ thống giọng nói trực tuyến').provider === 'groq');
  assert(parseVoiceCommandLocal('Hệ thống giọng nói ai').provider === 'gemini');
  assert(parseVoiceCommandLocal('Hệ thống tắt âm thanh').action === 'set_sound_mute');
  assert(parseVoiceCommandLocal('Hệ thống tắt âm thanh').muted === true);
  assert(parseVoiceCommandLocal('Hệ thống bật âm thanh').muted === false);
  assert(parseVoiceCommandLocal('Hệ thông chình chiếu').action === 'presentation_on');
  assert(parseVoiceCommandLocal('Hệ thống hài lai').action === 'mode_highlight');
  assert(parseVoiceCommandLocal('Hệ thống tắt từ khóa hệ thống').enabled === false);
  assert(parseVoiceCommandLocal('Hệ thống bật từ khóa hệ thống').enabled === true);
  assert(parseVoiceCommandLocal('Hệ thống hủy hiệu chỉnh').action === 'calibrate_cancel');
  assert(parseVoiceCommandLocal('Hệ thống đặt lại hiệu chỉnh').action === 'calibrate_reset');
  assert(parseVoiceCommandLocal('Hệ thống thu phóng 125%').percent === 125);
  assert(parseVoiceCommandLocal('Hệ thống đổi file pdf').action === 'open_pdf_picker');
  assert(parseVoiceCommandLocal('Hệ thống tài liệu tiếp theo').action === 'next_document');
  assert(parseVoiceCommandLocal('Hệ thống tài liệu trước').action === 'prev_document');
  assert(parseVoiceCommandLocal('Hệ thống mở trang chủ').view === 'overview');
  assert(parseVoiceCommandLocal('Hệ thống mở không gian đọc').view === 'workspace');
  assert(parseVoiceCommandLocal('Hệ thống mở kho tài liệu').view === 'library');
  assert(parseVoiceCommandLocal('Hệ thống mở chỗ đọc ghi chú').view === 'notes');
  assert(parseVoiceCommandLocal('Hệ thống mở hướng dẫn').view === 'guide');
  assert(parseVoiceCommandLocal('Hệ thống giao diện sáng').theme === 'light');
  assert(parseVoiceCommandLocal('Hệ thống giao diện tối').theme === 'dark');
  assert(parseVoiceCommandLocal('Hệ thống đổi giao diện').theme === 'toggle');
  results.push('parseVoiceCommandLocal strict He thong wake word, retry/cancel, lock gate & Put-That-There');

  // 2. AnnotationStore validates & hit-tests text sticky notes + exports cleanly into PDF
  const store = new AnnotationStore();
  store.load('voice-doc', 2);
  const sticky = {
    tool: 'text',
    text: 'Phần này rất quan trọng',
    color: '#fff59d',
    width: 14,
    alpha: 0.96,
    points: [[120, 480]],
  };
  store.add(1, sticky);
  assert(store.get(1).length === 1, 'sticky note must be stored');
  assert(strokeHit(sticky, [140, 465], 4), 'eraser hit check should cover sticky box');
  assert(!strokeHit(sticky, [20, 100], 4), 'far point should miss sticky box');

  // Verify numbered sticky note listing, targeted deletion by strokeIndex, and undo restore
  store.add(1, {tool: 'pen', color: '#285d45', width: 2, alpha: 1, points: [[10, 10], [50, 20]]});
  store.add(1, {tool: 'text', text: 'Ghi chú thứ hai về ma trận', color: '#fff59d', width: 14, alpha: 0.96, points: [[120, 320]]});
  const listed = store.listTextNotes(1);
  assert(listed.length === 2 && listed[0].noteIndex === 1 && listed[1].noteIndex === 2, 'two sticky notes numbered 1 and 2');
  assert(listed[0].strokeIndex === 0 && listed[1].strokeIndex === 2, 'stroke indices account for non-text strokes');
  const removed = store.deleteStrokeAt(1, listed[0].strokeIndex);
  assert(removed && removed.text === 'Phần này rất quan trọng', 'deleteStrokeAt removes exact sticky note');
  const afterDel = store.listTextNotes(1);
  assert(afterDel.length === 1 && afterDel[0].noteIndex === 1 && afterDel[0].text === 'Ghi chú thứ hai về ma trận', 'remaining note renumbers cleanly while keeping pen stroke');
  assert(store.get(1).length === 2, 'pen stroke preserved');
  store.undoLatest(1);
  assert(store.listTextNotes(1).length === 2, 'undoLatest restores deleted sticky note');

  const {PDFDocument} = await import('../../Frontend/vendor/pdf-lib/pdf-lib.esm.min.js');
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([595, 842]);
  const exported = await exportAnnotatedPdf(await pdfDoc.save(), store.pages);
  assert(exported instanceof Uint8Array && exported.length > 200, 'exported PDF with voice sticky note must succeed');
  results.push('AnnotationStore sticky note validation, hit-test & PDF export');

  // 3. SummaryStore saves multiple pages independently and persists until explicit deletePage/clearAll
  const sumStore = new SummaryStore();
  sumStore.load('sum-doc', 10);
  sumStore.set(1, {bullets: ['Ý trang 1A', 'Ý trang 1B'], provider: 'gemini', latencyMs: 500});
  sumStore.set(5, {bullets: ['Ý trang 5A', 'Ý trang 5B'], provider: 'gemini', latencyMs: 620});
  sumStore.set(3, {bullets: ['Ý trang 3A'], provider: 'local', latencyMs: 10});
  assert(sumStore.count() === 3 && sumStore.list().map(s => s.page).join(',') === '1,3,5', 'sorted multi-page summaries');

  const reloaded = new SummaryStore();
  reloaded.load('sum-doc', 10);
  assert(reloaded.count() === 3 && reloaded.get(5).bullets[0] === 'Ý trang 5A', 'summaries persist across reload');
  assert(reloaded.deletePage(3) === true && reloaded.deletePage(3) === false, 'deletePage removes targeted page only');
  assert(reloaded.count() === 2 && reloaded.get(1) && reloaded.get(5) && !reloaded.get(3), 'other pages remain untouched');
  assert(reloaded.clearAll() === true && reloaded.count() === 0, 'clearAll empties store');
  results.push('SummaryStore multi-page persistence & selective page deletion');

  return results;
}

console.log(await runTests());
