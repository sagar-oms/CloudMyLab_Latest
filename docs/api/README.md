# CloudMyLab API Contracts

Generated artifacts:
- `openapi.json` - OpenAPI 3.0 schema (JSON)
- `openapi.yaml` - OpenAPI 3.0 schema (YAML)
- `cloudmylab.postman_collection.json` - Postman v2.1 collection

## Live API Docs
When backend is running:
- Swagger UI: `http://localhost:8000/api/docs/swagger/`
- ReDoc: `http://localhost:8000/api/docs/redoc/`
- Raw schema: `http://localhost:8000/api/schema/`

## Postman Usage
1. Import `docs/api/cloudmylab.postman_collection.json`.
2. Set collection variables:
   - `base_url` (default `http://localhost:8000`)
   - `access_token` (JWT from login APIs)
   - `awx_callback_secret` (for AWX callback header tests)
3. Use `Auth > Customer Login` or `Auth > Staff Login` first, then copy `access_token` into the collection variable for protected routes.

## Regenerate
```bash
# Inside backend container
docker compose exec -T backend python manage.py export_api_contracts --output-dir /app/api_contracts

# Copy generated artifacts to repository docs
cp backend/api_contracts/openapi.json docs/api/openapi.json
cp backend/api_contracts/openapi.yaml docs/api/openapi.yaml
cp backend/api_contracts/cloudmylab.postman_collection.json docs/api/cloudmylab.postman_collection.json
```
