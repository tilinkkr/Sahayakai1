"""
Main FastAPI application.
This is the entry point for the AI Teaching Assistant backend.
"""

import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from app.config import settings
from app.database.database import init_db
from app.api import classroom_display, textbooks, chapters, extraction, schedule, teaching_tools, ui_translations

# ---------------------------------------------------------------------------
# Optional: slowapi rate limiting
# ---------------------------------------------------------------------------
try:
    from slowapi import Limiter, _rate_limit_exceeded_handler
    from slowapi.util import get_remote_address
    from slowapi.errors import RateLimitExceeded

    limiter = Limiter(key_func=get_remote_address, default_limits=["60/minute"])
    SLOWAPI_AVAILABLE = True
except ImportError:
    limiter = None
    SLOWAPI_AVAILABLE = False


# ---------------------------------------------------------------------------
# CORS origins — config-driven, falls back to permissive dev defaults
# ---------------------------------------------------------------------------
def _resolve_cors_origins():
    """Read CORS_ORIGINS from env (comma-separated or JSON list) or default."""
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        # Development fallback
        return ["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000"]
    if raw.startswith("["):
        import json
        try:
            return json.loads(raw)
        except Exception:
            pass
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


# Lifespan context manager for startup/shutdown
@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Handle application startup and shutdown events.
    """
    # Startup
    print(f"Starting {settings.app_title} v{settings.app_version}")
    init_db()  # Initialize database tables
    print("Database initialized")

    # Start a background task that evicts stale display sessions every 5 min
    import asyncio

    async def _evict_stale_sessions():
        """Remove display sessions older than 1 hour to prevent unbounded growth."""
        from datetime import datetime, timedelta
        while True:
            try:
                now = datetime.now()
                cutoff = now - timedelta(hours=1)
                stale = [
                    sid for sid, session in classroom_display._display_sessions.items()
                    if session.get("updated_at", now) < cutoff
                ]
                for sid in stale:
                    classroom_display._display_sessions.pop(sid, None)
                if stale:
                    print(f"Evicted {len(stale)} stale display session(s)")
            except Exception:
                pass
            await asyncio.sleep(300)  # every 5 minutes

    eviction_task = asyncio.create_task(_evict_stale_sessions())

    yield

    # Shutdown
    eviction_task.cancel()
    print("Shutting down application")

# Create FastAPI app instance
app = FastAPI(
    title=settings.app_title,
    version=settings.app_version,
    description="Backend API for AI-powered teaching assistant that processes textbooks and generates educational content.",
    lifespan=lifespan
)

# Attach rate limiter if available
if SLOWAPI_AVAILABLE and limiter is not None:
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# Configure CORS (Cross-Origin Resource Sharing)
# Config-driven in production, permissive defaults for development
cors_origins = _resolve_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routers
app.include_router(textbooks.router, prefix="/api/v1")
app.include_router(chapters.router, prefix="/api/v1")
app.include_router(teaching_tools.router, prefix="/api/v1")
app.include_router(schedule.router, prefix="/api/v1")
app.include_router(extraction.router, prefix="/api/v1")
app.include_router(ui_translations.router, prefix="/api/v1")
app.include_router(classroom_display.router, prefix="/api/v1")

# Root endpoint
@app.get("/")
async def root():
    """
    Root endpoint - provides basic API information.
    """
    return {
        "message": "Welcome to the AI Teaching Assistant API",
        "version": settings.app_version,
        "docs": "/docs",
        "redoc": "/redoc"
    }

# Health check endpoint — enhanced with provider availability
@app.get("/health")
async def health_check():
    """
    Health check endpoint for monitoring.
    Returns provider availability and active session count.
    """
    provider_status = []
    try:
        from app.services.ai_service import get_ai_service
        ai = get_ai_service()
        for provider in ai.providers:
            provider_status.append({
                "label": provider["label"],
                "chat_model": provider.get("chat_model", "unknown"),
                "available_models_count": len(provider.get("available_models", [])),
            })
    except Exception as e:
        provider_status.append({"error": str(e)})

    active_sessions = len(classroom_display._display_sessions)

    return {
        "status": "healthy",
        "service": settings.app_title,
        "version": settings.app_version,
        "ai_providers": provider_status,
        "active_display_sessions": active_sessions,
        "cors_origins": cors_origins,
        "rate_limiting": SLOWAPI_AVAILABLE,
    }

# API information endpoint
@app.get("/api/v1")
async def api_info():
    """
    Provides information about available API endpoints.
    """
    return {
        "version": "v1",
        "endpoints": {
            "textbooks": "/api/v1/textbooks",
            "chapters": "/api/v1/chapters",
            "extraction": "/api/v1/extract",
            "classroom_display": "/api/v1/classroom-display",
            "documentation": {
                "swagger": "/docs",
                "redoc": "/redoc"
            }
        },
        "description": "API for managing textbooks, chapters, and educational content generation"
    }

if __name__ == "__main__":
    # This block is for development only
    # In production, use a proper ASGI server like uvicorn or gunicorn
    import uvicorn
    
    uvicorn.run(
        "app.main:app",
        host=settings.api_host,
        port=settings.api_port,
        reload=True  # Enable auto-reload during development
    )
