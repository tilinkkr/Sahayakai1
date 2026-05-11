"""
Sahayak AI — Standalone Comprehensive Test Suite
Uses ONLY Python stdlib (unittest + difflib + json + re + datetime).
No third-party dependencies needed.

Runs all pure-logic functions copied directly from source files,
plus static analysis on source files to catch known bug patterns.
"""

import json
import os
import re
import sys
import unittest
import traceback
from datetime import datetime, date, timedelta
from difflib import SequenceMatcher
from io import BytesIO
from typing import Any, Dict, List, Optional, Tuple
from pathlib import Path

# ─── paths ───────────────────────────────────────────────────────────────────
ROOT = Path(__file__).parent.parent
AI_SVC  = ROOT / "app" / "services" / "ai_service.py"
TEACH   = ROOT / "app" / "api" / "teaching_tools.py"
CHAP    = ROOT / "app" / "api" / "chapters.py"
SCHED   = ROOT / "app" / "api" / "schedule.py"
DISPLAY = ROOT / "app" / "api" / "classroom_display.py"
SCHEMA  = ROOT / "app" / "models" / "schemas.py"

PASS = "\033[92m✓\033[0m"
FAIL = "\033[91m✗\033[0m"
INFO = "\033[94m→\033[0m"

# ─────────────────────────────────────────────────────────────────────────────
# COPIED PURE FUNCTIONS (no app imports needed)
# ─────────────────────────────────────────────────────────────────────────────

# ── from teaching_tools.py ────────────────────────────────────────────────
EXTRACTED_PAGE_MARKER_PATTERN = re.compile(
    r"^\s*---\s*Page\s+\d+(?:\s*\([^)]*\))?\s*---\s*$", re.MULTILINE)

def _normalize_words(text: str) -> List[str]:
    # Fixed: preserve Unicode combining marks (Devanagari virama, Tamil/Telugu vowel signs)
    # by removing only ASCII punctuation rather than all non-\w chars.
    cleaned = re.sub(r"[^\w\s-\U0010FFFF]", " ", text.casefold(), flags=re.UNICODE).replace("_", " ")
    return [word for word in cleaned.split() if word]

def _clean_extracted_text(text) -> str:
    if not text:
        return ""
    cleaned = EXTRACTED_PAGE_MARKER_PATTERN.sub("", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()

def _build_reading_feedback(accuracy_score, fluency_score, missing_words, extra_words) -> str:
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

# ── from chapters.py ─────────────────────────────────────────────────────
TOC_LINE_PATTERN = re.compile(r"^(?P<title>.+?)\s*(?:\.{2,}|\s{2,})\s*(?P<page>\d{1,4})\s*$")
STRUCTURED_HEADING_PATTERN = re.compile(
    r"^(?:introduction\b.*|(?:chapter|module|unit|lesson|part)\s+\d+\b.*)$", re.IGNORECASE)

def _normalize_title(value: str) -> str:
    normalized = re.sub(r"[_\W]+", " ", value.lower(), flags=re.UNICODE)
    normalized = re.sub(r"\s+", " ", normalized).strip()
    return normalized

def _build_toc_page_candidates(toc_text: str) -> List[Tuple[str, int]]:
    candidates = []
    for raw_line in toc_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("--- Page"):
            continue
        match = TOC_LINE_PATTERN.search(line)
        if not match:
            continue
        title = match.group("title").strip(" .:-")
        page = int(match.group("page"))
        normalized = _normalize_title(title)
        if page < 1 or len(normalized) < 3:
            continue
        if "table of contents" in normalized:
            continue
        if len(title) > 140:
            continue
        if title.lstrip().startswith(("•", "-", "*", "â€¢")):
            continue
        candidates.append((normalized, page))
    return candidates

def _score_title_match(source_title: str, candidate_title: str) -> float:
    if not source_title or not candidate_title:
        return 0.0
    if source_title == candidate_title:
        return 1.0
    if source_title in candidate_title or candidate_title in source_title:
        return 0.9
    source_tokens = {token for token in source_title.split() if len(token) > 2}
    candidate_tokens = {token for token in candidate_title.split() if len(token) > 2}
    if not source_tokens or not candidate_tokens:
        return 0.0
    overlap = source_tokens & candidate_tokens
    if not overlap:
        return 0.0
    return len(overlap) / max(len(source_tokens), len(candidate_tokens))

def _infer_start_page_from_toc(title: str, toc_candidates: List[Tuple[str, int]]) -> int:
    normalized_title = _normalize_title(title)
    best_page = 0
    best_score = 0.0
    for candidate_title, candidate_page in toc_candidates:
        score = _score_title_match(normalized_title, candidate_title)
        if score > best_score:
            best_score = score
            best_page = candidate_page
    return best_page if best_score >= 0.45 else 0

# ── from schedule.py ─────────────────────────────────────────────────────
PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
DIFFICULTY_MULTIPLIER = {"easy": 0.9, "medium": 1.1, "hard": 1.4}

def _normalize_datetime(value):
    from datetime import time
    if value is None:
        return datetime.combine(datetime.now().date(), time.min)
    return datetime.combine(value.date(), time.min)

def _is_study_day(day: datetime, include_weekends: bool, break_days: set) -> bool:
    if day.date() in break_days:
        return False
    if not include_weekends and day.weekday() in {5, 6}:
        return False
    return True

def _count_study_days(start_day: datetime, end_day: datetime,
                      include_weekends: bool, break_days: set) -> int:
    current_day = _normalize_datetime(start_day)
    end_day = _normalize_datetime(end_day)
    total_days = 0
    while current_day <= end_day:
        if _is_study_day(current_day, include_weekends, break_days):
            total_days += 1
        current_day += timedelta(days=1)
    return total_days

def _normalize_priority(value) -> str:
    normalized = (value or "medium").lower()
    return normalized if normalized in PRIORITY_ORDER else "medium"

def _normalize_difficulty(value) -> str:
    normalized = (value or "medium").lower()
    if normalized == "high":
        normalized = "hard"
    return normalized if normalized in DIFFICULTY_MULTIPLIER else "medium"

def _round_half_hour(value: float) -> float:
    return round(max(0.5, value) * 2) / 2

def _estimate_hours_from_pages(page_count: int) -> float:
    if page_count <= 0:
        return 2.0
    base_hours = page_count * 0.45
    if page_count <= 5:
        return max(1.5, round(base_hours * 2) / 2)
    if page_count <= 15:
        return max(2.0, round(base_hours * 2) / 2)
    return max(3.0, round(base_hours * 2) / 2)

# ── from classroom_display.py ─────────────────────────────────────────────
def _clean_display_items(items: Any, limit: int = 8) -> List[str]:
    if not isinstance(items, list):
        return []
    cleaned = []
    for item in items:
        if isinstance(item, dict):
            text = (item.get("question") or item.get("title") or
                    item.get("text") or item.get("label") or "")
        else:
            text = str(item)
        text = " ".join(str(text).split())
        if text:
            cleaned.append(text[:220])
        if len(cleaned) >= limit:
            break
    return cleaned

# ── from ai_service.py ────────────────────────────────────────────────────
LANGUAGE_SCRIPT_PATTERNS = {
    "Hindi":    re.compile(r"[ऀ-ॿ]"),
    "Marathi":  re.compile(r"[ऀ-ॿ]"),
    "Malayalam":re.compile(r"[ഀ-ൿ]"),
    "Tamil":    re.compile(r"[஀-௿]"),
    "Telugu":   re.compile(r"[ఀ-౿]"),
    "Kannada":  re.compile(r"[ಀ-೿]"),
    "Gujarati": re.compile(r"[઀-૿]"),
    "Bengali":  re.compile(r"[ঀ-৿]"),
}
UI_PROTECTED_TERMS = ["Sahayak AI", "PDF", "TOC", "AI", "API", "OCR", "Q&A"]
UI_TRANSLATION_LANGUAGE_CODES = {
    "English": "en", "Hindi": "hi", "Malayalam": "ml", "Marathi": "mr",
    "Tamil": "ta", "Telugu": "te", "Kannada": "kn", "Gujarati": "gu", "Bengali": "bn",
}
TRANSCRIPTION_LANGUAGE_ALIASES = {
    "english": "en", "hindi": "hi", "malayalam": "ml", "marathi": "mr",
    "tamil": "ta", "telugu": "te", "kannada": "kn", "gujarati": "gu", "bengali": "bn",
    "en": "en", "hi": "hi", "ml": "ml", "mr": "mr", "ta": "ta",
    "te": "te", "kn": "kn", "gu": "gu", "bn": "bn",
    "english (india)": "en", "english (us)": "en", "en-us": "en", "en-in": "en",
    "hi-in": "hi", "ml-in": "ml", "mr-in": "mr", "ta-in": "ta",
    "te-in": "te", "kn-in": "kn", "gu-in": "gu", "bn-in": "bn",
    "punjabi": "pa", "pa-in": "pa", "odia": "or", "oriya": "or", "or-in": "or",
}
AUDIO_FILE_EXTENSION_BY_MIME = {
    "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/webm": ".webm",
    "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/m4a": ".m4a",
    "audio/mpeg": ".mp3", "audio/mp3": ".mp3",
}

def _text_matches_target_language(text: str, target_language) -> bool:
    if not target_language or target_language.casefold() == "english":
        return True
    pattern = LANGUAGE_SCRIPT_PATTERNS.get(target_language)
    if not pattern:
        return True
    return bool(pattern.search(text or ""))

def _is_groq_key(api_key: str) -> bool:
    return api_key.startswith("gsk_")

def _is_openrouter_key(api_key: str) -> bool:
    return api_key.startswith("sk-or-v1-")

def _is_retryable_error(error: Exception) -> bool:
    status_code = getattr(error, "status_code", None)
    if status_code in {408, 409, 425, 429, 500, 502, 503, 504}:
        return True
    error_text = str(error).lower()
    retryable_markers = (
        "rate limit", "rate_limit", "too many requests", "429", "quota",
        "insufficient credits", "tokens per day", "tpd", "daily limit",
        "temporarily unavailable", "service unavailable", "server error",
        "overloaded", "connection error", "timed out", "timeout",
    )
    return any(marker in error_text for marker in retryable_markers)

def _normalize_transcription_language(language) -> Optional[str]:
    if language is None:
        return None
    normalized = str(language).strip().replace("_", "-").casefold()
    if not normalized:
        return None
    mapped = TRANSCRIPTION_LANGUAGE_ALIASES.get(normalized)
    if mapped:
        return mapped
    direct_code_match = re.fullmatch(r"[a-z]{2,3}", normalized)
    if direct_code_match:
        return direct_code_match.group(0)
    locale_match = re.fullmatch(r"([a-z]{2,3})-[a-z]{2,4}", normalized)
    if locale_match:
        return locale_match.group(1)
    return None

def _normalize_audio_content_type(content_type) -> str:
    return (content_type or "audio/wav").split(";", 1)[0].strip().lower() or "audio/wav"

def _build_audio_upload_file(audio_bytes: bytes, filename: str, content_type) -> BytesIO:
    normalized_content_type = _normalize_audio_content_type(content_type)
    safe_filename = str(filename or "audio").replace("\\", "/").rsplit("/", 1)[-1] or "audio"
    if "." not in safe_filename:
        safe_filename += AUDIO_FILE_EXTENSION_BY_MIME.get(normalized_content_type, ".wav")
    audio_file = BytesIO(audio_bytes)
    audio_file.name = safe_filename
    audio_file.seek(0)
    return audio_file

def _extract_balanced_json_snippet(text: str) -> Optional[str]:
    start_index = None
    opening_char = None
    for index, character in enumerate(text):
        if character in "[{":
            start_index = index
            opening_char = character
            break
    if start_index is None or opening_char is None:
        return None
    closing_char = "]" if opening_char == "[" else "}"
    depth = 0
    in_string = False
    escape_next = False
    for index in range(start_index, len(text)):
        character = text[index]
        if in_string:
            if escape_next:
                escape_next = False
            elif character == "\\":
                escape_next = True
            elif character == "\"":
                in_string = False
            continue
        if character == "\"":
            in_string = True
        elif character == opening_char:
            depth += 1
        elif character == closing_char:
            depth -= 1
            if depth == 0:
                return text[start_index:index + 1]
    return None

def _extract_json_content(result_text: str):
    cleaned_text = result_text.strip()
    if "```json" in cleaned_text:
        cleaned_text = cleaned_text.split("```json", 1)[1].split("```", 1)[0]
    elif "```" in cleaned_text:
        cleaned_text = cleaned_text.split("```", 1)[1].split("```", 1)[0]
    cleaned_text = cleaned_text.strip()
    try:
        return json.loads(cleaned_text)
    except json.JSONDecodeError:
        snippet = _extract_balanced_json_snippet(cleaned_text)
        if snippet is None:
            raise
        return json.loads(snippet)

def _protect_ui_terms(text: str):
    protected_text = text
    replacements = {}
    for index, term in enumerate(UI_PROTECTED_TERMS):
        if term not in protected_text:
            continue
        token = f"{{{{KEEP_TERM_{index}}}}}"
        replacements[token] = term
        protected_text = protected_text.replace(term, token)
    return protected_text, replacements

def _restore_ui_terms(text: str, replacements: dict) -> str:
    restored = text
    for token, original in replacements.items():
        restored = restored.replace(token, original)
    return restored

def _flatten_ui_strings(node: Any, path: tuple = ()) -> List[Tuple[tuple, str]]:
    NON_TRANS = {"id"}
    items = []
    if isinstance(node, dict):
        for key, value in node.items():
            current_path = path + (key,)
            if isinstance(value, str):
                if key in NON_TRANS:
                    continue
                if value.strip() and any(char.isalpha() for char in value):
                    items.append((current_path, value))
            elif isinstance(value, (dict, list)):
                items.extend(_flatten_ui_strings(value, current_path))
        return items
    if isinstance(node, list):
        for index, value in enumerate(node):
            current_path = path + (index,)
            if isinstance(value, str):
                if value.strip() and any(char.isalpha() for char in value):
                    items.append((current_path, value))
            elif isinstance(value, (dict, list)):
                items.extend(_flatten_ui_strings(value, current_path))
    return items

def _set_nested_value(container: Any, path: tuple, value: str) -> None:
    reference = container
    for segment in path[:-1]:
        reference = reference[segment]
    reference[path[-1]] = value

def _resolve_ui_language_code(target_language: str) -> str:
    return UI_TRANSLATION_LANGUAGE_CODES.get(target_language, target_language[:2].lower())

def _build_fallback_quiz_questions(chapter_text: str, chapter_title: str,
                                    num_questions: int = 5) -> List[Dict]:
    cleaned_text = re.sub(r"\s+", " ", chapter_text or "").strip()
    sentence_candidates = [
        s.strip() for s in re.split(r"(?<=[.!?])\s+", cleaned_text)
        if 45 <= len(s.strip()) <= 220
    ]
    keyword_candidates = [
        w.strip(".,:;!?()[]{}\"'")
        for w in re.findall(r"\b[A-Za-z][A-Za-z0-9+-]{4,}\b", cleaned_text)
    ]
    unique_keywords: List[str] = []
    for word in keyword_candidates:
        normalized = word.casefold()
        if normalized not in {item.casefold() for item in unique_keywords}:
            unique_keywords.append(word)
        if len(unique_keywords) >= 12:
            break

    fallback_questions: List[Dict] = []
    safe_title = chapter_title or "this chapter"
    total_questions = max(1, min(num_questions, 20))

    if sentence_candidates:
        key_sentence = sentence_candidates[0]
        fallback_questions.append({
            "question": f"Which statement best matches an important idea from {safe_title}?",
            "question_type": "multiple_choice",
            "options": [key_sentence, "The chapter mainly discusses an unrelated topic.",
                        "The chapter has no key learning points.",
                        "The chapter only contains revision questions."],
            "correct_answer": key_sentence,
            "explanation": "This option is taken from the extracted chapter content.",
            "difficulty": "easy"
        })

    while len(fallback_questions) < total_questions:
        index = len(fallback_questions)
        keyword = unique_keywords[index % len(unique_keywords)] if unique_keywords else safe_title
        if index % 2 == 0:
            fallback_questions.append({
                "question": f"What is one important point connected to {keyword} in {safe_title}?",
                "question_type": "multiple_choice",
                "options": [f"{keyword} is connected to the lesson content.",
                            f"{keyword} is not part of the lesson.",
                            "The chapter does not need revision.",
                            "Only the title should be studied."],
                "correct_answer": f"{keyword} is connected to the lesson content.",
                "explanation": "Review the chapter text and ask students to explain this point in their own words.",
                "difficulty": "medium"
            })
        else:
            fallback_questions.append({
                "question": f"True or False: {safe_title} should be reviewed with examples from the chapter.",
                "question_type": "true_false",
                "options": ["True", "False"],
                "correct_answer": "True",
                "explanation": "Examples help students connect the chapter to classroom discussion.",
                "difficulty": "easy"
            })

    return fallback_questions[:total_questions]

def _build_fallback_summary(chapter_text: str, chapter_title: str) -> str:
    cleaned_text = re.sub(r"\s+", " ", chapter_text or "").strip()
    sentences = [
        s.strip() for s in re.split(r"(?<=[.!?])\s+", cleaned_text)
        if len(s.strip()) >= 25
    ]
    if sentences:
        body = " ".join(sentences[:4])
        return f"{chapter_title}: {body}"
    return (
        f"{chapter_title}: This chapter is ready for classroom review. "
        "Ask students to identify the main ideas, explain important terms, and share examples from the text."
    )

def _build_fallback_lesson_plan(chapter_text: str, chapter_title: str,
                                 duration_minutes: int = 45) -> Dict:
    first_summary = _build_fallback_summary(chapter_text, chapter_title)
    return {
        "lesson_title": f"Lesson for {chapter_title}",
        "duration_minutes": duration_minutes,
        "objectives": [
            f"Understand the main ideas in {chapter_title}.",
            "Discuss important terms and examples from the chapter.",
            "Complete a short recap activity to check understanding."
        ],
        "materials_needed": ["Textbook or chapter PDF", "Notebook", "Board or projector"],
        "activities": [
            {"step": 1, "title": "Warm-up", "duration_minutes": 5,
             "description": "Ask students what they already know about the chapter topic.",
             "teaching_tip": "Use local examples so students connect quickly."},
            {"step": 2, "title": "Read and explain",
             "duration_minutes": max(10, duration_minutes - 20),
             "description": first_summary,
             "teaching_tip": "Pause after each key idea and ask one oral question."},
            {"step": 3, "title": "Practice", "duration_minutes": 10,
             "description": "Students answer two questions and share one example.",
             "teaching_tip": "Let mixed-grade students answer at different difficulty levels."},
            {"step": 4, "title": "Recap", "duration_minutes": 5,
             "description": "Summarize the chapter in three points.",
             "teaching_tip": "Write the three points clearly on the board."}
        ],
        "assessment": "Ask students to explain one important idea and answer one short question from the chapter.",
        "homework": "Write three key points from the lesson."
    }

def _build_fallback_worksheet_questions(chapter_text: str, chapter_title: str,
                                         num_questions: int = 10) -> List[Dict]:
    quiz_questions = _build_fallback_quiz_questions(chapter_text, chapter_title,
                                                     max(1, min(num_questions, 20)))
    worksheet_questions: List[Dict] = []
    for index, question in enumerate(quiz_questions):
        if index % 3 == 2:
            worksheet_questions.append({
                "question": f"Explain one key idea from {chapter_title} in your own words.",
                "question_type": "short_answer", "options": None,
                "correct_answer": "Student should explain a relevant idea from the chapter.",
                "difficulty": "medium"
            })
        else:
            worksheet_questions.append({
                "question": question["question"],
                "question_type": question["question_type"],
                "options": question.get("options"),
                "correct_answer": question.get("correct_answer"),
                "difficulty": question.get("difficulty", "medium")
            })
    return worksheet_questions[:max(1, min(num_questions, 20))]


# ─────────────────────────────────────────────────────────────────────────────
# SAMPLE DATA
# ─────────────────────────────────────────────────────────────────────────────

SAMPLE_TEXT = (
    "Photosynthesis is the process by which green plants make their own food. "
    "It occurs mainly in the leaves. Sunlight is absorbed by chlorophyll. "
    "Carbon dioxide from the air and water from the soil are used. "
    "The plant produces glucose and oxygen. This is a fundamental biological process. "
    "Plants are called autotrophs because of this ability."
)
SAMPLE_TITLE = "Chapter 3: Photosynthesis"

NATIVE_SAMPLES = {
    "Hindi":     "यह हिंदी पाठ है जिसमें बहुत सारी जानकारी है",
    "Tamil":     "இது தமிழ் பாடம் மிகவும் முக்கியமானது",
    "Telugu":    "ఇది తెలుగు పాఠం చాలా ముఖ్యమైనది",
    "Kannada":   "ಇದು ಕನ್ನಡ ಪಾಠ ತುಂಬಾ ಮುಖ್ಯವಾಗಿದೆ",
    "Malayalam": "ഇത് മലയാളം പാഠം വളരെ പ്രധാനമാണ്",
    "Marathi":   "हे मराठी धडे आहे जे खूप महत्वाचे आहे",
    "Gujarati":  "આ ગુજરાતી પાઠ છે જે ખૂબ મહત્વનો છે",
    "Bengali":   "এটি বাংলা পাঠ যা খুবই গুরুত্বপূর্ণ",
}
ENGLISH_TEXT = "This is pure English text with no Indian scripts whatsoever."


# ─────────────────────────────────────────────────────────────────────────────
# TEST RUNNER
# ─────────────────────────────────────────────────────────────────────────────

class TestResult:
    def __init__(self):
        self.passed = 0
        self.failed = 0
        self.errors = []

    def ok(self, name):
        self.passed += 1
        print(f"  {PASS} {name}")

    def fail(self, name, msg):
        self.failed += 1
        self.errors.append((name, msg))
        print(f"  {FAIL} {name}")
        print(f"       → {msg}")


R = TestResult()

def check(condition, name, detail=""):
    if condition:
        R.ok(name)
    else:
        R.fail(name, detail or "assertion failed")

def check_eq(actual, expected, name):
    if actual == expected:
        R.ok(name)
    else:
        R.fail(name, f"expected {expected!r}, got {actual!r}")

def check_in(needle, haystack, name):
    if needle in haystack:
        R.ok(name)
    else:
        R.fail(name, f"{needle!r} not in {type(haystack).__name__}")

def check_not_in(needle, haystack, name):
    if needle not in haystack:
        R.ok(name)
    else:
        R.fail(name, f"{needle!r} unexpectedly found in {type(haystack).__name__}")

def check_raises(fn, exc_type, name):
    try:
        fn()
        R.fail(name, f"expected {exc_type.__name__} but no exception raised")
    except exc_type:
        R.ok(name)
    except Exception as e:
        R.fail(name, f"expected {exc_type.__name__} but got {type(e).__name__}: {e}")

def section(title):
    print(f"\n{'─'*60}")
    print(f"{INFO} {title}")
    print('─'*60)

# ═══════════════════════════════════════════════════════════════════════════════
# 1. STATIC BUG ANALYSIS
# ═══════════════════════════════════════════════════════════════════════════════

section("STATIC BUG ANALYSIS (source file inspection)")

src = AI_SVC.read_text(encoding="utf-8")

# Bug 1: comment inside f-string for generate_chapter_summary
bug1_fixed = "# Limit text to avoid token limits" not in src
check(bug1_fixed, "BUG-1 FIXED: f-string comment removed from generate_chapter_summary",
      "'{chapter_text[:4000]}  # Limit text to avoid token limits' still present")

# Bug 2: comment inside f-string for answer_chapter_question
bug2_fixed = "# Limit to manage token count" not in src
check(bug2_fixed, "BUG-2 FIXED: f-string comment removed from answer_chapter_question",
      "'{chapter_text[:4000]}  # Limit to manage token count' still present")

# Bug 3: generate_lesson_plan should use _extract_json_content_with_repair
# Find the generate_lesson_plan function body
lp_match = re.search(r"def generate_lesson_plan.*?(?=\n    def |\ndef )", src, re.DOTALL)
if lp_match:
    lp_body = lp_match.group(0)
    bug3_fixed = "_extract_json_content_with_repair" in lp_body
    check(bug3_fixed, "BUG-3 FIXED: generate_lesson_plan uses _extract_json_content_with_repair",
          "generate_lesson_plan still uses plain _extract_json_content (no repair attempt)")
else:
    R.fail("BUG-3 check", "Could not locate generate_lesson_plan in source")

# Check get_ai_service singleton exists
check("def get_ai_service" in src, "get_ai_service singleton defined in ai_service.py")

# Check all 9 Indian languages are in TRANSCRIPTION_LANGUAGE_ALIASES
for lang, code in [("hindi","hi"),("tamil","ta"),("telugu","te"),("kannada","kn"),
                   ("malayalam","ml"),("marathi","mr"),("gujarati","gu"),("bengali","bn")]:
    check(lang in src.lower(), f"Language alias '{lang}' in TRANSCRIPTION_LANGUAGE_ALIASES")

# Check LANGUAGE_SCRIPT_PATTERNS covers all 8 languages
for lang in ["Hindi","Tamil","Telugu","Kannada","Malayalam","Marathi","Gujarati","Bengali"]:
    check(f'"{lang}"' in src, f"Script pattern for {lang} defined")

# Check classroom_display uses in-memory dict (not DB)
disp_src = DISPLAY.read_text(encoding="utf-8")
check("_display_sessions" in disp_src, "Classroom display uses in-memory _display_sessions dict")
check("_display_sessions: dict" in disp_src or "_display_sessions = {}" in disp_src or
      "_display_sessions: dict[" in disp_src,
      "In-memory sessions dict properly typed")

# Check UITranslationResponse model exists
schema_src = SCHEMA.read_text(encoding="utf-8")
check("UITranslationResponse" in schema_src, "UITranslationResponse schema defined")
check("UITranslationRequest" in schema_src, "UITranslationRequest schema defined")
check("ReadingEvaluationResponse" in schema_src, "ReadingEvaluationResponse schema defined")
check("QuizQuestion" in schema_src, "QuizQuestion schema defined")
check("LessonPlanResponse" in schema_src, "LessonPlanResponse schema defined")

# Check teaching_tools uses get_ai_service (not raw AIService())
teach_src = TEACH.read_text(encoding="utf-8")
check("get_ai_service" in teach_src, "teaching_tools uses get_ai_service singleton")

# Check schedule uses get_ai_service
sched_src = SCHED.read_text(encoding="utf-8")
check("get_ai_service" in sched_src, "schedule uses get_ai_service singleton")

# ═══════════════════════════════════════════════════════════════════════════════
# 2. TEXT UTILITIES
# ═══════════════════════════════════════════════════════════════════════════════

section("TEXT UTILITIES (_normalize_words, _clean_extracted_text, _build_reading_feedback)")

check_eq(_normalize_words("Hello World"), ["hello","world"], "normalize_words: basic")
check_eq(_normalize_words("Hello, World!"), ["hello","world"], "normalize_words: punctuation stripped")
check_eq(_normalize_words(""), [], "normalize_words: empty string")
check_eq(_normalize_words("   "), [], "normalize_words: only spaces")
check("hello" in _normalize_words("hello_world") and "world" in _normalize_words("hello_world"),
      "normalize_words: underscore treated as space")
check(len(_normalize_words("नमस्ते दुनिया")) == 2, "normalize_words: Hindi text preserved")
check("hello" in _normalize_words("hello   world"), "normalize_words: multiple spaces")
check("42" in _normalize_words("page 42 chapter 3"), "normalize_words: numbers kept")

# clean_extracted_text
check("--- Page 1 ---" not in _clean_extracted_text("abc\n--- Page 1 ---\ndef"),
      "clean_extracted_text: removes page markers")
check("abc" in _clean_extracted_text("abc\n--- Page 1 ---\ndef"),
      "clean_extracted_text: keeps content")
check("\n\n\n" not in _clean_extracted_text("a\n\n\n\nb"),
      "clean_extracted_text: collapses triple newlines")
check_eq(_clean_extracted_text(None), "", "clean_extracted_text: None returns empty")
check_eq(_clean_extracted_text(""), "", "clean_extracted_text: empty returns empty")
check_eq(_clean_extracted_text("   hello   "), "hello", "clean_extracted_text: strips whitespace")
check("--- Page 12 ---" not in _clean_extracted_text("x\n--- Page 12 ---\ny"),
      "clean_extracted_text: multi-digit page number")
check("--- Page 3 (OCR) ---" not in _clean_extracted_text("--- Page 3 (OCR) ---\ntext"),
      "clean_extracted_text: page marker with label")

# reading feedback
check("Excellent" in _build_reading_feedback(95, 90, [], []),
      "build_reading_feedback: excellent at 95/90")
check("Excellent" in _build_reading_feedback(90, 85, [], []),
      "build_reading_feedback: excellent at exact 90/85 threshold")
check("Excellent" not in _build_reading_feedback(89, 85, [], []),
      "build_reading_feedback: not excellent below 90")
check("Good" in _build_reading_feedback(80, 75, [], []),
      "build_reading_feedback: good at 80/75")
check("practice" in _build_reading_feedback(40, 30, [], []).lower(),
      "build_reading_feedback: poor reading needs practice")
check("apple" in _build_reading_feedback(80, 75, ["apple","banana"], []),
      "build_reading_feedback: missing words reported")
check("extra1" in _build_reading_feedback(70, 60, [], ["extra1","extra2"]),
      "build_reading_feedback: extra words reported")
# Max 8 missing words displayed
long_missing = [f"w{i}" for i in range(20)]
fb_long = _build_reading_feedback(50, 45, long_missing, [])
check(sum(1 for w in long_missing if w in fb_long) <= 8,
      "build_reading_feedback: max 8 missing words shown")

# ═══════════════════════════════════════════════════════════════════════════════
# 3. CHAPTER DETECTION UTILITIES
# ═══════════════════════════════════════════════════════════════════════════════

section("CHAPTER DETECTION (_normalize_title, TOC candidates, score, infer_start_page)")

check_eq(_normalize_title("HELLO WORLD"), "hello world", "normalize_title: lowercase")
check_eq(_normalize_title("chapter: one!"), "chapter one", "normalize_title: punctuation removed")
check("chapter" in _normalize_title("chapter_one"), "normalize_title: underscore as space")
check_eq(_normalize_title("  spaces  "), "spaces", "normalize_title: leading/trailing spaces")

# TOC candidates
toc = "Introduction ..... 1\nChapter 1 ........ 10\nChapter 2 ........ 20"
cands = _build_toc_page_candidates(toc)
check(len(cands) >= 2, "toc_candidates: extracts multiple entries")
check(any(p == 10 for _, p in cands), "toc_candidates: extracts page 10")
check_eq(_build_toc_page_candidates("Table of Contents ..... 1"), [],
          "toc_candidates: skips 'Table of Contents'")
check_eq(_build_toc_page_candidates("A ... 5"), [],
          "toc_candidates: skips short title (<3 chars)")
check_eq(_build_toc_page_candidates(""), [], "toc_candidates: empty input")
check_eq(_build_toc_page_candidates("Introduction ..... 0"), [],
          "toc_candidates: page 0 skipped")

# Score
check_eq(_score_title_match("chapter one", "chapter one"), 1.0,
          "score_title: identical = 1.0")
check_eq(_score_title_match("chapter one intro", "chapter one"), 0.9,
          "score_title: subset = 0.9")
check(_score_title_match("chapter introduction", "introduction basics") > 0,
      "score_title: partial overlap > 0")
check_eq(_score_title_match("photosynthesis", "mathematics"), 0.0,
          "score_title: no overlap = 0.0")
check_eq(_score_title_match("", "something"), 0.0, "score_title: empty source = 0")
check_eq(_score_title_match("a b c", "x y z"), 0.0,
          "score_title: short tokens (<3 chars) ignored = 0")

# infer_start_page
cands2 = [("introduction", 5), ("chapter one", 12)]
check_eq(_infer_start_page_from_toc("Introduction", cands2), 5,
          "infer_start_page: finds matching page")
check_eq(_infer_start_page_from_toc("photosynthesis", [("mathematics", 10)]), 0,
          "infer_start_page: no match returns 0")
check_eq(_infer_start_page_from_toc("chapter", []), 0,
          "infer_start_page: empty candidates returns 0")

# ═══════════════════════════════════════════════════════════════════════════════
# 4. SCHEDULE UTILITIES
# ═══════════════════════════════════════════════════════════════════════════════

section("SCHEDULE UTILITIES (study days, priority, difficulty, hours)")

monday    = datetime(2024, 1, 1)   # Monday
saturday  = datetime(2024, 1, 6)   # Saturday
sunday    = datetime(2024, 1, 7)   # Sunday

check(_is_study_day(monday, False, set()),   "is_study_day: Monday is study day")
check(not _is_study_day(saturday, False, set()), "is_study_day: Saturday skipped (no weekends)")
check(_is_study_day(saturday, True, set()),  "is_study_day: Saturday included with weekends")
check(not _is_study_day(sunday, False, set()), "is_study_day: Sunday skipped")
check(not _is_study_day(monday, False, {date(2024,1,1)}),
      "is_study_day: break day skipped")
check(not _is_study_day(saturday, True, {date(2024,1,6)}),
      "is_study_day: break day takes precedence over weekends=True")

# count study days
check_eq(_count_study_days(monday, datetime(2024,1,5), False, set()), 5,
          "count_study_days: Mon-Fri = 5")
check_eq(_count_study_days(monday, datetime(2024,1,7), True, set()), 7,
          "count_study_days: full week with weekends = 7")
check_eq(_count_study_days(monday, datetime(2024,1,5), False, {date(2024,1,3)}), 4,
          "count_study_days: break day excluded")
check_eq(_count_study_days(monday, monday, False, set()), 1,
          "count_study_days: single day = 1")

# priority / difficulty
check_eq(_normalize_priority("high"), "high", "normalize_priority: high")
check_eq(_normalize_priority("medium"), "medium", "normalize_priority: medium")
check_eq(_normalize_priority("low"), "low", "normalize_priority: low")
check_eq(_normalize_priority("urgent"), "medium", "normalize_priority: invalid → medium")
check_eq(_normalize_priority(None), "medium", "normalize_priority: None → medium")
check_eq(_normalize_difficulty("easy"), "easy", "normalize_difficulty: easy")
check_eq(_normalize_difficulty("hard"), "hard", "normalize_difficulty: hard")
check_eq(_normalize_difficulty("high"), "hard", "normalize_difficulty: 'high' maps to 'hard'")
check_eq(_normalize_difficulty("extreme"), "medium", "normalize_difficulty: invalid → medium")
check_eq(_round_half_hour(1.3), 1.5, "round_half_hour: 1.3 → 1.5")
check_eq(_round_half_hour(2.0), 2.0, "round_half_hour: 2.0 → 2.0")
check_eq(_round_half_hour(0.1), 0.5, "round_half_hour: minimum 0.5")

check_eq(_estimate_hours_from_pages(0), 2.0, "estimate_hours: 0 pages → 2.0h")
check_eq(_estimate_hours_from_pages(-5), 2.0, "estimate_hours: negative → 2.0h")
check(_estimate_hours_from_pages(20) > _estimate_hours_from_pages(5),
      "estimate_hours: more pages → more hours")

# ═══════════════════════════════════════════════════════════════════════════════
# 5. CLASSROOM DISPLAY UTILITIES
# ═══════════════════════════════════════════════════════════════════════════════

section("CLASSROOM DISPLAY (_clean_display_items)")

check_eq(_clean_display_items(["hello", "world"]), ["hello", "world"],
          "display_items: plain strings")
check("What is 2+2?" in _clean_display_items([{"question": "What is 2+2?"}]),
      "display_items: dict question field")
check("Title A" in _clean_display_items([{"title": "Title A"}]),
      "display_items: dict title field")
check("text val" in _clean_display_items([{"text": "text val"}]),
      "display_items: dict text field")
check("label val" in _clean_display_items([{"label": "label val"}]),
      "display_items: dict label field")
check_eq(len(_clean_display_items([f"i{i}" for i in range(20)], limit=5)), 5,
          "display_items: limit enforced")
check_eq(_clean_display_items(None), [], "display_items: None → []")
check_eq(_clean_display_items("string"), [], "display_items: string → []")
check_eq(_clean_display_items(42), [], "display_items: int → []")
check(len(_clean_display_items(["x"*300])[0]) <= 220, "display_items: long items truncated")
check_eq(_clean_display_items(["", "  ", "hello"]), ["hello"],
          "display_items: empty items filtered")

# ═══════════════════════════════════════════════════════════════════════════════
# 6. AI SERVICE STATIC METHODS
# ═══════════════════════════════════════════════════════════════════════════════

section("AI SERVICE STATIC METHODS (key detection, retries, JSON, audio)")

# key detection
check(_is_groq_key("gsk_abc123"), "is_groq_key: gsk_ prefix")
check(not _is_groq_key("sk-abc123"), "is_groq_key: sk- → false")
check(not _is_groq_key(""), "is_groq_key: empty → false")
check(_is_openrouter_key("sk-or-v1-abc"), "is_openrouter_key: sk-or-v1- prefix")
check(not _is_openrouter_key("sk-abc"), "is_openrouter_key: sk- → false")

# retryable errors
class FakeErr(Exception):
    def __init__(self, msg, status_code=None):
        super().__init__(msg)
        if status_code:
            self.status_code = status_code

check(_is_retryable_error(FakeErr("Rate limit exceeded")), "retryable: rate limit message")
check(_is_retryable_error(FakeErr("ok", 429)), "retryable: status 429")
check(_is_retryable_error(FakeErr("ok", 500)), "retryable: status 500")
check(_is_retryable_error(FakeErr("ok", 503)), "retryable: status 503")
check(not _is_retryable_error(FakeErr("Invalid API key")), "retryable: auth error → false")
check(_is_retryable_error(FakeErr("quota exceeded")), "retryable: quota message")
check(_is_retryable_error(FakeErr("Request timed out")), "retryable: timeout message")
check(_is_retryable_error(FakeErr("service unavailable")), "retryable: unavailable message")
check(_is_retryable_error(FakeErr("overloaded")), "retryable: overloaded message")
check(_is_retryable_error(FakeErr("tokens per day limit")), "retryable: tpd message")
check(_is_retryable_error(FakeErr("insufficient credits")), "retryable: credits message")

# transcription language
check_eq(_normalize_transcription_language("Hindi"), "hi", "transcription_lang: Hindi → hi")
check_eq(_normalize_transcription_language("Tamil"), "ta", "transcription_lang: Tamil → ta")
check_eq(_normalize_transcription_language("Telugu"), "te", "transcription_lang: Telugu → te")
check_eq(_normalize_transcription_language("Kannada"), "kn", "transcription_lang: Kannada → kn")
check_eq(_normalize_transcription_language("Malayalam"), "ml", "transcription_lang: Malayalam → ml")
check_eq(_normalize_transcription_language("Marathi"), "mr", "transcription_lang: Marathi → mr")
check_eq(_normalize_transcription_language("Gujarati"), "gu", "transcription_lang: Gujarati → gu")
check_eq(_normalize_transcription_language("Bengali"), "bn", "transcription_lang: Bengali → bn")
check_eq(_normalize_transcription_language("punjabi"), "pa", "transcription_lang: punjabi → pa")
check_eq(_normalize_transcription_language("odia"), "or", "transcription_lang: odia → or")
check_eq(_normalize_transcription_language(None), None, "transcription_lang: None → None")
check_eq(_normalize_transcription_language(""), None, "transcription_lang: empty → None")
check_eq(_normalize_transcription_language("hi-IN"), "hi", "transcription_lang: locale hi-IN → hi")
check_eq(_normalize_transcription_language("english (india)"), "en",
          "transcription_lang: 'english (india)' → en")
check_eq(_normalize_transcription_language("HINDI"), "hi", "transcription_lang: uppercase → hi")
check(_normalize_transcription_language("klingon") is None,
      "transcription_lang: unknown → None")

# audio content type
check_eq(_normalize_audio_content_type("audio/wav"), "audio/wav", "audio_ct: wav")
check_eq(_normalize_audio_content_type("audio/wav; charset=utf-8"), "audio/wav",
          "audio_ct: strips params")
check_eq(_normalize_audio_content_type(None), "audio/wav", "audio_ct: None → wav")
check_eq(_normalize_audio_content_type(""), "audio/wav", "audio_ct: empty → wav")
check_eq(_normalize_audio_content_type("AUDIO/WAV"), "audio/wav", "audio_ct: uppercase → lowercase")

# build audio upload file
af = _build_audio_upload_file(b"test", "audio", "audio/wav")
check(af.name.endswith(".wav"), "audio_file: extension added from mime")
af.close()

af2 = _build_audio_upload_file(b"test", "rec.mp3", "audio/mpeg")
check_eq(af2.name, "rec.mp3", "audio_file: existing extension kept")
af2.close()

af3 = _build_audio_upload_file(b"hello", "test.wav", "audio/wav")
check_eq(af3.tell(), 0, "audio_file: seeked to start")
check_eq(af3.read(), b"hello", "audio_file: content correct")
af3.close()

af4 = _build_audio_upload_file(b"data", "../../../etc/passwd.wav", "audio/wav")
check("/" not in af4.name, "audio_file: path traversal stripped")
af4.close()

# ═══════════════════════════════════════════════════════════════════════════════
# 7. JSON EXTRACTION
# ═══════════════════════════════════════════════════════════════════════════════

section("JSON EXTRACTION (_extract_balanced_json_snippet, _extract_json_content)")

check_eq(_extract_json_content('{"k":"v"}'), {"k":"v"}, "json_content: plain object")
check_eq(_extract_json_content('["a","b"]'), ["a","b"], "json_content: plain array")
check_eq(_extract_json_content('```json\n{"k":"v"}\n```'), {"k":"v"},
          "json_content: json code block")
check_eq(_extract_json_content('```\n{"k":"v"}\n```'), {"k":"v"},
          "json_content: plain code block")
check_eq(_extract_json_content('   {"x":1}   '), {"x":1}, "json_content: strips whitespace")
check_raises(lambda: _extract_json_content("not json"), json.JSONDecodeError,
             "json_content: invalid raises JSONDecodeError")

s1 = _extract_balanced_json_snippet('prefix {"k":"v"} suffix')
check_eq(s1, '{"k":"v"}', "balanced_snippet: extracts object")
s2 = _extract_balanced_json_snippet('x [1,2,3] y')
check_eq(s2, "[1,2,3]", "balanced_snippet: extracts array")
check(_extract_balanced_json_snippet("plain text") is None,
      "balanced_snippet: no JSON → None")
s3 = _extract_balanced_json_snippet('{"outer":{"inner":"v"}}')
check(s3 is not None and json.loads(s3)["outer"]["inner"] == "v",
      "balanced_snippet: nested structure")
s4 = _extract_balanced_json_snippet('{"msg":"say \\"hi\\""}')
check(s4 is not None, "balanced_snippet: escaped quotes handled")
s5 = _extract_balanced_json_snippet('{"key":"val{ue}"}')
check(s5 is not None and json.loads(s5)["key"] == "val{ue}",
      "balanced_snippet: braces inside strings handled")

# ═══════════════════════════════════════════════════════════════════════════════
# 8. LANGUAGE & SCRIPT DETECTION
# ═══════════════════════════════════════════════════════════════════════════════

section("LANGUAGE & SCRIPT DETECTION (_text_matches_target_language, all 9 languages)")

# Each native sample must match its own language
for lang, text in NATIVE_SAMPLES.items():
    check(_text_matches_target_language(text, lang),
          f"lang_detect: {lang} native text detected correctly")

# English text must NOT match any Indian language
for lang in NATIVE_SAMPLES:
    check(not _text_matches_target_language(ENGLISH_TEXT, lang),
          f"lang_detect: English text rejected for {lang}")

# Special cases
check(_text_matches_target_language(ENGLISH_TEXT, "English"),
      "lang_detect: English target always True")
check(_text_matches_target_language(NATIVE_SAMPLES["Hindi"], "English"),
      "lang_detect: any text passes English target")
check(_text_matches_target_language(NATIVE_SAMPLES["Hindi"], None),
      "lang_detect: None target always True")
check(_text_matches_target_language("", "Hindi") is False,
      "lang_detect: empty text fails Hindi")
check(_text_matches_target_language("anything", "Swahili"),
      "lang_detect: unknown language → True (no pattern)")

# Cross-language: Hindi text must not match Tamil or Telugu
check(not _text_matches_target_language(NATIVE_SAMPLES["Hindi"], "Tamil"),
      "lang_detect: Hindi text ≠ Tamil")
check(not _text_matches_target_language(NATIVE_SAMPLES["Hindi"], "Telugu"),
      "lang_detect: Hindi text ≠ Telugu")
check(not _text_matches_target_language(NATIVE_SAMPLES["Tamil"], "Malayalam"),
      "lang_detect: Tamil text ≠ Malayalam")

# UI term protection
protected, reps = _protect_ui_terms("Welcome to Sahayak AI, upload a PDF and run OCR")
check("Sahayak AI" not in protected, "ui_protect: Sahayak AI replaced")
check("PDF" not in protected, "ui_protect: PDF replaced")
check("OCR" not in protected, "ui_protect: OCR replaced")
restored = _restore_ui_terms(protected, reps)
check_eq(restored, "Welcome to Sahayak AI, upload a PDF and run OCR",
          "ui_restore: full round-trip")

p2, r2 = _protect_ui_terms("No special terms here")
check_eq(p2, "No special terms here", "ui_protect: unchanged if no terms")
check_eq(len(r2), 0, "ui_protect: empty replacements if no terms")

# Multiple terms
txt = "Sahayak AI uses PDF, TOC, AI, API, OCR, and Q&A"
p3, r3 = _protect_ui_terms(txt)
check(len(r3) >= 3, "ui_protect: multiple terms protected")
check_eq(_restore_ui_terms(p3, r3), txt, "ui_restore: all terms restored")

# Language code resolution
codes = {"Hindi":"hi","Tamil":"ta","Telugu":"te","Kannada":"kn",
         "Malayalam":"ml","Marathi":"mr","Gujarati":"gu","Bengali":"bn"}
for lang, code in codes.items():
    check_eq(_resolve_ui_language_code(lang), code, f"lang_code: {lang} → {code}")

# ═══════════════════════════════════════════════════════════════════════════════
# 9. UI STRING FLATTENING
# ═══════════════════════════════════════════════════════════════════════════════

section("UI STRING FLATTENING (_flatten_ui_strings, _set_nested_value)")

flat = _flatten_ui_strings({"title":"Hello","desc":"World"})
texts = [t for _,t in flat]
check("Hello" in texts and "World" in texts, "flatten: flat dict extracts all strings")

flat2 = _flatten_ui_strings({"nav":{"home":"Home","about":"About"}})
texts2 = [t for _,t in flat2]
check("Home" in texts2 and "About" in texts2, "flatten: nested dict extracts all strings")

flat3 = _flatten_ui_strings({"id":"skip","name":"Keep"})
keys3 = [path[-1] for path,_ in flat3]
check("id" not in keys3, "flatten: 'id' key not translatable")
check("name" in keys3, "flatten: 'name' key is translatable")

flat4 = _flatten_ui_strings({"key":"","other":"hello"})
texts4 = [t for _,t in flat4]
check("" not in texts4, "flatten: empty strings excluded")

flat5 = _flatten_ui_strings({"items":["First","Second"]})
texts5 = [t for _,t in flat5]
check("First" in texts5 and "Second" in texts5, "flatten: list values extracted")

flat6 = _flatten_ui_strings({"count":"123"})
texts6 = [t for _,t in flat6]
check("123" not in texts6, "flatten: numeric strings excluded (no alpha chars)")

# _set_nested_value
cont1 = {"a":"old"}
_set_nested_value(cont1, ("a",), "new")
check_eq(cont1["a"], "new", "set_nested: flat dict")

cont2 = {"nav":{"home":"Home"}}
_set_nested_value(cont2, ("nav","home"), "Accueil")
check_eq(cont2["nav"]["home"], "Accueil", "set_nested: nested dict")

cont3 = {"items":["first","second"]}
_set_nested_value(cont3, ("items", 1), "updated")
check_eq(cont3["items"][1], "updated", "set_nested: list index")

# ═══════════════════════════════════════════════════════════════════════════════
# 10. FALLBACK GENERATORS
# ═══════════════════════════════════════════════════════════════════════════════

section("FALLBACK GENERATORS (quiz, summary, lesson plan, worksheet)")

# fallback quiz
q5 = _build_fallback_quiz_questions(SAMPLE_TEXT, SAMPLE_TITLE, 5)
check_eq(len(q5), 5, "fallback_quiz: returns 5 questions")
for q in q5:
    check("question" in q, "fallback_quiz: has question field")
    check("question_type" in q, "fallback_quiz: has question_type field")
    check("options" in q, "fallback_quiz: has options field")
    check("correct_answer" in q, "fallback_quiz: has correct_answer field")
    check("difficulty" in q, "fallback_quiz: has difficulty field")
    check(q["question_type"] in {"multiple_choice","true_false"},
          f"fallback_quiz: valid question_type ({q['question_type']})")
    if q["options"]:
        check(q["correct_answer"] in q["options"],
              "fallback_quiz: correct_answer in options")

q1 = _build_fallback_quiz_questions("short text", "Ch", 1)
check(len(q1) == 1, "fallback_quiz: min 1 question")
q20 = _build_fallback_quiz_questions(SAMPLE_TEXT, SAMPLE_TITLE, 25)
check(len(q20) <= 20, "fallback_quiz: max 20 questions")
q_empty = _build_fallback_quiz_questions("", "Empty", 3)
check(len(q_empty) == 3, "fallback_quiz: empty text still returns questions")

# true/false must have exactly {"True","False"} options
for q in _build_fallback_quiz_questions(SAMPLE_TEXT, SAMPLE_TITLE, 10):
    if q["question_type"] == "true_false":
        check(set(q["options"]) == {"True","False"},
              "fallback_quiz: true_false has exactly True/False options")

# fallback summary
s = _build_fallback_summary(SAMPLE_TEXT, SAMPLE_TITLE)
check(SAMPLE_TITLE in s, "fallback_summary: includes chapter title")
check(len(s) > len(SAMPLE_TITLE), "fallback_summary: includes content beyond title")
check(isinstance(s, str), "fallback_summary: returns string")
s_empty = _build_fallback_summary("", "Ch1")
check("Ch1" in s_empty, "fallback_summary: empty text has chapter title")

# fallback lesson plan
plan = _build_fallback_lesson_plan(SAMPLE_TEXT, SAMPLE_TITLE)
for key in ["lesson_title","duration_minutes","objectives","materials_needed","activities","assessment"]:
    check(key in plan, f"fallback_plan: has key '{key}'")
check(isinstance(plan["objectives"], list) and len(plan["objectives"]) > 0,
      "fallback_plan: objectives non-empty list")
check(isinstance(plan["activities"], list) and len(plan["activities"]) > 0,
      "fallback_plan: activities non-empty list")
plan60 = _build_fallback_lesson_plan(SAMPLE_TEXT, SAMPLE_TITLE, 60)
check_eq(plan60["duration_minutes"], 60, "fallback_plan: duration respected")
for act in plan["activities"]:
    check("title" in act or "step" in act, "fallback_plan: activity has title/step")
    check("duration_minutes" in act, "fallback_plan: activity has duration_minutes")

# fallback worksheets
ws = _build_fallback_worksheet_questions(SAMPLE_TEXT, SAMPLE_TITLE, 6)
check(isinstance(ws, list), "fallback_worksheet: returns list")
check(len(ws) == 6, "fallback_worksheet: correct count")
types_ws = {q["question_type"] for q in ws}
check("short_answer" in types_ws, "fallback_worksheet: includes short_answer type")
for q in ws:
    check("question" in q, "fallback_worksheet: has question")
    check("question_type" in q, "fallback_worksheet: has question_type")

# ═══════════════════════════════════════════════════════════════════════════════
# 11. READING EVALUATION (pure math)
# ═══════════════════════════════════════════════════════════════════════════════

section("READING EVALUATION (SequenceMatcher scoring)")

def evaluate_reading(reference: str, transcript: str):
    ref_words = _normalize_words(reference)
    trans_words = _normalize_words(transcript)
    matcher = SequenceMatcher(None, ref_words, trans_words)
    matched = sum(block.size for block in matcher.get_matching_blocks())
    accuracy = round((matched / max(1, len(ref_words))) * 100, 2)
    length_delta = abs(len(ref_words) - len(trans_words))
    fluency = round(max(0.0, min(100.0, accuracy - length_delta * 1.5)), 2)
    missing, extra = [], []
    for opcode, a1, a2, b1, b2 in matcher.get_opcodes():
        if opcode in {"delete","replace"}:
            missing.extend(ref_words[a1:a2])
        if opcode in {"insert","replace"}:
            extra.extend(trans_words[b1:b2])
    return accuracy, fluency, missing, extra

ref = "The cat sat on the mat"
acc, flu, miss, extra = evaluate_reading(ref, ref)
check_eq(acc, 100.0, "reading_eval: perfect reading accuracy 100%")
check_eq(miss, [], "reading_eval: perfect reading no missing words")
check_eq(extra, [], "reading_eval: perfect reading no extra words")

acc2, _, miss2, _ = evaluate_reading("the cat sat on the mat", "the cat sat on mat")
check(acc2 < 100.0, "reading_eval: missing word → accuracy < 100")
check(len(miss2) > 0, "reading_eval: missing words detected")

_, _, _, extra2 = evaluate_reading("the cat sat", "the big cat sat")
check("big" in extra2, "reading_eval: extra word detected")

acc3, _, _, _ = evaluate_reading("one two three four five", "one two three")
check(0 < acc3 < 100, "reading_eval: partial match in range")
check_eq(round(acc3, 1), 60.0, "reading_eval: 3/5 = 60%")

acc4, flu4, miss4, _ = evaluate_reading("hello world", "")
check_eq(acc4, 0.0, "reading_eval: empty transcript → 0%")
check(len(miss4) == 2, "reading_eval: all words missing when empty transcript")

acc5, _, miss5, _ = evaluate_reading("The Quick Brown Fox", "the quick brown fox")
check_eq(acc5, 100.0, "reading_eval: case insensitive match")

# Hindi text
hin_acc, _, _, _ = evaluate_reading(
    "यह एक परीक्षण है जो हिंदी में है", "यह एक परीक्षण है"
)
check(hin_acc > 0, "reading_eval: Hindi text scored > 0")

# Fluency penalizes large length delta
_, flu_bad, _, _ = evaluate_reading(
    "one two three four five six seven eight nine ten", "one"
)
check(flu_bad < 50, "reading_eval: fluency penalizes large length delta")

# ═══════════════════════════════════════════════════════════════════════════════
# 12. LANGUAGE-FOCUSED GENERATION TESTS
# ═══════════════════════════════════════════════════════════════════════════════

section("LANGUAGE GENERATION (multilingual edge cases)")

# Fallback quiz works for every native language
for lang, text in NATIVE_SAMPLES.items():
    qs = _build_fallback_quiz_questions(text, f"Chapter ({lang})", 2)
    check(len(qs) == 2, f"lang_gen: fallback quiz for {lang} returns 2 questions")

# Fallback summary works for every native language
for lang, text in NATIVE_SAMPLES.items():
    s = _build_fallback_summary(text, f"Chapter ({lang})")
    check(isinstance(s, str) and len(s) > 0, f"lang_gen: fallback summary for {lang}")

# Script detection: Marathi and Hindi both use Devanagari (same range [ऀ-ॿ])
check(_text_matches_target_language(NATIVE_SAMPLES["Marathi"], "Hindi"),
      "lang_gen: Marathi (Devanagari) also matches Hindi pattern (same script)")
check(_text_matches_target_language(NATIVE_SAMPLES["Hindi"], "Marathi"),
      "lang_gen: Hindi also matches Marathi pattern (same script)")

# Pattern coverage: all 8 patterns must detect their native text
for lang in LANGUAGE_SCRIPT_PATTERNS:
    if lang in NATIVE_SAMPLES:
        check(bool(LANGUAGE_SCRIPT_PATTERNS[lang].search(NATIVE_SAMPLES[lang])),
              f"lang_gen: script pattern for {lang} matches native text")

# UI language codes correct
for lang, code in codes.items():
    check_eq(_resolve_ui_language_code(lang), code, f"lang_gen: UI code {lang} → {code}")

# Transcription aliases cover all 8 languages
for lang, expected in [("hindi","hi"),("tamil","ta"),("telugu","te"),("kannada","kn"),
                       ("malayalam","ml"),("marathi","mr"),("gujarati","gu"),("bengali","bn")]:
    check(_normalize_transcription_language(lang) == expected,
          f"lang_gen: transcription alias {lang} → {expected}")

# ═══════════════════════════════════════════════════════════════════════════════
# 13. API LIMIT / PROVIDER ROTATION LOGIC
# ═══════════════════════════════════════════════════════════════════════════════

section("API LIMIT & PROVIDER ROTATION LOGIC")

# All known rate-limit messages are caught
rate_msgs = [
    "rate limit exceeded", "429 too many requests", "quota exceeded",
    "insufficient credits", "tokens per day limit reached", "tpd limit",
    "daily limit reached", "temporarily unavailable", "service unavailable",
    "server error 500", "model overloaded", "connection error", "request timed out",
    "timeout error"
]
for msg in rate_msgs:
    check(_is_retryable_error(FakeErr(msg)), f"api_limit: '{msg[:30]}...' is retryable")

# Non-retriable errors are NOT caught
non_retry_msgs = [
    "Invalid API key", "Unauthorized: 401", "Not Found: 404",
    "Bad request: 400", "Forbidden: 403",
]
for msg in non_retry_msgs:
    check(not _is_retryable_error(FakeErr(msg)), f"api_limit: '{msg}' is NOT retryable")

# Status code checks
for code in [408, 429, 500, 502, 503, 504]:
    check(_is_retryable_error(FakeErr("ok", code)), f"api_limit: status {code} is retryable")
for code in [200, 201, 400, 401, 403, 404, 422]:
    check(not _is_retryable_error(FakeErr("ok", code)), f"api_limit: status {code} NOT retryable")

# ═══════════════════════════════════════════════════════════════════════════════
# 14. TEXT PROCESSING EDGE CASES (upload / extraction)
# ═══════════════════════════════════════════════════════════════════════════════

section("TEXT PROCESSING EDGE CASES (upload & extraction)")

# Various page marker formats
for marker in ["--- Page 1 ---", "--- Page 12 ---", "--- Page 3 (OCR) ---",
               "  --- Page 5 (pdfplumber)  ---  ", "--- Page 100 (vision) ---"]:
    result = _clean_extracted_text(marker)
    check(result == "", f"text_proc: page marker cleaned: {marker!r}")

# Multiple page markers
multi = "text1\n--- Page 1 ---\ntext2\n--- Page 2 ---\ntext3"
cleaned = _clean_extracted_text(multi)
check("--- Page" not in cleaned, "text_proc: multiple markers removed")
check("text1" in cleaned and "text3" in cleaned, "text_proc: content preserved between markers")

# Large text truncation in quiz generation (check function uses [:5000])
long_text = "word " * 2000  # ~10k chars
check(len(long_text) > 5000, "text_proc: long text > 5000 chars for testing")
qs_long = _build_fallback_quiz_questions(long_text, "Long Chapter", 3)
check(len(qs_long) == 3, "text_proc: fallback quiz handles long text")

# JSON repair: balanced snippet extraction with realistic malformed AI response
malformed = 'Some text before {"result": "data", "items": [1,2,3]} some after'
snippet = _extract_balanced_json_snippet(malformed)
check(snippet is not None, "text_proc: snippet extracted from surrounding text")
check(json.loads(snippet)["result"] == "data", "text_proc: snippet parses correctly")

# Nested JSON extraction
nested_json = '{"outer": {"inner": [{"deep": "value"}]}}'
result = _extract_json_content(nested_json)
check(result["outer"]["inner"][0]["deep"] == "value",
      "text_proc: deeply nested JSON extracted")

# Unicode handling in word normalization
unicode_texts = [
    ("नमस्ते दुनिया", 2, "Hindi"),
    ("இது தமிழ்", 2, "Tamil"),
    ("ఇది తెలుగు", 2, "Telugu"),
]
for text, expected_words, lang in unicode_texts:
    words = _normalize_words(text)
    check(len(words) == expected_words, f"text_proc: normalize_words for {lang} = {expected_words} words")

# ═══════════════════════════════════════════════════════════════════════════════
# 15. REGRESSION TESTS (specific bug fixes)
# ═══════════════════════════════════════════════════════════════════════════════

section("REGRESSION TESTS (specific bug fixes)")

# Verify comment is not present in the actual source file prompts
ai_src = AI_SVC.read_text(encoding="utf-8")

# Find generate_chapter_summary prompt area
summary_match = re.search(r"def generate_chapter_summary.*?(?=\n    def |\Z)", ai_src, re.DOTALL)
if summary_match:
    summary_body = summary_match.group(0)
    check("# Limit text to avoid token limits" not in summary_body,
          "REGRESSION: generate_chapter_summary prompt no longer contains stray comment")
else:
    R.fail("regression_check", "Could not find generate_chapter_summary")

# Find answer_chapter_question prompt area
qa_match = re.search(r"def answer_chapter_question.*?(?=\n    def |\ndef |\Z)", ai_src, re.DOTALL)
if qa_match:
    qa_body = qa_match.group(0)
    check("# Limit to manage token count" not in qa_body,
          "REGRESSION: answer_chapter_question prompt no longer contains stray comment")
else:
    R.fail("regression_check", "Could not find answer_chapter_question")

# Verify generate_lesson_plan uses repair
lp_match2 = re.search(r"def generate_lesson_plan.*?(?=\n    def |\ndef |\Z)", ai_src, re.DOTALL)
if lp_match2:
    lp_body2 = lp_match2.group(0)
    check("_extract_json_content_with_repair" in lp_body2,
          "REGRESSION: generate_lesson_plan uses _extract_json_content_with_repair")
    # Make sure the OLD plain call is not there
    old_call_present = bool(re.search(
        r"lesson_plan\s*=\s*self\._extract_json_content\b(?!_with_repair)", lp_body2
    ))
    check(not old_call_present,
          "REGRESSION: generate_lesson_plan does NOT use bare _extract_json_content for lesson plan")

# Fallback boundary conditions
q_boundary = _build_fallback_quiz_questions("x", "ch", 0)
check(len(q_boundary) >= 1, "REGRESSION: num_questions=0 still returns 1 question (min)")

# Reading feedback exact thresholds
check("Excellent" in _build_reading_feedback(90.0, 85.0, [], []),
      "REGRESSION: reading feedback exact threshold 90/85")
check("Excellent" not in _build_reading_feedback(89.9, 84.9, [], []),
      "REGRESSION: reading feedback below threshold is not Excellent")

# Normalize priority / difficulty don't crash on None
check_eq(_normalize_priority(None), "medium", "REGRESSION: priority None safe")
check_eq(_normalize_difficulty(None), "medium", "REGRESSION: difficulty None safe")

# Audio file with path traversal in filename
af_safe = _build_audio_upload_file(b"x", "../../evil.wav", "audio/wav")
check("/" not in af_safe.name and ".." not in af_safe.name,
      "REGRESSION: path traversal in audio filename neutralised")
af_safe.close()

# ═══════════════════════════════════════════════════════════════════════════════
# RESULTS
# ═══════════════════════════════════════════════════════════════════════════════

print(f"\n{'═'*60}")
print(f"  RESULTS: {R.passed} passed, {R.failed} failed  (total {R.passed+R.failed})")
print(f"{'═'*60}")

if R.failed:
    print(f"\n{FAIL} FAILED TESTS:")
    f