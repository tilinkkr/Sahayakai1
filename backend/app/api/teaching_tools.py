"""
Extended teaching tools API endpoints.
Implements lesson plans, quizzes, translation, and reading evaluation.
"""

from difflib import SequenceMatcher
import json
import logging
import re
from typing import List

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from app.database.database import (
    create_lesson_plan,
    get_db,
    get_lesson_plan_by_chapter_id,
    update_lesson_plan,
)
from app.database.models import Chapter
from app.models.schemas import (
    AudioTranscriptionResponse,
    LessonPlanRequest,
    LessonPlanResponse,
    LessonPlanActivity,
    QuizQuestion,
    QuizResponse,
    ReadingEvaluationResponse,
    TranslationRequest,
    TranslationResponse,
)
from app.services.ai_service import AIService, get_ai_service

router = APIRouter(tags=["teaching-tools"])
logger = logging.getLogger(__name__)

EXTRACTED_PAGE_MARKER_PATTERN = re.compile(r"^\s*---\s*Page\s+\d+(?:\s*\([^)]*\))?\s*---\s*$", re.MULTILINE)


def _normalize_words(text: str) -> List[str]:
    # Use a range that excludes only ASCII punctuation so Unicode combining marks
    # (Devanagari virama, Tamil/Telugu vowel signs, etc.) are preserved intact.
    # Without this fix, Hindi/Tamil/Telugu words get split at every combining character.
    cleaned = re.sub(r"[^\w\s-\U0010FFFF]", " ", text.casefold(), flags=re.UNICODE).replace("_", " ")
    return [word for word in cleaned.split() if word]


def _clean_extracted_text(text: str | None, max_length: int = 30000) -> str:
    if not text:
        return ""

    cleaned = EXTRACTED_PAGE_MARKER_PATTERN.sub("", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    cleaned = cleaned.strip()
    
    # Extract relevant content (limit text length to reduce cognitive load on AI)
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length] + "\n\n[...Content truncated for relevance and cognitive load reduction...]"
        
    return cleaned


def _serialize_lesson_plan(existing) -> str:
    try:
        objectives = json.loads(existing.objectives) if existing.objectives else []
        activities = json.loads(existing.activities) if existing.activities else []
        materials_needed = json.loads(existing.materials_needed) if existing.materials_needed else []
        content_json = json.loads(existing.content) if existing.content else {}
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Stored lesson plan could not be parsed: {exc}") from exc

    return json.dumps(
        {
            "lesson_title": existing.title,
            "duration_minutes": existing.duration_minutes,
            "objectives": objectives,
            "materials_needed": materials_needed,
            "activities": activities,
            "assessment": content_json.get("assessment", ""),
            "homework": content_json.get("homework"),
        },
        ensure_ascii=False,
        indent=2,
    )


def _build_reading_feedback(
    accuracy_score: float,
    fluency_score: float,
    missing_words: List[str],
    extra_words: List[str],
) -> str:
    if accuracy_score >= 90 and fluency_score >= 85:
        return "Excellent reading. The passage was read accurately and smoothly."
    if accuracy_score >= 75:
        feedback = "Good reading overall. Focus on the words that were missed to improve accuracy."
    else:
        feedback = "Reading needs more practice. Try shorter phrases and read slowly before increasing speed."

    if missing_words:
        feedback += f" Missed words to review: {', '.join(missing_words[:8])}."
    if extra_words:
        feedback += f" Extra words detected: {', '.join(extra_words[:8])}."
    return feedback


@router.post("/chapters/{chapter_id}/generate-lesson-plan", response_model=LessonPlanResponse)
def generate_lesson_plan(
    chapter_id: int,
    request: LessonPlanRequest,
    db: Session = Depends(get_db)
):
    """
    Generate or retrieve a lesson plan for a chapter.
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")

    if not chapter.extracted_text or not chapter.extracted_text.strip():
        raise HTTPException(status_code=400, detail="Chapter text not extracted yet")

    existing = get_lesson_plan_by_chapter_id(db, chapter_id)
    if existing and not request.regenerate and not request.target_language:
        lesson_plan_json = json.loads(_serialize_lesson_plan(existing))

        return LessonPlanResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            lesson_title=existing.title,
            duration_minutes=existing.duration_minutes or request.duration_minutes,
            target_language=request.target_language,
            objectives=lesson_plan_json.get("objectives", []),
            materials_needed=lesson_plan_json.get("materials_needed", []),
            activities=[LessonPlanActivity(**activity) for activity in lesson_plan_json.get("activities", [])],
            assessment=lesson_plan_json.get("assessment", ""),
            homework=lesson_plan_json.get("homework")
        )

    ai_service = get_ai_service()

    try:
        plan = ai_service.generate_lesson_plan(
            _clean_extracted_text(chapter.extracted_text),
            chapter.title,
            duration_minutes=request.duration_minutes,
            grade_level=request.grade_level,
            target_language=request.target_language
        )
        plan = ai_service.ensure_lesson_plan_language(plan, request.target_language)

        content_json = {
            "assessment": plan.get("assessment", ""),
            "homework": plan.get("homework")
        }

        if not request.target_language:
            if existing:
                update_lesson_plan(
                    db,
                    chapter_id=chapter_id,
                    title=plan.get("lesson_title", f"Lesson Plan for {chapter.title}"),
                    content=json.dumps(content_json, ensure_ascii=False),
                    duration_minutes=plan.get("duration_minutes", request.duration_minutes),
                    objectives=json.dumps(plan.get("objectives", []), ensure_ascii=False),
                    activities=json.dumps(plan.get("activities", []), ensure_ascii=False),
                    materials_needed=json.dumps(plan.get("materials_needed", []), ensure_ascii=False),
                )
            else:
                create_lesson_plan(
                    db,
                    chapter_id=chapter_id,
                    title=plan.get("lesson_title", f"Lesson Plan for {chapter.title}"),
                    content=json.dumps(content_json, ensure_ascii=False),
                    duration_minutes=plan.get("duration_minutes", request.duration_minutes),
                    objectives=json.dumps(plan.get("objectives", []), ensure_ascii=False),
                    activities=json.dumps(plan.get("activities", []), ensure_ascii=False),
                    materials_needed=json.dumps(plan.get("materials_needed", []), ensure_ascii=False),
                )

        return LessonPlanResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            lesson_title=plan.get("lesson_title", f"Lesson Plan for {chapter.title}"),
            duration_minutes=plan.get("duration_minutes", request.duration_minutes),
            target_language=request.target_language,
            objectives=plan.get("objectives", []),
            materials_needed=plan.get("materials_needed", []),
            activities=[LessonPlanActivity(**activity) for activity in plan.get("activities", [])],
            assessment=plan.get("assessment", ""),
            homework=plan.get("homework")
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to generate lesson plan: {exc}") from exc


@router.post("/chapters/{chapter_id}/generate-quiz", response_model=QuizResponse)
def generate_quiz(
    chapter_id: int,
    num_questions: int = Query(5, ge=1, le=20),
    target_language: str | None = Query(None),
    db: Session = Depends(get_db)
):
    """
    Generate a teacher-friendly quiz for a chapter.
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")

    if not chapter.extracted_text or not chapter.extracted_text.strip():
        raise HTTPException(status_code=400, detail="Chapter text not extracted yet")

    ai_service = get_ai_service()
    cleaned_text = _clean_extracted_text(chapter.extracted_text)
    try:
        questions = ai_service.generate_quiz_questions(
            cleaned_text,
            chapter.title,
            num_questions=num_questions,
            target_language=target_language
        )
    except Exception as exc:
        logger.warning("Quiz AI generation failed for chapter %s. Returning fallback quiz: %s", chapter_id, exc)
        questions = AIService._build_fallback_quiz_questions(
            cleaned_text,
            chapter.title,
            num_questions=num_questions
        )

    valid_questions = []
    for question in questions:
        try:
            valid_questions.append(QuizQuestion(**question))
        except Exception as validation_error:
            logger.warning("Skipping invalid quiz question for chapter %s: %s", chapter_id, validation_error)

    if not valid_questions:
        valid_questions = [
            QuizQuestion(**question)
            for question in AIService._build_fallback_quiz_questions(cleaned_text, chapter.title, num_questions=1)
        ]

    if target_language:
        try:
            translated_questions = ai_service.ensure_quiz_language(
                [question.model_dump() for question in valid_questions],
                target_language,
                chapter.title
            )
            valid_questions = [QuizQuestion(**question) for question in translated_questions]
        except Exception as translation_error:
            logger.warning(
                "Quiz language enforcement failed for chapter %s and target %s: %s",
                chapter_id,
                target_language,
                translation_error
            )

    return QuizResponse(
        chapter_id=chapter.id,
        chapter_title=chapter.title,
        total_questions=len(valid_questions),
        target_language=target_language,
        questions=valid_questions
    )


@router.post("/chapters/{chapter_id}/translate", response_model=TranslationResponse)
def translate_chapter_content(
    chapter_id: int,
    request: TranslationRequest,
    db: Session = Depends(get_db)
):
    """
    Translate chapter content or generated derivatives into a target language.
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")

    source_text = request.source_text

    if not source_text:
        if request.source_type == "chapter_text":
            source_text = _clean_extracted_text(chapter.extracted_text)
        elif request.source_type == "summary":
            source_text = chapter.summary
            if not source_text and chapter.extracted_text:
                ai_service = get_ai_service()
                source_text = ai_service.generate_chapter_summary(_clean_extracted_text(chapter.extracted_text), chapter.title)
                chapter.summary = source_text
                db.commit()
        elif request.source_type == "lesson_plan":
            existing = get_lesson_plan_by_chapter_id(db, chapter_id)
            if existing:
                source_text = _serialize_lesson_plan(existing)
            elif chapter.extracted_text:
                ai_service = get_ai_service()
                lesson_plan = ai_service.generate_lesson_plan(_clean_extracted_text(chapter.extracted_text), chapter.title)
                source_text = json.dumps(lesson_plan, ensure_ascii=False, indent=2)
        else:
            raise HTTPException(status_code=400, detail="Unsupported source_type")

    if not source_text:
        raise HTTPException(status_code=400, detail="No source content available to translate")

    ai_service = get_ai_service()
    try:
        translated_text = ai_service.translate_text(
            source_text,
            request.target_language,
            chapter_title=chapter.title
        )

        return TranslationResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            source_type=request.source_type,
            target_language=request.target_language,
            translated_text=translated_text
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to translate content: {exc}") from exc


@router.post("/audio/transcribe", response_model=AudioTranscriptionResponse)
async def transcribe_audio(
    file: UploadFile = File(...),
    language: str | None = Form(None)
):
    """
    Transcribe audio without exposing provider keys to the browser.
    """
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio file is empty")

    ai_service = get_ai_service()
    try:
        result = ai_service.transcribe_audio(
            audio_bytes=audio_bytes,
            filename=file.filename or "audio.wav",
            content_type=file.content_type or "audio/wav",
            language=language
        )
        return AudioTranscriptionResponse(**result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to transcribe audio: {exc}") from exc


@router.post("/chapters/{chapter_id}/reading-evaluation", response_model=ReadingEvaluationResponse)
async def evaluate_reading(
    chapter_id: int,
    file: UploadFile = File(...),
    reference_text: str = Form(...),
    language: str | None = Form(None),
    db: Session = Depends(get_db)
):
    """
    Evaluate spoken reading against a reference passage.
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio file is empty")

    ai_service = get_ai_service()
    try:
        transcription = ai_service.transcribe_audio(
            audio_bytes=audio_bytes,
            filename=file.filename or "reading.wav",
            content_type=file.content_type or "audio/wav",
            language=language
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to evaluate reading: {exc}") from exc

    reference_words = _normalize_words(reference_text)
    transcript_words = _normalize_words(transcription["transcript"])
    matcher = SequenceMatcher(None, reference_words, transcript_words)

    matched_word_count = sum(block.size for block in matcher.get_matching_blocks())
    accuracy_score = round((matched_word_count / max(1, len(reference_words))) * 100, 2)
    length_delta = abs(len(reference_words) - len(transcript_words))
    fluency_score = round(max(0.0, min(100.0, accuracy_score - (length_delta * 1.5))), 2)

    missing_words: List[str] = []
    extra_words: List[str] = []
    for opcode, a1, a2, b1, b2 in matcher.get_opcodes():
        if opcode in {"delete", "replace"}:
            missing_words.extend(reference_words[a1:a2])
        if opcode in {"insert", "replace"}:
            extra_words.extend(transcript_words[b1:b2])

    feedback = _build