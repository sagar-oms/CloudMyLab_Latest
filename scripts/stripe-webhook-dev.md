# Stripe Webhook Listener (Dev)

Use the helper script below to keep Stripe forwarding active and webhook secret synchronized with backend.

```bash
scripts/stripe_listener_dev.sh
```

What it does:
- starts `stripe listen` forwarding to `http://192.168.68.91:8000/api/v1/webhooks/stripe`
- detects the live `whsec_...` secret from listener output
- updates `STRIPE_WEBHOOK_SECRET` in `.env`
- reloads `backend` container once so Django uses the updated secret

## Options

```bash
scripts/stripe_listener_dev.sh --help
```

Common:
- `--no-restart` : do not reload backend container automatically
- `--secret-only` : write secret and exit
- `--forward-to <url>` : use a custom webhook endpoint
- `--events <csv>` : control which Stripe events are forwarded

## Recommended local workflow

1. Start app stack:
```bash
docker compose up -d
```
2. Start Stripe listener in a dedicated terminal:
```bash
scripts/stripe_listener_dev.sh
```
3. Keep that terminal running while testing checkout/webhooks.

If listener is down during checkout, orders can remain in `PENDING_PAYMENT` until webhook replay or manual recovery is done.

