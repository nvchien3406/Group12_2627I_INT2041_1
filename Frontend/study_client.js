// Headless client thu thập nhật ký thực nghiệm HCI (5–10 người dùng), tính SUS (Brooke, 1986) và xuất CSV.

export const STUDY_TASKS = [
  {id: "T1_scroll", label: "T1 · Cuộn đọc tài liệu bằng 2 ngón", baselineLabel: "T1 · Cuộn đọc tài liệu (chuột)", core: true},
  {id: "T2_swipe", label: "T2 · Chuyển trang bằng quẹt tay", baselineLabel: "T2 · Chuyển trang (chuột / phím)", core: true},
  {id: "T3_highlight", label: "T3 · Đổi sang Highlight & tô 1 dòng", baselineLabel: "T3 · Mở Highlight & tô 1 dòng (chuột)", core: true},
  {id: "T4_voice", label: "T4 · Ra lệnh giọng nói / Tóm tắt AI", baselineLabel: "T4 · Ra lệnh giọng nói / Tóm tắt AI", core: true},
  {id: "T5_lock", label: "T5 · Khóa tay, vẫy thử 15s & Mở khóa", core: false},
  {id: "T6_midas_touch", label: "T6 · Chưa khóa: khua tay nói tự nhiên 45s", core: false, isMidasTest: true},
];

export function getTasksForCondition(condition = "gesture_calibrated") {
  const isBaseline = condition === "mouse_baseline";
  return STUDY_TASKS
    .filter(task => !isBaseline || task.core)
    .map(task => ({
      ...task,
      label: isBaseline && task.baselineLabel ? task.baselineLabel : task.label,
    }));
}

// Bộ 10 câu hỏi System Usability Scale (SUS — John Brooke, 1986) bản tiếng Việt chuẩn hóa.
export const SUS_QUESTIONS = [
  "1. Tôi nghĩ mình sẽ muốn sử dụng hệ thống này thường xuyên.",
  "2. Tôi thấy hệ thống này phức tạp một cách không cần thiết.",
  "3. Tôi thấy hệ thống này dễ sử dụng.",
  "4. Tôi nghĩ mình cần người hỗ trợ kỹ thuật mới dùng được hệ thống này.",
  "5. Tôi thấy các chức năng của hệ thống được kết hợp với nhau rất hợp lý.",
  "6. Tôi thấy hệ thống có quá nhiều điểm thiếu nhất quán.",
  "7. Tôi nghĩ đa số mọi người sẽ học cách dùng hệ thống này rất nhanh.",
  "8. Tôi thấy hệ thống khá cồng kềnh / bất tiện khi sử dụng.",
  "9. Tôi cảm thấy tự tin khi sử dụng hệ thống này.",
  "10. Tôi phải học rất nhiều thứ trước khi bắt đầu dùng được hệ thống.",
];

export function computeSusScore(answers) {
  if (!Array.isArray(answers) || answers.length !== 10) return null;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const val = Number(answers[i]);
    if (!Number.isInteger(val) || val < 1 || val > 5) return null;
    sum += i % 2 === 0 ? (val - 1) : (5 - val);
  }
  return Math.round(sum * 2.5 * 10) / 10;
}

const MIDAS_MONITORED_EVENTS = new Set([
  "gesture",
  "mode_switch",
  "lock",
  "unlock",
  "highlight",
  "sticky_note",
  "scroll",
]);

async function parseJsonOrThrow(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const detail = data?.detail;
    const msg = typeof detail === "string"
      ? detail
      : Array.isArray(detail) && detail[0]?.msg
        ? detail[0].msg
        : `Yêu cầu thất bại (HTTP ${response.status}).`;
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  return data;
}

export class StudyClient {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.session = null;
    this.sessionId = null;
    this.condition = "gesture_calibrated";
    this.tasks = getTasksForCondition(this.condition);
    this.startedAtMs = 0;
    this.pausedAtMs = 0;
    this.accumulatedPausedMs = 0;
    this.activeTask = null;
    this.completedTasks = new Set();
    this.failedTasks = new Set();
    this.totalTasks = this.tasks.length;
    this.counters = this._emptyCounters();
    this.queue = [];
    this.flushTimer = null;
    this.flushing = false;
    this._lastMidasScrollAt = 0;
  }

  _emptyCounters() {
    return {
      events: 0,
      gestures: 0,
      voice: 0,
      voiceMiss: 0,
      highlights: 0,
      undos: 0,
      autoErrors: 0,
      observedErrors: 0,
      falseTriggers: 0,
    };
  }

  get active() {
    return this.sessionId != null;
  }

  get isMidasTouchActive() {
    return this.active && this.activeTask === "T6_midas_touch";
  }

  get totalErrors() {
    return this.counters.autoErrors + this.counters.observedErrors + this.counters.falseTriggers;
  }

  elapsedMs() {
    if (!this.active) return 0;
    const now = this.pausedAtMs > 0 ? this.pausedAtMs : Date.now();
    return Math.max(0, Math.round(now - this.startedAtMs - this.accumulatedPausedMs));
  }

  pauseTimer() {
    if (!this.active || this.pausedAtMs > 0) return false;
    this.pausedAtMs = Date.now();
    this.onChange();
    return true;
  }

  resumeTimer() {
    if (!this.active || this.pausedAtMs <= 0) return false;
    this.accumulatedPausedMs += Math.max(0, Date.now() - this.pausedAtMs);
    this.pausedAtMs = 0;
    this.onChange();
    return true;
  }

  async listSessions() {
    const resp = await fetch("/api/study/sessions", {credentials: "same-origin", cache: "no-store"});
    const data = await parseJsonOrThrow(resp);
    return data?.sessions || [];
  }

  async start({participantId, condition = "gesture_calibrated", consentConfirmed = true, notes = ""} = {}) {
    if (this.active) await this.flush();
    const resp = await fetch("/api/study/sessions", {
      method: "POST",
      credentials: "same-origin",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        participant_id: String(participantId || "").trim(),
        condition,
        consent_confirmed: Boolean(consentConfirmed),
        notes: String(notes || "").trim(),
      }),
    });
    const session = await parseJsonOrThrow(resp);
    this.session = session;
    this.sessionId = session.id;
    this.condition = condition;
    this.tasks = getTasksForCondition(condition);
    this.totalTasks = this.tasks.length;
    this.startedAtMs = Date.now();
    this.pausedAtMs = 0;
    this.accumulatedPausedMs = 0;
    this.activeTask = null;
    this.completedTasks = new Set();
    this.failedTasks = new Set();
    this.counters = this._emptyCounters();
    this.queue = [];
    this._lastMidasScrollAt = 0;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.onChange();
    return session;
  }

  logEvent(eventType, data = {}) {
    if (!this.active) return false;
    let finalType = eventType;
    let finalDetail = data.detail ?? "";

    // Khi đang ở bài đo Midas Touch (T6), mọi thao tác tay tự kích hoạt là lỗi nhận nhầm 100%.
    if (this.isMidasTouchActive && MIDAS_MONITORED_EVENTS.has(eventType)) {
      if (eventType === "scroll") {
        const now = Date.now();
        if (now - this._lastMidasScrollAt < 1500) return false;
        this._lastMidasScrollAt = now;
      }
      finalType = "false_trigger";
      finalDetail = finalDetail
        ? `Nhận nhầm khi khua tay: ${finalDetail}`
        : `Nhận nhầm khi khua tay: ${eventType}`;
    }

    const entry = {
      ts: Date.now() / 1000,
      elapsed_ms: this.elapsedMs(),
      event_type: finalType,
      task_name: data.task_name ?? this.activeTask ?? "",
      latency_ms: data.latency_ms ?? null,
      fps: data.fps ?? null,
      processing_ms: data.processing_ms ?? null,
      gain_multiplier: data.gain_multiplier ?? null,
      detail: finalDetail,
    };
    this.queue.push(entry);
    this.counters.events += 1;
    if (finalType === "gesture") this.counters.gestures += 1;
    else if (finalType === "voice") this.counters.voice += 1;
    else if (finalType === "voice_miss") {
      this.counters.voiceMiss += 1;
      this.counters.autoErrors += 1;
    } else if (finalType === "highlight" || finalType === "sticky_note") this.counters.highlights += 1;
    else if (finalType === "undo") this.counters.undos += 1;
    else if (finalType === "auto_error") this.counters.autoErrors += 1;
    else if (finalType === "observed_error" || finalType === "error") this.counters.observedErrors += 1;
    else if (finalType === "false_trigger") this.counters.falseTriggers += 1;
    this.onChange();

    if (this.queue.length >= 12) {
      void this.flush();
    } else if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flush();
      }, 1500);
    }
    return true;
  }

  startTask(taskId) {
    if (!this.active || !taskId) return false;
    this.activeTask = String(taskId);
    this._lastMidasScrollAt = 0;
    this.logEvent("task_start", {task_name: this.activeTask, detail: `Bắt đầu ${this.activeTask}`});
    return true;
  }

  completeTask(taskId = this.activeTask) {
    if (!this.active || !taskId) return false;
    const clean = String(taskId);
    this.failedTasks.delete(clean);
    this.completedTasks.add(clean);
    this.logEvent("task_end", {task_name: clean, detail: `Hoàn thành ${clean}`});
    if (this.activeTask === clean) this.activeTask = null;
    this.onChange();
    return true;
  }

  failTask(taskId = this.activeTask) {
    if (!this.active || !taskId) return false;
    const clean = String(taskId);
    this.completedTasks.delete(clean);
    this.failedTasks.add(clean);
    this.logEvent("task_fail", {task_name: clean, detail: `Không đạt / Bỏ qua ${clean}`});
    if (this.activeTask === clean) this.activeTask = null;
    this.onChange();
    return true;
  }

  _nextPendingTaskId(fallbackId) {
    const nextTask = this.tasks.find(t => !this.completedTasks.has(t.id) && !this.failedTasks.has(t.id));
    return nextTask ? nextTask.id : fallbackId;
  }

  toggleOrAdvanceTask(selectedTaskId) {
    const firstId = this.tasks[0]?.id || STUDY_TASKS[0].id;
    if (!this.active) return {action: "inactive", taskId: null, nextTaskId: selectedTaskId || firstId};
    if (this.activeTask) {
      const doneId = this.activeTask;
      this.completeTask(doneId);
      return {action: "completed", taskId: doneId, nextTaskId: this._nextPendingTaskId(doneId)};
    }
    const targetId = selectedTaskId || firstId;
    this.startTask(targetId);
    return {action: "started", taskId: targetId, nextTaskId: targetId};
  }

  failActiveTask(selectedTaskId) {
    const firstId = this.tasks[0]?.id || STUDY_TASKS[0].id;
    if (!this.active) return {action: "inactive", taskId: null, nextTaskId: selectedTaskId || firstId};
    const targetId = this.activeTask || selectedTaskId || firstId;
    if (!targetId) return {action: "inactive", taskId: null, nextTaskId: firstId};
    this.failTask(targetId);
    return {action: "failed", taskId: targetId, nextTaskId: this._nextPendingTaskId(targetId)};
  }

  logObservedError(detail = "Lỗi quan sát: cử chỉ bỏ sót hoặc sai ý định") {
    return this.logEvent("observed_error", {detail});
  }

  logAutoError(detail = "Lỗi hệ thống tự ghi nhận") {
    return this.logEvent("auto_error", {detail});
  }

  logVoiceMiss(detail = "Giọng nói không khớp lệnh") {
    return this.logEvent("voice_miss", {detail});
  }

  logError(detail = "Thao tác lỗi / nhận nhầm") {
    return this.logObservedError(detail);
  }

  async flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.active || !this.queue.length || this.flushing) return 0;
    const studyId = this.sessionId;
    const batch = this.queue.splice(0, 200);
    this.flushing = true;
    try {
      const resp = await fetch(`/api/study/sessions/${studyId}/events`, {
        method: "POST",
        credentials: "same-origin",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({events: batch}),
      });
      await parseJsonOrThrow(resp);
      return batch.length;
    } catch (err) {
      if (this.sessionId === studyId && err?.status !== 404) {
        this.queue.unshift(...batch);
      }
      return 0;
    } finally {
      this.flushing = false;
      if (this.active && this.queue.length && !this.flushTimer) {
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          void this.flush();
        }, 1500);
      }
    }
  }

  async finish({susScore = null, susAnswers = null, fatigueScore = null, notes = ""} = {}) {
    if (!this.active) return null;
    this.pauseTimer();
    const studyId = this.sessionId;
    if (this.activeTask) this.completeTask(this.activeTask);
    const activeDurationSec = Number((this.elapsedMs() / 1000).toFixed(2));
    await this.flush();
    const payload = {
      completed_tasks: this.completedTasks.size,
      total_tasks: this.totalTasks,
      active_duration_sec: activeDurationSec,
      notes: String(notes || "").trim(),
    };
    if (Array.isArray(susAnswers) && susAnswers.length === 10) {
      payload.sus_answers = susAnswers.map(Number);
      const computed = computeSusScore(payload.sus_answers);
      if (computed != null) payload.sus_score = computed;
    } else if (susScore !== null && susScore !== "" && Number.isFinite(Number(susScore))) {
      payload.sus_score = Number(susScore);
    }
    const parsedFatigue = fatigueScore !== null && fatigueScore !== "" ? Number(fatigueScore) : null;
    if (Number.isInteger(parsedFatigue) && parsedFatigue >= 1 && parsedFatigue <= 5) {
      payload.fatigue_score = parsedFatigue;
    }
    const resp = await fetch(`/api/study/sessions/${studyId}/finish`, {
      method: "POST",
      credentials: "same-origin",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload),
    });
    const summary = await parseJsonOrThrow(resp);
    this.session = null;
    this.sessionId = null;
    this.condition = "gesture_calibrated";
    this.tasks = getTasksForCondition(this.condition);
    this.totalTasks = this.tasks.length;
    this.startedAtMs = 0;
    this.pausedAtMs = 0;
    this.accumulatedPausedMs = 0;
    this.activeTask = null;
    this.completedTasks = new Set();
    this.failedTasks = new Set();
    this.counters = this._emptyCounters();
    this.queue = [];
    this._lastMidasScrollAt = 0;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.onChange();
    return summary;
  }

  async deleteSession(studyId) {
    const resp = await fetch(`/api/study/sessions/${studyId}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    return parseJsonOrThrow(resp);
  }

  summaryCsvUrl() {
    return "/api/study/export.csv";
  }

  sessionCsvUrl(studyId) {
    return `/api/study/sessions/${studyId}/export.csv`;
  }
}
