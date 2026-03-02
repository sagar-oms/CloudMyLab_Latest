from __future__ import annotations

import json
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any

from django.conf import settings
from django.core.management import BaseCommand, call_command


class Command(BaseCommand):
    help = "Export OpenAPI (JSON/YAML) and Postman collection artifacts"

    def add_arguments(self, parser):
        parser.add_argument(
            "--output-dir",
            type=str,
            default="",
            help="Output directory for generated artifacts (default: <repo>/docs/api)",
        )

    def handle(self, *args, **options):
        if options["output_dir"]:
            output_dir = Path(options["output_dir"])
        else:
            repo_docs = Path(settings.BASE_DIR).parent / "docs" / "api"
            output_dir = repo_docs if repo_docs.parent.exists() else Path(settings.BASE_DIR) / "api_contracts"
        output_dir.mkdir(parents=True, exist_ok=True)

        openapi_json_path = output_dir / "openapi.json"
        openapi_yaml_path = output_dir / "openapi.yaml"
        postman_path = output_dir / "cloudmylab.postman_collection.json"

        call_command("spectacular", "--file", str(openapi_json_path), "--format", "openapi-json")
        call_command("spectacular", "--file", str(openapi_yaml_path), "--format", "openapi")

        schema = json.loads(openapi_json_path.read_text())
        postman_collection = self._build_postman_collection(schema)
        postman_path.write_text(json.dumps(postman_collection, indent=2) + "\n")

        self.stdout.write(self.style.SUCCESS(f"Exported OpenAPI JSON: {openapi_json_path}"))
        self.stdout.write(self.style.SUCCESS(f"Exported OpenAPI YAML: {openapi_yaml_path}"))
        self.stdout.write(self.style.SUCCESS(f"Exported Postman collection: {postman_path}"))

    def _build_postman_collection(self, schema: dict[str, Any]) -> dict[str, Any]:
        folders: dict[str, list[dict[str, Any]]] = defaultdict(list)
        paths = schema.get("paths", {})

        for path, operations in paths.items():
            for method, operation in operations.items():
                if method.lower() not in {"get", "post", "put", "patch", "delete"}:
                    continue
                request_item = self._operation_to_postman_item(path, method.upper(), operation, schema)
                folder_name = self._folder_name(path)
                folders[folder_name].append(request_item)

        items = [{"name": folder, "item": sorted(reqs, key=lambda x: x["name"])} for folder, reqs in sorted(folders.items())]

        return {
            "info": {
                "name": "CloudMyLab API",
                "_postman_id": str(uuid.uuid4()),
                "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
                "description": "Generated from OpenAPI schema. Update via `python manage.py export_api_contracts`.",
            },
            "item": items,
            "variable": [
                {"key": "base_url", "value": "http://localhost:8000"},
                {"key": "access_token", "value": ""},
                {"key": "awx_callback_secret", "value": ""},
            ],
        }

    def _operation_to_postman_item(
        self,
        path: str,
        method: str,
        operation: dict[str, Any],
        schema: dict[str, Any],
    ) -> dict[str, Any]:
        summary = operation.get("summary") or operation.get("operationId") or f"{method} {path}"
        query_parameters = [p for p in operation.get("parameters", []) if p.get("in") == "query"]
        path_parameters = [p for p in operation.get("parameters", []) if p.get("in") == "path"]

        postman_path = self._to_postman_path(path)
        raw_url = "{{base_url}}" + postman_path

        query_items = []
        if query_parameters:
            raw_pairs = []
            for param in query_parameters:
                key = param.get("name", "param")
                value = f"{{{{{key}}}}}"
                query_items.append({"key": key, "value": value})
                raw_pairs.append(f"{key}={value}")
            raw_url += "?" + "&".join(raw_pairs)

        path_vars = []
        for param in path_parameters:
            name = param.get("name", "id")
            path_vars.append({"key": name, "value": f"{{{{{name}}}}}"})

        request: dict[str, Any] = {
            "method": method,
            "header": [],
            "url": {
                "raw": raw_url,
                "host": ["{{base_url}}"],
                "path": [segment for segment in postman_path.split("/") if segment],
            },
            "description": operation.get("description", ""),
        }

        if query_items:
            request["url"]["query"] = query_items
        if path_vars:
            request["url"]["variable"] = path_vars

        json_content = (
            operation.get("requestBody", {})
            .get("content", {})
            .get("application/json", {})
        )
        if json_content:
            request["header"].append({"key": "Content-Type", "value": "application/json"})
            body_example = self._extract_request_example(json_content, schema)
            request["body"] = {
                "mode": "raw",
                "raw": json.dumps(body_example, indent=2),
            }

        security = operation.get("security")
        if security is None:
            security = schema.get("security", [])
        if security:
            request["auth"] = {
                "type": "bearer",
                "bearer": [{"key": "token", "value": "{{access_token}}", "type": "string"}],
            }

        return {"name": summary, "request": request}

    @staticmethod
    def _folder_name(path: str) -> str:
        trimmed = path.removeprefix("/api/v1/").strip("/")
        if not trimmed:
            return "Root"
        return trimmed.split("/")[0].replace("-", " ").title()

    @staticmethod
    def _to_postman_path(path: str) -> str:
        converted = path
        for chunk in path.split("/"):
            if chunk.startswith("{") and chunk.endswith("}"):
                converted = converted.replace(chunk, f":{chunk[1:-1]}")
        return converted

    def _extract_request_example(self, json_content: dict[str, Any], schema: dict[str, Any]) -> Any:
        examples = json_content.get("examples") or {}
        if examples:
            first = next(iter(examples.values()))
            if isinstance(first, dict) and "value" in first:
                return first["value"]

        if "example" in json_content:
            return json_content["example"]

        schema_obj = json_content.get("schema", {})
        return self._example_from_schema(schema_obj, schema)

    def _example_from_schema(self, schema_obj: dict[str, Any], root_schema: dict[str, Any], depth: int = 0) -> Any:
        if depth > 4:
            return {}

        if "$ref" in schema_obj:
            ref = schema_obj["$ref"]
            ref_key = ref.split("/")[-1]
            resolved = root_schema.get("components", {}).get("schemas", {}).get(ref_key, {})
            return self._example_from_schema(resolved, root_schema, depth + 1)

        if "enum" in schema_obj and schema_obj["enum"]:
            return schema_obj["enum"][0]

        if "oneOf" in schema_obj and schema_obj["oneOf"]:
            return self._example_from_schema(schema_obj["oneOf"][0], root_schema, depth + 1)

        if "anyOf" in schema_obj and schema_obj["anyOf"]:
            return self._example_from_schema(schema_obj["anyOf"][0], root_schema, depth + 1)

        schema_type = schema_obj.get("type")
        if schema_type == "object" or "properties" in schema_obj:
            result: dict[str, Any] = {}
            properties = schema_obj.get("properties", {})
            required = set(schema_obj.get("required", []))
            for key, value in properties.items():
                if key in required or not required:
                    result[key] = self._example_from_schema(value, root_schema, depth + 1)
            return result

        if schema_type == "array":
            return [self._example_from_schema(schema_obj.get("items", {}), root_schema, depth + 1)]

        if schema_type == "boolean":
            return True
        if schema_type == "integer":
            return 1
        if schema_type == "number":
            return 1.0

        schema_format = schema_obj.get("format")
        if schema_format == "uuid":
            return "00000000-0000-0000-0000-000000000000"
        if schema_format in {"date-time", "datetime"}:
            return "2026-01-01T00:00:00Z"
        if schema_format == "date":
            return "2026-01-01"
        if schema_format == "email":
            return "user@example.com"

        return "string"
