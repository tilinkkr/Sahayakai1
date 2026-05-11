"""
AI service for OpenAI API integration.
Handles chapter detection and content generation.
"""

from openai import OpenAI, AzureOpenAI
from typing import Any, List, Dict, Optional, Union, Tuple
import json
import base64
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from threading import Lock
from io import BytesIO
from PIL import Image
from app.config import settings
import asyncio
import aiohttp
from tenacity import retry, stop_after_attempt, wait_exponential
import logging
from urllib.parse import quote
from urllib.request import urlopen

logger = logging.getLogger(__name__)
NON_TRANSLATABLE_UI_KEYS = {"id"}
UI_TRANSLATION_LANGUAGE_CODES = {
    "English": "en",
    "Hindi": "hi",
    "Malayalam": "ml",
    "Marathi": "mr",
    "Tamil": "ta",
    "Telugu": "te",
    "Kannada": "kn",
    "Gujarati": "gu",
    "Bengali": "bn",
}
LANGUAGE_SCRIPT_PATTERNS = {
    "Hindi": re.compile(r"[\u0900-\u097F]"),
    "Marathi": re.compile(r"[\u0900-\u097F]"),
    "Malayalam": re.compile(r"[\u0D00-\u0D7F]"),
    "Tamil": re.compile(r"[\u0B80-\u0BFF]"),
    "Telugu": re.compile(r"[\u0C00-\u0C7F]"),
    "Kannada": re.compile(r"[\u0C80-\u0CFF]"),
    "Gujarati": re.compile(r"[\u0A80-\u0AFF]"),
    "Bengali": re.compile(r"[\u0980-\u09FF]"),
}
AUDIO_FILE_EXTENSION_BY_MIME = {
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "audio/m4a": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
}
TRANSCRIPTION_LANGUAGE_ALIASES = {
    **{language.casefold(): code for language, code in UI_TRANSLATION_LANGUAGE_CODES.items()},
    **{code: code for code in UI_TRANSLATION_LANGUAGE_CODES.values()},
    "english (india)": "en",
    "english (us)": "en",
    "en-us": "en",
    "en-in": "en",
    "hi-in": "hi",
    "ml-in": "ml",
    "mr-in": "mr",
    "ta-in": "ta",
    "te-in": "te",
    "kn-in": "kn",
    "gu-in": "gu",
    "bn-in": "bn",
    "punjabi": "pa",
    "pa-in": "pa",
    "odia": "or",
    "oriya": "or",
    "or-in": "or",
}
UI_PROTECTED_TERMS = [
    "Sahayak AI",
    "PDF",
    "TOC",
    "AI",
    "API",
    "OCR",
    "Q&A",
]
GROQ_TASK_MODEL_PRIORITIES = {
    "general": [
        "llama-3.3-70b-versatile",
        "moonshotai/kimi-k2-instruct-0905",
        "moonshotai/kimi-k2-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "groq/compound-mini",
        "llama-3.1-8b-instant",
        "qwen/qwen3-32b",
        "groq/compound",
    ],
    "json": [
        "llama-3.3-70b-versatile",
        "moonshotai/kimi-k2-instruct-0905",
        "moonshotai/kimi-k2-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "groq/compound-mini",
        "llama-3.1-8b-instant",
        "qwen/qwen3-32b",
    ],
    "translation": [
        "moonshotai/kimi-k2-instruct-0905",
        "moonshotai/kimi-k2-instruct",
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "qwen/qwen3-32b",
        "groq/compound-mini",
    ],
    "ui_translation": [
        "llama-3.1-8b-instant",
        "groq/compound-mini",
        "qwen/qwen3-32b",
        "moonshotai/kimi-k2-instruct",
        "llama-3.3-70b-versatile",
    ],
    "question_answer": [
        "llama-3.3-70b-versatile",
        "moonshotai/kimi-k2-instruct-0905",
        "moonshotai/kimi-k2-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "groq/compound-mini",
        "llama-3.1-8b-instant",
        "groq/compound",
    ],
    "vision": [
        "meta-llama/llama-4-scout-17b-16e-instruct",
    ],
}
GROQ_TRANSCRIPTION_MODEL_PRIORITIES = [
    "whisper-large-v3-turbo",
    "whisper-large-v3",
]

class AIService:
    """Service for AI-powered operations using OpenAI API."""

    _model_catalog_cache: Dict[int, List[str]] = {}
    _provider_rotation_lock = Lock()
    _provider_rotation_index_by_key: Dict[str, int] = {}

    @classmethod
    def _rotate_provider_order(
        cls,
        providers: List[Dict[str, Any]],
        rotation_key: str
    ) -> List[Dict[str, Any]]:
        """Return providers with a rotating start point, preserving failover order."""
        if len(providers) <= 1:
            return providers

        with cls._provider_rotation_lock:
            start_index = cls._provider_rotation_index_by_key.get(rotation_key, 0) % len(providers)
            cls._provider_rotation_index_by_key[rotation_key] = (start_index + 1) % len(providers)

        return providers[start_index:] + providers[:start_index]

    @staticmethod
    def _is_openrouter_key(api_key: str) -> bool:
        return api_key.startswith("sk-or-v1-")

    @staticmethod
    def _is_groq_key(api_key: str) -> bool:
        return api_key.startswith("gsk_")

    @classmethod
    def _resolve_openai_base_url(cls, api_key: Optional[str] = None) -> str | None:
        api_key = api_key or settings.openai_api_key
        if settings.openai_base_url:
            return settings.openai_base_url
        if cls._is_openrouter_key(api_key):
            return "https://openrouter.ai/api/v1"
        if cls._is_groq_key(api_key):
            return "https://api.groq.com/openai/v1"
        return None

    @classmethod
    def _resolve_openai_model(
        cls,
        prefer_vision: bool = False,
        api_key: Optional[str] = None
    ) -> str:
        api_key = api_key or settings.openai_api_key
        base_model = settings.openai_model

        if cls._is_groq_key(api_key) and settings.openai_model == "gpt-4o-mini":
            base_model = "llama-3.3-70b-versatile"

        if prefer_vision and base_model == "gpt-4o-mini":
            base_model = "gpt-4o"

        if cls._is_openrouter_key(api_key) and "/" not in base_model:
            return f"openai/{base_model}"

        return base_model

    @classmethod
    def _resolve_transcription_model(cls, api_key: Optional[str] = None) -> str:
        api_key = api_key or settings.openai_api_key
        if cls._is_groq_key(api_key):
            return "whisper-large-v3-turbo"
        return settings.openai_transcription_model

    @classmethod
    def _resolve_openai_model_candidates(
        cls,
        *,
        api_key: Optional[str] = None,
        prefer_vision: bool = False
    ) -> List[str]:
        primary_model = cls._resolve_openai_model(
            prefer_vision=prefer_vision,
            api_key=api_key
        )
        candidates = [primary_model]

        if prefer_vision:
            return candidates

        configured_fallback = settings.openai_fallback_model.strip()
        if configured_fallback and configured_fallback not in candidates:
            candidates.append(configured_fallback)

        if (
            cls._is_groq_key(api_key or settings.openai_api_key)
            and primary_model == "llama-3.3-70b-versatile"
            and "llama-3.1-8b-instant" not in candidates
        ):
            candidates.append("llama-3.1-8b-instant")

        return candidates

    @classmethod
    def _provider_label(cls, api_key: str, index: int) -> str:
        if cls._is_groq_key(api_key):
            return f"groq_key_{index + 1}"
        if cls._is_openrouter_key(api_key):
            return f"openrouter_key_{index + 1}"
        return f"openai_key_{index + 1}"

    @classmethod
    def _build_standard_client_kwargs(cls, api_key: str) -> Dict[str, Any]:
        client_kwargs = {"api_key": api_key}
        base_url = cls._resolve_openai_base_url(api_key=api_key)
        if base_url:
            client_kwargs["base_url"] = base_url
        return client_kwargs

    @classmethod
    def _list_available_model_ids(cls, api_key: str, client: Optional[OpenAI] = None) -> List[str]:
        cache_key = hash(api_key)
        if cache_key in cls._model_catalog_cache:
            return cls._model_catalog_cache[cache_key]

        catalog_client = client or OpenAI(**cls._build_standard_client_kwargs(api_key))
        model_ids: List[str] = []

        try:
            response = catalog_client.models.list()
            model_ids = [
                item.id
                for item in response.data
                if getattr(item, "active", True)
            ]
        except Exception as error:
            logger.warning("Unable to fetch live model catalog for a provider: %s", error)

        cls._model_catalog_cache[cache_key] = model_ids
        return model_ids

    @staticmethod
    def _prioritize_available_models(
        preferred_models: List[str],
        available_models: List[str],
        fallback_models: Optional[List[str]] = None
    ) -> List[str]:
        ordered: List[str] = []
        available_model_set = set(available_models)
        candidates = preferred_models + (fallback_models or [])

        for model_name in candidates:
            if available_models and model_name not in available_model_set:
                continue
            if model_name and model_name not in ordered:
                ordered.append(model_name)

        return ordered

    @classmethod
    def _build_provider_task_models(
        cls,
        api_key: str,
        client: OpenAI
    ) -> Tuple[List[str], Dict[str, List[str]], List[str]]:
        available_models = cls._list_available_model_ids(api_key, client)
        default_chat_models = cls._resolve_openai_model_candidates(api_key=api_key)
        default_vision_models = cls._resolve_openai_model_candidates(api_key=api_key, prefer_vision=True)
        default_transcription_model = cls._resolve_transcription_model(api_key=api_key)

        if not cls._is_groq_key(api_key):
            return (
                available_models,
                {
                    "general": default_chat_models,
                    "json": default_chat_models,
                    "translation": default_chat_models,
                    "ui_translation": default_chat_models,
                    "question_answer": default_chat_models,
                    "vision": default_vision_models,
                },
                [default_transcription_model],
            )

        fallback_text_models = default_chat_models[1:] if len(default_chat_models) > 1 else default_chat_models
        task_models = {
            task_type: cls._prioritize_available_models(
                preferred_models,
                available_models,
                fallback_text_models if task_type != "vision" else default_vision_models
            )
            for task_type, preferred_models in GROQ_TASK_MODEL_PRIORITIES.items()
        }

        transcription_models = cls._prioritize_available_models(
            GROQ_TRANSCRIPTION_MODEL_PRIORITIES,
            available_models,
            [default_transcription_model]
        )

        for task_type, fallback in {
            "general": default_chat_models,
            "json": default_chat_models,
            "translation": default_chat_models,
            "ui_translation": default_chat_models,
            "question_answer": default_chat_models,
            "vision": default_vision_models,
        }.items():
            if not task_models.get(task_type):
                task_models[task_type] = fallback

        if not transcription_models:
            transcription_models = [default_transcription_model]

        return available_models, task_models, transcription_models

    @classmethod
    def _build_standard_provider(cls, api_key: str, index: int) -> Dict[str, Any]:
        client_kwargs = cls._build_standard_client_kwargs(api_key)
        client = OpenAI(**client_kwargs)
        available_models, task_models, transcription_models = cls._build_provider_task_models(api_key, client)

        return {
            "api_key": api_key,
            "label": cls._provider_label(api_key, index),
            "client": client,
            "available_models": available_models,
            "task_models": task_models,
            "chat_model": task_models["general"][0],
            "chat_models": task_models["general"],
            "vision_model": task_models["vision"][0],
            "vision_models": task_models["vision"],
            "transcription_model": transcription_models[0],
            "transcription_models": transcription_models,
        }

    @staticmethod
    def _is_retryable_provider_error(error: Exception) -> bool:
        status_code = getattr(error, "status_code", None)
        if status_code in {408, 409, 425, 429, 500, 502, 503, 504}:
            return True

        error_text = str(error).lower()
        retryable_markers = (
            "rate limit",
            "rate_limit",
            "too many requests",
            "429",
            "quota",
            "insufficient credits",
            "tokens per day",
            "tpd",
            "daily limit",
            "temporarily unavailable",
            "service unavailable",
            "server error",
            "overloaded",
            "connection error",
            "timed out",
            "timeout",
        )
        return any(marker in error_text for marker in retryable_markers)

    @classmethod
    def _is_retryable_provider_response(cls, status_code: int, error_text: str = "") -> bool:
        if status_code in {408, 409, 425, 429, 500, 502, 503, 504}:
            return True
        return bool(error_text and cls._is_retryable_provider_error(RuntimeError(error_text)))

    @staticmethod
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
            snippet = AIService._extract_balanced_json_snippet(cleaned_text)
            if snippet is None:
                raise
            return json.loads(snippet)

    @staticmethod
    def _normalize_transcription_language(language: Optional[str]) -> Optional[str]:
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

        logger.warning("Unknown transcription language '%s'. Falling back to provider auto-detection.", language)
        return None

    @staticmethod
    def _normalize_audio_content_type(content_type: Optional[str]) -> str:
        return (content_type or "audio/wav").split(";", 1)[0].strip().lower() or "audio/wav"

    @classmethod
    def _build_audio_upload_file(
        cls,
        audio_bytes: bytes,
        filename: str,
        content_type: Optional[str]
    ) -> BytesIO:
        normalized_content_type = cls._normalize_audio_content_type(content_type)
        safe_filename = str(filename or "audio").replace("\\", "/").rsplit("/", 1)[-1] or "audio"
        if "." not in safe_filename:
            safe_filename += AUDIO_FILE_EXTENSION_BY_MIME.get(normalized_content_type, ".wav")

        audio_file = BytesIO(audio_bytes)
        audio_file.name = safe_filename
        audio_file.seek(0)
        return audio_file

    def _repair_json_content(self, result_text: str, *, context: str = "AI response") -> str:
        cleaned_text = result_text.strip()
        repair_prompt = f"""
        The following {context} should be valid JSON, but it is malformed.
        Repair it and return ONLY valid JSON with the same structure and wording.

        Rules:
        1. Do not add markdown fences or commentary.
        2. Preserve the original content as closely as possible.
        3. Escape any double quotes that appear inside JSON string values.
        4. If the JSON is truncated, complete only the minimal structure needed to make it valid.

        Malformed JSON:
        ```json
        {cleaned_text}
        ```
        """

        response = self._chat_completion_with_failover(
            task_type="json",
            messages=[
                {
                    "role": "system",
                    "content": "You repair malformed JSON. Return valid JSON only and preserve the original meaning."
                },
                {"role": "user", "content": repair_prompt}
            ],
            temperature=0,
            max_tokens=2500
        )
        return response.choices[0].message.content.strip()

    def _extract_json_content_with_repair(self, result_text: str, *, context: str = "AI response"):
        try:
            return self._extract_json_content(result_text)
        except json.JSONDecodeError as error:
            logger.warning("Malformed JSON received for %s. Attempting repair: %s", context, error)
            repaired_text = self._repair_json_content(result_text, context=context)
            return self._extract_json_content(repaired_text)

    @staticmethod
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
    
    def __init__(self):
        """Initialize the OpenAI client (Azure or standard)."""
        self.providers: List[Dict[str, Any]] = []
        if settings.use_azure_openai:
            # Use Azure OpenAI
            if not settings.azure_openai_api_key or not settings.azure_openai_endpoint:
                raise ValueError("Azure OpenAI credentials not found. Please set AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT in .env file")
            
            self.client = AzureOpenAI(
                api_key=settings.azure_openai_api_key,
                api_version=settings.azure_openai_api_version,
                azure_endpoint=settings.azure_openai_endpoint
            )
            self.model_name = settings.azure_openai_deployment
        else:
            # Use standard OpenAI
            if not settings.openai_api_keys:
                raise ValueError("OpenAI API key not found. Please set OPENAI_API_KEY in .env file")

            self.providers = [
                self._build_standard_provider(api_key, index)
                for index, api_key in enumerate(settings.openai_api_keys)
            ]
            primary_provider = self.providers[0]
            self.client = primary_provider["client"]
            self.model_name = primary_provider["chat_model"]

    def _call_chat_completion_for_provider(
        self,
        provider: Dict[str, Any],
        *,
        prefer_vision: bool = False,
        task_type: str = "general",
        **kwargs
    ):
        request_kwargs = dict(kwargs)
        requested_model = request_kwargs.get("model")
        if requested_model is not None and requested_model != self.model_name:
            candidate_models = [requested_model]
        else:
            if prefer_vision:
                candidate_models = provider["vision_models"]
            else:
                candidate_models = provider["task_models"].get(task_type, provider["chat_models"])

        model_errors: List[str] = []
        for model_index, model_name in enumerate(candidate_models):
            request_kwargs["model"] = model_name

            try:
                return provider["client"].chat.completions.create(**request_kwargs)
            except Exception as error:
                model_errors.append(f"{model_name}: {error}")
                is_last_model = model_index == len(candidate_models) - 1
                if not is_last_model and self._is_retryable_provider_error(error):
                    logger.warning(
                        "Model %s on %s hit a retryable limit for %s tasks, trying the next model.",
                        model_name,
                        provider["label"],
                        task_type
                    )
                    continue

                if is_last_model or not self._is_retryable_provider_error(error):
                    continue

        raise Exception(" | ".join(model_errors))

    def _chat_completion_with_failover(
        self,
        *,
        prefer_vision: bool = False,
        task_type: str = "general",
        **kwargs
    ):
        if settings.use_azure_openai:
            request_kwargs = dict(kwargs)
            request_kwargs.setdefault("model", self.model_name)
            return self.client.chat.completions.create(**request_kwargs)

        provider_errors: List[str] = []
        providers_to_try = self._rotate_provider_order(
            self.providers,
            f"chat:{task_type}:{'vision' if prefer_vision else 'text'}"
        )
        for index, provider in enumerate(providers_to_try):
            try:
                return self._call_chat_completion_for_provider(
                    provider,
                    prefer_vision=prefer_vision,
                    task_type=task_type,
                    **kwargs
                )
            except Exception as error:
                provider_errors.append(f'{provider["label"]}: {error}')
                is_last_provider = index == len(providers_to_try) - 1
                if is_last_provider or not self._is_retryable_provider_error(error):
                    break
                logger.warning(
                    "AI provider %s hit a retryable limit, shifting to the next key.",
                    provider["label"]
                )

        raise Exception(
            "All configured AI providers failed. " + " | ".join(provider_errors)
        )

    def _call_audio_transcription_for_provider(self, provider: Dict[str, Any], **kwargs):
        transcription_errors: List[str] = []

        for model_name in provider.get("transcription_models", [provider["transcription_model"]]):
            request_kwargs = dict(kwargs)
            request_kwargs["model"] = model_name
            try:
                return provider["client"].audio.transcriptions.create(**request_kwargs), model_name
            except Exception as error:
                transcription_errors.append(f"{model_name}: {error}")
                if self._is_retryable_provider_error(error):
                    logger.warning(
                        "Transcription model %s on %s hit a retryable limit, trying the next model.",
                        model_name,
                        provider["label"]
                    )
                    continue
                break

        raise Exception(" | ".join(transcription_errors))

    def _audio_transcription_with_failover(self, **kwargs):
        if settings.use_azure_openai:
            raise Exception("Audio transcription is not configured for Azure in this project")

        provider_errors: List[str] = []
        providers_to_try = self._rotate_provider_order(self.providers, "audio:transcription")
        for index, provider in enumerate(providers_to_try):
            try:
                response, model_name = self._call_audio_transcription_for_provider(provider, **kwargs)
                return response, provider, model_name
            except Exception as error:
                provider_errors.append(f'{provider["label"]}: {error}')
                is_last_provider = index == len(providers_to_try) - 1
                if is_last_provider or not self._is_retryable_provider_error(error):
                    break
                logger.warning(
                    "Audio provider %s hit a retryable limit, shifting to the next key.",
                    provider["label"]
                )

        raise Exception(
            "All configured AI transcription providers failed. " + " | ".join(provider_errors)
        )
    
    def detect_chapters_from_toc(self, toc_text: str) -> Dict[str, List[Dict]]:
        """
        Analyze table of contents text and detect chapter names.
        
        Args:
            toc_text: Extracted text from table of contents pages
            
        Returns:
            Dictionary with 'chapters' key containing list of chapter information
        """
        #print(toc_text)  # Debug: Print the TOC text being analyzed 
        try:
            # Create a prompt for chapter detection
            prompt = """
            IMPORTANT: Detect the language of the input text and respond with chapter titles in the SAME language.
            make sure that the chapter titles in the response are correct and semantically correct
            CRITICAL SPELLING ACCURACY: Ensure all chapter titles have CORRECT SPELLING in the detected language. 
            - For non-English languages, pay special attention to diacritical marks, accents, and special characters
            - Correct any spelling errors from the source text while maintaining the intended meaning
            - Do NOT translate or anglicize any terms, but DO fix spelling mistakes
            
            Analyze the following table of contents text and extract all chapter titles.
            Return ONLY a JSON object with the following EXACT structure:
            {
                "chapters": [
                    {
                        "title": "Chapter Title Here",
                        "chapter_number": 1,
                        "start_page": 10,
                        "end_page": 25
                    }
                ]
            }
            
            Rules:
            1. Include only main chapters, not subsections
            2. Number chapters sequentially starting from 1
            3. Clean up the titles (remove page numbers, dots, etc.)
            4. If you can detect the starting page number from the TOC, use it as start_page
            5. Estimate end_page as the page before the next chapter starts (or use 0 if unknown)
            6. Use 0 for start_page and end_page if page numbers cannot be determined
            7. The response MUST be a JSON object with a "chapters" array, not just an array
            8. CRITICAL: Keep chapter titles in the SAME LANGUAGE as the source text with CORRECT SPELLING (fix any errors)
            9. IMPORTANT: Use proper language-specific characters, accents, and diacritical marks correctly
            
            Table of Contents Text:
            """
            
            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You are a helpful assistant that extracts structured information from text. Always return valid JSON in the exact format requested. IMPORTANT: Always respond in the SAME LANGUAGE as the input text with CORRECT SPELLING, fixing any errors from the source while including proper diacritical marks, accents, and special characters."},
                    {"role": "user", "content": prompt + toc_text}
                ],
                temperature=0,  # Lower temperature for more consistent outputonsistent output
                max_tokens=2000
            )
            
          # Parse the response
            result_text = response.choices[0].message.content.strip()
            
            # Try to extract JSON from the response
            # Sometimes the model might include markdown code blocks
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            result = json.loads(result_text)
            
            # Ensure the response has the correct structure
            if isinstance(result, list):
                # If AI returns just an array, wrap it in the expected format
                result = {"chapters": result}
            
            # Ensure all required fields are present with proper types
            for chapter in result.get("chapters", []):
                if "title" not in chapter:
                    chapter["title"] = "Untitled Chapter"
                if "chapter_number" not in chapter:
                    chapter["chapter_number"] = 0
                if "start_page" not in chapter:
                    chapter["start_page"] = 0
                if "end_page" not in chapter:
                    chapter["end_page"] = 0
                
                # Ensure proper types
                chapter["chapter_number"] = int(chapter.get("chapter_number", 0))
                chapter["start_page"] = int(chapter.get("start_page", 0))
                chapter["end_page"] = int(chapter.get("end_page", 0))
            
            return result
        
        except json.JSONDecodeError as e:
            print(f"Error parsing AI response as JSON: {e}")
            # Return a basic structure if AI fails to provide proper JSON
            return {
                "chapters": [
                    {
                        "title": "Unable to parse chapters",
                        "chapter_number": 1,
                        "start_page": 0,
                        "end_page": 0
                    }
                ]
            }
        
        except Exception as e:
            print(f"Error detecting chapters: {e}")
            raise Exception(f"Failed to detect chapters: {str(e)}")
    
    def process_image_with_vision(self, image: Union[Image.Image, bytes], prompt: str = None) -> str:
        """
        Process an image using OpenAI Vision API for OCR.
        
        Args:
            image: PIL Image object or bytes of the image
            prompt: Optional custom prompt for the vision model
            
        Returns:
            Extracted text from the image
        """
        try:
            # Convert PIL Image to base64 if needed
            if isinstance(image, Image.Image):
                # Convert PIL Image to bytes
                buffered = BytesIO()
                image.save(buffered, format="PNG")
                image_bytes = buffered.getvalue()
            else:
                image_bytes = image
            
            # Encode to base64
            base64_image = base64.b64encode(image_bytes).decode('utf-8')
            
            # Default prompt for OCR
            if prompt is None:
                prompt = (
                    "Please extract ALL text from this image with high accuracy. "
                    "This may include text in multiple languages including English, Hindi, Tamil, Telugu, "
                    "Kannada, Malayalam, Marathi, Gujarati, Bengali, Punjabi, and Oriya. "
                    "Preserve the original formatting, line breaks, and structure as much as possible. "
                    "If there are tables, maintain their structure. "
                    "If there are mathematical equations or formulas, transcribe them accurately. "
                    "Return ONLY the extracted text without any additional commentary."
                )
            
            # Create the message with image
            messages = [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": prompt
                        },
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/png;base64,{base64_image}",
                                "detail": "high"  # Use high detail for better OCR accuracy
                            }
                        }
                    ]
                }
            ]
            
            response = self._chat_completion_with_failover(
                prefer_vision=True,
                task_type="vision",
                messages=messages,
                max_tokens=4000,  # Increase for potentially long text
                temperature=0  # Low temperature for accurate transcription
            )
            
            # Extract the text from response
            extracted_text = response.choices[0].message.content.strip()
            
            return extracted_text
            
        except Exception as e:
            print(f"Error processing image with Vision API: {e}")
            raise Exception(f"Vision API OCR failed: {str(e)}")
    
    def generate_chapter_summary(self, chapter_text: str, chapter_title: str) -> str:
        """
        Generate a summary for a chapter.
        
        Args:
            chapter_text: Full text content of the chapter
            chapter_title: Title of the chapter
            
        Returns:
            Generated summary as a string
        """
        try:
            prompt = f"""
            IMPORTANT: Detect the language of the chapter text and provide your summary in the SAME LANGUAGE.
            CRITICAL SPELLING: Ensure CORRECT SPELLING in the detected language, including:
            - Proper use of diacritical marks, accents, and special characters
            - Correct language-specific letter combinations and spelling rules
            - Proper capitalization according to the language's conventions
            - Fix any spelling errors while maintaining the intended meaning
            
            Create a comprehensive summary of the following chapter titled "{chapter_title}".
            
            The summary should:
            1. Be 200-300 words
            2. Capture the main concepts and key points
            3. Be written in clear, educational language
            4. Include the most important examples or applications mentioned
            5. MUST be written in the SAME LANGUAGE as the chapter text with CORRECT SPELLING
            6. CRITICAL: Use ONLY plain text - do NOT use any markdown formatting like **, ##, *, -, backticks, or other special characters for formatting
            7. Write in simple paragraphs without any bold, italic, or heading markers
            
            Chapter text:
            {chapter_text[:4000]}
            """
            
            response = self._chat_completion_with_failover(
                messages=[
                    {"role": "system", "content": "You are a multilingual educational content specialist creating summaries for teaching purposes. ALWAYS provide summaries in the SAME LANGUAGE as the input text with CORRECT SPELLING, fixing any errors from the source and using proper diacritical marks and special characters. IMPORTANT: Generate ONLY plain text without any markdown formatting symbols."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.3,
                max_tokens=2000
            )

            return response.choices[0].message.content.strip()
        
        except Exception as e:
            print(f"Error generating summary: {e}")
            return self._build_fallback_summary(chapter_text, chapter_title)
    
    def extract_key_concepts(self, chapter_text: str) -> List[str]:
        """
        Extract key concepts from chapter text.
        
        Args:
            chapter_text: Full text content of the chapter
            
        Returns:
            List of key concepts
        """
        try:
            prompt = f"""
            IMPORTANT: Detect the language of the chapter text and provide concepts in the SAME LANGUAGE.
            CRITICAL SPELLING: Ensure all concepts have CORRECT SPELLING in the detected language:
            - Use proper diacritical marks, accents, and special characters correctly
            - Correct any spelling errors according to the language's rules
            - Do NOT anglicize or simplify terms, but DO fix spelling mistakes
            
            Extract the 5-10 most important key concepts or terms from this chapter.
            Return ONLY a JSON array of strings, each being a key concept.
            
            Example format: ["concept 1", "concept 2", "concept 3"]
            
            Note: Keep all concepts in the SAME LANGUAGE as the source text with CORRECT SPELLING (fix any errors).
            CRITICAL: Use plain text only - do NOT include any markdown formatting like **, ##, *, or special characters in the concepts.
            
            Chapter text:
            {chapter_text[:3000]}
            """
            
            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You are a multilingual educational expert identifying key learning concepts. ALWAYS extract concepts in the SAME LANGUAGE as the input text with CORRECT SPELLING, fixing any errors and using proper diacritical marks and special characters. Return plain text concepts without any formatting symbols."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0,
                max_tokens=400
            )
            
            result_text = response.choices[0].message.content.strip()
            
            # Clean up the response if needed
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            concepts = json.loads(result_text)
            return concepts
        
        except Exception as e:
            print(f"Error extracting key concepts: {e}")
            return []  # Return empty list if extraction fails
    
    def generate_worksheet_questions(self, chapter_text: str, chapter_title: str, num_questions: int = 10) -> List[Dict]:
        """
        Generate worksheet questions from chapter text.
        
        Args:
            chapter_text: Full text content of the chapter
            chapter_title: Title of the chapter
            num_questions: Number of questions to generate (default 10)
            
        Returns:
            List of question dictionaries
        """
        try:
            prompt = f"""
            IMPORTANT: Detect the language of the chapter text and create ALL questions, options, and answers in the SAME LANGUAGE.
            CRITICAL SPELLING ACCURACY: Ensure CORRECT SPELLING throughout:
            - All questions, options, and answers must have correct spelling in the detected language
            - Use proper diacritical marks, accents, and language-specific characters correctly
            - Follow proper spelling and grammar rules of the detected language
            - Do NOT translate or anglicize any terms, but DO fix spelling mistakes from source
            
            Create a worksheet with {num_questions} questions based on the chapter titled "{chapter_title}".
            
            CRITICAL FORMATTING RULE: Use ONLY plain text in all questions, options, and answers. Do NOT use any markdown formatting like **, ##, *, -, backticks, or other special characters for emphasis or formatting.
            
            Generate a mix of question types:
            - Multiple choice questions (4 options each)
            - True/False questions
            - Short answer questions
            - Essay/long answer questions (1-2 only)
            
            Return ONLY a JSON array with questions in this EXACT format:
            [
                {{
                    "question": "Question text here",
                    "question_type": "multiple_choice",
                    "options": ["Option A", "Option B", "Option C", "Option D"],
                    "correct_answer": "Option A",
                    "difficulty": "medium"
                }},
                {{
                    "question": "True or False: Statement here",
                    "question_type": "true_false",
                    "options": ["True", "False"],
                    "correct_answer": "True",
                    "difficulty": "easy"
                }},
                {{
                    "question": "Short answer question here",
                    "question_type": "short_answer",
                    "options": null,
                    "correct_answer": "Expected answer or key points",
                    "difficulty": "medium"
                }},
                {{
                    "question": "Essay question here",
                    "question_type": "essay",
                    "options": null,
                    "correct_answer": "Key points to cover in the answer",
                    "difficulty": "hard"
                }}
            ]
            
            Rules:
            1. Questions should test understanding of key concepts
            2. Include a variety of difficulty levels
            3. Make questions clear and unambiguous
            4. For multiple choice, make all options plausible
            5. Base all questions on the actual content provided
            6. CRITICAL: ALL questions, options, and answers MUST be in the SAME LANGUAGE as the chapter text with CORRECT SPELLING (fix any errors)
            7. IMPORTANT: Use only plain text - absolutely NO markdown formatting symbols (no **, ##, *, -, or backticks)
            8. ESSENTIAL: Ensure correct spelling with proper language-specific characters and diacritical marks
            
            Chapter text:
            {chapter_text[:4000]}
            """
            
            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You are a multilingual educational assessment expert creating comprehensive worksheets for students. ALWAYS create questions and answers in the SAME LANGUAGE as the input text with CORRECT SPELLING, fixing any errors from the source and using proper diacritical marks and special characters. IMPORTANT: Generate plain text only - do NOT use any markdown formatting symbols in your output."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.4,  # Slightly higher for variety in questions
                max_tokens=3000
            )
            
            result_text = response.choices[0].message.content.strip()
            
            # Clean up the response if needed
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            questions = self._extract_json_content(result_text)
            if isinstance(questions, dict):
                questions = questions.get("questions") or questions.get("items") or []
            if not isinstance(questions, list):
                raise ValueError("Worksheet generation did not return a question list")
            
            # Ensure all questions have required fields
            for q in questions:
                if "question" not in q:
                    q["question"] = "Question text missing"
                if "question_type" not in q:
                    q["question_type"] = "short_answer"
                if "difficulty" not in q:
                    q["difficulty"] = "medium"
                if "options" not in q:
                    q["options"] = None
                if "correct_answer" not in q:
                    q["correct_answer"] = None
            
            return questions
        
        except json.JSONDecodeError as e:
            print(f"Error parsing AI response as JSON: {e}")
            # Return a basic set of questions if AI fails
            return [
                {
                    "question": "What are the main concepts covered in this chapter?",
                    "question_type": "essay",
                    "options": None,
                    "correct_answer": "Key concepts should be listed and explained",
                    "difficulty": "medium"
                }
            ]
        
        except Exception as e:
            print(f"Error generating worksheet: {e}")
            return self._build_fallback_worksheet_questions(chapter_text, chapter_title, num_questions)

    def generate_quiz_questions(
        self,
        chapter_text: str,
        chapter_title: str,
        num_questions: int = 5,
        target_language: Optional[str] = None
    ) -> List[Dict]:
        """
        Generate quiz questions from chapter text.
        """
        try:
            language_hint = (
                f"Generate the quiz in {target_language}."
                if target_language else
                "Detect the source language and keep the quiz in that language."
            )

            prompt = f"""
            {language_hint}

            Create exactly {num_questions} quiz questions for the chapter "{chapter_title}".
            Return ONLY a JSON object in this exact structure:
            {{
              "questions": [
                {{
                  "question": "Question text",
                  "question_type": "multiple_choice",
                  "options": ["A", "B", "C", "D"],
                  "correct_answer": "Correct option text",
                  "explanation": "Short explanation",
                  "difficulty": "easy"
                }}
              ]
            }}

            Rules:
            1. Use only "multiple_choice" or "true_false".
            2. Every question must have options and a correct answer.
            3. Make the quiz useful for teachers in multi-grade classrooms.
            4. Keep wording clear and classroom-ready.
            5. Use plain text only, no markdown.
            6. Escape any double quotes that need to appear inside string values.

            Chapter text:
            {chapter_text[:5000]}
            """

            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You create classroom-ready quizzes and always return valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.2,
                max_tokens=2500
            )

            result_text = response.choices[0].message.content.strip()
            payload = self._extract_json_content_with_repair(result_text, context="quiz generation response")
            if isinstance(payload, dict):
                questions = payload.get("questions") or payload.get("items") or []
            else:
                questions = payload

            if not isinstance(questions, list):
                raise ValueError("Quiz generation did not return a list")

            normalized_questions = []
            for q in questions:
                if not isinstance(q, dict):
                    continue

                question_type = str(q.get("question_type", "multiple_choice")).strip().lower()
                if question_type not in {"multiple_choice", "true_false"}:
                    question_type = "multiple_choice"

                options = q.get("options")
                if not isinstance(options, list) or not options:
                    options = ["True", "False"] if question_type == "true_false" else []

                correct_answer = q.get("correct_answer")
                if correct_answer is None and options:
                    correct_answer = options[0]

                normalized_questions.append({
                    "question": str(q.get("question", "Question missing")).strip() or "Question missing",
                    "question_type": question_type,
                    "options": [str(option) for option in options],
                    "correct_answer": str(correct_answer or ""),
                    "explanation": str(q.get("explanation")).strip() if q.get("explanation") is not None else None,
                    "difficulty": str(q.get("difficulty", "medium")).strip().lower() or "medium"
                })

            if not normalized_questions:
                raise ValueError("Quiz generation returned no usable questions")

            return normalized_questions[:num_questions]

        except Exception as e:
            logger.warning("AI quiz generation failed; using deterministic fallback quiz: %s", e)
            return self._build_fallback_quiz_questions(chapter_text, chapter_title, num_questions)

    @staticmethod
    def _build_fallback_quiz_questions(
        chapter_text: str,
        chapter_title: str,
        num_questions: int = 5
    ) -> List[Dict]:
        """
        Build a safe classroom quiz when the AI provider returns invalid JSON.
        This keeps the teacher workflow working without changing API contracts.
        """
        cleaned_text = re.sub(r"\s+", " ", chapter_text or "").strip()
        sentence_candidates = [
            sentence.strip()
            for sentence in re.split(r"(?<=[.!?])\s+", cleaned_text)
            if 45 <= len(sentence.strip()) <= 220
        ]
        keyword_candidates = [
            word.strip(".,:;!?()[]{}\"'")
            for word in re.findall(r"\b[A-Za-z][A-Za-z0-9+-]{4,}\b", cleaned_text)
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
                "options": [
                    key_sentence,
                    "The chapter mainly discusses an unrelated topic.",
                    "The chapter has no key learning points.",
                    "The chapter only contains revision questions."
                ],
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
                    "options": [
                        f"{keyword} is connected to the lesson content.",
                        f"{keyword} is not part of the lesson.",
                        "The chapter does not need revision.",
                        "Only the title should be studied."
                    ],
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

    @staticmethod
    def _build_fallback_summary(chapter_text: str, chapter_title: str) -> str:
        cleaned_text = re.sub(r"\s+", " ", chapter_text or "").strip()
        sentences = [
            sentence.strip()
            for sentence in re.split(r"(?<=[.!?])\s+", cleaned_text)
            if len(sentence.strip()) >= 25
        ]
        if sentences:
            body = " ".join(sentences[:4])
            return f"{chapter_title}: {body}"
        return (
            f"{chapter_title}: This chapter is ready for classroom review. "
            "Ask students to identify the main ideas, explain important terms, and share examples from the text."
        )

    @staticmethod
    def _build_fallback_worksheet_questions(
        chapter_text: str,
        chapter_title: str,
        num_questions: int = 10
    ) -> List[Dict]:
        quiz_questions = AIService._build_fallback_quiz_questions(chapter_text, chapter_title, max(1, min(num_questions, 20)))
        worksheet_questions: List[Dict] = []

        for index, question in enumerate(quiz_questions):
            if index % 3 == 2:
                worksheet_questions.append({
                    "question": f"Explain one key idea from {chapter_title} in your own words.",
                    "question_type": "short_answer",
                    "options": None,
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

    @staticmethod
    def _build_fallback_lesson_plan(
        chapter_text: str,
        chapter_title: str,
        duration_minutes: int = 45
    ) -> Dict:
        first_summary = AIService._build_fallback_summary(chapter_text, chapter_title)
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
                {
                    "step": 1,
                    "title": "Warm-up",
                    "duration_minutes": 5,
                    "description": "Ask students what they already know about the chapter topic.",
                    "teaching_tip": "Use local examples so students connect quickly."
                },
                {
                    "step": 2,
                    "title": "Read and explain",
                    "duration_minutes": max(10, duration_minutes - 20),
                    "description": first_summary,
                    "teaching_tip": "Pause after each key idea and ask one oral question."
                },
                {
                    "step": 3,
                    "title": "Practice",
                    "duration_minutes": 10,
                    "description": "Students answer two questions and share one example.",
                    "teaching_tip": "Let mixed-grade students answer at different difficulty levels."
                },
                {
                    "step": 4,
                    "title": "Recap",
                    "duration_minutes": 5,
                    "description": "Summarize the chapter in three points.",
                    "teaching_tip": "Write the three points clearly on the board."
                }
            ],
            "assessment": "Ask students to explain one important idea and answer one short question from the chapter.",
            "homework": "Write three key points from the lesson."
        }

    @staticmethod
    def _text_matches_target_language(text: str, target_language: Optional[str]) -> bool:
        if not target_language or target_language.casefold() == "english":
            return True

        pattern = LANGUAGE_SCRIPT_PATTERNS.get(target_language)
        if not pattern:
            return True

        return bool(pattern.search(text or ""))

    def ensure_quiz_language(
        self,
        questions: List[Dict],
        target_language: Optional[str],
        chapter_title: str
    ) -> List[Dict]:
        """
        Ensure quiz fields are actually in the requested target language.
        Some providers return valid JSON but ignore the language instruction.
        """
        if not target_language or target_language.casefold() == "english":
            return questions

        combined_text = " ".join(
            str(question.get("question", ""))
            for question in questions
            if isinstance(question, dict)
        )
        if self._text_matches_target_language(combined_text, target_language):
            return questions

        prompt = f"""
        Translate this quiz JSON into {target_language} for the chapter "{chapter_title}".

        Rules:
        1. Return ONLY valid JSON.
        2. Keep the exact same array length and object keys.
        3. Translate question, options, correct_answer, and explanation.
        4. Keep question_type and difficulty values in English exactly as-is.
        5. Do not add markdown or commentary.

        Quiz JSON:
        {json.dumps(questions, ensure_ascii=False)}
        """

        response = self._chat_completion_with_failover(
            task_type="translation",
            messages=[
                {"role": "system", "content": "You translate quiz JSON accurately and return valid JSON only."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.1,
            max_tokens=3500
        )
        translated = self._extract_json_content_with_repair(
            response.choices[0].message.content.strip(),
            context="translated quiz response"
        )
        if isinstance(translated, dict):
            translated = translated.get("questions") or translated.get("items") or []

        if not isinstance(translated, list):
            translated = []

        translated_text = " ".join(
            str(question.get("question", ""))
            for question in translated
            if isinstance(question, dict)
        )
        if not self._text_matches_target_language(translated_text, target_language):
            translated = self._translate_quiz_questions_with_google(
                translated if translated else questions,
                target_language
            )

        return translated

    def _translate_text_with_fallback(self, text: str, target_language: Optional[str]) -> str:
        if not text or not target_language or target_language.casefold() == "english":
            return text

        if self._text_matches_target_language(text, target_language):
            return text

        try:
            translated = self.translate_text(text, target_language)
            if self._text_matches_target_language(translated, target_language):
                return translated
        except Exception as error:
            logger.warning("Primary text translation failed for %s: %s", target_language, error)

        try:
            translated = self._translate_single_text_with_google(text, target_language)
            return translated or text
        except Exception as error:
            logger.warning("Fallback text translation failed for %s: %s", target_language, error)
            return text

    def _translate_quiz_questions_with_google(self, questions: List[Dict], target_language: str) -> List[Dict]:
        translated_questions: List[Dict] = []
        for question in questions:
            if not isinstance(question, dict):
                continue

            translated_options = [
                self._translate_text_with_fallback(str(option), target_language)
                for option in question.get("options", [])
            ]

            translated_questions.append({
                **question,
                "question": self._translate_text_with_fallback(str(question.get("question", "")), target_language),
                "options": translated_options,
                "correct_answer": self._translate_text_with_fallback(str(question.get("correct_answer", "")), target_language),
                "explanation": self._translate_text_with_fallback(str(question.get("explanation", "")), target_language)
                if question.get("explanation") is not None else None,
            })

        return translated_questions or questions

    def ensure_lesson_plan_language(
        self,
        plan: Dict,
        target_language: Optional[str]
    ) -> Dict:
        if not target_language or target_language.casefold() == "english":
            return plan

        combined_text = " ".join([
            str(plan.get("lesson_title", "")),
            " ".join(str(item) for item in plan.get("objectives", []) if item),
            str(plan.get("assessment", "")),
        ])
        if self._text_matches_target_language(combined_text, target_language):
            return plan

        translated_plan = {**plan}
        translated_plan["lesson_title"] = self._translate_text_with_fallback(
            str(plan.get("lesson_title", "")),
            target_language
        )
        translated_plan["objectives"] = [
            self._translate_text_with_fallback(str(item), target_language)
            for item in plan.get("objectives", [])
        ]
        translated_plan["materials_needed"] = [
            self._translate_text_with_fallback(str(item), target_language)
            for item in plan.get("materials_needed", [])
        ]
        translated_plan["activities"] = [
            {
                **activity,
                "title": self._translate_text_with_fallback(str(activity.get("title", "")), target_language),
                "description": self._translate_text_with_fallback(str(activity.get("description", "")), target_language),
                "teaching_tip": self._translate_text_with_fallback(str(activity.get("teaching_tip", "")), target_language)
                if activity.get("teaching_tip") else activity.get("teaching_tip"),
            }
            for activity in plan.get("activities", [])
            if isinstance(activity, dict)
        ]
        translated_plan["assessment"] = self._translate_text_with_fallback(
            str(plan.get("assessment", "")),
            target_language
        )
        if plan.get("homework"):
            translated_plan["homework"] = self._translate_text_with_fallback(str(plan.get("homework")), target_language)

        return translated_plan

    def generate_lesson_plan(
        self,
        chapter_text: str,
        chapter_title: str,
        duration_minutes: int = 45,
        grade_level: Optional[str] = None,
        target_language: Optional[str] = None
    ) -> Dict:
        """
        Generate a structured lesson plan for a chapter.
        """
        try:
            grade_hint = f"Grade level: {grade_level}." if grade_level else "Grade level: adapt for mixed-grade rural classrooms."
            language_hint = (
                f"Write the lesson plan in {target_language}."
                if target_language else
                "Detect the chapter language and keep the lesson plan in that language."
            )

            prompt = f"""
            {language_hint}
            {grade_hint}

            Create a structured lesson plan for the chapter "{chapter_title}".
            The lesson duration should be {duration_minutes} minutes.

            Return ONLY a JSON object with this exact structure:
            {{
              "lesson_title": "Title",
              "duration_minutes": 45,
              "objectives": ["objective 1", "objective 2"],
              "materials_needed": ["material 1", "material 2"],
              "activities": [
                {{
                  "step": 1,
                  "title": "Warm-up",
                  "duration_minutes": 5,
                  "description": "What the teacher does",
                  "teaching_tip": "Practical teacher tip"
                }}
              ],
              "assessment": "Short assessment guidance",
              "homework": "Optional homework"
            }}

            Rules:
            1. Keep the plan practical for a teacher handling multiple grades.
            2. Include a warm-up, guided teaching, student activity, and assessment.
            3. Use plain text only.
            4. Keep activities realistic for low-resource classrooms.

            Chapter text:
            {chapter_text[:5000]}
            """

            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You create structured lesson plans for teachers and always return valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.2,
                max_tokens=3000
            )

            result_text = response.choices[0].message.content.strip()
            lesson_plan = self._extract_json_content_with_repair(result_text, context="lesson plan response")

            lesson_plan.setdefault("lesson_title", f"Lesson Plan for {chapter_title}")
            lesson_plan.setdefault("duration_minutes", duration_minutes)
            lesson_plan.setdefault("objectives", [])
            lesson_plan.setdefault("materials_needed", [])
            lesson_plan.setdefault("activities", [])
            lesson_plan.setdefault("assessment", "")
            lesson_plan.setdefault("homework", "")

            return lesson_plan

        except Exception as e:
            print(f"Error generating lesson plan: {e}")
            plan = self._build_fallback_lesson_plan(chapter_text, chapter_title, duration_minutes)
            return self.ensure_lesson_plan_language(plan, target_language)

    def translate_text(
        self,
        source_text: str,
        target_language: str,
        chapter_title: Optional[str] = None
    ) -> str:
        """
        Translate text into a requested target language.
        """
        try:
            title_hint = f"for the chapter titled '{chapter_title}'" if chapter_title else ""
            prompt = f"""
            Translate the following educational content {title_hint} into {target_language}.

            Rules:
            1. Preserve educational meaning and structure.
            2. Keep terminology natural for teachers and students.
            3. Use plain text only.
            4. Do not add commentary, only return the translated content.

            Content:
            {source_text[:7000]}
            """

            response = self._chat_completion_with_failover(
                task_type="translation",
                messages=[
                    {"role": "system", "content": "You translate classroom content accurately and naturally."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.1,
                max_tokens=3500
            )

            return response.choices[0].message.content.strip()

        except Exception as e:
            print(f"Error translating content: {e}")
            raise Exception(f"Failed to translate content: {str(e)}")

    def _flatten_ui_strings(
        self,
        node: Any,
        path: tuple = ()
    ) -> List[Tuple[tuple, str]]:
        """Collect translatable UI string leaves while preserving their paths."""
        items: List[Tuple[tuple, str]] = []

        if isinstance(node, dict):
            for key, value in node.items():
                current_path = path + (key,)
                if isinstance(value, str):
                    if key in NON_TRANSLATABLE_UI_KEYS:
                        continue
                    if value.strip() and any(char.isalpha() for char in value):
                        items.append((current_path, value))
                elif isinstance(value, (dict, list)):
                    items.extend(self._flatten_ui_strings(value, current_path))
            return items

        if isinstance(node, list):
            for index, value in enumerate(node):
                current_path = path + (index,)
                if isinstance(value, str):
                    if value.strip() and any(char.isalpha() for char in value):
                        items.append((current_path, value))
                elif isinstance(value, (dict, list)):
                    items.extend(self._flatten_ui_strings(value, current_path))

        return items

    @staticmethod
    def _set_nested_value(container: Any, path: tuple, value: str) -> None:
        """Set a nested dict/list value based on a stored path."""
        reference = container
        for segment in path[:-1]:
            reference = reference[segment]
        reference[path[-1]] = value

    def _translate_ui_text_batch(
        self,
        texts: List[str],
        target_language: str,
        context: str
    ) -> List[str]:
        """Translate a list of UI strings while preserving placeholders and order."""
        if not texts:
            return []

        try:
            translated = self._translate_ui_text_batch_with_google(texts, target_language)
            if len(translated) != len(texts):
                raise ValueError("Fast UI translation batch length does not match the source batch")
            return translated
        except Exception as google_error:
            print(f"Fast UI translation failed, falling back to LLM: {google_error}")

        try:
            prompt = f"""
            Translate every string in the following JSON array into {target_language} for a {context}.

            Rules:
            1. Return ONLY a valid JSON array of translated strings in the exact same order.
            2. Keep placeholders exactly unchanged, for example: {{{{count}}}}, {{{{name}}}}, {{{{date}}}}, {{{{destination}}}}.
            3. Keep the product name "Sahayak AI" unchanged.
            4. Keep technical acronyms such as PDF, TOC, AI, API, OCR, and Q&A unchanged unless a natural localized form is already common.
            5. Do not add explanations, numbering, or extra items.
            6. Use natural teacher-friendly language suitable for rural classroom software.

            JSON array:
            {json.dumps(texts, ensure_ascii=False)}
            """

            response = self._chat_completion_with_failover(
                task_type="ui_translation",
                messages=[
                    {
                        "role": "system",
                        "content": "You translate arrays of educational UI strings. Preserve placeholders exactly and return valid JSON arrays only."
                    },
                    {"role": "user", "content": prompt}
                ],
                temperature=0.1,
                max_tokens=4000
            )

            result_text = response.choices[0].message.content.strip()
            translated = self._extract_json_content(result_text)

            if not isinstance(translated, list):
                raise ValueError("Translated UI batch is not a JSON array")
            if len(translated) != len(texts):
                raise ValueError("Translated UI batch length does not match the source batch")

            return [str(item) for item in translated]
        except Exception as e:
            print(f"Error translating UI text batch with LLM, returning source text: {e}")
            return texts

    @staticmethod
    def _resolve_ui_language_code(target_language: str) -> str:
        return UI_TRANSLATION_LANGUAGE_CODES.get(target_language, target_language[:2].lower())

    @staticmethod
    def _protect_ui_terms(text: str) -> Tuple[str, Dict[str, str]]:
        protected_text = text
        replacements: Dict[str, str] = {}

        for index, term in enumerate(UI_PROTECTED_TERMS):
            if term not in protected_text:
                continue
            token = f"{{{{KEEP_TERM_{index}}}}}"
            replacements[token] = term
            protected_text = protected_text.replace(term, token)

        return protected_text, replacements

    @staticmethod
    def _restore_ui_terms(text: str, replacements: Dict[str, str]) -> str:
        restored = text
        for token, original in replacements.items():
            restored = restored.replace(token, original)
        return restored

    def _translate_single_text_with_google(self, text: str, target_language: str) -> str:
        if not text.strip():
            return text

        protected_text, replacements = self._protect_ui_terms(text)
        language_code = self._resolve_ui_language_code(target_language)
        encoded_text = quote(protected_text, safe="")
        url = (
            "https://translate.googleapis.com/translate_a/single"
            f"?client=gtx&sl=en&tl={language_code}&dt=t&q={encoded_text}"
        )

        with urlopen(url, timeout=15) as response:
            payload = json.loads(response.read().decode("utf-8"))

        translated = "".join(
            part[0] for part in payload[0]
            if isinstance(part, list) and part and part[0]
        )
        return self._restore_ui_terms(translated, replacements)

    def _translate_ui_text_batch_with_google(
        self,
        texts: List[str],
        target_language: str
    ) -> List[str]:
        """Fallback translator for UI strings using a lightweight translation API."""
        if not texts:
            return []

        translated: List[Optional[str]] = [None] * len(texts)
        with ThreadPoolExecutor(max_workers=16) as executor:
            future_map = {
                executor.submit(self._translate_single_text_with_google, text, target_language): index
                for index, text in enumerate(texts)
            }

            for future in as_completed(future_map):
                index = future_map[future]
                translated[index] = future.result()

        return [item if item is not None else texts[index] for index, item in enumerate(translated)]

    def translate_ui_bundle(
        self,
        bundle: Dict[str, Any],
        target_language: str,
        context: str = "teacher-facing educational application for rural classrooms"
    ) -> Dict[str, Any]:
        """Translate all UI string leaves and rebuild the full structured bundle."""
        if not isinstance(bundle, dict) or not bundle:
            raise ValueError("UI bundle must be a non-empty JSON object")

        translated_bundle = json.loads(json.dumps(bundle, ensure_ascii=False))
        flattened_strings = self._flatten_ui_strings(bundle)
        if not flattened_strings:
            return translated_bundle

        unique_texts: List[str] = []
        text_to_index: Dict[str, int] = {}
        path_to_unique_index: List[Tuple[tuple, int]] = []

        for path, text in flattened_strings:
            if text not in text_to_index:
                text_to_index[text] = len(unique_texts)
                unique_texts.append(text)
            path_to_unique_index.append((path, text_to_index[text]))

        translated_unique_texts: List[str] = [""] * len(unique_texts)
        batch: List[Tuple[int, str]] = []
        batch_char_count = 0
        max_batch_char_count = 2200

        def flush_batch():
            nonlocal batch, batch_char_count
            if not batch:
                return

            batch_indices = [index for index, _ in batch]
            batch_texts = [text for _, text in batch]
            translated_batch = self._translate_ui_text_batch(
                batch_texts,
                target_language=target_language,
                context=context
            )

            for translated_index, translated_text in zip(batch_indices, translated_batch):
                translated_unique_texts[translated_index] = translated_text

            batch = []
            batch_char_count = 0

        for unique_index, text in enumerate(unique_texts):
            estimated_size = len(text) + 8
            if batch and batch_char_count + estimated_size > max_batch_char_count:
                flush_batch()

            batch.append((unique_index, text))
            batch_char_count += estimated_size

        flush_batch()

        for path, unique_index in path_to_unique_index:
            self._set_nested_value(translated_bundle, path, translated_unique_texts[unique_index])

        return translated_bundle

    def transcribe_audio(
        self,
        audio_bytes: bytes,
        filename: str = "audio.wav",
        content_type: str = "audio/wav",
        language: Optional[str] = None
    ) -> Dict:
        """
        Transcribe uploaded audio using an OpenAI-compatible speech model.
        """
        if settings.use_azure_openai:
            raise Exception("Audio transcription is not configured for Azure in this project")

        audio_file = None
        try:
            normalized_content_type = self._normalize_audio_content_type(content_type)
            audio_file = self._build_audio_upload_file(audio_bytes, filename, normalized_content_type)
            normalized_language = self._normalize_transcription_language(language)
            request_kwargs = {
                "file": audio_file
            }
            if normalized_language:
                request_kwargs["language"] = normalized_language

            response, provider, model_name = self._audio_transcription_with_failover(**request_kwargs)
            transcript = getattr(response, "text", "").strip()

            return {
                "transcript": transcript,
                "model_used": model_name,
                "detected_language": getattr(response, "language", None) or normalized_language
            }

        except Exception as e:
            print(f"Error transcribing audio: {e}")
            raise Exception(f"Failed to transcribe audio: {str(e)}")
        finally:
            if audio_file is not None:
                audio_file.close()
    
    def answer_chapter_question(self, chapter_text: str, chapter_title: str, question: str, 
                               conversation_history: Optional[List[Dict[str, str]]] = None) -> Dict:
        """
        Answer a question about a specific chapter.
        
        Args:
            chapter_text: Full text content of the chapter
            chapter_title: Title of the chapter
            question: User's question about the chapter
            conversation_history: Optional previous Q&A for context
            
        Returns:
            Dictionary containing answer and related information
        """
        try:
            # Build conversation context
            messages = [
                {"role": "system", "content": f"""You are a multilingual intelligent teaching assistant helping students understand the chapter '{chapter_title}'. 
                Answer questions based on the chapter content provided. Be helpful, accurate, and educational.
                If the question is not clearly answered in the chapter, acknowledge this and provide the best possible guidance.
                Keep answers concise but comprehensive.
                CRITICAL: ALWAYS detect the language of the student's question and provide your ENTIRE response in the SAME LANGUAGE with CORRECT SPELLING.
                SPELLING ACCURACY: Ensure correct spelling including proper diacritical marks, accents, and language-specific characters, fixing any errors from the source.
                IMPORTANT: Use ONLY plain text in your responses. Do NOT use any markdown formatting like **, ##, *, -, backticks, or other special characters for emphasis or formatting."""}
            ]
            
            # Add conversation history if provided
            if conversation_history:
                for entry in conversation_history[-5:]:  # Limit to last 5 exchanges for context
                    if "question" in entry:
                        messages.append({"role": "user", "content": entry["question"]})
                    if "answer" in entry:
                        messages.append({"role": "assistant", "content": entry["answer"]})
            
            # Add current context and question
            prompt = f"""
            IMPORTANT: Respond in the SAME LANGUAGE as the student's question.
            CRITICAL SPELLING: Ensure CORRECT SPELLING in your response:
            - Use proper spelling with correct diacritical marks and accents
            - Follow the spelling conventions of the detected language
            - Use language-specific characters correctly, fixing any errors
            
            Based on the following chapter content, please answer the student's question.
            
            Chapter Title: {chapter_title}
            
            Chapter Content:
            {chapter_text[:4000]}

            Student's Question: {question}
            
            Please provide:
            1. A clear and helpful answer to the question
            2. Any relevant examples from the chapter if applicable
            3. Related concepts that might help understanding
            4. Your ENTIRE response MUST be in the SAME LANGUAGE as the question with CORRECT SPELLING
            5. CRITICAL: Use ONLY plain text - do NOT use markdown formatting (no **, ##, *, -, backticks, etc.)
            """
            
            messages.append({"role": "user", "content": prompt})
            
            response = self._chat_completion_with_failover(
                task_type="question_answer",
                messages=messages, # Balanced for informative yet natural responses
                max_tokens=800
            )
            
            answer_text = response.choices[0].message.content.strip()
            
            # Extract related concepts (optional enhancement)
            related_concepts = self._extract_related_concepts(chapter_text, question)
            
            return {
                "answer": answer_text,
                "related_concepts": related_concepts,
                "confidence_score": 0.85  # You could implement a more sophisticated scoring system
            }
        
        except Exception as e:
            print(f"Error answering question: {e}")
            raise Exception(f"Failed to answer question: {str(e)}")
    
    def _extract_related_concepts(self, chapter_text: str, question: str) -> List[str]:
        """
        Extract concepts related to the question from the chapter.
        
        Args:
            chapter_text: Chapter content
            question: User's question
            
        Returns:
            List of related concepts
        """
        try:
            prompt = f"""
            IMPORTANT: Detect the language of the question and provide concepts in the SAME LANGUAGE.
            CRITICAL SPELLING: Ensure all concepts have CORRECT SPELLING:
            - Use proper diacritical marks, accents, and special characters correctly
            - Apply correct spelling according to the language's conventions
            - Do NOT anglicize or simplify terms, but DO fix spelling mistakes
            
            Based on this question: "{question}"
            
            Extract 3-5 related key concepts or terms from the chapter that are relevant to understanding the answer.
            Return ONLY a JSON array of strings.
            
            Note: Keep all concepts in the SAME LANGUAGE as the question with CORRECT SPELLING (fix any errors).
            CRITICAL: Use plain text only - do NOT include any markdown formatting symbols in the concepts.
            
            Chapter excerpt:
            {chapter_text[:2000]}
            """
            
            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {"role": "system", "content": "You are a multilingual expert at identifying related educational concepts. ALWAYS provide concepts in the SAME LANGUAGE as the input question with CORRECT SPELLING, fixing any errors and using proper diacritical marks and special characters. Return plain text concepts without any formatting symbols."},
                    {"role": "user", "content": prompt}
                ],
            
            )
            result_text = response.choices[0].message.content.strip()
            
            # Clean and parse JSON
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            concepts = json.loads(result_text)
            return concepts if isinstance(concepts, list) else []
        
        except Exception as e:
            print(f"Error extracting related concepts: {e}")
            return []  # Return empty list if extraction fails

    def suggest_schedule_parameters(self, chapters: list, teaching_phase: str) -> dict:
        """
        Use AI to suggest priority, difficulty, and study hours for each chapter
        based on the teaching phase (introduction / midterm / preexam / enrichment).
        Returns a dict matching ScheduleAiSuggestionResponse structure.
        """
        def deterministic_schedule_suggestion() -> dict:
            phase = (teaching_phase or "midterm").lower()
            suggested_hours = {
                "introduction": 1.5,
                "midterm": 2.0,
                "preexam": 3.0,
                "enrichment": 1.25,
            }.get(phase, 2.0)
            include_weekends = phase != "preexam"
            phase_advice = {
                "introduction": "Start gently with foundation chapters, short activities, and frequent oral checks.",
                "midterm": "Balance new teaching with weekly recap so students do not lose earlier chapters.",
                "preexam": "Prioritize high-weight and difficult chapters first, then reserve time for revision.",
                "enrichment": "Keep the pace light and use extra time for projects, visuals, and peer explanation.",
            }.get(phase, "Use a steady pace and keep one review slot each week.")

            chapter_suggestions = []
            total = max(1, len(chapters or []))
            for index, chapter in enumerate(chapters or []):
                page_count = int(chapter.get("page_count") or 0)
                name = str(chapter.get("chapter_name") or f"Chapter {index + 1}")
                is_first_or_last = index in {0, total - 1}
                is_large = page_count >= 10

                if phase == "preexam":
                    priority = "high" if is_large or is_first_or_last else "medium"
                    difficulty = "hard" if is_large else "medium"
                    estimated_hours = max(2.0, page_count * 0.55 + 1.0)
                elif phase == "introduction":
                    priority = "medium" if index < max(2, total // 3) else "low"
                    difficulty = "medium" if is_large else "easy"
                    estimated_hours = max(1.5, page_count * 0.35 + 0.75)
                elif phase == "enrichment":
                    priority = "medium" if is_large else "low"
                    difficulty = "medium" if is_large else "easy"
                    estimated_hours = max(1.0, page_count * 0.3 + 0.5)
                else:
                    priority = "high" if is_large or is_first_or_last else "medium"
                    difficulty = "hard" if page_count >= 14 else ("medium" if page_count >= 6 else "easy")
                    estimated_hours = max(1.5, page_count * 0.45 + 0.75)

                chapter_suggestions.append({
                    "chapter_name": name,
                    "chapter_id": chapter.get("chapter_id"),
                    "priority": priority,
                    "difficulty": difficulty,
                    "estimated_hours": round(max(1.0, estimated_hours) * 2) / 2,
                    "phase_note": f"{priority.title()} focus for {phase} planning",
                })

            return {
                "suggested_study_hours_per_day": suggested_hours,
                "include_weekends": include_weekends,
                "phase_advice": phase_advice,
                "chapters": chapter_suggestions,
            }

        phase_guidance = {
            "introduction": "early in the term — focus on foundational chapters first, lighter pace, include weekends",
            "midterm": "mid-term period — balance core chapters, moderate intensity",
            "preexam": "exam approaching — prioritise high-weight chapters, high intensity, skip weekends to save time",
            "enrichment": "post-exam or enrichment — explore interesting chapters, relaxed pace, any order",
        }
        phase_hint = phase_guidance.get(teaching_phase, "standard teaching period")

        chapter_list_text = "\n".join(
            f"- chapter_id={ch.get('chapter_id', 'N/A')}, name=\"{ch.get('chapter_name', '')}\", pages={ch.get('page_count', 0)}"
            for ch in chapters
        )

        prompt = f"""You are an expert Indian school teacher assistant. A teacher is planning a study schedule during the "{teaching_phase}" phase ({phase_hint}).

Chapters to schedule:
{chapter_list_text}

Return a JSON object with EXACTLY this structure (no extra keys, no markdown):
{{
  "suggested_study_hours_per_day": <float 1.0-4.0>,
  "include_weekends": <true/false>,
  "phase_advice": "<one sentence of advice for this phase>",
  "chapters": [
    {{
      "chapter_name": "<exact name from input>",
      "chapter_id": <id from input or null>,
      "priority": "<low|medium|high>",
      "difficulty": "<easy|medium|hard>",
      "estimated_hours": <float, based on page count: ~0.35 hrs/page min 1.0>,
      "phase_note": "<one short phrase why this chapter fits the phase>"
    }}
  ]
}}

Rules:
- Keep chapter order the same as input
- For preexam: mark more chapters as high priority and hard difficulty
- For introduction: keep priorities lower, difficulties easier
- estimated_hours must scale with page_count (more pages = more hours)
- suggested_study_hours_per_day: preexam 3.0-4.0, introduction 1.5-2.0, midterm 2.0-3.0, enrichment 1.0-2.0
- include_weekends: false only for preexam, true otherwise
"""

        try:
            response = self._chat_completion_with_failover(
                task_type="json",
                messages=[
                    {
                        "role": "system",
                        "content": "You are a helpful teacher assistant. Return only valid JSON, no markdown.",
                    },
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
                max_tokens=2000,
            )

            result_text = response.choices[0].message.content.strip()
            result = self._extract_json_content_with_repair(result_text)
            if not isinstance(result, dict) or not result.get("chapters"):
                raise ValueError("Schedule suggestion response is missing chapters")
            return result
        except Exception as error:
            logger.warning("AI schedule suggestion failed; using deterministic planner: %s", error)
            return deterministic_schedule_suggestion()


class AsyncVisionBatchProcessor:
    """Async batch processor for Vision API with parallel processing capabilities."""
    
    def __init__(self):
        """Initialize the async Vision batch processor."""
        self.semaphore = asyncio.Semaphore(settings.vision_max_concurrent)
        self.session = None
        
        # Set up API configuration
        if settings.use_azure_openai:
            if not settings.azure_openai_api_key or not settings.azure_openai_endpoint:
                raise ValueError("Azure OpenAI credentials not found")
            
            self.api_key = settings.azure_openai_api_key
            self.endpoint = settings.azure_openai_endpoint
            self.model_name = settings.azure_openai_deployment
            self.api_version = settings.azure_openai_api_version
            self.is_azure = True
        else:
            if not settings.openai_api_keys:
                raise ValueError("OpenAI API key not found")

            self.providers = []
            for index, api_key in enumerate(settings.openai_api_keys):
                base_url = AIService._resolve_openai_base_url(api_key=api_key) or "https://api.openai.com/v1"
                provider_client = OpenAI(**AIService._build_standard_client_kwargs(api_key))
                _, task_models, _ = AIService._build_provider_task_models(api_key, provider_client)
                self.providers.append({
                    "api_key": api_key,
                    "label": AIService._provider_label(api_key, index),
                    "endpoint": f"{base_url.rstrip('/')}/chat/completions",
                    "model_name": task_models["vision"][0]
                })

            primary_provider = self.providers[0]
            self.api_key = primary_provider["api_key"]
            self.endpoint = primary_provider["endpoint"]
            self.model_name = primary_provider["model_name"]
            self.is_azure = False
    
    async def __aenter__(self):
        """Create aiohttp session on context enter."""
        timeout = aiohttp.ClientTimeout(total=settings.vision_timeout_seconds)
        self.session = aiohttp.ClientSession(timeout=timeout)
        return self
    
    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Close aiohttp session on context exit."""
        if self.session:
            await self.session.close()
    
    @retry(
        stop=stop_after_attempt(settings.vision_retry_max_attempts),
        wait=wait_exponential(
            multiplier=settings.vision_retry_backoff_factor,
            min=2,
            max=60
        )
    )
    async def _process_single_image(
        self, 
        image: Union[Image.Image, bytes],
        page_num: int,
        prompt: str = None
    ) -> Tuple[int, str]:
        """
        Process a single image with retry logic.
        
        Args:
            image: PIL Image or bytes
            page_num: Page number for tracking
            prompt: Optional custom prompt
            
        Returns:
            Tuple of (page_number, extracted_text)
        """
        async with self.semaphore:  # Limit concurrent requests
            try:
                # Convert image to base64
                if isinstance(image, Image.Image):
                    buffered = BytesIO()
                    image.save(buffered, format="PNG")
                    image_bytes = buffered.getvalue()
                else:
                    image_bytes = image
                
                base64_image = base64.b64encode(image_bytes).decode('utf-8')
                
                # Default OCR prompt
                if prompt is None:
                    prompt = (
                        "Please extract ALL text from this image with high accuracy. "
                        "This may include text in multiple languages including English, Hindi, Tamil, Telugu, "
                        "Kannada, Malayalam, Marathi, Gujarati, Bengali, Punjabi, and Oriya. "
                        "Preserve the original formatting, line breaks, and structure as much as possible. "
                        "If there are tables, maintain their structure. "
                        "If there are mathematical equations or formulas, transcribe them accurately. "
                        "Return ONLY the extracted text without any additional commentary."
                    )
                
                # Prepare the request payload
                messages = [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/png;base64,{base64_image}",
                                    "detail": "high"
                                }
                            }
                        ]
                    }
                ]
                
                # Build request based on Azure or OpenAI
                if self.is_azure:
                    url = f"{self.endpoint}/openai/deployments/{self.model_name}/chat/completions?api-version={self.api_version}"
                    headers = {
                        "api-key": self.api_key,
                        "Content-Type": "application/json"
                    }
                else:
                    provider_errors = []
                    providers_to_try = AIService._rotate_provider_order(
                        self.providers,
                        "async-vision:ocr"
                    )
                    for index, provider in enumerate(providers_to_try):
                        url = provider["endpoint"]
                        headers = {
                            "Authorization": f'Bearer {provider["api_key"]}',
                            "Content-Type": "application/json"
                        }
                        payload = {
                            "model": provider["model_name"],
                            "messages": messages,
                            "max_tokens": 4000,
                            "temperature": 0
                        }

                        async with self.session.post(url, json=payload, headers=headers) as response:
                            if response.status == 200:
                                result = await response.json()
                                text = result['choices'][0]['message']['content']
                                logger.info(
                                    "Successfully processed page %s using %s",
                                    page_num,
                                    provider["label"]
                                )
                                return (page_num, text)

                            error_text = await response.text()
                            provider_errors.append(f'{provider["label"]}: {response.status} - {error_text}')
                            logger.warning(
                                "Vision provider %s failed for page %s with status %s",
                                provider["label"],
                                page_num,
                                response.status
                            )
                            is_last_provider = index == len(providers_to_try) - 1
                            if is_last_provider or not AIService._is_retryable_provider_response(response.status, error_text):
                                raise Exception(" | ".join(provider_errors))

                    raise Exception(" | ".join(provider_errors))

                payload = {
                    "model": self.model_name,
                    "messages": messages,
                    "max_tokens": 4000,
                    "temperature": 0
                }
                
                # Make async request
                async with self.session.post(url, json=payload, headers=headers) as response:
                    if response.status == 200:
                        result = await response.json()
                        text = result['choices'][0]['message']['content']
                        logger.info(f"Successfully processed page {page_num}")
                        return (page_num, text)
                    else:
                        error_text = await response.text()
                        logger.error(f"API error for page {page_num}: {response.status} - {error_text}")
                        raise Exception(f"API request failed: {response.status}")
                        
            except Exception as e:
                logger.error(f"Error processing page {page_num}: {str(e)}")
                raise
    
    async def process_image_batch(
        self,
        images: List[Tuple[int, Union[Image.Image, bytes]]],
        prompt: str = None,
        progress_callback = None
    ) -> Dict[int, str]:
        """
        Process multiple images in parallel.
        
        Args:
            images: List of tuples (page_num, image)
            prompt: Optional custom prompt for all images
            progress_callback: Optional callback for progress updates
            
        Returns:
            Dictionary mapping page numbers to extracted text
        """
        if not self.session:
            raise RuntimeError("Session not initialized. Use 'async with' context manager.")
        
        # Create tasks for parallel processing
        tasks = [
            self._process_single_image(image, page_num, prompt)
            for page_num, image in images
        ]
        
        # Process all images concurrently
        results = {}
        completed = 0
        
        for task in asyncio.as_completed(tasks):
            try:
                page_num, text = await task
                results[page_num] = text
                completed += 1
                
                # Update progress if callback provided
                if progress_callback:
                    await progress_callback(completed, len(images), page_num)
                    
            except Exception as e:
                # Log error but continue with other pages
                logger.error(f"Failed to process a page: {str(e)}")
                # Store empty string for failed pages
                # We'll get page_num from the error context if possible
                continue
        
        return results


# ---------------------------------------------------------------------------
# Module-level singleton
# ---------------------------------------------------------------------------
_ai_service_instance: AIService | None = None


def get_ai_service() -> AIService:
    """Return a module-level singleton of AIService.

    Avoids re-initializing provider connections on every request while still
    supporting lazy creation (the first call does the full setup).
    """
    global _ai_service_instance
    if _ai_service_instance is None:
        _ai_service_instance = AIService()
    return _ai_service_instance
