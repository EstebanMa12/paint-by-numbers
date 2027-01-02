from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import trust_proxy
from app.main import create_app


def test_trust_proxy_defaults_and_explicit_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TRUST_PROXY", raising=False)
    monkeypatch.setenv("APP_ENV", "development")
    assert trust_proxy() is False

    monkeypatch.setenv("APP_ENV", "production")
    assert trust_proxy() is True

    monkeypatch.setenv("TRUST_PROXY", "0")
    assert trust_proxy() is False

    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("TRUST_PROXY", "1")
    assert trust_proxy() is True


def test_development_docs_are_available(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_security_headers_are_present(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "strict-origin-when-cross-origin" in response.headers["referrer-policy"]
    csp = response.headers["content-security-policy"]
    assert "fonts.googleapis.com" in csp
    assert "fonts.gstatic.com" in csp
    assert "img-src 'self' data: blob:" in csp
    assert "frame-ancestors 'none'" in csp
    assert "strict-transport-security" not in {key.lower() for key in response.headers}


def test_production_docs_are_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://pintar.example.com")
    with TestClient(create_app()) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/redoc").status_code == 404
        assert client.get("/openapi.json").status_code == 404
        health = client.get("/api/health")
        assert health.status_code == 200
        assert "max-age=31536000" in health.headers["strict-transport-security"]


def test_production_cors_allows_only_public_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://pintar.example.com")
    with TestClient(create_app()) as client:
        allowed = client.options(
            "/api/health",
            headers={
                "Origin": "https://pintar.example.com",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "X-Owner-Token",
            },
        )
        assert allowed.headers.get("access-control-allow-origin") == "https://pintar.example.com"
        allowed_headers = allowed.headers.get("access-control-allow-headers", "")
        assert "X-Owner-Token" in allowed_headers or "x-owner-token" in allowed_headers.lower()

        local = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
        assert local.headers.get("access-control-allow-origin") != "http://localhost:5173"

        lan = client.get("/api/health", headers={"Origin": "http://192.168.1.20:5173"})
        assert lan.headers.get("access-control-allow-origin") != "http://192.168.1.20:5173"


@pytest.mark.parametrize(
    "public_url",
    ["", "http://pintar.example.com", "https://localhost:5173", "https://192.168.1.20"],
)
def test_production_startup_rejects_insecure_public_url(
    monkeypatch: pytest.MonkeyPatch, public_url: str
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    if public_url:
        monkeypatch.setenv("PUBLIC_APP_URL", public_url)
    else:
        monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    with pytest.raises(RuntimeError):
        with TestClient(create_app()):
            pass
