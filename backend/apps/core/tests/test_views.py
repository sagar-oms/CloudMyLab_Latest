from unittest.mock import patch

from django.test import SimpleTestCase
from rest_framework.test import APIClient


class TestSystemEndpoints(SimpleTestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    @patch("apps.core.views.HealthCheckView._check_database", return_value=True)
    @patch("apps.core.views.HealthCheckView._check_redis", return_value=True)
    def test_health_returns_200_when_dependencies_are_available(self, _redis, _db):
        response = self.client.get("/api/v1/health")

        assert response.status_code == 200
        assert response.json()["status"] == "operational"
        assert response.json()["db"] == "ok"
        assert response.json()["redis"] == "ok"

    def test_integrations_status_returns_scheduler_and_integration_flags(self):
        response = self.client.get("/api/v1/integrations/status")

        assert response.status_code == 200
        body = response.json()
        assert "stripe" in body
        assert "awx" in body
        assert "scheduler" in body
