from __future__ import annotations

import json

from apps.products.services import generate_product_image_from_provider


class _MockResponse:
    def __init__(self, *, status_code: int, payload=None, text: str = "", headers=None):
        self.status_code = status_code
        self._payload = payload
        self.text = text or (json.dumps(payload) if isinstance(payload, dict | list) else "")
        self.headers = headers or {}
        if isinstance(payload, bytes):
            self.content = payload
        else:
            self.content = text.encode("utf-8")

    def json(self):
        return self._payload


def test_unsplash_provider_falls_back_to_secondary_query(monkeypatch, settings):
    settings.UNSPLASH_ACCESS_KEY = "demo-key"
    settings.UNSPLASH_BASE_URL = "https://api.unsplash.com"
    settings.UNSPLASH_TIMEOUT_SECONDS = 5

    calls: list[tuple[str, dict | None]] = []
    search_count = {"value": 0}

    def _fake_get(url, params=None, headers=None, timeout=None):  # noqa: ANN001
        calls.append((url, params))
        if url.endswith("/search/photos"):
            search_count["value"] += 1
            if search_count["value"] == 1:
                return _MockResponse(status_code=200, payload={"results": []})
            return _MockResponse(
                status_code=200,
                payload={
                    "results": [
                        {
                            "width": 1600,
                            "height": 900,
                            "urls": {"regular": "https://images.example/test.jpg"},
                            "links": {"download_location": "https://api.unsplash.com/photos/1/download"},
                        }
                    ]
                },
            )
        if url == "https://images.example/test.jpg":
            return _MockResponse(
                status_code=200,
                payload=b"fake-image",
                headers={"content-type": "image/jpeg"},
            )
        if url == "https://api.unsplash.com/photos/1/download":
            return _MockResponse(status_code=204, payload={})
        raise AssertionError(f"unexpected url called: {url}")

    monkeypatch.setattr("apps.products.services.requests.get", _fake_get)

    image_bytes, content_type = generate_product_image_from_provider(
        prompt=(
            "Lab name: Demo Network Lab Category: Data Center Skill level: INTERMEDIATE "
            "Description: enterprise routing and switching workflows"
        )
    )

    assert image_bytes == b"fake-image"
    assert content_type == "image/jpeg"
    assert search_count["value"] == 2
    first_query = calls[0][1]["query"]
    second_query = calls[1][1]["query"]
    assert first_query != second_query
