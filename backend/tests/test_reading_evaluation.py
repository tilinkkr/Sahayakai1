"""
Tests for reading evaluation helpers.
These are pure functions — no AI, no DB, no network.
"""

import pytest
from app.api.teaching_tools import (
    _normalize_words,
    _build_reading_feedback,
)


class TestNormalizeWords:
    def test_basic_sentence(self):
        words = _normalize_words("Hello, world! This is a test.")
        assert words == ["hello", "world", "this", "is", "a", "test"]

    def test_removes_punctuation(self):
        words = _normalize_words("well-known (fact)")
        assert "well" in words
        assert "known" in words
        assert "fact" in words

    def test_case_folding(self):
        words = _normalize_words("UPPER lower MiXeD")
        assert words == ["upper", "lower", "mixed"]

    def test_empty_input(self):
        assert _normalize_words("") == []

    def test_unicode_text(self):
        words = _normalize_words("नमस्ते दुनिया")
        assert len(words) >= 2  # Hindi words should be preserved


class TestBuildReadingFeedback:
    def test_excellent_reading(self):
        feedback = _build_reading_feedback(95.0, 90.0, [], [])
        assert "excellent" in feedback.lower()

    def test_good_reading_with_missing_words(self):
        feedback = _build_reading_feedback(80.0, 75.0, ["photosynthesis", "chlorophyll"], [])
        assert "good" in feedback.lower()
        assert "photosynthesis" in feedback

    def test_needs_practice(self):
        feedback = _build_reading_feedback(50.0, 40.0, ["many", "words"], ["extra"])
        assert "practice" in feedback.lower()

    def test_extra_words_feedback(self):
        feedback = _build_reading_feedback(70.0, 60.0, [], ["um", "uh"])
        assert "extra" in feedback.lower() or "good" in feedback.lower()
