"""
Classroom display API.
Provides temporary display sessions for projector or digital-board teaching views.
"""

from datetime import datetime
from html import escape
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse

from app.models.schemas import (
    ClassroomDisplayCreate,
    ClassroomDisplayResponse,
    ClassroomDisplayUpdate,
)

router = APIRouter(prefix="/classroom-display", tags=["Classroom Display"])

_display_sessions: dict[str, dict] = {}


def _build_display_url(request: Request, session_id: str) -> str:
    return f"{str(request.base_url).rstrip('/')}/api/v1/classroom-display/sessions/{session_id}/board"


def _to_response(session: dict, request: Request) -> ClassroomDisplayResponse:
    return ClassroomDisplayResponse(
        **session,
        display_url=_build_display_url(request, session["session_id"]),
    )


def _clean_display_items(items: Any, limit: int = 8) -> list[str]:
    if not isinstance(items, list):
        return []
    cleaned: list[str] = []
    for item in items:
        if isinstance(item, dict):
            text = item.get("question") or item.get("title") or item.get("text") or item.get("label") or ""
        else:
            text = str(item)
        text = " ".join(str(text).split())
        if text:
            cleaned.append(text[:220])
        if len(cleaned) >= limit:
            break
    return cleaned


def _render_content_panel(mode: str, content_data: dict | None) -> str:
    data = content_data or {}
    items = _clean_display_items(data.get("items") or data.get("questions") or data.get("points"))
    subtitle = escape(str(data.get("subtitle") or data.get("instruction") or "Ready for classroom discussion"))

    if mode in {"quiz", "worksheet"}:
        label = "Class Quiz" if mode == "quiz" else "Worksheet Practice"
        empty = "Generate a quiz or worksheet, then press Present to Screen."
        return f"""
        <div class="content-card">
          <div class="content-label">{escape(label)}</div>
          <p class="content-subtitle">{subtitle}</p>
          <div class="question-grid">
            {''.join(f'<article><span>Q{index + 1}</span><p>{escape(item)}</p></article>' for index, item in enumerate(items)) or f'<article class="wide"><span>...</span><p>{escape(empty)}</p></article>'}
          </div>
        </div>
        """

    if mode in {"summary", "lesson", "schedule"}:
        label = {
            "summary": "Quick Summary",
            "lesson": "Lesson Flow",
            "schedule": "Study Plan",
        }.get(mode, "Class Board")
        return f"""
        <div class="content-card">
          <div class="content-label">{escape(label)}</div>
          <p class="content-subtitle">{subtitle}</p>
          <ul class="big-points">
            {''.join(f'<li>{escape(item)}</li>' for item in items) or '<li>Choose something from the teacher screen to present here.</li>'}
          </ul>
        </div>
        """

    return """
    <div class="demo-board">
      <div class="demo-tile sun">Read</div>
      <div class="demo-tile leaf">Ask</div>
      <div class="demo-tile sage">Quiz</div>
      <div class="demo-tile paper">Practice</div>
    </div>
    """


@router.post("/sessions", response_model=ClassroomDisplayResponse)
def create_display_session(payload: ClassroomDisplayCreate, request: Request):
    """
    Create a temporary classroom display session.

    The backend cannot physically detect HDMI/cast hardware. Instead, this creates
    a stable board URL that the teacher can open on the laptop or connected display.
    """
    now = datetime.now()
    session_id = uuid4().hex[:12]
    display_title = payload.display_title or payload.chapter_title or payload.textbook_title

    session = {
        "session_id": session_id,
        "textbook_id": payload.textbook_id,
        "textbook_title": payload.textbook_title,
        "chapter_id": payload.chapter_id,
        "chapter_title": payload.chapter_title,
        "mode": payload.mode or "overview",
        "display_title": display_title,
        "teacher_note": payload.teacher_note,
        "content_data": payload.content_data or {},
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    }
    _display_sessions[session_id] = session
    return _to_response(session, request)


@router.get("/sessions/{session_id}", response_model=ClassroomDisplayResponse)
def get_display_session(session_id: str, request: Request):
    """Return the current state for a classroom display session."""
    session = _display_sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Classroom display session not found")
    return _to_response(session, request)


@router.get("/sessions/{session_id}/board", response_class=HTMLResponse)
def get_display_board(session_id: str):
    """Render a dependency-free classroom board page for projector or smart-board use."""
    session = _display_sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Classroom display session not found")

    status = escape("Ready for class" if session.get("is_active") else "Session closed")
    note = escape(session.get("teacher_note") or "Sahayak AI classroom display")
    chapter = escape(session.get("chapter_title") or "")
    display_title = escape(session["display_title"])
    textbook_title = escape(session["textbook_title"])
    mode = escape(session["mode"])
    content_panel = _render_content_panel(session["mode"], session.get("content_data"))

    return f"""
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="8" />
  <title>{display_title}</title>
  <style>
    :root {{
      --paper: #EEE5C2;
      --sun: #FAD564;
      --leaf: #D3DC7C;
      --sage: #8EBD9D;
      --river: #1B475D;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: clamp(16px, 3vw, 48px);
      font-family: "Source Sans 3", "Noto Sans", system-ui, sans-serif;
      color: #fffdf8;
      background:
        radial-gradient(circle at 12% 12%, rgba(250, 213, 100, 0.38), transparent 28%),
        radial-gradient(circle at 88% 78%, rgba(142, 189, 157, 0.32), transparent 30%),
        radial-gradient(circle at 50% 0%, rgba(238, 229, 194, 0.18), transparent 24%),
        linear-gradient(135deg, #1b475d, #244f61);
      overflow-x: hidden;
    }}
    body::before, body::after {{
      content: "";
      position: fixed;
      inset: auto;
      pointer-events: none;
      opacity: .28;
      filter: blur(.1px);
    }}
    body::before {{
      width: 180px;
      height: 180px;
      left: 5vw;
      bottom: 7vh;
      border-radius: 36px;
      background: linear-gradient(135deg, var(--sun), var(--leaf));
      transform: rotate(-12deg);
    }}
    body::after {{
      width: 220px;
      height: 120px;
      right: 6vw;
      top: 8vh;
      border: 4px solid rgba(238,229,194,.5);
      border-radius: 999px;
    }}
    main {{
      width: min(1280px, 100%);
      min-height: min(760px, calc(100vh - 32px));
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 2px solid rgba(250, 213, 100, 0.34);
      border-radius: clamp(22px, 3vw, 48px);
      background:
        linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px),
        linear-gradient(180deg, rgba(255,255,255,.045) 1px, transparent 1px),
        linear-gradient(135deg, rgba(27,71,93,.96), rgba(21,61,79,.98));
      background-size: 42px 42px, 42px 42px, auto;
      padding: clamp(24px, 4vw, 64px);
      box-shadow: 0 30px 100px -50px rgba(0, 0, 0, .65);
    }}
    .row {{
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      color: rgba(255, 253, 248, .88);
      font-size: clamp(18px, 1.6vw, 28px);
      font-weight: 900;
    }}
    .pill {{
      border-radius: 999px;
      background: rgba(255,255,255,.1);
      padding: 12px 18px;
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }}
    .logo-mark {{
      width: 42px;
      height: 42px;
      display: inline-grid;
      place-items: center;
      border-radius: 14px;
      background: var(--sun);
      color: var(--river);
      box-shadow: inset 0 -5px 0 rgba(27,71,93,.14);
      font-weight: 1000;
    }}
    section {{ text-align: center; padding-block: clamp(28px, 5vw, 54px); }}
    .mode {{
      color: var(--sun);
      font-size: clamp(18px, 2vw, 34px);
      font-weight: 900;
      letter-spacing: .18em;
      text-transform: uppercase;
    }}
    h1 {{
      margin: 18px 0 0;
      color: #fffdf8;
      font-size: clamp(46px, 7vw, 104px);
      font-weight: 900;
      line-height: .98;
    }}
    .book, .chapter {{
      margin-top: 24px;
      color: rgba(255,253,248,.88);
      font-size: clamp(26px, 3vw, 52px);
      font-weight: 800;
    }}
    .content-card {{
      margin: 28px auto 0;
      width: min(980px, 100%);
      border: 2px solid rgba(250, 213, 100, .32);
      border-radius: 30px;
      background: rgba(255, 253, 248, .1);
      padding: clamp(20px, 3vw, 34px);
      text-align: left;
    }}
    .content-label {{
      color: var(--sun);
      font-size: clamp(18px, 2vw, 30px);
      font-weight: 1000;
      text-transform: uppercase;
      letter-spacing: .12em;
    }}
    .content-subtitle {{
      margin: 8px 0 18px;
      color: rgba(255,253,248,.84);
      font-size: clamp(20px, 2vw, 30px);
      font-weight: 700;
    }}
    .question-grid {{
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }}
    article {{
      border-radius: 22px;
      background: rgba(255,255,255,.12);
      padding: 18px;
      min-height: 132px;
    }}
    article.wide {{ grid-column: 1 / -1; }}
    article span {{
      display: inline-grid;
      place-items: center;
      width: 46px;
      height: 46px;
      border-radius: 16px;
      background: var(--sun);
      color: var(--river);
      font-weight: 1000;
      margin-bottom: 10px;
    }}
    article p {{
      margin: 0;
      color: #fffdf8;
      font-size: clamp(20px, 2vw, 34px);
      font-weight: 850;
      line-height: 1.18;
    }}
    .big-points {{
      margin: 0;
      padding: 0;
      display: grid;
      gap: 14px;
      list-style: none;
    }}
    .big-points li {{
      border-radius: 22px;
      background: rgba(255,255,255,.12);
      padding: 18px 22px;
      color: #fffdf8;
      font-size: clamp(24px, 2.6vw, 42px);
      font-weight: 900;
      line-height: 1.16;
    }}
    .demo-board {{
      margin: 36px auto 0;
      width: min(860px, 100%);
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
    }}
    .demo-tile {{
      min-height: 130px;
      display: grid;
      place-items: center;
      border-radius: 28px;
      color: var(--river);
      font-size: clamp(22px, 3vw, 42px);
      font-weight: 1000;
      box-shadow: inset 0 -9px 0 rgba(27,71,93,.12);
    }}
    .sun {{ background: var(--sun); }}
    .leaf {{ background: var(--leaf); }}
    .sage {{ background: var(--sage); }}
    .paper {{ background: var(--paper); }}
    @media (max-width: 760px) {{
      .question-grid, .demo-board {{ grid-template-columns: 1fr; }}
      h1 {{ font-size: clamp(40px, 13vw, 72px); }}
    }}
  </style>
</head>
<body>
  <main>
    <div class="row">
      <div class="pill"><span class="logo-mark">SA</span> Sahayak AI</div>
      <div class="pill">Live classroom board</div>
    </div>
    <section>
      <div class="mode">{mode}</div>
      <h1>{display_title}</h1>
      <div class="book">{textbook_title}</div>
      <div class="chapter">{chapter}</div>
      {content_panel}
    </section>
    <div class="row">
      <div class="pill">{status}</div>
      <div class="pill">{note}</div>
    </div>
  </main>
</body>
</html>
"""


@router.patch("/sessions/{session_id}", response_model=ClassroomDisplayResponse)
def update_display_session(session_id: str, payload: ClassroomDisplayUpdate, request: Request):
    """Update the content or active state of a classroom display session."""
    session = _display_sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Classroom display session not found")

    updates = payload.model_dump(exclude_unset=True)
    if updates:
        session.update(updates)
        if not session.get("display_title"):
            session["display_title"] = session.get("chapter_title") or session["textbook_title"]
        session["updated_at"] = datetime.now()

    return _to_response(session, request)


@router.delete("/sessions/{session_id}")
def close_display_session(session_id: str):
    """Close a temporary classroom display session."""
    session = _display_sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Classroom display session not found")
    session["is_active"] = False
    session["updated_at"] = datetime.now()
    return {"success": True, "message": "Classroom display session closed"}
