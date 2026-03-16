import os
import re
import json
import logging
import requests

logger = logging.getLogger(__name__)


def _parse_flavor_requirements(flavor_name: str) -> tuple[int, int]:
    """
    Parse vCPUs and RAM from a flavor name like 'c04m08'.
      c04  →  4 vCPUs
      m08  →  8 GB  →  8192 MB
    Falls back to env var defaults if the pattern doesn't match.
    """
    default_vcpus = int(os.getenv("OPENSTACK_REQUIRED_VCPUS", "4"))
    default_ram_mb = int(os.getenv("OPENSTACK_REQUIRED_RAM_MB", "8192"))

    if not flavor_name:
        return default_vcpus, default_ram_mb

    # matches patterns like c04m08, c4m8, c16m32, etc.
    match = re.search(r"c(\d+)m(\d+)", flavor_name, re.IGNORECASE)
    if match:
        vcpus = int(match.group(1))
        ram_mb = int(match.group(2)) * 1024  # GB → MB
        logger.info(f"Parsed flavor '{flavor_name}': {vcpus} vCPUs, {ram_mb} MB RAM")
        return vcpus, ram_mb

    logger.warning(f"Could not parse flavor '{flavor_name}', using defaults ({default_vcpus} vCPUs, {default_ram_mb} MB RAM)")
    return default_vcpus, default_ram_mb


def _get_token_and_compute_url(auth_url: str, project: dict):
    """Authenticate with OpenStack and return (token, compute_url, limits_dict) or raise."""
    token_url = f"{auth_url}/auth/tokens"
    auth_payload = {
        "auth": {
            "identity": {
                "methods": ["application_credential"],
                "application_credential": {
                    "id": project.get("app_cred_id"),
                    "secret": project.get("app_cred_secret"),
                },
            }
        }
    }
    response = requests.post(token_url, json=auth_payload, timeout=10)
    if response.status_code != 201:
        raise RuntimeError(f"Auth failed for project {project.get('name')}: HTTP {response.status_code}")

    token = response.headers.get("X-Subject-Token")
    catalog = response.json().get("token", {}).get("catalog", [])
    compute_url = next(
        (ep["url"] for s in catalog if s.get("type") == "compute"
         for ep in s.get("endpoints", []) if ep.get("interface") == "public"),
        None,
    )
    if not compute_url:
        raise RuntimeError(f"No compute endpoint in catalog for project {project.get('name')}")

    limits_resp = requests.get(f"{compute_url}/limits", headers={"X-Auth-Token": token}, timeout=10)
    limits_resp.raise_for_status()
    limits = limits_resp.json().get("limits", {}).get("absolute", {})
    return token, compute_url, limits


def _has_capacity(limits: dict, required_vcpus: int, required_ram_mb: int) -> bool:
    """
    Return True if the project has enough free vCPUs and RAM.
    -1 means unlimited for a given quota.
    """
    max_cores = limits.get("maxTotalCores", 0)
    used_cores = limits.get("totalCoresUsed", 0)
    free_cores = (max_cores - used_cores) if max_cores != -1 else float("inf")

    max_ram = limits.get("maxTotalRAMSize", 0)
    used_ram = limits.get("totalRAMUsed", 0)
    free_ram = (max_ram - used_ram) if max_ram != -1 else float("inf")

    max_instances = limits.get("maxTotalInstances", 0)
    used_instances = limits.get("totalInstancesUsed", 0)
    free_instances = (max_instances - used_instances) if max_instances != -1 else float("inf")

    return free_cores >= required_vcpus and free_ram >= required_ram_mb and free_instances >= 1


def get_best_openstack_project(flavor_name: str) -> dict | None:
    """
    Reads OPENSTACK_PROJECTS_JSON from the environment.
    For each project, authenticates with OpenStack and checks:
      - Free vCPUs >= required (from flavor or env default)
      - Free RAM >= required (from flavor or env default)
      - At least 1 free instance slot
    Returns the credentials dict for the first qualifying project, else None.
    """
    projects_env = os.getenv("OPENSTACK_PROJECTS_JSON", "")
    if not projects_env:
        logger.warning("OPENSTACK_PROJECTS_JSON is not set")
        return None

    try:
        projects = json.loads(projects_env)
    except json.JSONDecodeError:
        logger.error("Failed to parse OPENSTACK_PROJECTS_JSON")
        return None

    auth_url = os.getenv("OPENSTACK_AUTH_URL", "")

    # Parse resource requirements from the flavor name (e.g. c04m08 → 4 vCPUs, 8 GB)
    # Per-project overrides in JSON take precedence if set.
    flavor_vcpus, flavor_ram_mb = _parse_flavor_requirements(flavor_name)

    for project in projects:
        required_vcpus = int(project.get("required_vcpus", flavor_vcpus))
        required_ram_mb = int(project.get("required_ram_mb", flavor_ram_mb))
        name = project.get("name", "unknown")

        try:
            _token, _compute_url, limits = _get_token_and_compute_url(auth_url, project)

            max_cores = limits.get("maxTotalCores", 0)
            used_cores = limits.get("totalCoresUsed", 0)
            max_ram = limits.get("maxTotalRAMSize", 0)
            used_ram = limits.get("totalRAMUsed", 0)
            max_inst = limits.get("maxTotalInstances", 0)
            used_inst = limits.get("totalInstancesUsed", 0)

            free_cores = (max_cores - used_cores) if max_cores != -1 else -1
            free_ram_mb = (max_ram - used_ram) if max_ram != -1 else -1
            free_inst = (max_inst - used_inst) if max_inst != -1 else -1

            logger.info(
                f"Project {name}: vCPUs free={free_cores}/{max_cores}, "
                f"RAM free={free_ram_mb}MB/{max_ram}MB, instances free={free_inst}/{max_inst}"
            )

            if _has_capacity(limits, required_vcpus, required_ram_mb):
                logger.info(f"Selected OpenStack project: {name}")
                return project
            else:
                logger.info(
                    f"Project {name} skipped — needs {required_vcpus} vCPUs and "
                    f"{required_ram_mb}MB RAM, but free: {free_cores} vCPUs / {free_ram_mb}MB RAM"
                )

        except Exception as e:
            logger.error(f"Error checking capacity for project {name}: {e}")

    logger.error("No OpenStack project has sufficient vCPUs/RAM capacity")
    return None
