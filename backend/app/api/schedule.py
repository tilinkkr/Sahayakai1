"""
Study schedule API endpoints.
Creates teacher-friendly chapter schedules without requiring AI calls.
"""

from datetime import date, datetime, time, timedelta
import math
import logging
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.database.models import Chapter, Textbook
from app.models.schemas import (
    ScheduledChapter,
    ScheduleAiSuggestionRequest,
    ScheduleAiSuggestionResponse,
    StudyScheduleRequest,
    StudyScheduleResponse,
)
from app.services.ai_service import AIService, get_ai_service

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/schedule",
    tags=["Schedule"]
)

PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
DIFFICULTY_MULTIPLIER = {"easy": 0.9, "medium": 1.1, "hard": 1.4}
PRIORITY_MULTIPLIER = {"low": 0.9, "medium": 1.0, "high": 1.2}


def _normalize_datetime(value: Optional[datetime]) -> datetime:
    if value is None:
        return datetime.combine(datetime.now().date(), time.min)
    return datetime.combine(value.date(), time.min)


def _normalize_break_days(break_days: Optional[List[datetime]]) -> set[date]:
    return {
        break_day.date() if isinstance(break_day, datetime) else break_day
        for break_day in (break_days or [])
    }


def _is_study_day(day: datetime, include_weekends: bool, break_days: set[date]) -> bool:
    if day.date() in break_days:
        return False
    if not include_weekends and day.weekday() in {5, 6}:
        return False
    return True


def _next_study_day(day: datetime, include_weekends: bool, break_days: set[date]) -> datetime:
    current_day = _normalize_datetime(day)
    while not _is_study_day(current_day, include_weekends, break_days):
        current_day += timedelta(days=1)
    return current_day


def _previous_study_day(day: datetime, include_weekends: bool, break_days: set[date]) -> datetime:
    current_day = _normalize_datetime(day)
    while not _is_study_day(current_day, include_weekends, break_days):
        current_day -= timedelta(days=1)
    return current_day


def _advance_study_days(day: datetime, days_to_advance: int, include_weekends: bool, break_days: set[date]) -> datetime:
    current_day = _next_study_day(day, include_weekends, break_days)
    for _ in range(max(0, days_to_advance)):
        current_day += timedelta(days=1)
        current_day = _next_study_day(current_day, include_weekends, break_days)
    return current_day


def _retreat_study_days(day: datetime, days_to_retreat: int, include_weekends: bool, break_days: set[date]) -> datetime:
    current_day = _previous_study_day(day, include_weekends, break_days)
    for _ in range(max(0, days_to_retreat)):
        current_day -= timedelta(days=1)
        current_day = _previous_study_day(current_day, include_weekends, break_days)
    return current_day


def _count_study_days(start_day: datetime, end_day: datetime, include_weekends: bool, break_days: set[date]) -> int:
    current_day = _normalize_datetime(start_day)
    end_day = _normalize_datetime(end_day)
    total_days = 0

    while current_day <= end_day:
        if _is_study_day(current_day, include_weekends, break_days):
            total_days += 1
        current_day += timedelta(days=1)

    return total_days


def _round_half_hour(value: float) -> float:
    return round(max(0.5, value) * 2) / 2


def _normalize_priority(value: Optional[str]) -> str:
    normalized = (value or "medium").lower()
    return normalized if normalized in PRIORITY_ORDER else "medium"


def _normalize_difficulty(value: Optional[str]) -> str:
    normalized = (value or "medium").lower()
    if normalized == "high":
        normalized = "hard"
    return normalized if normalized in DIFFICULTY_MULTIPLIER else "medium"


def _estimate_hours_from_pages(page_count: int) -> float:
    if page_count <= 0:
        return 2.0
    base_hours = page_count * 0.45
    planning_buffer = 0.5 if page_count <= 4 else 1.0
    return _round_half_hour(max(1.5, base_hours + planning_buffer))


def _estimate_study_days(estimated_hours: float, study_hours_per_day: float, difficulty: str, priority: str) -> tuple[int, float]:
    difficulty_multiplier = DIFFICULTY_MULTIPLIER.get(difficulty, 1.0)
    priority_multiplier = PRIORITY_MULTIPLIER.get(priority, 1.0)
    adjusted_hours = max(0.5, estimated_hours) * difficulty_multiplier * priority_multiplier
    estimated_days = max(1, math.ceil(adjusted_hours / max(0.5, study_hours_per_day)))
    return estimated_days, adjusted_hours


def _build_study_tips(priority: str, difficulty: str, estimated_hours: float) -> List[str]:
    tips = [
        "Begin with a 10-minute oral recap from the previous class.",
        "End with three board points students can copy into notebooks."
    ]

    if priority == "high":
        tips.append("Keep one short revision slot within two study days of finishing this chapter.")
    elif difficulty == "hard":
        tips.append("Split into explain, practice, and recap blocks instead of one long class.")
    elif estimated_hours >= 4:
        tips.append("Add a midpoint checkpoint before moving to the next section.")
    else:
        tips.append("Use a five-question oral check before marking it complete.")

    return tips[:3]


def _prepare_request_chapters(request: StudyScheduleRequest, db: Session) -> List[dict]:
    prepared_chapters: List[dict] = []

    for index, chapter_item in enumerate(request.chapters):
        chapter_record = None
        if chapter_item.chapter_id:
            chapter_record = db.query(Chapter).filter(Chapter.id == chapter_item.chapter_id).first()

        page_count = 0
        if chapter_record:
            page_count = max(1, chapter_record.end_page - chapter_record.start_page + 1)
        elif getattr(chapter_item, "estimated_hours", None):
            page_count = max(1, int(float(chapter_item.estimated_hours) / 0.45))

        estimated_hours = chapter_item.estimated_hours or _estimate_hours_from_pages(page_count)
        difficulty = _normalize_difficulty(chapter_item.difficulty)
        priority = _normalize_priority(chapter_item.priority)

        prepared_chapters.append({
            "sequence": getattr(chapter_record, "chapter_number", None) or index + 1,
            "chapter_name": chapter_record.title if chapter_record else chapter_item.chapter_name,
            "chapter_id": chapter_item.chapter_id,
            "estimated_hours": estimated_hours,
            "difficulty": difficulty,
            "priority": priority,
            "requested_target_date": _normalize_datetime(chapter_item.target_completion_date) if chapter_item.target_completion_date else None,
        })

    return sorted(prepared_chapters, key=lambda chapter: chapter["sequence"])


def _prepare_textbook_chapters(chapters: List[Chapter], study_hours_per_day: float) -> List[dict]:
    prepared_chapters: List[dict] = []

    for chapter in chapters:
        page_count = max(1, chapter.end_page - chapter.start_page + 1)
        priority = "high" if chapter.chapter_number in {1, len(chapters)} else "medium"
        difficulty = "hard" if page_count >= 15 else "medium"

        prepared_chapters.append({
            "sequence": chapter.chapter_number,
            "chapter_name": chapter.title,
            "chapter_id": chapter.id,
            "estimated_hours": _estimate_hours_from_pages(page_count) or max(1.5, study_hours_per_day),
            "difficulty": difficulty,
            "priority": priority,
            "requested_target_date": None,
        })

    return prepared_chapters


def _build_schedule(
    chapters: List[dict],
    start_date: datetime,
    study_hours_per_day: float,
    include_weekends: bool,
    break_days: set[date],
    auto_schedule: bool,
) -> tuple[List[ScheduledChapter], List[str]]:
    scheduled_chapters: List[ScheduledChapter] = []
    conflicts: List[str] = []
    current_start = _next_study_day(start_date, include_weekends, break_days)

    ordered_chapters = chapters if auto_schedule else sorted(
        chapters,
        key=lambda chapter: (
            chapter["requested_target_date"] or datetime.max,
            PRIORITY_ORDER.get(chapter["priority"], 1),
            chapter["sequence"],
        )
    )

    for chapter in ordered_chapters:
        estimated_study_days, adjusted_hours = _estimate_study_days(
            chapter["estimated_hours"],
            study_hours_per_day,
            chapter["difficulty"],
            chapter["priority"],
        )

        if auto_schedule or chapter["requested_target_date"] is None:
            suggested_start = current_start
            target_completion = _advance_study_days(
                suggested_start,
                estimated_study_days - 1,
                include_weekends,
                break_days,
            )
        else:
            requested_target = _previous_study_day(
                chapter["requested_target_date"],
                include_weekends,
                break_days,
            )
            latest_safe_start = _retreat_study_days(
                requested_target,
                estimated_study_days - 1,
                include_weekends,
                break_days,
            )

            if latest_safe_start < current_start:
                suggested_start = current_start
                target_completion = _advance_study_days(
                    suggested_start,
                    estimated_study_days - 1,
                    include_weekends,
                    break_days,
                )
                conflicts.append(
                    f"{chapter['chapter_name']} needs {estimated_study_days} study days and will finish on "
                    f"{target_completion.strftime('%Y-%m-%d')} instead of the requested "
                    f"{requested_target.strftime('%Y-%m-%d')}."
                )
            else:
                suggested_start = latest_safe_start
                target_completion = requested_target

        scheduled_chapters.append(
            ScheduledChapter(
                chapter_name=chapter["chapter_name"],
                chapter_id=chapter["chapter_id"],
                target_completion_date=target_completion,
                suggested_start_date=suggested_start,
                estimated_study_days=estimated_study_days,
                daily_hours=round(adjusted_hours / estimated_study_days, 2),
                priority=chapter["priority"],
                difficulty=chapter["difficulty"],
                study_tips=_build_study_tips(
                    chapter["priority"],
                    chapter["difficulty"],
                    chapter["estimated_hours"],
                ),
            )
        )

        current_start = _next_study_day(target_completion + timedelta(days=1), include_weekends, break_days)

        if auto_schedule and (chapter["priority"] == "high" or chapter["difficulty"] == "hard"):
            current_start = _advance_study_days(current_start, 1, include_weekends, break_days)

    return scheduled_chapters, conflicts


def _create_weekly_breakdown(scheduled_chapters: List[ScheduledChapter]) -> Dict[str, List[str]]:
    weekly_breakdown: Dict[str, List[str]] = {}

    for chapter in scheduled_chapters:
        week_start = chapter.suggested_start_date
        week_key = f"Week {week_start.isocalendar()[1]} ({week_start.strftime('%b %d')})"
        weekly_breakdown.setdefault(week_key, []).append(
            f"{chapter.chapter_name} ({chapter.suggested_start_date.strftime('%b %d')} - "
            f"{chapter.target_completion_date.strftime('%b %d')})"
        )

    return weekly_breakdown


def _build_recommendations(
    scheduled_chapters: List[ScheduledChapter],
    study_hours_per_day: float,
    include_weekends: bool,
    auto_schedule: bool,
    exam_date: Optional[datetime],
    conflicts: List[str],
) -> List[str]:
    recommendations = []

    if auto_schedule:
        recommendations.append("Quick plan mode is enabled, so chapters are assigned in teaching order with ready-to-use completion dates.")
    else:
        recommendations.append("Manual due dates are enabled, so each chapter shows the latest practical start date to hit the teacher's deadline.")

    if exam_date:
        recommendations.append(f"The schedule is aligned toward the overall target date of {exam_date.strftime('%Y-%m-%d')}.")

    if not include_weekends:
        recommendations.append("Weekends are left open, which is useful for catch-up, revision, or school events.")

    if any(chapter.priority == "high" for chapter in scheduled_chapters):
        recommendations.append("High-priority chapters include extra room for review; use that time for board recap or quick worksheet practice.")

    if any(chapter.difficulty == "hard" for chapter in scheduled_chapters):
        recommendations.append("Hard chapters are planned with extra time so they can be split into explanation, guided practice, and recap.")

    if study_hours_per_day <= 1.0:
        recommendations.append("With one hour or less per day, shorter recap activities at the start of each session will help retention.")

    if conflicts:
        recommendations.append("Some chapters need more time than the current plan allows. Extend the end date or reduce the selected chapter load.")

    return recommendations


def _build_schedule_response(
    textbook_id: Optional[int],
    chapters: List[dict],
    start_date: datetime,
    study_hours_per_day: float,
    include_weekends: bool,
    break_days: Optional[List[datetime]],
    auto_schedule: bool,
    exam_date: Optional[datetime],
) -> StudyScheduleResponse:
    normalized_start_date = _normalize_datetime(start_date)
    normalized_exam_date = _normalize_datetime(exam_date) if exam_date else None
    normalized_break_days = _normalize_break_days(break_days)

    scheduled_chapters, conflicts = _build_schedule(
        chapters=chapters,
        start_date=normalized_start_date,
        study_hours_per_day=study_hours_per_day,
        include_weekends=include_weekends,
        break_days=normalized_break_days,
        auto_schedule=auto_schedule,
    )

    if normalized_exam_date:
        for chapter in scheduled_chapters:
            if chapter.target_completion_date > normalized_exam_date:
                conflicts.append(
                    f"{chapter.chapter_name} finishes on {chapter.target_completion_date.strftime('%Y-%m-%d')}, which is after the overall target date {normalized_exam_date.strftime('%Y-%m-%d')}."
                )

        available_days = _count_study_days(
            normalized_start_date,
            normalized_exam_date,
            include_weekends,
            normalized_break_days,
        )
        total_required_days = sum(chapter.estimated_study_days for chapter in scheduled_chapters)
        if total_required_days > available_days:
            conflicts.append(
                f"The selected chapters need about {total_required_days} study days, but only {available_days} study days are available before the target date."
            )

    total_study_days = sum(chapter.estimated_study_days for chapter in scheduled_chapters)
    end_date = max(chapter.target_completion_date for chapter in scheduled_chapters)
    weekly_breakdown = _create_weekly_breakdown(scheduled_chapters)
    recommendations = _build_recommendations(
        scheduled_chapters=scheduled_chapters,
        study_hours_per_day=study_hours_per_day,
        include_weekends=include_weekends,
        auto_schedule=auto_schedule,
        exam_date=normalized_exam_date,
        conflicts=conflicts,
    )

    return StudyScheduleResponse(
        textbook_id=textbook_id,
        total_chapters=len(scheduled_chapters),
        start_date=min(chapter.suggested_start_date for chapter in scheduled_chapters),
        end_date=end_date,
        total_study_days=total_study_days,
        schedule=scheduled_chapters,
        weekly_breakdown=weekly_breakdown or None,
        conflicts=conflicts or None,
        recommendations=recommendations or None,
    )


@router.post("/create", response_model=StudyScheduleResponse)
async def create_study_schedule(
    request: StudyScheduleRequest,
    db: Session = Depends(get_db),
):
    """Create a chapter study schedule that is easy for teachers to assign and review."""
    try:
        if request.textbook_id:
            textbook = db.query(Textbook).filter(Textbook.id == request.textbook_id).first()
            if not textbook:
                raise HTTPException(status_code=404, detail=f"Textbook with ID {request.textbook_id} not found")

        prepared_chapters = _prepare_request_chapters(request, db)
        if not prepared_chapters:
            raise HTTPException(status_code=400, detail="Please select at least one chapter to build a schedule.")

        response = _build_schedule_response(
            textbook_id=request.textbook_id,
            chapters=prepared_chapters,
            start_date=request.start_date or datetime.now(),
            study_hours_per_day=request.study_hours_per_day,
            include_weekends=request.include_weekends,
            break_days=request.break_days,
            auto_schedule=request.auto_schedule,
            exam_date=request.exam_date,
        )

        logger.info("Created study schedule with %s chapters", response.total_chapters)
        return response
    except HTTPException:
        raise
    except Exception as error:
        logger.exception("Error creating study schedule")
        raise HTTPException(status_code=500, detail=f"Failed to create study schedule: {error}") from error


@router.post("/ai-suggest", response_model=ScheduleAiSuggestionResponse)
async def ai_suggest_schedule_parameters(request: ScheduleAiSuggestionRequest):
    """Use AI to suggest priority, difficulty, and estimated hours for each chapter based on teaching phase."""
    try:
        ai_service = get_ai_service()
        result = ai_service.suggest_schedule_parameters(
            chapters=request.chapters,
            teaching_phase=request.teaching_phase,
        )

        chapters_out = []
        for ch in result.get("chapters", []):
            chapters_out.append({
                "chapter_name": ch.get("chapter_name", ""),
                "chapter_id": ch.get("chapter_id"),
                "priority": _normalize_priority(ch.get("priority")),
                "difficulty": _normalize_difficulty(ch.get("difficulty")),
                "estimated_hours": _round_half_hour(float(ch.get("estimated_hours", 2.0) or 2.0)),
                "phase_note": ch.get("phase_note"),
            })

        return ScheduleAiSuggestionResponse(
            suggested_study_hours_per_day=float(result.get("suggested_study_hours_per_day", 2.0)),
            include_weekends=bool(result.get("include_weekends", True)),
            phase_advice=result.get("phase_advice", ""),
            chapters=chapters_out,
        )
    except Exception as error:
        logger.exception("Error generating AI schedule suggestions")
        raise HTTPException(status_code=500, detail=f"AI suggestion failed: {error}") from error


@router.post("/optimize/{textbook_id}", response_model=StudyScheduleResponse)
async def optimize_existing_schedule(
    textbook_id: int,
    target_completion_date: datetime,
    study_hours_per_day: float = 2.0,
    include_weekends: bool = True,
    db: Session = Depends(get_db)
):
    """Create a teacher-friendly schedule for all chapters in a textbook."""
    try:
        textbook = db.query(Textbook).filter(Textbook.id == textbook_id).first()
        if not textbook:
            raise HTTPException(status_code=404, detail=f"Textbook with ID {textbook_id} not found")

        chapters = (
            db.query(Chapter)
            .filter(Chapter.textbook_id == textbook_id)
            .order_by(Chapter.chapter_number)
            .all()
        )
        if not chapters:
            raise HTTPException(status_code=404, detail=f"No chapters found for textbook {textbook_id}")

        prepared_chapters = _prepare_textbook_chapters(chapters, study_hours_per_day)
        response = _build_schedule_response(
            textbook_id=textbook_id,
            chapters=prepared_chapters,
            start_date=datetime.now(),
            study_hours_per_day=study_hours_per_day,
            include_weekends=include_weekends,
            break_days=[],
            auto_schedule=True,
            exam_date=target_completion_date,
        )

        logger.info("Created optimized schedule for textbook %s with %s chapters", textbook_id, response.total_chapters)
        return response
    except HTTPException:
        raise
    except Exception as error:
        logger.exception("Error creating optimized schedule")
        raise HTTPException(status_code=500, detail=f"Failed to create optimized schedule: {error}") from error
