"""Ghi nhật ký phiên thực nghiệm người dùng (Usability Study Telemetry), tính SUS và xuất CSV."""
import csv
from datetime import datetime
import io
import math
from fastapi import HTTPException
from .database import Database

VALID_CONDITIONS = ("gesture_calibrated", "gesture_default", "mouse_baseline")
CORE_TASK_IDS = (
    "T1_scroll",
    "T2_swipe",
    "T3_highlight",
    "T4_voice",
)
STANDARD_TASK_IDS = (
    *CORE_TASK_IDS,
    "T5_lock",
    "T6_midas_touch",
)
GESTURE_LATENCY_EVENTS = (
    "gesture",
    "scroll",
    "mode_switch",
    "lock",
    "unlock",
)
VALID_EVENT_TYPES = (
    "task_start",
    "task_end",
    "task_fail",
    "scroll",
    "gesture",
    "highlight",
    "sticky_note",
    "voice",
    "voice_miss",
    "lock",
    "unlock",
    "mode_switch",
    "undo",
    "calibrate",
    "adaptive_gain",
    "auto_error",
    "observed_error",
    "false_trigger",
    "error",
    "camera_sample",
)
MAX_BATCH_EVENTS = 200
MAX_TEXT_LEN = 240

SUS_QUESTION_LABELS = (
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
)


def compute_sus_score(answers: list[int]) -> float:
    """Tính điểm System Usability Scale (Brooke, 1986) từ 10 câu trả lời thang 1..5."""
    if not isinstance(answers, list) or len(answers) != 10:
        raise HTTPException(400, "sus_answers phải gồm đúng 10 câu trả lời (1..5).")
    clean: list[int] = []
    for idx, raw in enumerate(answers):
        if isinstance(raw, bool) or not isinstance(raw, int) or not (1 <= raw <= 5):
            raise HTTPException(400, f"Câu SUS số {idx + 1} phải là số nguyên từ 1 đến 5.")
        clean.append(raw)
    raw_sum = sum((val - 1) if idx % 2 == 0 else (5 - val) for idx, val in enumerate(clean))
    return round(raw_sum * 2.5, 2)


def _clean_opt_float(raw: object, name: str, *, non_negative: bool = True) -> float | None:
    if raw is None:
        return None
    if isinstance(raw, bool):
        raise HTTPException(400, f"{name} phải là số thực hợp lệ.")
    try:
        val = float(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(400, f"{name} phải là số thực hợp lệ.") from exc
    if not math.isfinite(val) or (non_negative and val < 0):
        raise HTTPException(400, f"{name} không hợp lệ.")
    return round(val, 3)


def _compute_session_metrics(session: dict, events: list[dict]) -> dict:
    active_sec = session.get("active_duration_sec")
    if active_sec is not None:
        duration_sec = round(max(0.0, float(active_sec)), 2)
    else:
        ended_at = session["ended_at"]
        started_at = session["started_at"]
        duration_sec = round(max(0.0, ended_at - started_at), 2) if ended_at is not None else None
        if duration_sec is None and events:
            max_elapsed = max((float(e["elapsed_ms"] or 0.0) for e in events), default=0.0)
            duration_sec = round(max_elapsed / 1000.0, 2)

    counts = {
        "gesture": 0,
        "voice": 0,
        "voice_miss": 0,
        "highlight": 0,
        "sticky_note": 0,
        "undo": 0,
        "lock": 0,
        "mode_switch": 0,
        "adaptive_gain": 0,
        "auto_error": 0,
        "observed_error": 0,
        "false_trigger": 0,
    }
    fps_vals: list[float] = []
    proc_vals: list[float] = []
    gesture_lat_vals: list[float] = []
    voice_lat_vals: list[float] = []
    final_gain: float | None = None
    task_starts_ms: dict[str, float] = {}
    task_totals_ms: dict[str, float] = {}
    failed_task_names: set[str] = set()
    observed_error_entries: list[str] = []

    for ev in events:
        etype = ev["event_type"]
        elapsed = float(ev["elapsed_ms"] or 0.0)
        tname = str(ev.get("task_name") or "").strip()

        if etype == "task_start" and tname:
            task_starts_ms[tname] = elapsed
        elif etype == "task_end" and tname:
            if tname in task_starts_ms:
                task_totals_ms[tname] = task_totals_ms.get(tname, 0.0) + max(0.0, elapsed - task_starts_ms.pop(tname))
            failed_task_names.discard(tname)
        elif etype == "task_fail" and tname:
            if tname in task_starts_ms:
                task_totals_ms[tname] = task_totals_ms.get(tname, 0.0) + max(0.0, elapsed - task_starts_ms.pop(tname))
            failed_task_names.add(tname)

        if etype in ("auto_error", "voice_miss"):
            counts["auto_error"] += 1
            if etype == "voice_miss":
                counts["voice_miss"] += 1
        elif etype in ("observed_error", "error"):
            counts["observed_error"] += 1
            sec_str = f"{elapsed / 1000.0:.1f}s"
            task_tag = f" | {tname}" if tname else ""
            detail_txt = str(ev.get("detail") or "Lỗi quan sát").strip()
            observed_error_entries.append(f"[{sec_str}{task_tag}] {detail_txt}")
        elif etype in counts:
            counts[etype] += 1

        if ev["fps"] is not None and float(ev["fps"]) > 0:
            fps_vals.append(float(ev["fps"]))
        if ev["processing_ms"] is not None and float(ev["processing_ms"]) > 0:
            proc_vals.append(float(ev["processing_ms"]))
        if ev["latency_ms"] is not None and float(ev["latency_ms"]) >= 0:
            lat = float(ev["latency_ms"])
            if etype in GESTURE_LATENCY_EVENTS:
                gesture_lat_vals.append(lat)
            elif etype == "voice":
                voice_lat_vals.append(lat)
        if ev["gain_multiplier"] is not None:
            final_gain = round(float(ev["gain_multiplier"]), 3)

    lat_sorted = sorted(gesture_lat_vals)
    p95_gesture_lat = None
    if lat_sorted:
        idx = min(len(lat_sorted) - 1, max(0, math.ceil(0.95 * len(lat_sorted)) - 1))
        p95_gesture_lat = round(lat_sorted[idx], 2)
    avg_gesture_lat = round(sum(gesture_lat_vals) / len(gesture_lat_vals), 2) if gesture_lat_vals else None
    avg_voice_stt_ms = round(sum(voice_lat_vals) / len(voice_lat_vals), 2) if voice_lat_vals else None

    total_tasks = int(session["total_tasks"] or 0)
    completed_tasks = int(session["completed_tasks"] or 0)
    failed_tasks = len(failed_task_names)
    completion_rate = round((completed_tasks / total_tasks) * 100.0, 1) if total_tasks > 0 else None

    voice_total = counts["voice"] + counts["voice_miss"]
    voice_success_rate = round((counts["voice"] / voice_total) * 100.0, 1) if voice_total > 0 else None

    # Chỉ tính tỷ lệ thành công trên lệnh chủ đích (tách riêng bài test nhận nhầm T6).
    highlight_total = counts["highlight"] + counts["sticky_note"]
    success_ops = counts["gesture"] + counts["voice"] + highlight_total + counts["lock"] + counts["mode_switch"]
    interaction_denom = success_ops + counts["observed_error"] + counts["voice_miss"] + counts["undo"]
    interaction_success_rate = (
        round((success_ops / interaction_denom) * 100.0, 1) if interaction_denom > 0 else None
    )

    total_errors = counts["auto_error"] + counts["observed_error"] + counts["false_trigger"]
    task_durations = {k: round(v / 1000.0, 2) for k, v in task_totals_ms.items()}
    per_task_cols = {
        f"t{i}_sec": task_durations.get(task_id)
        for i, task_id in enumerate(STANDARD_TASK_IDS, start=1)
    }
    core_vals = [task_durations[tid] for tid in CORE_TASK_IDS if tid in task_durations]
    core_duration_sec = round(sum(core_vals), 2) if core_vals else None
    t6_sec = per_task_cols.get("t6_sec")
    false_triggers_per_min = (
        round(counts["false_trigger"] / (t6_sec / 60.0), 2)
        if t6_sec is not None and t6_sec > 0
        else None
    )

    return {
        **session,
        "duration_sec": duration_sec,
        "core_duration_sec": core_duration_sec,
        "failed_tasks": failed_tasks,
        "event_count": len(events),
        "gesture_count": counts["gesture"],
        "voice_count": counts["voice"],
        "voice_miss_count": counts["voice_miss"],
        "voice_success_rate_pct": voice_success_rate,
        "highlight_count": highlight_total,
        "undo_count": counts["undo"],
        "auto_error_count": counts["auto_error"],
        "observed_error_count": counts["observed_error"],
        "observed_error_details": "; ".join(observed_error_entries),
        "false_trigger_count": counts["false_trigger"],
        "false_triggers_per_min": false_triggers_per_min,
        "error_count": total_errors,
        "interaction_success_rate_pct": interaction_success_rate,
        "lock_count": counts["lock"],
        "mode_switch_count": counts["mode_switch"],
        "adaptive_updates": counts["adaptive_gain"],
        "final_gain": final_gain,
        "avg_fps": round(sum(fps_vals) / len(fps_vals), 2) if fps_vals else None,
        "avg_processing_ms": round(sum(proc_vals) / len(proc_vals), 2) if proc_vals else None,
        "avg_gesture_latency_ms": avg_gesture_lat,
        "p95_gesture_latency_ms": p95_gesture_lat,
        "avg_voice_stt_ms": avg_voice_stt_ms,
        "avg_latency_ms": avg_gesture_lat,
        "p95_latency_ms": p95_gesture_lat,
        "completion_rate": completion_rate,
        "task_durations": task_durations,
        **per_task_cols,
    }


class StudyService:
    """Quản lý phiên thử nghiệm HCI 5–10 người dùng và xuất dữ liệu CSV cho báo cáo."""

    def __init__(self, db: Database):
        self.db = db

    def start_session(
        self,
        participant_id: str,
        condition: str = "gesture_calibrated",
        user_id: int | None = None,
        notes: str = "",
        consent_confirmed: bool = True,
    ) -> dict:
        clean_pid = (participant_id or "").strip()[:64]
        if not clean_pid:
            raise HTTPException(400, "Mã người tham gia (participant_id) không được để trống.")
        if not consent_confirmed:
            raise HTTPException(400, "Cần xác nhận người thử đồng ý tham gia ẩn danh (Informed Consent).")
        clean_cond = (condition or "gesture_calibrated").strip()
        if clean_cond not in VALID_CONDITIONS:
            raise HTTPException(400, f"condition chỉ nhận: {', '.join(VALID_CONDITIONS)}.")
        clean_notes = (notes or "").strip()[:MAX_TEXT_LEN]
        session = self.db.create_study_session(
            clean_pid,
            clean_cond,
            user_id=user_id,
            notes=clean_notes,
            consent_confirmed=True,
        )
        return _compute_session_metrics(session, [])

    def record_events(self, study_id: int, events: list[dict]) -> dict:
        session = self.db.get_study_session(study_id)
        if session is None:
            raise HTTPException(404, "Không tìm thấy phiên đánh giá.")
        if not isinstance(events, list) or not (1 <= len(events) <= MAX_BATCH_EVENTS):
            raise HTTPException(400, f"events phải chứa từ 1 đến {MAX_BATCH_EVENTS} sự kiện.")

        clean_events: list[dict] = []
        for ev in events:
            if not isinstance(ev, dict):
                raise HTTPException(400, "Mỗi sự kiện phải là đối tượng JSON.")
            etype = str(ev.get("event_type") or "").strip()
            if etype not in VALID_EVENT_TYPES:
                raise HTTPException(400, f"event_type không hợp lệ: {etype!r}.")
            clean_events.append(
                {
                    "ts": _clean_opt_float(ev.get("ts"), "ts"),
                    "elapsed_ms": _clean_opt_float(ev.get("elapsed_ms", 0.0), "elapsed_ms") or 0.0,
                    "event_type": etype,
                    "task_name": str(ev.get("task_name") or "").strip()[:120],
                    "latency_ms": _clean_opt_float(ev.get("latency_ms"), "latency_ms"),
                    "fps": _clean_opt_float(ev.get("fps"), "fps"),
                    "processing_ms": _clean_opt_float(ev.get("processing_ms"), "processing_ms"),
                    "gain_multiplier": _clean_opt_float(ev.get("gain_multiplier"), "gain_multiplier"),
                    "detail": str(ev.get("detail") or "").strip()[:MAX_TEXT_LEN],
                }
            )
        inserted = self.db.add_study_events(study_id, clean_events)
        return {"ok": True, "study_id": study_id, "recorded": inserted}

    def finish_session(
        self,
        study_id: int,
        completed_tasks: int | None = None,
        total_tasks: int | None = None,
        sus_score: float | None = None,
        sus_answers: list[int] | None = None,
        active_duration_sec: float | None = None,
        fatigue_score: int | None = None,
        notes: str | None = None,
    ) -> dict:
        clean_answers = None
        if sus_answers is not None:
            sus_score = compute_sus_score(sus_answers)
            clean_answers = [int(v) for v in sus_answers]
        elif sus_score is not None:
            sus_val = _clean_opt_float(sus_score, "sus_score")
            if sus_val is None or not (0.0 <= sus_val <= 100.0):
                raise HTTPException(400, "Điểm SUS phải nằm trong khoảng [0, 100].")
            sus_score = round(sus_val, 2)

        clean_fatigue: int | None = None
        if fatigue_score is not None:
            if isinstance(fatigue_score, bool) or not isinstance(fatigue_score, int) or not (1 <= fatigue_score <= 5):
                raise HTTPException(400, "fatigue_score phải là số nguyên từ 1 đến 5.")
            clean_fatigue = fatigue_score

        clean_active_sec = _clean_opt_float(active_duration_sec, "active_duration_sec")
        if completed_tasks is not None and completed_tasks < 0:
            raise HTTPException(400, "completed_tasks phải >= 0.")
        if total_tasks is not None and total_tasks < 0:
            raise HTTPException(400, "total_tasks phải >= 0.")
        clean_notes = notes.strip()[:MAX_TEXT_LEN] if notes is not None else None
        session = self.db.finish_study_session(
            study_id,
            completed_tasks=completed_tasks,
            total_tasks=total_tasks,
            sus_score=sus_score,
            sus_answers=clean_answers,
            active_duration_sec=clean_active_sec,
            fatigue_score=clean_fatigue,
            notes=clean_notes,
        )
        if session is None:
            raise HTTPException(404, "Không tìm thấy phiên đánh giá.")
        events = self.db.list_study_events(study_id)
        return _compute_session_metrics(session, events)

    def get_session_summary(self, study_id: int) -> dict:
        session = self.db.get_study_session(study_id)
        if session is None:
            raise HTTPException(404, "Không tìm thấy phiên đánh giá.")
        events = self.db.list_study_events(study_id)
        return _compute_session_metrics(session, events)

    def list_sessions(self) -> list[dict]:
        sessions = self.db.list_study_sessions()
        return [_compute_session_metrics(s, self.db.list_study_events(s["id"])) for s in sessions]

    def delete_session(self, study_id: int) -> dict:
        deleted = self.db.delete_study_session(study_id)
        if not deleted:
            raise HTTPException(404, "Không tìm thấy phiên đánh giá.")
        return {"deleted": True, "study_id": study_id}

    def export_summary_csv(self) -> str:
        """Xuất bảng tổng hợp các phiên thực nghiệm dạng CSV (UTF-8 BOM cho Excel)."""
        buf = io.StringIO(newline="")
        buf.write("\ufeff")
        writer = csv.writer(buf)
        writer.writerow(
            [
                "session_id",
                "participant_id",
                "condition",
                "consent_confirmed",
                "started_at_iso",
                "duration_sec",
                "core_duration_sec",
                "completed_tasks",
                "failed_tasks",
                "total_tasks",
                "completion_rate_pct",
                "sus_score",
                "fatigue_score",
                "observed_error_count",
                "notes",
                *(f"sus_q{i}" for i in range(1, 11)),
                "observed_error_details",
                "event_count",
                "gesture_count",
                "voice_count",
                "voice_miss_count",
                "voice_success_rate_pct",
                "highlight_count",
                "undo_count",
                "auto_error_count",
                "false_trigger_count",
                "false_triggers_per_min",
                "error_count",
                "interaction_success_rate_pct",
                "lock_count",
                "adaptive_updates",
                "final_gain",
                "avg_fps",
                "avg_processing_ms",
                "avg_gesture_latency_ms",
                "p95_gesture_latency_ms",
                "avg_voice_stt_ms",
                "t1_sec",
                "t2_sec",
                "t3_sec",
                "t4_sec",
                "t5_sec",
                "t6_sec",
            ]
        )
        for row in self.list_sessions():
            started_iso = datetime.fromtimestamp(row["started_at"]).isoformat(timespec="seconds")
            opt = lambda val: val if val is not None else ""
            raw_sus = row.get("sus_answers")
            sus_cols = (
                [raw_sus[i] if i < len(raw_sus) else "" for i in range(10)]
                if isinstance(raw_sus, list)
                else [""] * 10
            )
            writer.writerow(
                [
                    row["id"],
                    row["participant_id"],
                    row["condition"],
                    1 if row.get("consent_confirmed", True) else 0,
                    started_iso,
                    opt(row["duration_sec"]),
                    opt(row["core_duration_sec"]),
                    row["completed_tasks"],
                    row["failed_tasks"],
                    row["total_tasks"],
                    opt(row["completion_rate"]),
                    opt(row["sus_score"]),
                    opt(row["fatigue_score"]),
                    row["observed_error_count"],
                    row["notes"],
                    *sus_cols,
                    row.get("observed_error_details", ""),
                    row["event_count"],
                    row["gesture_count"],
                    row["voice_count"],
                    row["voice_miss_count"],
                    opt(row["voice_success_rate_pct"]),
                    row["highlight_count"],
                    row["undo_count"],
                    row["auto_error_count"],
                    row["false_trigger_count"],
                    opt(row["false_triggers_per_min"]),
                    row["error_count"],
                    opt(row["interaction_success_rate_pct"]),
                    row["lock_count"],
                    row["adaptive_updates"],
                    opt(row["final_gain"]),
                    opt(row["avg_fps"]),
                    opt(row["avg_processing_ms"]),
                    opt(row["avg_gesture_latency_ms"]),
                    opt(row["p95_gesture_latency_ms"]),
                    opt(row["avg_voice_stt_ms"]),
                    opt(row["t1_sec"]),
                    opt(row["t2_sec"]),
                    opt(row["t3_sec"]),
                    opt(row["t4_sec"]),
                    opt(row["t5_sec"]),
                    opt(row["t6_sec"]),
                ]
            )
        return buf.getvalue()

    def export_session_events_csv(self, study_id: int) -> str:
        """Xuất báo cáo chi tiết 1 phiên (Tổng hợp + Chi tiết 10 câu SUS + Lỗi quan sát + Nhật ký sự kiện)."""
        session = self.db.get_study_session(study_id)
        if session is None:
            raise HTTPException(404, "Không tìm thấy phiên đánh giá.")
        events = self.db.list_study_events(study_id)
        metrics = _compute_session_metrics(session, events)
        opt = lambda val: val if val is not None else ""

        buf = io.StringIO(newline="")
        buf.write("\ufeff")
        writer = csv.writer(buf)

        # 1. Tóm tắt dễ đọc ngay đầu file cho báo cáo
        writer.writerow(["=== TỔNG HỢP PHIÊN ĐÁNH GIÁ ==="])
        writer.writerow(["Chỉ số", "Giá trị", "Giải thích nhanh"])
        writer.writerow(["Mã phiên (session_id)", study_id, "Số thứ tự phiên trong cơ sở dữ liệu"])
        writer.writerow(["Người thử (participant_id)", session["participant_id"], "Mã ẩn danh người tham gia (P01..P10)"])
        writer.writerow(["Điều kiện thử (condition)", session["condition"], "Chế độ cử chỉ hay chuột/phím baseline"])
        writer.writerow(["Thời gian đo hoạt động (giây)", opt(metrics["duration_sec"]), "Tổng thời gian người thử thao tác (không tính lúc điền SUS)"])
        writer.writerow(["Tác vụ hoàn thành", f"{metrics['completed_tasks']}/{metrics['total_tasks']}", "Số tác vụ đạt yêu cầu trên tổng số tác vụ"])
        writer.writerow(["Điểm SUS (0-100)", opt(metrics["sus_score"]), "Điểm khả năng sử dụng chuẩn Brooke (1986), >= 68 là tốt"])
        writer.writerow(["Mức mỏi tay (1-5)", opt(metrics["fatigue_score"]), "1 = rất thoải mái, 5 = rất mỏi tay (Gorilla Arm)"])
        writer.writerow(["Số lỗi quan sát (Alt+E)", metrics["observed_error_count"], "Số lần người đo bấm ghi lỗi khi thấy cử chỉ bỏ sót/nhầm"])
        writer.writerow(["Số lỗi tự động hệ thống", metrics["auto_error_count"], "Lỗi giọng nói không khớp hoặc lỗi kỹ thuật tự ghi"])
        writer.writerow(["Số lần nhận nhầm (T6)", metrics["false_trigger_count"], "Số lần tự nhảy/cuộn ngoài ý muốn trong bài test chống chạm nhầm"])
        writer.writerow(["FPS trung bình", opt(metrics["avg_fps"]), "Tốc độ khung hình xử lý webcam trung bình"])
        writer.writerow(["Độ trễ cử chỉ trung bình (ms)", opt(metrics["avg_gesture_latency_ms"]), "Độ trễ từ lúc AI phát cử chỉ tới khi giao diện phản hồi"])
        writer.writerow(["Nhận xét ngắn", session.get("notes") or "", "Ghi chú định tính của người thử"])
        writer.writerow([])

        # 2. Chi tiết phiếu trả lời 10 câu hỏi SUS
        writer.writerow(["=== CHI TIẾT PHIẾU TRẢ LỜI SUS (10 CÂU) ==="])
        raw_sus = session.get("sus_answers")
        if isinstance(raw_sus, list) and len(raw_sus) == 10:
            writer.writerow(["Câu", "Nội dung câu hỏi SUS", "Điểm người thử chọn (1-5)", "Điểm quy đổi (0-4)"])
            for idx, label in enumerate(SUS_QUESTION_LABELS):
                val = int(raw_sus[idx])
                contrib = (val - 1) if idx % 2 == 0 else (5 - val)
                writer.writerow([f"Q{idx + 1}", label, val, contrib])
        else:
            writer.writerow(["Trạng thái", "Phiên này chưa điền phiếu SUS trong ứng dụng (bỏ qua hoặc dùng Google Form ngoài)."])
        writer.writerow([])

        # 3. Chi tiết các lỗi quan sát đã ghi trong phiên
        writer.writerow(["=== CHI TIẾT LỖI QUAN SÁT (BẤM GHI LỖI / ALT+E) ==="])
        obs_events = [ev for ev in events if ev["event_type"] in ("observed_error", "error")]
        if obs_events:
            writer.writerow(["STT", "Thời điểm (giây)", "Tác vụ đang đo", "Mô tả lỗi"])
            for idx, ev in enumerate(obs_events, start=1):
                writer.writerow([
                    idx,
                    round(float(ev["elapsed_ms"] or 0.0) / 1000.0, 2),
                    ev["task_name"] or "(Chưa chọn tác vụ)",
                    ev["detail"] or "Lỗi quan sát",
                ])
        else:
            writer.writerow(["Trạng thái", "Không có lỗi quan sát nào được ghi trong phiên này."])
        writer.writerow([])

        # 4. Dòng thời gian sự kiện kỹ thuật chi tiết (Raw Log)
        writer.writerow(["=== NHẬT KÝ SỰ KIỆN KỸ THUẬT CHI TIẾT (RAW LOG) ==="])
        writer.writerow(
            [
                "event_id",
                "session_id",
                "participant_id",
                "condition",
                "ts_iso",
                "elapsed_ms",
                "event_type",
                "task_name",
                "latency_ms",
                "fps",
                "processing_ms",
                "gain_multiplier",
                "detail",
            ]
        )
        for ev in events:
            ts_iso = datetime.fromtimestamp(ev["ts"]).isoformat(timespec="milliseconds")
            writer.writerow(
                [
                    ev["id"],
                    study_id,
                    session["participant_id"],
                    session["condition"],
                    ts_iso,
                    ev["elapsed_ms"],
                    ev["event_type"],
                    ev["task_name"],
                    ev["latency_ms"] if ev["latency_ms"] is not None else "",
                    ev["fps"] if ev["fps"] is not None else "",
                    ev["processing_ms"] if ev["processing_ms"] is not None else "",
                    ev["gain_multiplier"] if ev["gain_multiplier"] is not None else "",
                    ev["detail"],
                ]
            )
        return buf.getvalue()
