# Sahayak AI Project Analysis

## Repository Mapping

- `backend/`
  - Source: `https://github.com/athul-bot89/backend/tree/force-push-branch`
  - Role: primary runnable FastAPI backend
  - Why chosen: smaller, cleaner backend with install instructions
- `frontend/`
  - Source: `https://github.com/athul-bot89/sahayak-ai`
  - Role: primary runnable React frontend
  - Confirmed: this repo contains a real frontend codebase
- `repo_backend55/`
  - Source: `https://github.com/athul-bot89/backend55`
  - Role: reference backend only
  - Reason not materialized as the main backend: it is much heavier, includes many extra docs/tests/dependencies, and was not needed to get a runnable split workspace

## What I Verified

- Frontend exists and builds successfully.
- Backend imports successfully after dependency fixes.
- Backend served successfully on `http://127.0.0.1:8000`.
- Frontend served successfully on `http://127.0.0.1:3000`.
- Verified backend health response:
  - `{"status":"healthy","service":"AI Teaching Assistant API","version":"1.0.0"}`

## Local Fixes Applied

These were needed to make the code runnable in this Windows workspace:

- `backend/requirements.txt`
  - Replaced `fitz` with `PyMuPDF`
  - Added `python-multipart` for FastAPI file upload routes
- `backend/app/config.py`
  - Changed default `USE_AZURE_OPENAI` fallback to `false` so it matches the repo's own `.env.example`
- `backend/app/models/schemas.py`
  - Fixed `StudyScheduleResponse` so `weekly_breakdown`, `conflicts`, and `recommendations` are returned to the frontend
- `backend/app/main.py`
  - Removed emoji startup logs that crashed the backend on Windows `cp1252` console encoding

## System Architecture

### Frontend

- Stack: React 19, React Router, Tailwind CSS, `react-pdf`, i18next
- Main app flow:
  - Public pages: home, about, login
  - Protected pages: library, book details
  - Auth is local mock auth, not backend auth
  - Demo login:
    - username: `teacher`
    - password: `password123`

### Backend

- Stack: FastAPI, SQLAlchemy, SQLite, OpenAI/Azure OpenAI, PyMuPDF, pdfplumber, pdf2image
- Storage:
  - `teaching_assistant.db`
  - `uploads/`
  - `chapters/`
- API groups:
  - `/api/v1/textbooks`
  - `/api/v1/chapters`
  - `/api/v1/extract`
  - `/api/v1/schedule`

## Functional Workflow

### Core textbook workflow

1. User logs into the frontend with mock teacher credentials.
2. User uploads a PDF textbook from the library page.
3. Backend stores PDF metadata in SQLite and the file in `uploads/`.
4. User opens book details and sets the table-of-contents page range in the PDF viewer.
5. Frontend calls the extraction endpoint to save TOC pages.
6. Frontend sends TOC text to chapter detection.
7. Backend asks OpenAI/Azure OpenAI to detect chapters from the TOC.
8. Backend creates chapter records and background processing jobs.
9. Backend splits chapter PDFs and optionally extracts text/OCR.
10. Frontend can then:
  - view chapters
  - regenerate text
  - generate summaries
  - generate worksheets
  - ask chapter questions
  - generate study schedules

### PDF workflow

- Full PDF download:
  - `GET /api/v1/textbooks/{id}/pdf`
- Page-range preview:
  - `GET /api/v1/textbooks/{id}/preview?start_page=...&end_page=...`
- TOC extraction:
  - `POST /api/v1/extract/textbook/{id}/set-toc`
- Chapter PDF generation:
  - `POST /api/v1/chapters/batch`

## System Design Notes

### Data model

- `Textbook`
  - metadata
  - TOC range and extracted TOC text
  - relationship to chapters
- `Chapter`
  - page range
  - generated chapter PDF path
  - extracted text
  - summary
  - processing status
- `Worksheet`
  - cached generated worksheet content
- `LessonPlan`
  - defined in schema/model but not yet central in current frontend flow

### Processing strategy

- PDF splitting is synchronous or background-triggered depending on endpoint usage.
- OCR and extraction can use direct text extraction first, then Vision/OCR fallback.
- AI-heavy features are backend-driven except one frontend voice-transcription path noted below.

## Integration Findings

### Good alignment

- Frontend textbook, TOC, chapter, PDF preview, summary, worksheet, and schedule flows mostly target real backend endpoints.
- Frontend expects backend on `http://localhost:8000`, which matches local dev usage.

### Important gaps and risks

- The frontend uses hardcoded backend URLs in many files instead of a shared environment-based API client.
- Authentication is frontend-only mock auth; there is no real backend auth or user model.
- Voice transcription in `frontend/src/components/ChaptersSection.js` calls OpenAI directly from the browser using `REACT_APP_OPENAI_API_KEY`.
  - This is a product/security risk because browser-side API keys are exposed to users.
- AI features require valid OpenAI or Azure OpenAI credentials.
  - Without keys, upload/listing/basic UI works, but AI-driven chapter detection, summaries, Q&A, and study-tip generation will fail.
- OCR paths that rely on `pdf2image` may require Poppler on Windows for some document flows.

## Recommended Product Interpretation

- `backend` is the operational API service.
- `frontend` is the teacher-facing web application.
- `backend55` looks like an older or broader experimental backend branch with more documentation and a much larger dependency surface.
- The project is already beyond prototype UI level, but not yet production-ready because:
  - auth is mock-only
  - API base URLs are hardcoded
  - secrets handling is inconsistent
  - dependency hygiene needed cleanup

## Run Instructions

### Backend

From `C:\Users\Tilin Bijoy\Desktop\sahayakaiog\backend`

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install --upgrade pip
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Optional:

```powershell
copy .env.example .env
```

Then set:

- `OPENAI_API_KEY=...`
- or Azure OpenAI values if using Azure

### Frontend

From `C:\Users\Tilin Bijoy\Desktop\sahayakaiog\frontend`

```powershell
npm install --legacy-peer-deps
npm start
```

Open:

- `http://localhost:3000`

Demo login:

- username: `teacher`
- password: `password123`

## Final Workspace Layout

```text
sahayakaiog/
├── backend/
├── frontend/
├── repo_backend55/
└── PROJECT_ANALYSIS.md
```

## Notes About the Provided Sources

- I did not download the Google Drive file because the GitHub repositories were sufficient to identify the frontend/backend split, analyze the architecture, and run the app locally.
- I kept downloads minimal by only materializing the two runnable repos and leaving `backend55` as a reference clone.
