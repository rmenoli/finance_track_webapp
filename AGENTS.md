# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview

ETF Portfolio Tracker — full-stack web application for tracking ETF transactions with automatic cost basis calculations using the average cost method. Multi-user system mapping API keys to isolated databases (Neon PostgreSQL branches in production, SQLite in local dev/tests).

**Tech Stack**:
- **Backend**: FastAPI, SQLAlchemy 2.0 (sync), Neon PostgreSQL (prod) / SQLite (dev & tests), Alembic, Pydantic 2.x, UV, Ruff, Pytest
- **Frontend**: React 19, Vite 7, React Router v7, Chart.js (`react-chartjs-2`), component-scoped CSS, ESLint

**Documentation Map**:
- `AGENTS.md` (this file): Core commands, architecture rules, constraints, and conventions
- `README.md`: High-level overview, quick start, and project overview
- `ARCHITECTURE.md`: Architecture reference
- `backend/README.md`: Detailed backend documentation (API, testing, deployment)
- `frontend/README.md`: Frontend documentation (components, pages, styling)
- `CI_CD.md`: Full CI/CD setup, secrets, and troubleshooting
- `docs/adding-a-new-user.md`: Onboarding a new user (Neon branch + `API_KEY_DB_MAP`)

## Essential Commands

### Development Servers

Backend (from `backend/`):
```bash
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
Must run on port `8000` with `--host 0.0.0.0` so the frontend can connect.
Optional logging overrides: `LOG_LEVEL=DEBUG`, `LOG_FORMAT=text` (defaults: `INFO`, `json`).
Health check: `curl http://localhost:8000/health` → `{"status":"healthy"}`.

Frontend (from `frontend/`):
```bash
npm run dev      # http://localhost:3000 (proxies /api/* to backend)
npm run build    # Production build
npm run preview  # Preview production build
npm run lint     # ESLint
```

API Docs (when backend is running): http://localhost:8000/docs

### Dependencies

- Backend (`backend/`): `uv sync --all-extras` (dev tools included) or `uv sync` (prod only)
- Frontend (`frontend/`): `npm install`

### Database Migrations (`backend/`)

```bash
uv run alembic revision --autogenerate -m "description"
uv run alembic upgrade head
uv run alembic downgrade -1
uv run alembic history
uv run alembic current
```

**Important**: When adding a model, import it in `backend/alembic/env.py` with `# noqa: F401` so autogenerate detects it.

### Code Quality & Testing (`backend/`)

```bash
uv run ruff check .
uv run ruff check --fix .
uv run ruff format .

uv run pytest
uv run pytest -v
uv run pytest --cov=app --cov-report=term-missing --cov-report=html
uv run pytest tests/test_transaction_service.py -v
```

Keep backend test coverage above 90%. Note: CI runs pytest with `API_V1_PREFIX=/v1`.

### Database Inspection

```bash
sqlite3 backend/portfolio.db
# .tables | .schema transactions | SELECT * FROM transactions; | .quit
```

## Architecture & Core Rules

### Repository Layout

```text
backend/
  app/
    models/       # SQLAlchemy ORM models
    schemas/      # Pydantic schemas (validation + computed fields)
    routers/      # Thin FastAPI HTTP handlers
    services/     # Pure Python business logic
    config.py     # Settings loaded from env / .env
    constants.py  # Enums, VALID_ACCOUNT_NAMES, ISIN_PATTERN
    main.py       # App factory, middleware, router registration, lifespan
  alembic/        # Migrations
  data/           # Local ETF breakdown CSVs (<ISIN>.csv, gitignored)
  process_holding_csv/  # Per-ISIN parsers for ETF holdings CSVs
  scripts/        # migrate_sqlite_to_postgres.py, seed_demo.py
  tests/          # Pytest suite (incl. test_process_holding_csv/)
frontend/
  src/
    components/   # Reusable React components (paired with component CSS)
    pages/        # Route-level pages (paired with page CSS)
    constants/    # chartColors.js, otherAssets.js
    context/      # AuthContext.jsx
    services/     # api.js (apiFetch wrapper + fail-fast VITE_API_URL check)
    utils/        # numberFormat.js, positionCloseWarning.js
```

### Three-Layer Backend Architecture

- **Routers** (`backend/app/routers/`): HTTP concerns and Pydantic validation only. No business logic.
- **Services** (`backend/app/services/`): Pure Python business logic and calculations; no HTTP knowledge. Testable in isolation.
- **Models** (`backend/app/models/`): SQLAlchemy ORM schema, constraints, and indexes.
- Use FastAPI `Depends(get_db)` for DB sessions; keep SQLAlchemy models separate from Pydantic schemas.

Active routers (all mounted under `settings.api_v1_prefix`, default `/v1`, with FastAPI `root_path="/api"`):
- `transactions` (`/transactions`, incl. `/degiro-import-csv-transactions`)
- `analytics` (`/analytics/portfolio-summary`)
- `position_values` (`/position-values`)
- `isin_metadata` (`/isin-metadata`)
- `other_assets` (`/other-assets`)
- `asset_snapshots` (`/snapshots`, incl. `/summary` and `/import-csv`)
- `settings` (`/settings/exchange-rate`)
- `etf_breakdown` (`/etf-breakdown/`, `/etf-breakdown/{isin}`)

### Financial Precision & Calculation Rules

- **Always use `Decimal` for monetary values, never `float`.** DB columns use `Numeric(10, 2)` for fees and `Numeric(10, 4)` for prices/units.
- **All financial math and P/L calculations happen on the backend** (`backend/app/services/cost_basis_service.py`). Frontend displays pre-calculated values.
- **Average cost method** (MUST process chronologically: `ORDER BY date ASC`):
  - **BUY**: `total_cost += (price_per_unit * units) + fee`; `total_units += units`; `average_cost = total_cost / total_units`
  - **SELL**: `proportion = units_sold / total_units`; `cost_removed = total_cost * proportion`; `realized_gain = (sell_price * units - fee) - cost_removed`; `total_cost -= cost_removed`; `total_units -= units_sold`
- **P/L**:
  - Open positions: `absolute_pl = current_value - total_cost_with_fees`; `percentage_pl = absolute_pl / total_cost_with_fees * 100`
  - Closed positions: `absolute_pl = total_gains - total_cost_with_fees`; `percentage_pl = absolute_pl / total_cost_with_fees * 100`
- **Computed fields**: Use Pydantic `@computed_field` for derived response values (not stored in DB), e.g. `total_without_fees`, `total_with_fees`, `net_buy_in_cost`, `net_buy_in_cost_per_unit`, `current_price_per_unit`.

### ETF Breakdown Data

- Loaded at startup in `app/main.py` lifespan from `settings.etf_data_dir` (default `backend/data/`, gitignored).
- Each file is `<ISIN>.csv` with columns: `ticker`, `country`, `sector`, `currency`, `weight_pct`.
- Returns 404 if data is missing for an ISIN (or directory doesn't exist).
- In CI/CD, `.github/workflows/deploy.yml` syncs CSVs from S3 (`ETF_DATA_S3_BUCKET` / `ETF_DATA_S3_PREFIX`) into `backend/data/` and bakes them into the Lambda Docker image.

### Frontend Architecture

- Functional components with hooks (`useState`, `useEffect`); no external state management library.
- Routes in `frontend/src/App.jsx`: `/login`, `/`, `/transactions`, `/transactions/add`, `/transactions/edit/:id`, `/isin-metadata`, `/isin-metadata/add`, `/isin-metadata/edit/:isin`, `/other-assets`, `/snapshots`.
- Auth via `AuthContext` and `RequireAuth` guard; `apiFetch()` in `frontend/src/services/api.js` sends `X-API-Key` from `localStorage`.
- Component-scoped CSS + global styles in `frontend/src/index.css`; chart colors centralized in `frontend/src/constants/chartColors.js`.
- Exchange rate input saves on `onBlur` / `Enter` to avoid blocking the UI.

## Key Constraints & Validation Rules

1. **API Key Auth**: `API_KEY_DB_MAP` maps `X-API-Key` headers to database URLs in `backend/app/main.py`. Empty map = no auth (local dev default). `/`, `/health`, `/v1/health`, and `OPTIONS` bypass auth.
2. **Dual Database**: Neon PostgreSQL in production (Lambda with `NullPool`), SQLite for local dev and tests.
3. **Sync SQLAlchemy**: Intentional; do not introduce async sessions casually.
4. **Hard Deletes**: No soft deletes on transactions.
5. **Date Validation**: Transaction dates cannot be in the future.

Schema validation (`ISIN_PATTERN` in `backend/app/constants.py`):
- **Transaction**: ISIN 12 chars (`^[A-Z]{2}[A-Z0-9]{9}[0-9]$`), non-future date, `units > 0`, `price_per_unit > 0`, `fee >= 0`, type `BUY` or `SELL`.
- **Position Value**: ISIN 1–12 chars (no strict format check), `current_value > 0`.
- **ISIN Metadata**: ISIN 12 chars matching `ISIN_PATTERN` (auto-uppercase), name 1–255 chars stripped, type in `STOCK | BOND | REAL_ASSET`.

## Common Workflows

- **Add field to Transaction**: Update `app/models/transaction.py` → `app/schemas/transaction.py` → `uv run alembic revision --autogenerate -m "add_field"` → `uv run alembic upgrade head` → update tests.
- **Add analytics endpoint**: Implement in `app/services/cost_basis_service.py` → schema in `app/schemas/analytics.py` → route in `app/routers/analytics.py` → add tests.
- **Modify cost basis logic**: Edit `app/services/cost_basis_service.py` (`calculate_cost_basis`, `calculate_current_holdings`, `get_portfolio_summary`) and keep `ORDER BY date ASC`.

## Configuration & Deployment

Backend `.env` (see `backend/.env.example`):
- `API_KEY_DB_MAP` (JSON map of API key → DB URL)
- `API_V1_PREFIX` (`/v1`), `PROJECT_NAME`, `DEBUG`, `CORS_ORIGINS`
- `LOG_LEVEL`, `LOG_FORMAT`, `ETF_DATA_DIR` (optional override for `backend/data/`)

Frontend env:
- `.env.development`: `VITE_API_URL=http://localhost:8000/api/v1`, `VITE_DEMO_API_KEY=demo`
- `.env.production`: `VITE_API_URL=/api/v1`, `VITE_DEMO_API_KEY=demo`

**Production CI/CD (`.github/workflows/deploy.yml`)**:
- Triggers on push to `main` (and manual `workflow_dispatch`); PR checks live in `.github/workflows/pr-test.yml`.
- Flow: Run backend tests → download ETF CSVs from S3 → run `alembic upgrade head` against every unique DB URL in `API_KEY_DB_MAP` → build frontend → deploy S3 + invalidate CloudFront → build/push Lambda Docker image to ECR + update Lambda → health check.
- `VITE_API_URL=/api/v1` and `VITE_DEMO_API_KEY=demo` **must** be explicitly set in the workflow env; `frontend/src/services/api.js` fails fast if `VITE_API_URL` is missing, and Vite may not reliably load `.env.production` in CI.
- Production routes `/api/v1/*` via CloudFront to Lambda (same-origin, no CORS issues).

## Troubleshooting

- **Frontend "Failed to fetch"**: Verify backend is running on `0.0.0.0:8000` (`curl http://localhost:8000/health` and `lsof -i :8000`).
- **Port conflict**: `lsof -i :8000` → `kill -9 <PID>`.
- **Database issues**: From `backend/`, run `uv run alembic current` and `uv run alembic upgrade head`.

---

**Development Philosophy**: Keep it simple, test thoroughly, maintain separation of concerns, use `Decimal` for money, and keep all calculations on the backend.
