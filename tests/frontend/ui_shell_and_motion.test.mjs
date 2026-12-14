// Run with Node: node tests/frontend/ui_shell_and_motion.test.mjs
import {readFileSync} from 'node:fs';
import {
  VOICE_COMMANDS_CATALOG,
  ONBOARDING_STEPS,
  filterVoiceCommands,
  buildCommandItems,
  filterCommandItems,
  groupNotesByPage,
} from '../../Frontend/ui_shell.js';

const assert = (value, message) => { if (!value) throw new Error(message); };
const results = [];

// 1. Voice catalog & accent-insensitive Vietnamese search
assert(VOICE_COMMANDS_CATALOG.length >= 18, 'Voice command catalog must contain complete commands');
const sumHits = filterVoiceCommands('tom tat', 'summary');
assert(sumHits.length >= 4 && sumHits.every(c => c.cat === 'summary'), 'Accent-insensitive voice filter failed');
results.push(`Voice catalog filter verified (${VOICE_COMMANDS_CATALOG.length} commands)`);

// 2. Ctrl+K Command Palette builder & filter
const cmds = buildCommandItems({
  hasDoc: true,
  fileName: 'Lecture_05.pdf',
  currentPage: 4,
  totalPages: 18,
  cameraRunning: false,
  noteMode: false,
  locked: false,
  user: {username: 'danh'},
  documents: [{document_id: 'doc-9', document_name: 'Linear_Algebra.pdf', last_page: 7, page_count: 20, has_file: true}],
  theme: 'dark',
  pipActive: false,
});
assert(cmds.some(c => c.id === 'action:summarize-page' && c.title.includes('4')), 'Dynamic page summary command missing');
assert(cmds.some(c => c.id === 'action:open-study'), 'Study telemetry command missing in Command Palette');
assert(cmds.some(c => c.id === 'doc:doc-9'), 'Library document jump item missing in Command Palette');
const filteredCmds = filterCommandItems(cmds, 'linear');
assert(filteredCmds.length === 1 && filteredCmds[0].id === 'doc:doc-9', 'Command palette search failed');
const khoCmds = filterCommandItems(cmds, 'kho');
assert(khoCmds[0]?.id === 'view:library', `Expected "kho" to rank Library first, got ${khoCmds[0]?.id}`);
results.push('Command Palette item generation & Vietnamese search verified');

// 3. Notes Hub page grouping (sticky notes + highlight/pen counts + summary merge)
const grouped = groupNotesByPage(
  {
    1: [
      {tool: 'highlight', color: '#ffe600', width: 16, alpha: 0.38, points: [[1, 1], [10, 1]]},
      {tool: 'text', text: 'Ghi chu dau tien', color: '#fff59d', width: 14, alpha: 0.96, points: [[10, 20]]},
    ],
    4: [
      {tool: 'pen', color: '#e53935', width: 2, points: [[5, 5]]},
    ],
  },
  {
    4: {page: 4, bullets: ['Tom tat trang 4']},
  },
);
assert(grouped.length === 2 && grouped[0].page === 1 && grouped[0].highlightCount === 1, 'Page 1 grouping mismatch');
assert(grouped[0].stickyNotes[0].noteIndex === 1 && grouped[0].stickyNotes[0].text === 'Ghi chu dau tien', 'Sticky indexing mismatch');
assert(grouped[1].page === 4 && grouped[1].penCount === 1 && grouped[1].summary.bullets[0] === 'Tom tat trang 4', 'Page 4 summary merge mismatch');
results.push('Notes Hub page grouping verified');

// 4. HTML Multi-view & CSS Motion safety verification
const html = readFileSync(new URL('../../Frontend/index.html', import.meta.url), 'utf8');
const allIds = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
const dupIds = allIds.filter((id, i) => allIds.indexOf(id) !== i);
assert(dupIds.length === 0, `Duplicate HTML IDs found: ${dupIds.join(', ')}`);
for (const view of ['overview', 'workspace', 'library', 'notes', 'guide']) {
  assert(html.includes(`data-view-panel="${view}"`), `Missing view panel: ${view}`);
}
for (const tab of ['camera', 'prefs', 'study']) {
  assert(html.includes(`data-inspector-tab="${tab}"`), `Missing inspector tab: ${tab}`);
}

const css = readFileSync(new URL('../../Frontend/styles.css', import.meta.url), 'utf8');
assert(css.includes('prefers-reduced-motion: reduce'), 'Missing prefers-reduced-motion rule');
assert(css.includes('[data-theme="light"]'), 'Missing Light theme CSS tokens');
assert(Array.isArray(ONBOARDING_STEPS) && ONBOARDING_STEPS.length === 7, 'Expected Step 0 hand picker + 6 core tour steps');
for (const step of ONBOARDING_STEPS) {
  if (step.targetId) assert(allIds.includes(step.targetId), `Missing onboarding target ID: ${step.targetId}`);
}
for (const requiredId of [
  'voiceSubtitleOverlay',
  'onboardingOverlay',
  'soundMuteButton',
  'startTourButton',
  'quickHandLeft',
  'quickHandRight',
  'cameraHandSelect',
  'guideCoreGrid',
]) {
  assert(allIds.includes(requiredId), `Missing required UX upgrade ID: ${requiredId}`);
}
assert(cmds.some(c => c.id === 'action:toggle-mute'), 'Missing action:toggle-mute in Command Palette');
assert(cmds.some(c => c.id === 'action:start-tour'), 'Missing action:start-tour in Command Palette');
assert(cmds.some(c => c.id === 'action:switch-hand'), 'Missing action:switch-hand in Command Palette');
results.push('HTML unique IDs, 5 views, onboarding steps, sound mute & CSS motion tokens verified');

console.log(results);
