"""
UI translation API endpoints.
Provides structured AI-assisted translation for frontend language bundles.
"""

import logging

from fastapi import APIRouter, HTTPException

from app.models.schemas import UITranslationRequest, UITranslationResponse
from app.services.ai_service import AIService, get_ai_service

router = APIRouter(tags=["ui-translations"])
logger = logging.getLogger(__name__)


@router.post("/ui/translations", response_model=UITranslationResponse)
def translate_ui_bundle(request: UITranslationRequest):
    """
    Translate a structured frontend UI bundle into the requested language.
    """
    if not request.bundle:
        raise HTTPException(status_code=400, detail="UI bundle is required")

    ai_service = get_ai_service()
    try:
        translated_bundle = ai_service.translate_ui_bundle(
            bundle=request.bundle,
            target_language=request.target_language,
            context=request.context or "teacher-facing educational application for rural classrooms"
        )

        return UITranslationResponse(
            target_language=request.target_language,
            bundle=translated_bundle,
            provider_model=ai_service.model_name
        )
    except Exception as exc:
        logger.warning("UI translation failed for %s; returning source bundle fallback: %s", request.target_language, exc)
        return UITranslationResponse(
            target_language=request.target_language,
            bundle=request.bundle,
            provider_model="source-fallback"
        )
