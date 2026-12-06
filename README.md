# Nudge (`task-event-manager-flow`)

An enterprise-grade task, schedule & event workspace (**Next.js 16 + Connect gRPC-Web + .NET 10 gRPC + JSON Transcoding + Swagger + HttpOnly Cookie Auth + Envoy API Gateway + MSSQL Server + Redis + Prometheus/Grafana**), validated by a multi-layer CI testing pyramid.

---

## Architecture Overview

- **API Gateway (`infra/envoy/envoy.yaml`)**: Envoy Proxy on port `8080` routing `/` to Next.js, `/tasks.v1.TaskService/*` & `/schedule.v1.EventService/*` over HTTP/2 + `grpc_web`, `/api/auth/*` (rewritten to `/auth/*`), `/api/v1/*` (gRPC JSON Transcoding), `/swagger`, and `/health*` (`/metrics` stays internal to Prometheus on `:5055/metrics` and Envoy admin `:9901`).
- **Backend (`backend/Tasks.Api`)**:
  - **gRPC + gRPC-Web + JSON Transcoding + Swagger/OpenAPI** (`/swagger`, `/swagger/v1/swagger.json`, controlled by `Swagger:Enabled` defaulting to `Development`) generated from `tasks.proto` and `events.proto`.
  - **Authentication & Authorization**: `HttpOnly` cookie (`tasks_auth`) backed by `RedisTicketStore` (`ITicketStore`) and Redis DataProtection keys (`MemoryDistributedCache` fallback locally), fixed-window rate limiting on `/auth/login`, `Origin` allowlist CSRF guard on state-changing requests, fail-fast on missing `Auth:Users` outside `Development`, `[Authorize]` on gRPC services, `OwnerId` isolation, and `[Authorize(Roles = "Admin")]` on `DeleteTask` / `DeleteEvent`.
  - **Persistence**: MSSQL Server (`ConnectionStrings:SqlServer`), PostgreSQL (`ConnectionStrings:Postgres`), or SQLite fallback (`ConnectionStrings:Sqlite`).
  - **Observability**: OpenTelemetry Prometheus `/metrics` (`tasks_operations_total`), `/health/live`, `/health/ready` (DB + Redis ping), and UTC JSON console logging for Splunk.
- **Frontend (`frontend/`)**:
  - Same-origin Next.js proxy rewrites for `/api/auth/*`, `/api/v1/*`, `/swagger/*`, and gRPC-Web services (`credentials: "include"`).
  - **Adaptive Navigation & Dashboard**: Holistic **Dashboard** overview (live SVG completion progress ring, KPI summary cards, priority focus categories, Tasks & Upcoming Schedule previews), dedicated **Tasks** and **Events** list/timeline views, and **Profile** management (display name, focus title, default view/priority/duration persisted per user in `localStorage` + RBAC capabilities).
  - **Unified Search & Iconography**: Global 250ms debounced search across **both** To-Do Tasks (gRPC `ListTasks` search) and Scheduled Events, paired with custom SVG icons (`TaskIcon`, `EventIcon`, `DashboardIcon`, `UserIcon`).
  - **Slide-Over / Bottom-Sheet Drawers**: Separated **View**, **Create**, and **Edit** flows rendered in an accessible `Drawer` (`role="dialog"`, `Escape` & backdrop dismiss), with a mobile-docked **Bottom Navigation Bar + centered `+` Quick-Create CTA** (`<= 768px`, `viewportFit: "cover"`, `env(safe-area-inset-bottom)`) and horizontal **Top Nav Bar** on desktop (`> 768px`).
  - **Sign-In UX**: Demo quick-fill chips (`Member (alice)` / `Admin (admin)`) and password visibility toggle.

---

## Project Layout

```text
├── protos/
│   ├── tasks/v1/tasks.proto            # TaskService contract + google.api.http rules
│   ├── schedule/v1/events.proto        # EventService contract + google.api.http rules
│   └── google/api/                     # HTTP annotation protos for offline builds
├── buf.yaml / buf.gen.yaml             # Buf lint, breaking-change, and TS codegen config
├── backend/
│   ├── Tasks.Api/                      # .NET 10 gRPC, JSON Transcoding, Swagger, Auth, Telemetry, Dockerfile
│   ├── Tasks.UnitTests/                # xUnit + NSubstitute + Shouldly
│   └── Tasks.IntegrationTests/         # WebApplicationFactory<Program> + GrpcChannel + Testcontainers (MSSQL/Redis/Postgres)
├── frontend/
│   ├── src/components/                 # TaskBoard.tsx, DashboardView.tsx, TodoPanel.tsx, SchedulePanel.tsx, ProfilePanel.tsx, Drawer.tsx, Icons.tsx, SignInForm.tsx, Workspace.module.css, TaskBoard.test.tsx
│   ├── src/lib/                        # authClient.ts, grpcClient.ts, errorUtils.ts, profilePreferences.ts
│   ├── src/mocks/                      # MSW v3 binary gRPC-Web + auth handlers
│   ├── e2e/tasks.spec.ts               # Playwright E2E (stubbed & E2E_REAL_BACKEND=1)
│   ├── lighthouserc.json               # Lighthouse CI budgets & thresholds
│   └── Dockerfile                      # Multi-stage Next.js standalone image
├── infra/
│   ├── docker-compose.private-cloud.yml # Envoy, MSSQL, Redis, API, Frontend, Prometheus, Grafana
│   ├── envoy/envoy.yaml                # Envoy API Gateway listener, gRPC-Web & CORS config
│   ├── prometheus/prometheus.yml       # Scrape config for Tasks.Api + Envoy
│   ├── grafana/                        # Provisioned Prometheus datasource & Tasks dashboard
│   └── otel-collector/                 # Splunk HEC log collector pipeline config
├── perf/
│   ├── k6-grpc-load.js                 # Grafana k6 authenticated gRPC + SSR load test
│   └── ghz-config.json                 # ghz gRPC benchmark config
├── start.bat                           # Windows launcher (local or --infra Docker Compose)
└── .github/
    ├── workflows/ci.yml                # GitHub Actions CI testing gates
    └── dependabot.yml                  # Grouped NuGet, npm & Actions updates
```

---

## CI Testing Gates (`.github/workflows/ci.yml`)

Every push to `main` and pull request to `main` enforces the following sequential/parallel gates (with workflow `concurrency` cancellation enabled):

| Gate (Job) | Triggers | Tools & Checks | Pass Criteria / Artifacts |
| :--- | :--- | :--- | :--- |
| **`proto-contract`** | `push`, `pull_request` | `buf lint`, `buf generate`, `git diff --exit-code frontend/src/gen`, `buf breaking` (on PRs against `refs/remotes/origin/${{ github.base_ref }}`), `envoy --mode validate` | Zero Buf lint errors, zero uncommitted TS codegen drift, backwards-compatible `.proto` changes, and valid Envoy gateway config. |
| **`backend-tests`** | `push`, `pull_request` | `.NET 10` Release build, `dotnet list ... --vulnerable --include-transitive`, `Tasks.UnitTests` (`xUnit` + `NSubstitute` + `Shouldly`), `Tasks.IntegrationTests` (`WebApplicationFactory` + `GrpcChannel` + gRPC-Web CORS + Swagger/JSON transcoding + `Testcontainers.MsSql` / `Redis` / `Postgres`) | `0` vulnerable packages, 100% unit & integration tests passing, XPlat Cobertura coverage + `.trx` reports uploaded (`backend-test-results`). |
| **`frontend-tests`** | `push`, `pull_request` | `npm audit --omit=dev --audit-level=high`, ESLint (`npm run lint`), TypeScript (`npm run typecheck`), `Vitest 5` + RTL + `MSW v3` (`npm run test:coverage`), `Next.js 16` production build (`npm run build`), `Playwright` Chromium E2E (`npm run test:e2e`, network-stubbed) | `0` high/critical prod npm vulnerabilities, `0` lint/TS errors, coverage thresholds (`>= 80%` lines/functions/statements, `>= 75%` branches), green production build & E2E, coverage + Playwright artifacts uploaded (`frontend-test-results`). |
| **`fullstack-e2e`** | `push`, `pull_request` (needs `backend-tests`, `frontend-tests`) | Boots live `.NET 10 Tasks.Api` (polls `/healthz`), builds & starts `Next.js 16`, runs live `Playwright` (`E2E_REAL_BACKEND=1`) verifying `HttpOnly` `tasks_auth` cookie + RBAC + CRUD, then runs **Lighthouse CI** (`@lhci/cli`, 3 runs against `next start`) | Live E2E passes; Lighthouse enforces `accessibility >= 0.95`, `best-practices >= 0.95`, `seo >= 0.90`, `CLS <= 0.1` (`performance >= 0.85` & `LCP <= 2500ms` warnings). Uploads `lighthouse-report` (and diagnostics on failure). |
| **`perf-smoke`** | `push` to `main` (needs `fullstack-e2e`) | Installs `k6`, starts `.NET 10 Tasks.Api` + `Next.js` (`next start`), executes `K6_MODE=smoke k6 run perf/k6-grpc-load.js` (logs in via `/auth/login` and sends `tasks_auth` cookie metadata over native gRPC) | `5 VUs` for `10s`, `grpc_req_duration p(95) < 200ms`, `http_req_duration p(95) < 300ms`, `checks > 99%`. |

---

## Quick Start

### Option A: Windows One-Click Launcher (`start.bat`)
```powershell
# Local .NET 10 API (5055) + Next.js 16 (3000)
.\start.bat

# Full Private-Cloud Docker Stack (Envoy 8080, MSSQL, Redis, API, Frontend, Prometheus, Grafana)
.\start.bat --infra
```

### Option B: Manual Local Run & Verification
1. **Protobuf Lint & Codegen:**
   ```powershell
   npx --prefix frontend buf lint
   npx --prefix frontend buf generate
   ```
2. **.NET 10 Backend Tests:**
   ```powershell
   dotnet test backend/Tasks.UnitTests/Tasks.UnitTests.csproj
   dotnet test backend/Tasks.IntegrationTests/Tasks.IntegrationTests.csproj --filter "Category!=Docker"
   # With Docker Desktop running (MSSQL, Redis & PostgreSQL Testcontainers):
   dotnet test backend/Tasks.IntegrationTests/Tasks.IntegrationTests.csproj --filter "Category=Docker"
   ```
3. **Frontend Checks:**
   ```powershell
   cd frontend
   npm run lint
   npm run typecheck
   npm run test:coverage
   npm run build
   npx playwright install chromium
   npm run test:e2e
   ```
4. **Live Full-Stack E2E & Lighthouse:**
   ```powershell
   # Terminal 1
   dotnet run --project backend/Tasks.Api/Tasks.Api.csproj --urls http://127.0.0.1:5055
   # Terminal 2
   cd frontend
   $env:E2E_REAL_BACKEND="1"; npm run test:e2e
   npm run lighthouse
   ```

---

## Endpoints & Demo Accounts

| Service | Local URL | Via Envoy Gateway (`--infra`) |
| :--- | :--- | :--- |
| **Next.js Web App** | `http://127.0.0.1:3000` | `http://127.0.0.1:8080` |
| **Swagger / OpenAPI UI** | `http://127.0.0.1:5055/swagger` | `http://127.0.0.1:8080/swagger` |
| **REST JSON (Transcoded gRPC)** | `http://127.0.0.1:5055/api/v1/tasks`, `/api/v1/events` | `http://127.0.0.1:8080/api/v1/tasks`, `/api/v1/events` |
| **Readiness / Liveness** | `http://127.0.0.1:5055/health/ready`, `/health/live` | `http://127.0.0.1:8080/health/ready` |
| **Prometheus Metrics** | `http://127.0.0.1:5055/metrics` | `http://127.0.0.1:9090` (Envoy `9901/stats/prometheus`) |
| **Grafana Dashboard** | — | `http://127.0.0.1:3001` (`admin` / `admin`) |

**Seeded Demo Credentials** (override via `Auth:Users` in configuration/secrets for production):
- **Member** (`alice` / `AlicePass123!`): Creates, lists, searches, and updates own tasks & events; cannot delete (`PermissionDenied`).
- **Admin** (`admin` / `AdminPass123!`): Full visibility and CRUD including `DeleteTask` and `DeleteEvent`.

---

## Architecture Comparison & Strengths Review

See [docs/architecture-comparison.md](docs/architecture-comparison.md) for a benchmark of **features**, **deployment strategies**, **testing frameworks**, **what this platform does best**, and recommended next milestones for enterprise production scale.
