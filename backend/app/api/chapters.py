"""
API endpoints for chapter management.
Handles chapter detection, creation, and content extraction.
"""

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query
from sqlalchemy.orm import Session
from typing import List, Optional, Tuple
import os
import json
import re

from app.database.database import get_db
from app.database.models import Textbook, Chapter
from app.models.schemas import (
    ChapterResponse,
    ChapterCreate,
    ChapterUpdate,
    ChapterBatchCreate,
    ChapterBatchResponse,
    ChapterDetectionRequest,
    ChapterDetectionResponse,
    DetectedChapter,
    TextExtractionResponse,
    PageRangeRequest,
    SummaryRequest,
    SummaryResponse,
    WorksheetQuestion,
    WorksheetResponse,
    ChapterQuestionRequest,
    ChapterAnswerResponse,
    MessageResponse
)
from app.services.pdf_service import PDFService
from app.services.ai_service import AIService, get_ai_service
from app.config import settings

# Create router for chapter endpoints
router = APIRouter(prefix="/chapters", tags=["chapters"])

EXTRACTED_PAGE_MARKER_PATTERN = re.compile(r"^\s*---\s*Page\s+\d+(?:\s*\([^)]*\))?\s*---\s*$", re.MULTILINE)
PAGE_MARKER_CAPTURE_PATTERN = re.compile(r"^\s*---\s*Page\s+(\d+)(?:\s*\([^)]*\))?\s*---\s*$", re.IGNORECASE)
TOC_LINE_PATTERN = re.compile(r"^(?P<title>.+?)\s*(?:\.{2,}|\s{2,})\s*(?P<page>\d{1,4})\s*$")
STRUCTURED_HEADING_PATTERN = re.compile(
    r"^(?:introduction\b.*|(?:chapter|module|unit|lesson|part)\s+\d+\b.*)$",
    re.IGNORECASE,
)


def _normalize_title(value: str) -> str:
    """Normalize titles so TOC matching is resilient to punctuation and spacing."""
    normalized = re.sub(r"[_\W]+", " ", value.lower(), flags=re.UNICODE)
    normalized = re.sub(r"\s+", " ", normalized).strip()
    return normalized


def _build_toc_page_candidates(toc_text: str) -> List[Tuple[str, int]]:
    """Extract likely chapter-title/page pairs from TOC text."""
    candidates: List[Tuple[str, int]] = []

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
    """Score similarity between an AI-detected title and a TOC line."""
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
    """Infer a start page from raw TOC text when the model omits page numbers."""
    normalized_title = _normalize_title(title)
    best_page = 0
    best_score = 0.0

    for candidate_title, candidate_page in toc_candidates:
        score = _score_title_match(normalized_title, candidate_title)
        if score > best_score:
            best_score = score
            best_page = candidate_page

    return best_page if best_score >= 0.45 else 0


def _clean_extracted_text(text: Optional[str], max_length: int = 30000) -> str:
    """Remove internal extraction markers before returning or reusing text."""
    if not text:
        return ""

    cleaned = EXTRACTED_PAGE_MARKER_PATTERN.sub("", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    cleaned = cleaned.strip()
    
    # Extract relevant content (limit text length to reduce cognitive load on AI)
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length] + "\n\n[...Content truncated for relevance and cognitive load reduction...]"
        
    return cleaned


def _parse_structured_heading_number(title: str) -> int:
    match = re.match(r"^(?:chapter|module|unit|lesson|part)\s+(\d+)\b", title.strip(), re.IGNORECASE)
    return int(match.group(1)) if match else 0


def _extract_structured_heading_entries(toc_text: str) -> List[dict]:
    headings: List[dict] = []
    seen_titles = set()
    lines = toc_text.splitlines()
    index = 0
    current_page = 0

    while index < len(lines):
        raw_current = lines[index].strip()
        page_marker_match = PAGE_MARKER_CAPTURE_PATTERN.match(raw_current)
        if page_marker_match:
            current_page = int(page_marker_match.group(1))
            index += 1
            continue

        current = re.sub(r"\s+", " ", raw_current).strip()
        if not current or current.startswith("--- Page") or not STRUCTURED_HEADING_PATTERN.match(current):
            index += 1
            continue

        if current.lower().startswith("introduction"):
            parts = ["Introduction"]
        else:
            parts = [re.sub(r"\s+\d{1,4}$", "", current).strip(" .:-")]
        look_ahead = index + 1
        while look_ahead < len(lines):
            continuation = re.sub(r"\s+", " ", lines[look_ahead]).strip()
            if (
                not continuation
                or continuation.startswith("--- Page")
                or continuation.lower().startswith(("goal:", "outcome", "•", "-", "*"))
                or STRUCTURED_HEADING_PATTERN.match(continuation)
                or len(continuation) > 100
            ):
                break

            joined = " ".join(parts)
            if joined.count("(") <= joined.count(")") and not joined.endswith(("-", "&", "/", ",")):
                break

            parts.append(re.sub(r"\s+\d{1,4}$", "", continuation).strip(" .:-"))
            look_ahead += 1

        title = " ".join(part for part in parts if part).strip()
        normalized_title = _normalize_title(title)
        if title and normalized_title not in seen_titles:
            headings.append({
                "title": title,
                "source_page": current_page,
            })
            seen_titles.add(normalized_title)

        index = look_ahead

    return headings


def _extract_structured_headings_from_toc(toc_text: str) -> List[str]:
    return [entry["title"] for entry in _extract_structured_heading_entries(toc_text)]


def _looks_like_content_excerpt(text: str, toc_candidates: List[Tuple[str, int]]) -> bool:
    if toc_candidates:
        return False

    cleaned = _clean_extracted_text(text)
    word_count = len(re.findall(r"\w+", cleaned, flags=re.UNICODE))
    bullet_lines = sum(
        1
        for line in cleaned.splitlines()
        if line.strip().startswith(("•", "-", "*", "â€¢"))
    )
    page_marker_count = len(PAGE_MARKER_CAPTURE_PATTERN.findall(text))

    return word_count >= 250 or bullet_lines >= 3 or page_marker_count >= 2


def _merge_detected_chapters_with_structured_headings(chapters_raw: List[dict], structured_headings: List[str]) -> List[dict]:
    if not structured_headings:
        return chapters_raw

    used_indices = set()
    merged: List[dict] = []
    merged_titles = set()

    for sequence_number, heading_title in enumerate(structured_headings, start=1):
        heading_normalized = _normalize_title(heading_title)
        heading_label_number = _parse_structured_heading_number(heading_title)
        best_index = None
        best_score = 0.0

        for ai_index, chapter in enumerate(chapters_raw):
            if ai_index in used_indices:
                continue

            ai_title = str(chapter.get("title", "")).strip()
            ai_normalized = _normalize_title(ai_title)
            score = _score_title_match(heading_normalized, ai_normalized)

            if heading_normalized == ai_normalized:
                score = 1.0

            ai_label_number = _parse_structured_heading_number(ai_title)
            if heading_label_number and ai_label_number and heading_label_number == ai_label_number:
                score = max(score, 0.99)

            if score > best_score:
                best_score = score
                best_index = ai_index

        matched = chapters_raw[best_index] if best_index is not None and best_score >= 0.55 else {}
        if best_index is not None and best_score >= 0.55:
            used_indices.add(best_index)

        resolved_title = str(matched.get("title", "")).strip() if matched else ""
        if heading_label_number and _parse_structured_heading_number(resolved_title) != heading_label_number:
            resolved_title = heading_title
        if heading_title.lower().startswith("introduction:") or heading_title.lower() == "introduction":
            resolved_title = "Introduction"
        elif heading_title.lower().startswith("introduction") and not resolved_title.lower().startswith("introduction"):
            resolved_title = heading_title
        merged.append(
            {
                "title": resolved_title or heading_title,
                "chapter_number": sequence_number,
                "start_page": int(matched.get("start_page", 0) or 0),
                "end_page": int(matched.get("end_page", 0) or 0),
            }
        )
        merged_titles.add(heading_normalized)

    for ai_index, chapter in enumerate(chapters_raw):
        if ai_index in used_indices:
            continue

        ai_title = str(chapter.get("title", "")).strip()
        ai_normalized = _normalize_title(ai_title)
        if not ai_title or ai_normalized in merged_titles:
            continue

        merged.append(
            {
                "title": ai_title,
                "chapter_number": len(merged) + 1,
                "start_page": int(chapter.get("start_page", 0) or 0),
                "end_page": int(chapter.get("end_page", 0) or 0),
            }
        )

    return merged

@router.post("/detect", response_model=ChapterDetectionResponse)
def detect_chapters(
    request: ChapterDetectionRequest,
    db: Session = Depends(get_db)
):
    """
    Detect chapters from table of contents using AI.
    
    Either provide the TOC text directly or ensure the textbook has TOC pages set.
    """
    
    # Get the textbook
    textbook = db.query(Textbook).filter(Textbook.id == request.textbook_id).first()
    if not textbook:
        raise HTTPException(status_code=404, detail="Textbook not found")
        
    # If the user selected the whole book as TOC, treat it as one single chapter
    if textbook.toc_start_page == 1 and textbook.total_pages and textbook.toc_end_page >= textbook.total_pages - 1:
        return ChapterDetectionResponse(
            textbook_id=request.textbook_id,
            chapters=[
                DetectedChapter(
                    title="Complete Textbook",
                    chapter_number=1,
                    start_page=1,
                    end_page=textbook.total_pages
                )
            ]
        )
    
    # Get TOC text
    toc_text = request.toc_text
    if not toc_text:
        # Check if textbook has TOC pages set
        if not textbook.toc_text and (not textbook.toc_start_page or not textbook.toc_end_page):
            raise HTTPException(
                status_code=400, 
                detail="Table of contents not found. Please set TOC pages first or provide TOC text."
            )
        
        # Use stored TOC text or extract it
        if textbook.toc_text:
            toc_text = textbook.toc_text
        else:
            pdf_service = PDFService()
            toc_text = pdf_service.extract_text_from_pages(
                textbook.file_path,
                textbook.toc_start_page,
                textbook.toc_end_page
            )
            # Store for future use
            textbook.toc_text = toc_text
            db.commit()
    
    # Use AI to detect chapters
    ai_service = get_ai_service()
    try:
        # AI service now returns {"chapters": [...]}
        result = ai_service.detect_chapters_from_toc(toc_text)
        
        # Convert to response format with auto-fix for end_page
        chapters_raw = result.get("chapters", [])
        toc_candidates = _build_toc_page_candidates(toc_text)
        structured_heading_entries = _extract_structured_heading_entries(toc_text)
        chapters_raw = _merge_detected_chapters_with_structured_headings(
            chapters_raw,
            [entry["title"] for entry in structured_heading_entries]
        )
        structured_heading_page_map = {
            _normalize_title(entry["title"]): int(entry.get("source_page") or 0)
            for entry in structured_heading_entries
            if entry.get("title")
        }
        use_content_heading_pages = _looks_like_content_excerpt(toc_text, toc_candidates)
        chapters_list = []
        default_start_page = 1 if use_content_heading_pages else max(1, (textbook.toc_end_page or 0) + 1)
        previous_start_page = default_start_page - 1
        
        for i, ch in enumerate(chapters_raw):
            end_page = int(ch.get("end_page", 0) or 0)
            start_page = int(ch.get("start_page", 0) or 0)

            if use_content_heading_pages:
                start_page = structured_heading_page_map.get(_normalize_title(ch.get("title", "")), 0) or start_page

            if start_page <= 0:
                start_page = _infer_start_page_from_toc(ch.get("title", ""), toc_candidates)

            if start_page <= 0:
                start_page = max(default_start_page, previous_start_page + 1)
            
            # Auto-fix end_page if it's 0
            if end_page == 0 and i < len(chapters_raw) - 1:
                next_ch = chapters_raw[i + 1]
                next_start_page = int(next_ch.get("start_page", 0) or 0)
                if use_content_heading_pages:
                    next_start_page = structured_heading_page_map.get(_normalize_title(next_ch.get("title", "")), 0) or next_start_page
                if next_start_page <= 0:
                    next_start_page = _infer_start_page_from_toc(next_ch.get("title", ""), toc_candidates)
                end_page = max(start_page, next_start_page - 1) if next_start_page > 0 else 0
            elif end_page == 0 and use_content_heading_pages and textbook.total_pages:
                end_page = textbook.total_pages

            if end_page and end_page < start_page:
                end_page = start_page

            previous_start_page = start_page
            
            chapters_list.append(
                DetectedChapter(
                    title=ch["title"],
                    chapter_number=ch["chapter_number"],
                    start_page=start_page,
                    end_page=end_page
                )
            )
        
        return ChapterDetectionResponse(
            textbook_id=request.textbook_id,
            chapters=chapters_list
        )
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to detect chapters: {str(e)}")

@router.post("/batch", response_model=ChapterBatchResponse)
def create_chapters_batch(
    batch_data: ChapterBatchCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    async_processing: bool = True  # New parameter for async processing
):
    """
    Create multiple chapters at once for a textbook.
    
    - **async_processing**: If True (default), heavy PDF processing is done in background.
                           Returns immediately with chapter records.
                           If False, processes synchronously (may take longer).
    
    This endpoint can trigger background tasks to:
    - Split PDFs for each chapter
    - Extract text from each chapter
    """
    
    # Verify textbook exists
    textbook = db.query(Textbook).filter(Textbook.id == batch_data.textbook_id).first()
    if not textbook:
        raise HTTPException(status_code=404, detail="Textbook not found")
    
    if not os.path.exists(textbook.file_path):
        raise HTTPException(status_code=404, detail="Textbook PDF file not found")
    
    created_chapters = []
    skipped_chapters = []
    pdf_service = PDFService()
    
    # Create chapters directory if it doesn't exist
    os.makedirs(settings.chapters_dir, exist_ok=True)
    
    for i, chapter_data in enumerate(batch_data.chapters):
        # Check if chapter already exists
        existing = db.query(Chapter).filter(
            Chapter.textbook_id == batch_data.textbook_id,
            Chapter.chapter_number == chapter_data.chapter_number
        ).first()
        
        if existing:
            skipped_chapters.append(chapter_data.chapter_number)
            continue  # Skip if chapter already exists
        
        # Auto-fix end_page if it's 0 or invalid
        end_page = chapter_data.end_page
        if end_page == 0:
            # Try to use the next chapter's start_page - 1
            if i < len(batch_data.chapters) - 1:
                next_chapter = batch_data.chapters[i + 1]
                end_page = next_chapter.start_page - 1
            else:
                # For the last chapter, use textbook's total pages
                end_page = textbook.total_pages if textbook.total_pages else chapter_data.start_page + 20
        elif i == len(batch_data.chapters) - 1 and textbook.total_pages and end_page < textbook.total_pages:
            end_page = textbook.total_pages
        
        # Ensure end_page is at least equal to start_page
        if end_page < chapter_data.start_page:
            end_page = chapter_data.start_page
        
        # Create chapter record
        chapter = Chapter(
            textbook_id=batch_data.textbook_id,
            chapter_number=chapter_data.chapter_number,
            title=chapter_data.title,
            start_page=chapter_data.start_page,
            end_page=end_page,
            processing_status="pending" if async_processing else "processing"
        )
        
        # Generate chapter PDF path
        chapter_filename = f"textbook_{batch_data.textbook_id}_chapter_{chapter_data.chapter_number}.pdf"
        chapter_pdf_path = os.path.join(settings.chapters_dir, chapter_filename)
        chapter.pdf_path = chapter_pdf_path
        
        # Add chapter to database first
        db.add(chapter)
        db.flush()  # Flush to get the ID without committing
        created_chapters.append(chapter)
        
        if async_processing:
            # Schedule background processing for this chapter
            background_tasks.add_task(
                process_chapter_async,
                chapter_id=chapter.id,
                textbook_path=textbook.file_path,
                chapter_pdf_path=chapter_pdf_path,
                start_page=chapter_data.start_page,
                end_page=end_page,
                db_url=str(db.bind.url)  # Pass DB URL for background task
            )
        else:
            # Process synchronously with timeout protection
            try:
                # Split PDF for this chapter (with timeout)
                pdf_service.split_pdf_by_pages(
                    textbook.file_path,
                    chapter_pdf_path,
                    chapter_data.start_page,
                    end_page
                )
                
                # For synchronous mode, skip OCR to prevent hanging
                # Text extraction can be done later via separate endpoint
                chapter.processing_status = "pdf_ready"
                
            except Exception as e:
                print(f"Error processing chapter {chapter_data.chapter_number}: {e}")
                chapter.processing_status = "failed"
                chapter.processing_error = str(e)
    
    # Commit all chapters
    db.commit()
    
    # Refresh to get IDs
    for chapter in created_chapters:
        db.refresh(chapter)
    
    response = ChapterBatchResponse(
        created_count=len(created_chapters),
        chapters=created_chapters
    )
    
    # Add info about processing mode
    if async_processing:
        response.message = f"Created {len(created_chapters)} chapters. PDF processing scheduled in background."
    else:
        response.message = f"Created {len(created_chapters)} chapters with PDFs."
    
    if skipped_chapters:
        response.message += f" Skipped {len(skipped_chapters)} existing chapters: {skipped_chapters}"
    
    return response


def process_chapter_async(
    chapter_id: int,
    textbook_path: str,
    chapter_pdf_path: str,
    start_page: int,
    end_page: int,
    db_url: str
):
    """
    Background task to process a chapter's PDF and extract text.
    Runs asynchronously after the API response is sent.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    
    # Create new database session for background task
    engine = create_engine(db_url)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = SessionLocal()
    
    try:
        # Get the chapter
        chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
        if not chapter:
            return
        
        chapter.processing_status = "processing"
        db.commit()
        
        pdf_service = PDFService()
        
        # Split PDF
        try:
            pdf_service.split_pdf_by_pages(
                textbook_path,
                chapter_pdf_path,
                start_page,
                end_page
            )
            chapter.processing_status = "pdf_ready"
            db.commit()
        except Exception as e:
            chapter.processing_status = "pdf_failed"
            chapter.processing_error = f"PDF split failed: {str(e)}"
            db.commit()
            return
        
        # Extract text (optional, can be done separately)
        try:
            chapter_text = pdf_service.extract_text_from_pages(
                textbook_path,
                start_page,
                end_page,
                ocr_fallback=True,  # Enable OCR to ensure all text is extracted
                ocr_language="eng+hin+tam+tel+kan+mal+mar+guj+ben+pan+ori"  # Support multiple languages
            )
            chapter.extracted_text = chapter_text
            chapter.processing_status = "completed"
        except Exception as e:
            chapter.processing_status = "text_extraction_failed"
            chapter.processing_error = f"Text extraction failed: {str(e)}"
        
        db.commit()
        
    except Exception as e:
        # Catch-all: mark chapter as failed so the UI can surface the error
        # instead of freezing at 'processing' indefinitely.
        error_detail = f"Background processing crashed: {str(e)}"
        print(f"Background processing error for chapter {chapter_id}: {e}")
        import traceback
        traceback.print_exc()
        try:
            chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
            if chapter:
                chapter.processing_status = "failed"
                chapter.processing_error = error_detail[:500]
                db.commit()
        except Exception:
            pass  # DB itself is broken; nothing more we can do
    finally:
        db.close()

@router.get("/textbook/{textbook_id}/processing-status")
def get_chapters_processing_status(
    textbook_id: int,
    db: Session = Depends(get_db)
):
    """
    Get processing status for all chapters of a textbook.
    
    Returns a summary of chapter processing states.
    """
    
    # Verify textbook exists
    textbook = db.query(Textbook).filter(Textbook.id == textbook_id).first()
    if not textbook:
        raise HTTPException(status_code=404, detail="Textbook not found")
    
    chapters = db.query(Chapter).filter(
        Chapter.textbook_id == textbook_id
    ).order_by(Chapter.chapter_number).all()
    
    status_summary = {
        "total": len(chapters),
        "pending": 0,
        "processing": 0,
        "pdf_ready": 0,
        "completed": 0,
        "failed": 0,
        "text_extraction_failed": 0,
        "pdf_failed": 0
    }
    
    chapter_statuses = []
    for chapter in chapters:
        status = chapter.processing_status or "pending"
        if status in status_summary:
            status_summary[status] += 1
        
        chapter_statuses.append({
            "id": chapter.id,
            "chapter_number": chapter.chapter_number,
            "title": chapter.title,
            "status": status,
            "error": chapter.processing_error,
            "has_pdf": bool(chapter.pdf_path and os.path.exists(chapter.pdf_path)),
            "has_text": bool(chapter.extracted_text)
        })
    
    return {
        "textbook_id": textbook_id,
        "summary": status_summary,
        "chapters": chapter_statuses
    }

@router.post("/{chapter_id}/reprocess")
def reprocess_chapter(
    chapter_id: int,
    background_tasks: BackgroundTasks,
    force: bool = False,
    db: Session = Depends(get_db)
):
    """
    Reprocess a failed or incomplete chapter.
    
    - **chapter_id**: ID of the chapter to reprocess
    - **force**: Force reprocessing even if already completed
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    # Check if already processing
    if chapter.processing_status == "processing":
        return {"message": "Chapter is already being processed"}
    
    # Check if already completed
    if chapter.processing_status == "completed" and not force:
        return {"message": "Chapter already processed successfully. Use force=true to reprocess."}
    
    textbook = chapter.textbook
    
    # Reset status
    chapter.processing_status = "pending"
    chapter.processing_error = None
    db.commit()
    
    # Schedule background processing
    background_tasks.add_task(
        process_chapter_async,
        chapter_id=chapter.id,
        textbook_path=textbook.file_path,
        chapter_pdf_path=chapter.pdf_path,
        start_page=chapter.start_page,
        end_page=chapter.end_page,
        db_url=str(db.bind.url)
    )
    
    return {
        "message": f"Chapter '{chapter.title}' scheduled for reprocessing",
        "chapter_id": chapter.id
    }

@router.get("/textbook/{textbook_id}", response_model=List[ChapterResponse])
def list_chapters_by_textbook(
    textbook_id: int,
    db: Session = Depends(get_db)
):
    """
    Get all chapters for a specific textbook.
    
    - **textbook_id**: ID of the textbook
    """
    
    # Verify textbook exists
    textbook = db.query(Textbook).filter(Textbook.id == textbook_id).first()
    if not textbook:
        raise HTTPException(status_code=404, detail="Textbook not found")
    
    chapters = db.query(Chapter).filter(
        Chapter.textbook_id == textbook_id
    ).order_by(Chapter.chapter_number).all()
    
    responses: List[ChapterResponse] = []
    for chapter in chapters:
        response = ChapterResponse.model_validate(chapter)
        response.extracted_text = _clean_extracted_text(chapter.extracted_text)
        responses.append(response)

    return responses

@router.get("/{chapter_id}", response_model=ChapterResponse)
def get_chapter(
    chapter_id: int,
    db: Session = Depends(get_db)
):
    """
    Get details of a specific chapter.
    
    - **chapter_id**: ID of the chapter
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    response = ChapterResponse.model_validate(chapter)
    response.extracted_text = _clean_extracted_text(chapter.extracted_text)
    return response

@router.patch("/{chapter_id}", response_model=ChapterResponse)
def update_chapter(
    chapter_id: int,
    update_data: ChapterUpdate,
    db: Session = Depends(get_db)
):
    """
    Update chapter information.
    
    - **chapter_id**: ID of the chapter to update
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    # Update only provided fields
    update_dict = update_data.dict(exclude_unset=True)
    
    # If page range is updated, regenerate PDF and text
    if "start_page" in update_dict or "end_page" in update_dict:
        start_page = update_dict.get("start_page", chapter.start_page)
        end_page = update_dict.get("end_page", chapter.end_page)
        
        pdf_service = PDFService()
        textbook = chapter.textbook
        
        try:
            # Regenerate chapter PDF
            if chapter.pdf_path:
                pdf_service.split_pdf_by_pages(
                    textbook.file_path,
                    chapter.pdf_path,
                    start_page,
                    end_page
                )
            
            # Re-extract text with Indian language OCR support
            chapter_text = pdf_service.extract_text_from_pages(
                textbook.file_path,
                start_page,
                end_page,
                ocr_fallback=True,
                ocr_language="eng+hin+tam+tel+kan+mal+mar+guj+ben+pan+ori"
            )
            chapter.extracted_text = chapter_text
            
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to update chapter content: {str(e)}")
    
    # Update fields
    for field, value in update_dict.items():
        setattr(chapter, field, value)
    
    db.commit()
    db.refresh(chapter)
    
    return chapter

@router.post("/{chapter_id}/reextract-text", response_model=ChapterResponse)
def reextract_chapter_text(
    chapter_id: int,
    ocr_language: str = "eng+hin+tam+tel+kan+mal+mar+guj+ben+pan+ori",
    ocr_enabled: bool = True,
    use_indian_extractor: bool = True,
    db: Session = Depends(get_db)
):
    """
    Re-extract text from a chapter with specific OCR settings.
    
    Useful when the initial extraction didn't capture Indian language text properly.
    
    - **chapter_id**: ID of the chapter
    - **ocr_language**: OCR languages to use (e.g., "eng+hin+tam" for English, Hindi, and Tamil)
    - **ocr_enabled**: Enable OCR for image-based PDFs
    - **use_indian_extractor**: Use specialized Indian language extraction method
    
    Supported languages:
    - eng: English
    - hin: Hindi
    - tam: Tamil  
    - tel: Telugu
    - kan: Kannada
    - mal: Malayalam
    - mar: Marathi
    - guj: Gujarati
    - ben: Bengali
    - pan: Punjabi
    - ori: Odia
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    pdf_service = PDFService()
    textbook = chapter.textbook
    
    try:
        # Use specialized Indian language extractor if requested
        if use_indian_extractor:
            chapter_text = pdf_service.extract_indian_language_text(
                textbook.file_path,
                chapter.start_page,
                chapter.end_page
            )
        else:
            # Re-extract text with specified OCR settings
            chapter_text = pdf_service.extract_text_from_pages(
                textbook.file_path,
                chapter.start_page,
                chapter.end_page,
                ocr_fallback=ocr_enabled,
                ocr_language=ocr_language
            )
        
        chapter.extracted_text = chapter_text
        db.commit()
        db.refresh(chapter)
        
        return chapter
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to re-extract text: {str(e)}")

@router.post("/{chapter_id}/generate-summary", response_model=SummaryResponse)
def generate_chapter_summary(
    chapter_id: int,
    force_regenerate: Optional[bool] = False,
    db: Session = Depends(get_db)
):
    """
    Generate or retrieve AI summary for a chapter.
    
    - **chapter_id**: ID of the chapter to summarize
    - **force_regenerate**: Force regeneration of summary even if it exists (default: False)
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    if not chapter.extracted_text or not chapter.extracted_text.strip():
        raise HTTPException(status_code=400, detail="Chapter text not extracted yet")
    
    # Check if summary already exists and return it unless forced to regenerate
    if chapter.summary and chapter.key_concepts and not force_regenerate:
        # Parse stored key concepts
        try:
            key_concepts = json.loads(chapter.key_concepts) if isinstance(chapter.key_concepts, str) else chapter.key_concepts
        except (json.JSONDecodeError, TypeError):
            key_concepts = []
        
        return SummaryResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            summary=chapter.summary,
            key_concepts=key_concepts
        )
    
    # Generate new summary if it doesn't exist or if forced
    ai_service = get_ai_service()
    
    try:
        # Generate summary
        summary = ai_service.generate_chapter_summary(
            _clean_extracted_text(chapter.extracted_text),
            chapter.title
        )
        
        # Extract key concepts
        key_concepts = ai_service.extract_key_concepts(_clean_extracted_text(chapter.extracted_text))
        
        # Store in database
        chapter.summary = summary
        chapter.key_concepts = json.dumps(key_concepts)
        db.commit()
        
        return SummaryResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            summary=summary,
            key_concepts=key_concepts
        )
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to generate summary: {str(e)}")

@router.post("/{chapter_id}/generate-worksheet", response_model=WorksheetResponse)
def generate_chapter_worksheet(
    chapter_id: int,
    num_questions: Optional[int] = 10,
    regenerate: bool = Query(False, description="Force regeneration of worksheet even if cached"),
    db: Session = Depends(get_db)
):
    """
    Generate a worksheet with questions for a chapter.
    Returns cached worksheet if exists, unless regenerate=true.
    
    - **chapter_id**: ID of the chapter to generate questions from
    - **num_questions**: Number of questions to generate (default 10, max 20)
    - **regenerate**: Force regeneration of worksheet (default: false)
    """
    # Limit the number of questions
    if num_questions > 20:
        num_questions = 20
    elif num_questions < 1:
        num_questions = 1
    
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    if not chapter.extracted_text or not chapter.extracted_text.strip():
        raise HTTPException(status_code=400, detail="Chapter text not extracted yet")
    
    # Import database operations
    from app.database.database import (
        get_worksheet_by_chapter_id,
        create_worksheet,
        update_worksheet
    )
    import json
    
    # Check if worksheet exists and regenerate flag is not set
    if not regenerate:
        existing_worksheet = get_worksheet_by_chapter_id(db, chapter_id)
        if existing_worksheet:
            # Parse stored worksheet and return it
            try:
                stored_questions = json.loads(existing_worksheet.content)
                questions = [
                    WorksheetQuestion(
                        question=q["question"],
                        question_type=q["question_type"],
                        options=q.get("options"),
                        correct_answer=q.get("correct_answer"),
                        difficulty=q.get("difficulty", "medium")
                    )
                    for q in stored_questions
                ]
                
                return WorksheetResponse(
                    chapter_id=chapter.id,
                    chapter_title=chapter.title,
                    total_questions=len(questions),
                    questions=questions
                )
            except json.JSONDecodeError:
                # If stored content is corrupted, regenerate
                pass
    
    ai_service = get_ai_service()
    
    try:
        # Generate worksheet questions
        questions_data = ai_service.generate_worksheet_questions(
            _clean_extracted_text(chapter.extracted_text),
            chapter.title,
            num_questions
        )
        
        # Convert to WorksheetQuestion objects
        questions = [
            WorksheetQuestion(
                question=q["question"],
                question_type=q["question_type"],
                options=q.get("options"),
                correct_answer=q.get("correct_answer"),
                difficulty=q.get("difficulty", "medium")
            )
            for q in questions_data
        ]
        
        # Store or update the worksheet in database
        worksheet_title = f"Worksheet for {chapter.title}"
        worksheet_content = json.dumps(questions_data, ensure_ascii=False)
        
        existing_worksheet = get_worksheet_by_chapter_id(db, chapter_id)
        if existing_worksheet:
            # Update existing worksheet
            update_worksheet(
                db,
                chapter_id=chapter_id,
                content=worksheet_content,
                title=worksheet_title,
                difficulty_level="mixed"  # Since we generate mixed difficulty questions
            )
        else:
            # Create new worksheet
            create_worksheet(
                db,
                chapter_id=chapter_id,
                title=worksheet_title,
                content=worksheet_content,
                difficulty_level="mixed"
            )
        
        return WorksheetResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            total_questions=len(questions),
            questions=questions
        )
    
    except Exception as e:
        message = str(e)
        if message.startswith("Failed to generate worksheet:"):
            message = message.replace("Failed to generate worksheet:", "", 1).strip()
        raise HTTPException(status_code=500, detail=f"Failed to generate worksheet: {message}")

@router.delete("/{chapter_id}/worksheet")
def delete_chapter_worksheet(
    chapter_id: int,
    db: Session = Depends(get_db)
):
    """
    Delete the cached worksheet for a chapter.
    Forces regeneration on next request.
    
    - **chapter_id**: ID of the chapter whose worksheet to delete
    """
    from app.database.database import delete_worksheet_by_chapter_id
    
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    deleted = delete_worksheet_by_chapter_id(db, chapter_id)
    if deleted:
        return {"message": f"Worksheet for chapter '{chapter.title}' has been deleted"}
    else:
        return {"message": f"No worksheet found for chapter '{chapter.title}'"}

@router.post("/{chapter_id}/ask-question", response_model=ChapterAnswerResponse)
def ask_chapter_question(
    chapter_id: int,
    request: ChapterQuestionRequest,
    db: Session = Depends(get_db)
):
    """
    Ask a question about a specific chapter and get an AI-powered answer.
    
    - **chapter_id**: ID of the chapter to ask about
    - **question**: The question or doubt about the chapter
    - **include_context**: Whether to use chapter context (default: true)
    - **conversation_history**: Optional previous Q&A for maintaining context
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    if not chapter.extracted_text or not chapter.extracted_text.strip():
        raise HTTPException(status_code=400, detail="Chapter text not extracted yet")
    
    ai_service = get_ai_service()
    
    try:
        # Get answer from AI service
        result = ai_service.answer_chapter_question(
            chapter_text=_clean_extracted_text(chapter.extracted_text) if request.include_context else "",
            chapter_title=chapter.title,
            question=request.question,
            conversation_history=request.conversation_history
        )
        
        # Return the response
        return ChapterAnswerResponse(
            chapter_id=chapter.id,
            chapter_title=chapter.title,
            question=request.question,
            answer=result["answer"],
            related_concepts=result.get("related_concepts", []),
            confidence_score=result.get("confidence_score")
        )
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to answer question: {str(e)}")

@router.post("/{chapter_id}/chat", response_model=ChapterAnswerResponse)
def chat_about_chapter(
    chapter_id: int,
    request: ChapterQuestionRequest,
    db: Session = Depends(get_db)
):
    """
    Interactive chat endpoint for discussing a chapter.
    Similar to ask-question but optimized for conversational interaction.
    
    - **chapter_id**: ID of the chapter to discuss
    - **question**: User's message or question
    - **conversation_history**: Previous conversation for context continuity
    """
    # This endpoint uses the same logic as ask_chapter_question
    # but you could customize it differently if needed
    return ask_chapter_question(chapter_id, request, db)

@router.delete("/{chapter_id}", response_model=MessageResponse)
def delete_chapter(
    chapter_id: int,
    db: Session = Depends(get_db)
):
    """
    Delete a chapter and its associated files.
    
    - **chapter_id**: ID of the chapter to delete
    """
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    
    if not chapter:
        raise HTTPException(status_code=404, detail="Chapter not found")
    
    # Delete chapter PDF if it exists
    if chapter.pdf_path and os.path.exists(chapter.pdf_path):
        try:
            os.remove(chapter.pdf_path)
        except Exception as e:
            print(f"Warning: Could not delete chapter file {chapter.pdf_path}: {e}")
    
    chapter_title = chapter.title
    db.delete(chapter)
    db.commit()
    
    return MessageResponse(
        message=f"Chapter '{chapter_ti