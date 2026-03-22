from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path

import fitz
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from app.config import settings
from app.main import app


def ensure_ai_settings() -> None:
    api_key = os.getenv("OPENAI_API_KEY") or settings.openai_api_key
    if not api_key:
        raise SystemExit("Set OPENAI_API_KEY before running this smoke test.")

    settings.openai_api_key = api_key
    settings.use_azure_openai = False


def build_sample_textbook(pdf_path: Path) -> None:
    document = fitz.open()

    toc_page = document.new_page()
    toc_page.insert_text(
        (72, 72),
        "Table of Contents\n"
        "1. Fractions ........ 2\n"
        "2. Decimals ........ 3\n"
        "3. Measurement ...... 4",
        fontsize=16,
    )

    chapter_pages = [
        (
            "Fractions",
            "Fractions are parts of a whole. A numerator shows the selected parts and the denominator shows the total equal parts.",
        ),
        (
            "Decimals",
            "Decimals represent values between whole numbers. Place value helps compare tenths, hundredths, and thousandths.",
        ),
        (
            "Measurement",
            "Measurement helps describe length, mass, and capacity using standard units so students can compare quantities correctly.",
        ),
    ]

    for title, body in chapter_pages:
        page = document.new_page()
        page.insert_text((72, 72), title, fontsize=20)
        page.insert_text((72, 120), body, fontsize=14)

    document.save(pdf_path)
    document.close()


def synthesize_reading_audio(audio_path: Path, text: str) -> None:
    escaped_path = str(audio_path).replace("'", "''")
    escaped_text = text.replace("'", "''")
    command = (
        "Add-Type -AssemblyName System.Speech; "
        "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        f"$synth.SetOutputToWaveFile('{escaped_path}'); "
        f"$synth.Speak('{escaped_text}'); "
        "$synth.Dispose()"
    )

    subprocess.run(
        ["powershell", "-NoProfile", "-Command", command],
        check=True,
        capture_output=True,
        text=True,
    )


def contains_script_characters(text: str, start: int, end: int) -> bool:
    return any(start <= ord(char) <= end for char in text)


def assert_step(condition: bool, description: str, details: str | None = None) -> None:
    if not condition:
        extra = f" :: {details}" if details else ""
        raise AssertionError(f"[FAIL] {description}{extra}")
    print(f"[PASS] {description}")
    if details:
        print(f"       {details}")


def main() -> int:
    ensure_ai_settings()

    with tempfile.TemporaryDirectory() as tmp_dir:
        temp_dir = Path(tmp_dir)
        pdf_path = temp_dir / "ppt_alignment_textbook.pdf"
        audio_path = temp_dir / "reading_sample.wav"
        build_sample_textbook(pdf_path)
        synthesize_reading_audio(audio_path, "Fractions are parts of a whole.")

        textbook_id = None

        with TestClient(app) as client:
            try:
                with pdf_path.open("rb") as pdf_file:
                    upload_response = client.post(
                        "/api/v1/textbooks/upload",
                        data={"title": "PPT Alignment Test", "author": "Codex"},
                        files={"file": (pdf_path.name, pdf_file, "application/pdf")},
                    )
                upload_response.raise_for_status()
                list_response = client.get("/api/v1/textbooks/?skip=0&limit=100")
                list_response.raise_for_status()
                textbooks = list_response.json()
                matching = [
                    item for item in textbooks
                    if item["title"] == "PPT Alignment Test" and item["original_filename"] == pdf_path.name
                ]
                if not matching:
                    raise AssertionError("Uploaded textbook was not returned by the listing endpoint.")
                textbook_id = matching[-1]["id"]
                assert_step(True, "Uploaded sample textbook", f"textbook_id={textbook_id}")

                toc_response = client.post(
                    f"/api/v1/extract/textbook/{textbook_id}/set-toc",
                    json={
                        "start_page": 1,
                        "end_page": 1,
                        "ocr_enabled": False,
                        "use_batch_vision": False,
                    },
                )
                toc_response.raise_for_status()
                toc_data = toc_response.json()
                assert_step(
                    "Fractions" in toc_data["extracted_text"],
                    "Extracted TOC text through the API",
                    toc_data["extracted_text"].splitlines()[0],
                )

                detect_response = client.post(
                    "/api/v1/chapters/detect",
                    json={"textbook_id": textbook_id},
                )
                detect_response.raise_for_status()
                detected = detect_response.json()["chapters"]
                assert_step(len(detected) == 3, "Detected three chapters from the TOC")

                batch_response = client.post(
                    "/api/v1/chapters/batch?async_processing=false",
                    json={"textbook_id": textbook_id, "chapters": detected},
                )
                batch_response.raise_for_status()
                batch_data = batch_response.json()
                assert_step(batch_data["created_count"] == 3, "Created chapters and extracted chapter content")

                chapter_id = batch_data["chapters"][0]["id"]

                extract_response = client.post(
                    f"/api/v1/chapters/{chapter_id}/reextract-text?ocr_enabled=false&use_indian_extractor=false"
                )
                extract_response.raise_for_status()
                extract_data = extract_response.json()
                assert_step(
                    "Fractions are parts of a whole" in (extract_data.get("extracted_text") or ""),
                    "Extracted chapter text for downstream AI features",
                )

                summary_response = client.post(f"/api/v1/chapters/{chapter_id}/generate-summary")
                summary_response.raise_for_status()
                summary_data = summary_response.json()
                assert_step(
                    "fraction" in summary_data["summary"].lower(),
                    "Generated a chapter summary",
                    summary_data["summary"][:120],
                )

                translation_response = client.post(
                    f"/api/v1/chapters/{chapter_id}/translate",
                    json={"source_type": "summary", "target_language": "Hindi"},
                )
                translation_response.raise_for_status()
                translation_data = translation_response.json()
                assert_step(
                    contains_script_characters(translation_data["translated_text"], 0x0900, 0x097F),
                    "Translated content into Hindi",
                    translation_data["translated_text"][:120],
                )

                lesson_plan_response = client.post(
                    f"/api/v1/chapters/{chapter_id}/generate-lesson-plan",
                    json={
                        "duration_minutes": 40,
                        "grade_level": "Grade 5",
                        "target_language": "Malayalam",
                    },
                )
                lesson_plan_response.raise_for_status()
                lesson_plan_data = lesson_plan_response.json()
                assert_step(
                    len(lesson_plan_data["activities"]) >= 3,
                    "Generated a lesson plan",
                    lesson_plan_data["lesson_title"],
                )

                quiz_response = client.post(
                    f"/api/v1/chapters/{chapter_id}/generate-quiz?num_questions=4&target_language=English"
                )
                quiz_response.raise_for_status()
                quiz_data = quiz_response.json()
                assert_step(
                    quiz_data["total_questions"] == 4,
                    "Generated a quiz",
                    quiz_data["questions"][0]["question"],
                )

                chat_response = client.post(
                    f"/api/v1/chapters/{chapter_id}/chat",
                    json={
                        "question": "भिन्न क्या है?",
                        "include_context": True,
                        "conversation_history": [],
                    },
                )
                chat_response.raise_for_status()
                chat_data = chat_response.json()
                assert_step(
                    contains_script_characters(chat_data["answer"], 0x0900, 0x097F),
                    "Answered a multilingual question in Hindi",
                    chat_data["answer"][:120],
                )

                with audio_path.open("rb") as audio_file:
                    reading_response = client.post(
                        f"/api/v1/chapters/{chapter_id}/reading-evaluation",
                        data={
                            "reference_text": "Fractions are parts of a whole.",
                            "language": "en",
                        },
                        files={"file": (audio_path.name, audio_file, "audio/wav")},
                    )
                reading_response.raise_for_status()
                reading_data = reading_response.json()
                assert_step(
                    reading_data["accuracy_score"] >= 75,
                    "Evaluated a spoken reading sample",
                    f"accuracy={reading_data['accuracy_score']} fluency={reading_data['fluency_score']}",
                )

                print("\nSmoke test completed successfully.")
                return 0
            finally:
                if textbook_id is not None:
                    client.delete(f"/api/v1/textbooks/{textbook_id}")


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(str(exc))
        sys.exit(1)
