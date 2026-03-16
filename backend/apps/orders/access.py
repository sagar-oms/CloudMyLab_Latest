from __future__ import annotations

import os
from html import escape as html_escape
from io import BytesIO
from typing import Any
from urllib.parse import parse_qs, urlparse
from zipfile import ZIP_DEFLATED, ZipFile

from apps.orders.models import OrderItem


def _clean_string(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()


def _first_non_empty(*values: Any) -> str:
    for value in values:
        cleaned = _clean_string(value)
        if cleaned:
            return cleaned
    return ""


def _normalize_credentials(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    normalized: dict[str, str] = {}
    for key, raw in value.items():
        if not isinstance(key, str):
            continue
        cleaned = _clean_string(raw)
        if not cleaned:
            continue
        normalized[key] = cleaned
    return normalized


def _normalize_mapping(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        return {}
    return value


def _as_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned.lower() in {"none", "null"}:
            return ""
        return cleaned
    cleaned = str(value).strip()
    if cleaned.lower() in {"none", "null"}:
        return ""
    return cleaned


def _first_credential(credentials: dict[str, str], *keys: str) -> str:
    for key in keys:
        cleaned = _clean_string(credentials.get(key))
        if cleaned:
            return cleaned
    return ""


def _step_value(steps: dict[str, Any], step_name: str, field: str) -> str:
    step = steps.get(step_name)
    if not isinstance(step, dict):
        return ""
    return _as_str(step.get(field))


def _extract_login_from_vdi_url(vdi_url: str) -> str:
    if not vdi_url:
        return ""
    try:
        query = parse_qs(urlparse(vdi_url).query)
    except Exception:
        return ""
    values = query.get("login") or []
    if not values:
        return ""
    return _as_str(values[0])


def _has_primary_access_values(details: dict[str, Any]) -> bool:
    if not isinstance(details, dict):
        return False
    lab = _normalize_mapping(details.get("lab"))
    eveng = _normalize_mapping(details.get("eveng"))
    openstack = _normalize_mapping(details.get("openstack"))
    inuvika = _normalize_mapping(details.get("inuvika"))
    runner = _normalize_mapping(details.get("runner"))
    candidates = [
        lab.get("access_url"),
        lab.get("lab_uuid"),
        eveng.get("lab_url"),
        eveng.get("username"),
        eveng.get("password"),
        openstack.get("vm_id"),
        openstack.get("vm_ip"),
        openstack.get("shared_vm_ip"),
        openstack.get("network_id"),
        openstack.get("router_id"),
        inuvika.get("vdi_session_url"),
        inuvika.get("tenant_id"),
        inuvika.get("username"),
        runner.get("awx_job_id"),
        runner.get("log_path"),
    ]
    return any(_as_str(value) for value in candidates)


def resolve_access_details(
    *,
    stored_url: Any,
    stored_credentials: Any,
    callback_payload: Any,
    launch_payload: Any,
    include_env_fallback: bool = True,
) -> tuple[str, dict[str, str]]:
    callback = callback_payload if isinstance(callback_payload, dict) else {}
    launch = launch_payload if isinstance(launch_payload, dict) else {}

    url_candidates: list[Any] = [
        stored_url,
        callback.get("lab_access_url"),
        launch.get("lab_access_url"),
        callback.get("eve_ng_url"),
        launch.get("eve_ng_url"),
        launch.get("EVENG_BASE_URL"),
        launch.get("EVENG_HOST"),
    ]
    if include_env_fallback:
        url_candidates.extend([os.getenv("EVENG_BASE_URL"), os.getenv("EVENG_HOST")])
    resolved_url = _first_non_empty(*url_candidates)

    # Prefer callback credentials (latest ground truth), then stored, then launch defaults.
    resolved_credentials: dict[str, str] = {}
    
    # 1. Start with launch payload (lowest priority)
    resolved_credentials.update(_normalize_credentials(launch.get("lab_credentials")))
    
    # 2. Add stored credentials. IMPORTANT: Preserve dynamic OpenStack selections from provisioning phase
    stored = _normalize_credentials(stored_credentials)
    resolved_credentials.update(stored)
    for k in ["OPENSTACK_APP_CRED_ID", "OPENSTACK_APP_CRED_SECRET", "OPENSTACK_PROJECT_NAME"]:
        if stored.get(k):
            resolved_credentials[k] = stored[k]
            
    # 3. Add callback payload (highest priority)
    resolved_credentials.update(_normalize_credentials(callback.get("lab_credentials")))

    if not resolved_credentials.get("username") or not resolved_credentials.get("password"):
        username_candidates: list[Any] = [
            callback.get("username"),
            launch.get("username"),
            launch.get("EVENG_API_USER"),
            launch.get("EVENG_USERNAME"),
        ]
        password_candidates: list[Any] = [
            callback.get("new_password"),
            launch.get("new_password"),
            callback.get("password"),
            launch.get("password"),
            launch.get("EVENG_API_PASS"),
            launch.get("EVENG_PASSWORD"),
        ]
        if include_env_fallback:
            username_candidates.extend([os.getenv("EVENG_API_USER"), os.getenv("EVENG_USERNAME")])
            password_candidates.extend([os.getenv("EVENG_API_PASS"), os.getenv("EVENG_PASSWORD")])

        username = _first_non_empty(*username_candidates)
        password = _first_non_empty(*password_candidates)
        if username and not resolved_credentials.get("username"):
            resolved_credentials["username"] = username
        if password and not resolved_credentials.get("password"):
            resolved_credentials["password"] = password

    return resolved_url, resolved_credentials


def build_access_details(
    *,
    order_item: OrderItem,
    stored_url: Any,
    stored_credentials: Any,
    callback_payload: Any,
    launch_payload: Any,
    include_env_fallback: bool = True,
) -> dict[str, Any]:
    callback = _normalize_mapping(callback_payload)
    launch = _normalize_mapping(launch_payload)
    steps = _normalize_mapping(callback.get("steps_completed"))
    infrastructure = _normalize_mapping(callback.get("infrastructure"))

    access_url, credentials = resolve_access_details(
        stored_url=stored_url,
        stored_credentials=stored_credentials,
        callback_payload=callback,
        launch_payload=launch,
        include_env_fallback=include_env_fallback,
    )

    eveng_username = _first_credential(credentials, "eveng_username", "username")
    eveng_password = _first_credential(credentials, "eveng_password", "password")
    vdi_url = _first_credential(credentials, "vdi_session_url")
    if not vdi_url:
        vdi_url = _first_non_empty(
            _as_str(callback.get("vdi_session_url")),
            _step_value(steps, "inuvika", "vdi_session_url"),
        )
    inuvika_username = _first_credential(credentials, "inuvika_username")
    inuvika_password = _first_credential(credentials, "inuvika_password")
    inuvika_login = _extract_login_from_vdi_url(vdi_url)

    vm_id = _first_non_empty(infrastructure.get("vm_id"), order_item.vm_id)
    vm_ip = _first_non_empty(infrastructure.get("vm_ip"), order_item.vm_ip)
    shared_vm_ip = _first_non_empty(infrastructure.get("shared_vm_ip"), order_item.vm_ip)
    network_id = _first_non_empty(infrastructure.get("network_id"), order_item.network_id)
    router_id = _first_non_empty(infrastructure.get("router_id"), order_item.router_id)

    return {
        "lab": {
            "access_url": access_url,
            "lab_uuid": _first_non_empty(_step_value(steps, "eveng_lab", "lab_uuid")),
            "lab_name": _as_str(order_item.product.lab_name),
            "status": _first_non_empty(_step_value(steps, "eveng_lab", "status")),
        },
        "eveng": {
            "base_url": _first_non_empty(
                launch.get("EVENG_BASE_URL"),
                launch.get("EVENG_HOST"),
            ),
            "lab_url": _first_non_empty(_step_value(steps, "eveng_lab", "lab_url"), access_url),
            "username": eveng_username,
            "password": eveng_password,
            "verify_tls": _as_str(launch.get("EVENG_CERT_VERIFY")),
            "node_start_skipped": _step_value(steps, "eveng_lab", "node_start_skipped"),
            "status": _first_non_empty(_step_value(steps, "eveng_user", "status"), _step_value(steps, "eveng_lab", "status")),
        },
        "openstack": {
            "vm_id": vm_id,
            "vm_ip": vm_ip,
            "shared_vm_ip": shared_vm_ip,
            "network_id": network_id,
            "router_id": router_id,
            "region_name": _as_str(launch.get("OPENSTACK_REGION_NAME")),
            "project_name": _as_str(launch.get("OPENSTACK_PROJECT_NAME")),
            "status": _first_non_empty(_step_value(steps, "openstack", "status")),
        },
        "inuvika": {
            "host": _first_non_empty(
                _as_str(launch.get("INUVIKA_CLIENT_BASE_URL")),
                _as_str(launch.get("INUVIKA_HOST")),
            ),
            "base_api": _as_str(launch.get("INUVIKA_BASE_API")),
            "tenant_id": _step_value(steps, "inuvika", "tenant_id"),
            "tenant_name": _as_str(launch.get("INUVIKA_TENANT_NAME")),
            "username": _first_non_empty(inuvika_username, inuvika_login, _as_str(launch.get("username"))),
            "password": _first_non_empty(inuvika_password, eveng_password),
            "vdi_session_url": vdi_url,
            "status": _first_non_empty(_step_value(steps, "inuvika", "status")),
        },
        "runner": {
            "awx_job_id": _as_str(callback.get("awx_job_id")),
            "log_path": _as_str(_normalize_mapping(callback.get("runner")).get("log_path")),
        },
    }


def resolve_order_item_access(order_item: OrderItem, *, include_env_fallback: bool = True) -> tuple[str, dict[str, str]]:
    callback_payload: dict[str, Any] = {}
    launch_payload: dict[str, Any] = {}
    try:
        from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType

        latest_job = (
            AWXJob.objects.filter(
                order_item=order_item,
                job_type=AWXJobType.PROVISION,
                status=AWXJobStatus.SUCCESS,
            )
            .order_by("-completed_at", "-launched_at")
            .first()
        )
        if latest_job is not None:
            callback_payload = latest_job.callback_payload if isinstance(latest_job.callback_payload, dict) else {}
            launch_payload = latest_job.launch_payload if isinstance(latest_job.launch_payload, dict) else {}
    except Exception:
        callback_payload = {}
        launch_payload = {}

    return resolve_access_details(
        stored_url=order_item.lab_access_url,
        stored_credentials=order_item.lab_credentials,
        callback_payload=callback_payload,
        launch_payload=launch_payload,
        include_env_fallback=include_env_fallback,
    )


def resolve_order_item_access_details(order_item: OrderItem, *, include_env_fallback: bool = True) -> dict[str, Any]:
    callback_payload: dict[str, Any] = {}
    launch_payload: dict[str, Any] = {}
    try:
        from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType

        latest_job = (
            AWXJob.objects.filter(
                order_item=order_item,
                job_type=AWXJobType.PROVISION,
                status=AWXJobStatus.SUCCESS,
            )
            .order_by("-completed_at", "-launched_at")
            .first()
        )
        if latest_job is not None:
            callback_payload = latest_job.callback_payload if isinstance(latest_job.callback_payload, dict) else {}
            launch_payload = latest_job.launch_payload if isinstance(latest_job.launch_payload, dict) else {}
    except Exception:
        callback_payload = {}
        launch_payload = {}

    details = build_access_details(
        order_item=order_item,
        stored_url=order_item.lab_access_url,
        stored_credentials=order_item.lab_credentials,
        callback_payload=callback_payload,
        launch_payload=launch_payload,
        include_env_fallback=include_env_fallback,
    )
    if not _has_primary_access_values(details):
        return {}
    return details


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_docx_bytes(lines: list[str]) -> bytes:
    paragraph_nodes: list[str] = []
    for line in lines:
        text = html_escape(line if line else " ", quote=False)
        paragraph_nodes.append(
            f"<w:p><w:r><w:t xml:space=\"preserve\">{text}</w:t></w:r></w:p>"
        )
    document_xml = (
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
        "<w:document xmlns:wpc=\"http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas\" "
        "xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\" "
        "xmlns:o=\"urn:schemas-microsoft-com:office:office\" "
        "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" "
        "xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\" "
        "xmlns:v=\"urn:schemas-microsoft-com:vml\" "
        "xmlns:wp14=\"http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing\" "
        "xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" "
        "xmlns:w10=\"urn:schemas-microsoft-com:office:word\" "
        "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" "
        "xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\" "
        "xmlns:wpg=\"http://schemas.microsoft.com/office/word/2010/wordprocessingGroup\" "
        "xmlns:wpi=\"http://schemas.microsoft.com/office/word/2010/wordprocessingInk\" "
        "xmlns:wne=\"http://schemas.microsoft.com/office/2006/wordml\" "
        "xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\" "
        "mc:Ignorable=\"w14 wp14\">"
        "<w:body>"
        f"{''.join(paragraph_nodes)}"
        "<w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" "
        "w:bottom=\"1440\" w:left=\"1440\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr>"
        "</w:body></w:document>"
    )

    content_types_xml = (
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
        "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
        "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
        "<Default Extension=\"xml\" ContentType=\"application/xml\"/>"
        "<Override PartName=\"/word/document.xml\" "
        "ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>"
        "</Types>"
    )
    rels_xml = (
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
        "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
        "<Relationship Id=\"rId1\" "
        "Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" "
        "Target=\"word/document.xml\"/>"
        "</Relationships>"
    )

    buffer = BytesIO()
    with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types_xml)
        archive.writestr("_rels/.rels", rels_xml)
        archive.writestr("word/document.xml", document_xml)
    return buffer.getvalue()


def build_pdf_bytes(lines: list[str]) -> bytes:
    max_lines = 70
    capped = lines[:max_lines]
    content_ops = ["BT", "/F1 10 Tf", "50 770 Td", "14 TL"]
    for idx, line in enumerate(capped):
        if idx > 0:
            content_ops.append("T*")
        content_ops.append(f"({_escape_pdf_text(line)}) Tj")
    content_ops.append("ET")
    stream_bytes = "\n".join(content_ops).encode("utf-8")

    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
        ),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream_bytes), stream_bytes),
    ]

    pdf = b"%PDF-1.4\n"
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{index} 0 obj\n".encode("ascii")
        pdf += obj + b"\nendobj\n"

    xref_start = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n".encode("ascii")
    pdf += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        pdf += f"{offset:010d} 00000 n \n".encode("ascii")
    pdf += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n".encode("ascii")
    pdf += f"startxref\n{xref_start}\n%%EOF\n".encode("ascii")
    return pdf
