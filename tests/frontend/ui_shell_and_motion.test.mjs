// Run with Node: node tests/frontend/ui_shell_and_motion.test.mjs
import {readFileSync} from 'node:fs';
import {
  VOICE_COMMANDS_CATALOG,
  ONBOARDING_STEPS,
  GUIDE_SCENARIOS,
  filterVoiceCommands,
  buildCommandItems,
  filterCommandItems,
  groupNotesByPage,
} from '../../Frontend/ui_shell.js';
import {GestureDemoStage, getDemoScenario} from '../../Frontend/gesture_demo_stage.js';
import {GestureSimulator, SIM_SCENARIOS} from '../../Frontend/gesture_simulator.js';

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
assert(Array.isArray(ONBOARDING_STEPS) && ONBOARDING_STEPS.length === 7, 'Expected Step 0 hand picker + 5 animated scenarios + Step 6 closing');
assert(Array.isArray(GUIDE_SCENARIOS) && GUIDE_SCENARIOS.length === 5, 'Expected exactly 5 core Guide scenarios');
assert(
  GUIDE_SCENARIOS.map(s => s.id).join(',') === 'scroll,swipe,highlight,lock,voice',
  'Guide scenarios order/ids mismatch',
);
const jargonPattern = /\b(85°|95°|45°|0\.5s|0\.6s|0\.7s|60\s*ms|Midas|FSM|CD-gain)\b/i;
for (const sc of GUIDE_SCENARIOS) {
  assert(sc.phases.length >= 3, `Scenario ${sc.id} must have at least 3 step-by-step phases`);
  const copy = [sc.title, sc.summary, sc.tipGood, sc.tipAvoid, ...sc.phases.map(p => `${p.title} ${p.desc}`)].join(' ');
  assert(!jargonPattern.test(copy), `Technical jargon found in user-facing scenario ${sc.id}: ${copy.match(jargonPattern)?.[0]}`);
}
for (const step of ONBOARDING_STEPS) {
  if (step.targetId) assert(allIds.includes(step.targetId), `Missing onboarding target ID: ${step.targetId}`);
  const demoSc = getDemoScenario(step.demoScenario);
  assert(demoSc && demoSc.phases.length >= 1, `Invalid demoScenario on onboarding step ${step.id}`);
  assert(!jargonPattern.test(`${step.badge} ${step.title} ${step.desc}`), `Technical jargon in onboarding step ${step.id}`);
}
const headlessStage = new GestureDemoStage(null, {scenarioId: 'scroll', hand: 'left'});
headlessStage.setScenario('lock', {phaseIndex: 1, play: false});
assert(headlessStage.scenarioId === 'lock' && headlessStage.phaseIndex === 1 && headlessStage.hand === 'left', 'GestureDemoStage state update failed');
for (const requiredId of [
  'voiceSubtitleOverlay',
  'onboardingOverlay',
  'onboardingDemoCanvas',
  'onboardingPlayBtn',
  'onboardingPhasePills',
  'onboardingVoiceSampleBtn',
  'onboardingPhaseCaption',
  'soundMuteButton',
  'startTourButton',
  'quickHandLeft',
  'quickHandRight',
  'cameraHandSelect',
  'guideCoreGrid',
  'guideScenarioTabs',
  'guideDemoCanvas',
  'guidePlayBtn',
  'guidePhasePills',
  'guideVoiceSampleBtn',
  'guideStepList',
  'guideHandLeft',
  'guideHandRight',
  'simOverlay',
  'simScenarioNav',
  'simWelcomeScreen',
  'simPracticeScreen',
  'simDoneScreen',
  'simCameraPreview',
  'simRefCanvas',
  'simBriefingPanel',
  'simBriefingCanvas',
  'simBriefingConfirmBtn',
  'simSandboxStage',
  'simStepSuccessBar',
  'simSuccessNextBtn',
  'simReopenBriefingBtn',
  'simDwellOverlay',
  'simLiveFeedback',
]) {
  assert(allIds.includes(requiredId), `Missing required UX upgrade ID: ${requiredId}`);
}
assert(cmds.some(c => c.id === 'action:toggle-mute'), 'Missing action:toggle-mute in Command Palette');
assert(cmds.some(c => c.id === 'action:start-tour'), 'Missing action:start-tour in Command Palette');
assert(cmds.some(c => c.id === 'action:switch-hand'), 'Missing action:switch-hand in Command Palette');
results.push('HTML unique IDs, 5 animated Guide scenarios, 7-step dynamic onboarding & CSS motion tokens verified');

// Verify app.js natural page-turn swipe direction: SWIPE_LEFT -> navigate(1), SWIPE_RIGHT -> navigate(-1)
const appJs = readFileSync(new URL('../../Frontend/app.js', import.meta.url), 'utf8');
const leftIdx = appJs.indexOf('if (event.gesture === "SWIPE_LEFT")');
const rightIdx = appJs.indexOf('else if (event.gesture === "SWIPE_RIGHT")');
assert(leftIdx > 0 && rightIdx > leftIdx, 'app.js swipe handler structure mismatch');
assert(appJs.slice(leftIdx, rightIdx).includes('navigate(1)'), 'SWIPE_LEFT (Right->Left) must go to next page navigate(1)');
assert(appJs.slice(rightIdx, rightIdx + 450).includes('navigate(-1)'), 'SWIPE_RIGHT (Left->Right) must go to previous page navigate(-1)');

// 5. Interactive Live Simulation (3-state briefing -> practicing -> completed) verification
assert(Array.isArray(SIM_SCENARIOS) && SIM_SCENARIOS.length === 5, 'Expected exactly 5 live simulation scenarios');
assert(SIM_SCENARIOS.map(s => s.id).join(',') === 'scroll,swipe,highlight,lock,voice', 'Live sim scenario IDs mismatch');
for (const sc of SIM_SCENARIOS) {
  assert(sc.steps.length >= 2, `Live sim scenario ${sc.id} must have >= 2 hands-on steps`);
  const simCopy = [sc.title, ...sc.steps.map(st => `${st.label} ${st.briefTitle} ${st.prompt} ${st.hint}`)].join(' ');
  assert(!jargonPattern.test(simCopy), `Technical jargon found in live sim scenario ${sc.id}`);
}

const simChimes = [];
const sim = new GestureSimulator({
  playChime: kind => simChimes.push(kind),
  requestStartCamera: async () => 'sim-sess-1',
  requestSetMode: async () => {},
  requestSetLock: async () => {},
  requestTriggerVoice: () => {},
});

// Scenario 1: Starts in BRIEFING (ignores live gestures until user clicks "Đã hiểu")
await sim.open({scenarioId: 'scroll', fromStart: false, dominantHand: 'right', cameraRunning: true, sessionId: 'sim-sess-1'});
assert(sim.stepPhase === 'briefing', 'New step must always start in briefing phase');
for (let i = 0; i < 6; i++) sim.handleScroll({scroll_delta: -60});
assert(!sim.completedSteps.has('scroll_move'), 'Briefing phase must strictly block accidental completion');

await sim.confirmBriefing();
assert(sim.stepPhase === 'practicing', 'confirmBriefing must enter practicing phase');
for (let i = 0; i < 6; i++) sim.handleScroll({scroll_delta: -60});
assert(sim.completedSteps.has('scroll_move') && sim.stepPhase === 'completed', 'Sim Scroll step 1 should enter completed phase and wait for user');
assert(sim.stepIndex === 0, 'Completed step must NEVER auto-jump to step 2 without user action');

// Step 2 (scroll_brake): Must enter briefing first, and after confirmBriefing requires active scroll motion before braking
await sim._goNextStepOrScenario();
assert(sim.stepIndex === 1 && sim.stepPhase === 'briefing', 'Step 2 must open in briefing phase');
await sim.confirmBriefing();
assert(sim._sandboxState.brakeArmed === false, 'Scroll brake must not arm while hands are still');
sim.handleScroll({scroll_delta: -60});
assert(sim._sandboxState.brakeArmed === true, 'Scroll brake should arm once user actively scrolls');

// Scenario 2: Natural Swipe Right->Left (SWIPE_LEFT -> Slide 2) then Left->Right (SWIPE_RIGHT -> Slide 1)
await sim._enterStep(1, 0, {phase: 'briefing', clearDone: true});
await sim.confirmBriefing();
sim.handleGesture({gesture: 'SWIPE_LEFT'});
assert(sim.completedSteps.has('swipe_next') && sim._sandboxState.slideIndex === 1 && sim.stepPhase === 'completed', 'Sim Swipe Right->Left (SWIPE_LEFT) next slide failed');
await sim._goNextStepOrScenario();
assert(sim.stepIndex === 1 && sim.stepPhase === 'briefing' && sim._sandboxState.slideIndex === 1, 'Swipe Step 2 should start on Slide 2 in briefing');
await sim.confirmBriefing();
sim.handleGesture({gesture: 'SWIPE_RIGHT'});
assert(sim.completedSteps.has('swipe_prev') && sim._sandboxState.slideIndex === 0 && sim.completedScenarios.has('swipe'), 'Sim Swipe Left->Right (SWIPE_RIGHT) prev slide failed');

// Scenario 3: Highlight -> Thumbs up -> Pinch drag -> Thumbs up exit (all gated by briefing)
await sim._enterStep(2, 0, {phase: 'practicing', clearDone: true});
sim.handleMeta({action: 'MODE_TO_HIGHLIGHT'});
assert(sim.completedSteps.has('hl_enter') && sim._sandboxState.mode === 'note' && sim.stepPhase === 'completed', 'Sim Highlight enter failed');
await sim._goNextStepOrScenario();
await sim.confirmBriefing();
sim.handleNote({state: 'draw', x: 0.15, y: 0.48});
sim.handleNote({state: 'draw', x: 0.45, y: 0.48});
sim.handleNote({state: 'draw', x: 0.72, y: 0.48});
assert(sim.completedSteps.has('hl_draw') && sim.stepPhase === 'completed', 'Sim Highlight pinch draw failed');
await sim._goNextStepOrScenario();
await sim.confirmBriefing();
sim.handleMeta({action: 'MODE_TO_READ'});
assert(sim.completedSteps.has('hl_exit') && sim.completedScenarios.has('highlight'), 'Sim Highlight exit failed');

// Scenario 4: Lock -> Upright fist lock -> Unlock
await sim._enterStep(3, 0, {phase: 'practicing', clearDone: true});
sim.handleMeta({action: 'LOCK'});
assert(sim.completedSteps.has('lock_on') && sim._sandboxState.locked === true && sim.stepPhase === 'completed', 'Sim Lock step 1 failed');
await sim._goNextStepOrScenario();
await sim.confirmBriefing();
assert(sim._sandboxState.locked === true, 'Lock step 2 must begin locked');
sim.handleMeta({action: 'UNLOCK'});
assert(sim.completedSteps.has('lock_off') && sim.completedScenarios.has('lock'), 'Sim Unlock step 2 failed');

// Scenario 5: Voice -> Trigger mic -> Valid command executes on sandbox
await sim._enterStep(4, 0, {phase: 'practicing', clearDone: true});
sim.handleMeta({action: 'VOICE_TRIGGER'});
assert(sim.completedSteps.has('voice_open') && sim.stepPhase === 'completed', 'Sim Voice mic open failed');
await sim._goNextStepOrScenario();
await sim.confirmBriefing();
sim.handleVoiceCommand({action: 'goto_page', page: 2});
assert(sim.completedSteps.has('voice_speak') && sim._sandboxState.docPage === 2 && sim.completedScenarios.has('voice'), 'Sim Voice command execution failed');

await sim.close({markSeen: false});
assert(!sim.active && simChimes.length >= 8, 'Sim close & feedback chimes check failed');
results.push('Live Interactive Simulation 3-state step gate & natural swipe direction verified');

console.log(results);
