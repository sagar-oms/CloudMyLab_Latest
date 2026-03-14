from __future__ import annotations

import json
import os
import shlex
import subprocess
import tempfile
from pathlib import Path

from celery import shared_task
from django.conf import settings
from django.utils import timezone

from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.awx.views import AWXWebhookView


def _resolve_path(value: str, *, project_dir: Path, allow_relative_to_project: bool = True) -> str:
    if not value:
        return ""
    candidate = Path(value)
    if candidate.is_absolute():
        return str(candidate)
    if allow_relative_to_project:
        return str((project_dir / candidate).resolve())
    return str(candidate)


def _extract_failure_step(output: str) -> str:
    for line in reversed(output.splitlines()):
        line = line.strip()
        if line.startswith("TASK [") and "]" in line:
            return line[6 : line.index("]")]
    return "ansible_playbook"


def _build_callback_payload(*, awx_job: AWXJob, launch_payload: dict, status: str, output: str, log_path: str) -> dict:
    infrastructure = {}
    for key in ("vm_id", "network_id", "router_id", "vm_ip"):
        value = launch_payload.get(key)
        if value:
            infrastructure[key] = value

    failure_step = ""
    error_message = ""
    if status == "failure":
        failure_step = _extract_failure_step(output)
        error_message = "\n".join(output.splitlines()[-20:])[-4000:]

    payload = {
        "awx_job_id": awx_job.awx_job_id,
        "order_item_id": str(awx_job.order_item_id),
        "job_type": awx_job.job_type,
        "status": status,
        "failure_step": failure_step,
        "error_message": error_message,
        "steps_completed": {},
        "infrastructure": infrastructure,
        "lab_access_url": launch_payload.get("lab_access_url", ""),
        "lab_credentials": launch_payload.get("lab_credentials") if isinstance(launch_payload.get("lab_credentials"), dict) else {},
        "runner": {
            "log_path": log_path,
        },
    }
    return payload


@shared_task(name="awx.run_ansible_job")
def run_ansible_job(awx_job_id: str) -> bool:
    awx_job = (
        AWXJob.objects.select_related("order_item__product", "order_item__order")
        .filter(id=awx_job_id)
        .first()
    )
    if awx_job is None:
        return False

    if awx_job.status in {AWXJobStatus.SUCCESS, AWXJobStatus.FAILURE, AWXJobStatus.CANCELLED}:
        return False

    launch_payload = dict(awx_job.launch_payload or {})
    project_name = str(launch_payload.get("ansible_project") or settings.ANSIBLE_DEFAULT_PROJECT).strip()
    project_dir = Path(settings.ANSIBLE_PROJECTS_ROOT) / project_name

    default_playbook = (
        settings.ANSIBLE_DEFAULT_PROVISION_PLAYBOOK
        if awx_job.job_type == AWXJobType.PROVISION
        else settings.ANSIBLE_DEFAULT_DESTROY_PLAYBOOK
    )
    playbook_name = str(
        launch_payload.get(
            "ansible_provision_playbook" if awx_job.job_type == AWXJobType.PROVISION else "ansible_destroy_playbook",
            default_playbook,
        )
    ).strip()
    playbook_path = _resolve_path(playbook_name, project_dir=project_dir)

    inventory = str(launch_payload.get("ansible_inventory", settings.ANSIBLE_DEFAULT_INVENTORY)).strip()
    inventory_path = _resolve_path(inventory, project_dir=project_dir) if inventory else ""
    private_key = str(launch_payload.get("ansible_private_key_path", settings.ANSIBLE_PRIVATE_KEY_PATH)).strip()
    private_key_path = _resolve_path(private_key, project_dir=project_dir, allow_relative_to_project=False) if private_key else ""
    vault_file = str(launch_payload.get("ansible_vault_password_file", settings.ANSIBLE_VAULT_PASSWORD_FILE)).strip()
    vault_path = _resolve_path(vault_file, project_dir=project_dir, allow_relative_to_project=False) if vault_file else ""
    verbosity = int(launch_payload.get("ansible_verbosity", settings.ANSIBLE_VERBOSITY))
    timeout_seconds = int(launch_payload.get("ansible_timeout_seconds", settings.ANSIBLE_JOB_TIMEOUT_SECONDS))
    extra_args = str(launch_payload.get("ansible_extra_args", settings.ANSIBLE_EXTRA_ARGS)).strip()

    cmd = ["ansible-playbook", playbook_path]
    if inventory_path:
        cmd.extend(["-i", inventory_path])
    if private_key_path:
        cmd.extend(["--private-key", private_key_path])
    if vault_path:
        cmd.extend(["--vault-password-file", vault_path])
    if verbosity > 0:
        cmd.append("-" + ("v" * min(4, verbosity)))
    if extra_args:
        cmd.extend(shlex.split(extra_args))

    output = ""
    status = "failure"
    callback_payload: dict = {}
    use_minio = getattr(settings, "USE_MINIO", False)
    log_dir = Path(settings.ANSIBLE_LOG_DIR)
    if not use_minio:
        log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / f"{awx_job.awx_job_id}.log"
    run_env = dict(os.environ)
    # Prevent ansible from treating an empty vault env var as an executable script path.
    if not vault_path:
        run_env.pop("ANSIBLE_VAULT_PASSWORD_FILE", None)

    try:
        if not Path(playbook_path).exists():
            raise RuntimeError(f"Playbook not found: {playbook_path}")
        if not project_dir.exists():
            raise RuntimeError(f"Ansible project directory not found: {project_dir}")

        with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False, encoding="utf-8") as vars_file:
            json.dump(launch_payload, vars_file)
            vars_path = vars_file.name

        cmd.extend(["-e", f"@{vars_path}"])
        process = subprocess.run(
            cmd,
            cwd=str(project_dir),
            capture_output=True,
            text=True,
            env=run_env,
            timeout=timeout_seconds,
            check=False,
        )
        output = ((process.stdout or "") + "\n" + (process.stderr or "")).strip()
        status = "success" if process.returncode == 0 else "failure"
    except subprocess.TimeoutExpired as exc:
        output = f"Ansible execution timed out after {timeout_seconds}s.\n{exc}"
        status = "failure"
    except Exception as exc:
        output = f"Ansible execution exception: {exc}"
        status = "failure"
    finally:
        try:
            Path(vars_path).unlink(missing_ok=True)  # type: ignore[name-defined]
        except Exception:
            pass

    log_ref = ""
    if use_minio:
        try:
            from django.core.files.base import ContentFile
            from apps.core.storage import tag_minio_object
            awx_job.log_file.save(
                f"{awx_job.awx_job_id}.log",
                ContentFile(output.encode()),
                save=True,
            )
            log_ref = awx_job.log_file.name
            try:
                order_item = awx_job.order_item
                order = order_item.order
                tag_minio_object(
                    bucket_name=settings.MINIO_ANSIBLE_LOGS_BUCKET,
                    object_key=log_ref,
                    tags={
                        "order-id": str(order.id),
                        "customer-email": order.customer.email,
                        "customer-id": str(order.customer.id),
                        "job-id": str(awx_job.awx_job_id),
                        "job-type": awx_job.job_type,
                        "status": status,
                    },
                )
            except Exception:
                pass
        except Exception:
            pass
    else:
        log_path.write_text(output + "\n", encoding="utf-8")
        log_ref = str(log_path)

    existing_callback = AWXWebhookLog.objects.filter(awx_job_id=awx_job.awx_job_id).order_by("-received_at").first()
    if existing_callback is not None:
        awx_job.refresh_from_db()
        callback_payload = dict(awx_job.callback_payload or {})
        runner_payload = callback_payload.get("runner")
        if not isinstance(runner_payload, dict):
            runner_payload = {}
        runner_payload["log_path"] = log_ref
        callback_payload["runner"] = runner_payload
        awx_job.callback_payload = callback_payload
        awx_job.save(update_fields=["callback_payload", "updated_at"])
        return awx_job.status == AWXJobStatus.SUCCESS

    callback_payload = _build_callback_payload(
        awx_job=awx_job,
        launch_payload=launch_payload,
        status=status,
        output=output,
        log_path=log_ref,
    )

    awx_job.callback_payload = callback_payload
    awx_job.failure_step = callback_payload.get("failure_step", "")
    awx_job.error_message = callback_payload.get("error_message", "")
    awx_job.completed_at = timezone.now()
    awx_job.status = AWXJobStatus.SUCCESS if status == "success" else AWXJobStatus.FAILURE
    awx_job.save(
        update_fields=["callback_payload", "failure_step", "error_message", "completed_at", "status", "updated_at"]
    )

    AWXWebhookLog.objects.get_or_create(
        awx_job_id=awx_job.awx_job_id,
        defaults={
            "order_item_id": awx_job.order_item_id,
            "status": status,
        },
    )

    if status == "success":
        AWXWebhookView._handle_success(awx_job, callback_payload)
        return True

    AWXWebhookView._handle_failure(awx_job, callback_payload)
    return False
