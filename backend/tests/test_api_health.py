"""
Tests for the health and root API endpoints.
Uses FastAPI's TestClient — no real AI providers needed.
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


class TestRootEndpoint:
    def test_root_returns_200(self):
        response = client.get("/")
        assert response.status_code == 200

    def test_root_contains_version(self):
        data = client.get("/").json()
        assert "version" in data
        assert "docs" in data


class TestHealthEndpoint:
    def test_health_returns_200(self):
        response = client.get("/health")
        assert response.status_code == 200

    def test_health_contains_status(self):
        data = client.get("/health").json()
        assert data["status"] == "healthy"
        assert "ai_providers" in data
        assert "active_display_sessions" in data

    def test_health_shows_rate_limiting_flag(self):
        data = client.get("/health").json()
        assert "rate_limiting" in data


class TestApiInfoEndpoint:
    def test_api_v1_info(self):
        response = client.get("/api/v1")
        assert response.status_code == 200
        data = response.json()
        assert data["version"] == "v1"
        assert "textbooks" in data["endpoints"]
