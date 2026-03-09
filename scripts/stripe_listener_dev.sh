#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

ENV_FILE="${REPO_ROOT}/.env"
FORWARD_TO="${FORWARD_TO:-http://localhost:8000/api/v1/webhooks/stripe}"
EVENTS="${EVENTS:-checkout.session.completed,payment_intent.succeeded,payment_intent.payment_failed}"
RESTART_BACKEND=1
SECRET_ONLY=0
AUTO_RELOAD_DONE=0

usage() {
    cat <<EOF
Usage: $(basename "$0") [options]

Starts Stripe webhook forwarding for local development and keeps webhook secret in sync.

Options:
  --forward-to URL      Webhook forward target (default: ${FORWARD_TO})
  --events CSV          Comma-separated Stripe events to forward
  --env-file PATH       Path to env file (default: ${ENV_FILE})
  --no-restart          Do not restart backend container after secret update
  --secret-only         Update .env secret and exit (do not keep listener running)
  -h, --help            Show this help

Examples:
  scripts/stripe_listener_dev.sh
  scripts/stripe_listener_dev.sh --events checkout.session.completed,payment_intent.succeeded
  scripts/stripe_listener_dev.sh --no-restart
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --forward-to)
            FORWARD_TO="${2:-}"
            shift 2
            ;;
        --events)
            EVENTS="${2:-}"
            shift 2
            ;;
        --env-file)
            ENV_FILE="${2:-}"
            shift 2
            ;;
        --no-restart)
            RESTART_BACKEND=0
            shift
            ;;
        --secret-only)
            SECRET_ONLY=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown argument: $1" >&2
            usage
            exit 1
            ;;
    esac
done

require_cmd() {
    if ! command -v "$1" >/dev/null 2>&1; then
        echo "Missing required command: $1" >&2
        exit 1
    fi
}

update_env_var() {
    local key="$1"
    local value="$2"
    local file="$3"

    if [[ ! -f "${file}" ]]; then
        touch "${file}"
    fi

    if grep -qE "^${key}=" "${file}"; then
        sed -i "s|^${key}=.*|${key}=${value}|g" "${file}"
        return
    fi

    if grep -qE "^#\s*${key}=" "${file}"; then
        sed -i "s|^#\s*${key}=.*|${key}=${value}|g" "${file}"
        return
    fi

    printf '\n%s=%s\n' "${key}" "${value}" >> "${file}"
}

restart_backend_if_needed() {
    if [[ "${RESTART_BACKEND}" -ne 1 ]]; then
        return
    fi
    if [[ "${AUTO_RELOAD_DONE}" -eq 1 ]]; then
        return
    fi
    AUTO_RELOAD_DONE=1

    echo "Reloading backend container so updated STRIPE_WEBHOOK_SECRET is active..."
    (
        cd "${REPO_ROOT}"
        docker compose up -d backend >/dev/null
    )
    echo "Backend reloaded."
}

require_cmd stripe
if [[ "${RESTART_BACKEND}" -eq 1 ]]; then
    require_cmd docker
fi

echo "Starting Stripe listener..."
echo "Forward target: ${FORWARD_TO}"
echo "Events: ${EVENTS}"
echo "Env file: ${ENV_FILE}"
echo "Press Ctrl+C to stop."

LISTEN_CMD=(stripe listen --skip-update --forward-to "${FORWARD_TO}" --events "${EVENTS}")

"${LISTEN_CMD[@]}" 2>&1 | while IFS= read -r line; do
    echo "${line}"
    if [[ "${line}" =~ (whsec_[A-Za-zA-Z0-9]+) ]]; then
        secret="${BASH_REMATCH[1]}"
        update_env_var "STRIPE_WEBHOOK_SECRET" "${secret}" "${ENV_FILE}"
        echo "Updated STRIPE_WEBHOOK_SECRET in ${ENV_FILE}"
        restart_backend_if_needed
        if [[ "${SECRET_ONLY}" -eq 1 ]]; then
            echo "Secret updated. Exiting because --secret-only was provided."
            pkill -P $$ stripe >/dev/null 2>&1 || true
            break
        fi
    fi
done

