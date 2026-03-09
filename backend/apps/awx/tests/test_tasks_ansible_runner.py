from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.awx.services import AWXService
from apps.awx.tasks import run_ansible_job
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


def _create_runner_job():
    customer = User.objects.create_user(
        email="runner-task-customer@example.com",
        password="Customer123!",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )
    product = Product.objects.create(
        name="Runner Test Product",
        description="",
        product_type="network_lab",
        lab_name="runner-lab",
        per_day_cost_usd=Decimal("50.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=65,
        awx_destroy_template_id=66,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING,
        total_amount_usd=Decimal("50.00"),
    )
    item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=1),
        end_time=timezone.now() + timedelta(days=1, hours=1),
        duration_days=1,
        provision_trigger_time=timezone.now(),
        unit_price_usd=Decimal("50.00"),
        state=OrderState.PROVISIONING,
    )
    return AWXJob.objects.create(
        order_item=item,
        awx_job_id=9111,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.RUNNING,
        launch_payload={},
    )


@override_settings(
    ANSIBLE_DEFAULT_PROJECT="virtual-labs",
    ANSIBLE_DEFAULT_PROVISION_PLAYBOOK="provision.yml",
    ANSIBLE_DEFAULT_INVENTORY="",
    ANSIBLE_PRIVATE_KEY_PATH="",
    ANSIBLE_VAULT_PASSWORD_FILE="",
    ANSIBLE_EXTRA_ARGS="",
    ANSIBLE_VERBOSITY=0,
)
def test_run_ansible_job_unsets_empty_vault_env(monkeypatch, tmp_path, settings):
    project_root = tmp_path / "projects"
    project_dir = project_root / "virtual-labs"
    project_dir.mkdir(parents=True)
    (project_dir / "provision.yml").write_text("---\n- hosts: localhost\n  gather_facts: false\n  tasks: []\n", encoding="utf-8")
    log_dir = tmp_path / "logs"
    log_dir.mkdir(parents=True)

    settings.ANSIBLE_PROJECTS_ROOT = str(project_root)
    settings.ANSIBLE_LOG_DIR = str(log_dir)

    captured: dict[str, object] = {}

    def _fake_run(*_args, **kwargs):
        captured["env"] = kwargs.get("env")
        return SimpleNamespace(returncode=1, stdout="failed", stderr="")

    monkeypatch.setattr("apps.awx.tasks.subprocess.run", _fake_run)
    monkeypatch.setenv("ANSIBLE_VAULT_PASSWORD_FILE", "")

    job = _create_runner_job()
    run_ansible_job(str(job.id))

    assert isinstance(captured.get("env"), dict)
    assert "ANSIBLE_VAULT_PASSWORD_FILE" not in captured["env"]


@override_settings(
    ANSIBLE_DEFAULT_PROJECT="virtual-labs",
    ANSIBLE_DEFAULT_PROVISION_PLAYBOOK="provision.yml",
    ANSIBLE_DEFAULT_INVENTORY="",
    ANSIBLE_PRIVATE_KEY_PATH="",
    ANSIBLE_VAULT_PASSWORD_FILE="",
    ANSIBLE_EXTRA_ARGS="",
    ANSIBLE_VERBOSITY=0,
)
def test_run_ansible_job_preserves_failure_from_existing_callback(monkeypatch, tmp_path, settings):
    project_root = tmp_path / "projects"
    project_dir = project_root / "virtual-labs"
    project_dir.mkdir(parents=True)
    (project_dir / "provision.yml").write_text("---\n- hosts: localhost\n  gather_facts: false\n  tasks: []\n", encoding="utf-8")
    log_dir = tmp_path / "logs"
    log_dir.mkdir(parents=True)

    settings.ANSIBLE_PROJECTS_ROOT = str(project_root)
    settings.ANSIBLE_LOG_DIR = str(log_dir)

    job = _create_runner_job()

    def _fake_run(*_args, **_kwargs):
        AWXWebhookLog.objects.create(
            awx_job_id=job.awx_job_id,
            order_item_id=job.order_item_id,
            status="failure",
        )
        awx = AWXJob.objects.get(id=job.id)
        awx.status = AWXJobStatus.FAILURE
        awx.failure_step = "bootstrap"
        awx.error_message = "callback reported failure"
        awx.save(update_fields=["status", "failure_step", "error_message", "updated_at"])
        return SimpleNamespace(returncode=0, stdout="play completed", stderr="")

    monkeypatch.setattr("apps.awx.tasks.subprocess.run", _fake_run)

    result = run_ansible_job(str(job.id))
    job.refresh_from_db()

    assert result is False
    assert job.status == AWXJobStatus.FAILURE
    assert job.failure_step == "bootstrap"


def test_build_provision_payload_includes_runtime_credential_vars(monkeypatch):
    job = _create_runner_job()
    monkeypatch.setenv("EVENG_HOST", "172.16.15.2")
    monkeypatch.setenv("EVENG_USERNAME", "monitoring")
    monkeypatch.setenv("EVENG_PASSWORD", "monitoring")
    monkeypatch.setenv("INUVIKA_BASE_API", "https://example/ovd/service/admin")
    monkeypatch.setenv("INUVIKA_CLIENT_BASE_URL", "https://vdi.example.com")
    monkeypatch.setenv("INUVIKA_CERT_VERIFY", "false")
    monkeypatch.setenv("PROVISION_SKIP_OPENSTACK", "true")
    monkeypatch.setenv("PROVISION_SKIP_INUVIKA", "true")

    payload = AWXService._build_provision_extra_vars(job.order_item)

    assert payload["EVENG_HOST"] == "172.16.15.2"
    assert payload["EVENG_USERNAME"] == "monitoring"
    assert payload["EVENG_PASSWORD"] == "monitoring"
    assert payload["INUVIKA_BASE_API"] == "https://example/ovd/service/admin"
    assert payload["INUVIKA_CLIENT_BASE_URL"] == "https://vdi.example.com"
    assert payload["INUVIKA_CERT_VERIFY"] == "false"
    assert payload["PROVISION_SKIP_OPENSTACK"] == "true"
    assert payload["PROVISION_SKIP_INUVIKA"] == "true"
