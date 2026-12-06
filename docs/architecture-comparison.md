# Architecture, Deployment & Testing Comparison

This document benchmarks **Nudge** (codename `task-event-manager-flow`) against comparable task/schedule applications and modern full-stack web architectures across **features**, **deployment strategies**, **testing frameworks**, and **what this implementation does best**.

---

## 1. Feature Comparison

| Dimension | This App (`web-app-deploy-demo`) | Consumer To-Do / Calendar (e.g., Todoist, Google Tasks + Calendar) | Self-Hosted Open-Source (e.g., Vikunja, Cal.com) | Enterprise Work Trackers (e.g., Linear, Jira) |
| :--- | :--- | :--- | :--- | :--- |
| **Core Domain** | **Nudge** (`task-event-manager-flow`): Holistic **Dashboard** (KPI metrics, progress ring, previews), **To-Do** (`TaskService`: priority `LOW`/`MEDIUM`/`HIGH`, due dates, status filters), **Schedule & Events** (`EventService`: 7-day strip, timeline rail, View/Edit/Reschedule), **Unified Search** across tasks & events, and **Profile** preferences | Tasks, sub-tasks, recurring schedules, reminders, full calendar grids (day/week/month), shared calendars | Projects, Kanban boards, Gantt/calendar views, booking links, CalDAV/iCal sync | Issues, sprints/cycles, state workflows, custom fields, roadmaps, SLA timers |
| **API & Contracts** | Contract-first Protobuf v3 (`protos/tasks/v1/tasks.proto`, `protos/schedule/v1/events.proto`) serving **gRPC**, **gRPC-Web**, **HTTP/JSON Transcoding** (`/api/v1/*`), and **Swagger/OpenAPI** from a single schema | Proprietary REST/GraphQL + sync APIs and push sync tokens | REST / GraphQL + Webhooks + CalDAV | GraphQL (Linear) / REST + Webhooks + SDKs |
| **Auth & RBAC** | `HttpOnly` cookie (`tasks_auth`) backed by Redis `ITicketStore` + Redis DataProtection keys, fixed-window rate-limited `/auth/login`, CSRF `Origin` allowlist check, `OwnerId` isolation, and `Member` vs `Admin` RBAC (`DeleteTask` / `DeleteEvent`) | OAuth2/OIDC + MFA + per-list sharing ACLs | OIDC/SAML, API tokens, team/project ACLs | Enterprise SSO (SAML/SCIM), fine-grained org/project permissions |
| **Client UX & Sync** | Modular React 19 UI (`DashboardView`, `TodoPanel`, `SchedulePanel`, `ProfilePanel`, `Drawer`, `Icons`, `SignInForm`, CSS Modules), adaptive iOS/Android bottom nav (`<= 768px` with center `+` Quick-Add) & desktop top nav, separated View/Create/Edit drawers, 250ms unified Task+Event search, and automatic Sign-In redirect on `Code.Unauthenticated` | Optimistic UI, IndexedDB offline cache, WebSocket/SSE sync | WebSockets/SSE notifications + iCal feeds | Sync engine (IndexedDB + delta WebSockets) |
| **Observability** | OpenTelemetry Prometheus metrics (`tasks_operations_total`), `/health/live` + `/health/ready`, UTC JSON logs for Splunk, provisioned Grafana dashboard | Vendor-managed telemetry & audit logs | Prometheus `/metrics` + structured logs | Full audit trails, compliance exports, SIEM integration |

---

## 2. Deployment Strategy Comparison

| Aspect | This App (Private Cloud Compose + Envoy) | Serverless / Edge SaaS (Vercel + Neon/Supabase + Upstash) | Modular Monolith on Managed PaaS (App Service / ECS + RDS) | Kubernetes Microservices (EKS/AKS + Istio/Gateway API) |
| :--- | :--- | :--- | :--- | :--- |
| **Runtime Topology** | **Envoy v1.33** (`8080`) → **Next.js 16** (`3000`) + **.NET 10** (`5055`) → **MSSQL Server 2022** + **Redis 7** + **Prometheus** + **Grafana** ([infra/docker-compose.private-cloud.yml](../infra/docker-compose.private-cloud.yml)) | Next.js SSR/Edge Functions + serverless Postgres + HTTP Redis | Web/API host + managed SQL + managed cache behind ALB | Independently deployed services + service mesh + managed DB/cache + Helm/ArgoCD |
| **Gateway & Routing** | Dedicated Envoy proxy ([infra/envoy/envoy.yaml](../infra/envoy/envoy.yaml)) handling gRPC-Web bridge, CORS policy, `/api/auth/` rewrite, `/api/v1/`, `/swagger`, `/health`, and Next.js SSR, while keeping `/metrics` off the public `8080` listener | Platform edge router / API Gateway | Cloud ALB / Front Door / Cloudflare | Envoy/Istio Ingress / Kong / Cilium |
| **Persistence & State** | **MSSQL** (prod), **PostgreSQL** (`UseNpgsql` supported), or **SQLite** (local dev) with SQL-side paging (`Take(200)`), filtering, and sorting; **Redis** (`AbortOnConnectFail = false`) for shared auth tickets & DataProtection keys | Serverless Postgres + JWT / edge sessions | Managed SQL + Redis | Per-service DBs + distributed cache / OIDC tokens |
| **Data Sovereignty** | **High** — portable across private cloud VMs, air-gapped Docker hosts, and enterprise networks | **Low–Medium** — tied to managed SaaS cloud regions | **Medium** — standard cloud containers & managed DBs | **High** — cloud-agnostic manifests with higher ops cost |
| **Operational Overhead** | **Low–Medium** — fast single-host / Compose private cloud launch; multi-node HA only needs K8s/orchestrator + managed DB/Redis | **Minimal** — auto-scales to zero, subject to cold starts & connection limits | **Low** — simple horizontal scaling on PaaS | **High** — requires platform engineering for mesh, certs, and upgrades |

---

## 3. Testing Frameworks & CI Gates Comparison

Defined across [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), [`frontend/package.json`](../frontend/package.json), and [`backend/Tasks.IntegrationTests/Tasks.IntegrationTests.csproj`](../backend/Tasks.IntegrationTests/Tasks.IntegrationTests.csproj):

| Testing Layer | This App | Typical Next.js SaaS Starter (e.g., T3 / Prisma) | Standard .NET Enterprise App | Large Distributed Platform |
| :--- | :--- | :--- | :--- | :--- |
| **API & Gateway Contracts** | **Buf CLI** (`buf lint`, `buf generate` drift check, `buf breaking` on PRs) + **Envoy** config validation (`envoy --mode validate`) | tRPC type inference or manual OpenAPI codegen | Swashbuckle diff checks or Pact contracts | Schema Registry (Buf BSR) + Pact Broker |
| **Backend Unit** | **xUnit + NSubstitute + Shouldly** + Coverlet (`XPlat Code Coverage`) | Jest / Vitest unit tests | xUnit / NUnit + Moq/NSubstitute + FluentAssertions/Shouldly | Same + mutation testing (Stryker) |
| **Backend Integration** | **`WebApplicationFactory<Program>`** (in-process HTTP/2 gRPC, gRPC-Web, JSON transcoding, CSRF & Swagger assertions) + **Testcontainers** (`MsSql`, `PostgreSql`, `Redis`) | Direct test DB or mocked ORM | `WebApplicationFactory` + Testcontainers / Respawn | Testcontainers + ephemeral preview envs |
| **Frontend Unit & Mock** | **Vitest 5 + React Testing Library + MSW v3** (`@vitest/coverage-v8` with `>= 80%` lines/functions/statements, `>= 75%` branches) | Vitest/Jest + RTL (often without network-level binary/HTTP mocking) | Razor/Blazor bUnit or Jest + Axios mocks | Vitest + RTL + MSW + Storybook interaction tests |
| **Browser E2E** | **Dual-mode Playwright**: network-stubbed CI check (`npm run test:e2e`) **plus** live Next.js + `.NET 10` full-stack verification (`E2E_REAL_BACKEND=1`) | Single Playwright or Cypress suite against a preview DB | Playwright .NET or Selenium against staging | Sharded Playwright matrix + prod synthetic monitors |
| **Perf, Accessibility & Security** | **Lighthouse CI** (`@lhci/cli`, 3 runs), **Grafana k6** gRPC + SSR smoke gate (`perf/k6-grpc-load.js`), `dotnet list ... --vulnerable`, `npm audit --omit=dev --audit-level=high` | Optional Lighthouse Action; load tests rarely automated | JMeter/NBomber/k6 run manually pre-release + NuGet audit | Continuous k6/Gatling + RUM + SAST/DAST + image signing |

---

## 4. What We Have Best (Engineering Review)

1. **Contract-First Polyglot Transport Without Drift**
   - Two concise Protobuf definitions (`tasks.proto` and `events.proto`) power native HTTP/2 gRPC, browser Connect gRPC-Web, REST JSON (`/api/v1/*`), Swagger/OpenAPI docs, and TypeScript clients (`frontend/src/gen/*`).
   - CI enforces `buf lint`, `buf generate` git-diff drift checks, `buf breaking` backwards-compatibility checks, and `envoy --mode validate` before code reaches runtime tests.
2. **Real-Engine Parity in Integration Tests**
   - `Tasks.IntegrationTests` goes beyond SQLite/in-memory fakes by validating real **MSSQL Server 2022**, **PostgreSQL**, and **Redis** behavior via Testcontainers, alongside in-process gRPC-Web, Swagger, and CSRF security assertions.
3. **Full Six-Layer CI Pyramid**
   - Every change passes contract validation, `.NET 10` security/unit/integration gates, frontend `eslint` + `tsc` + `Vitest/MSW` coverage thresholds, stubbed **and** live full-stack Playwright E2E, Lighthouse CI quality budgets, and Grafana `k6` performance smoke thresholds on `main`.
4. **Private-Cloud Ready Auth & Security Posture**
   - Browser clients never handle raw JWTs in `localStorage`: sessions use `HttpOnly` + `SameSite=Lax` cookies backed by Redis tickets and shared DataProtection keys, paired with rate-limited login (`30/min`), `Origin` CSRF validation, fail-fast non-Development `Auth:Users` checks, environment-gated Swagger, and internal-only `/metrics`.
5. **Maintainable, Adaptive UI & Clean Separation of Concerns**
   - Clean domain managers (`TaskManager`, `EventManager`), EF Core repositories with SQL-level filtering/sorting/`Take(200)` paging, and modular React components (`DashboardView`, `TodoPanel`, `SchedulePanel`, `ProfilePanel`, `Drawer`, `Icons`, `SignInForm`, shared `Workspace.module.css`, centralized `errorUtils.ts` session-expiry handling, and `profilePreferences.ts`).
   - Industry-standard adaptive navigation (`<nav>` fixed at bottom with center `+` Quick-Add CTA and safe-area insets on iOS/Android viewports `<= 768px`; horizontal top bar on desktop `> 768px`) with separated Drawer flows for creating, viewing, and editing tasks and events.

### Recommended Next Milestones for Production Scale
- **Schema Evolution:** Replace `Database.EnsureCreated()` in `Program.cs` with versioned EF Core Migrations for zero-downtime MSSQL/Postgres upgrades.
- **Identity & Secrets:** Integrate enterprise OIDC/SAML and an external secret store (Vault / Key Vault) on top of the existing cookie + Redis ticket store.
- **Supply Chain & HA:** Add container image scanning (e.g., Trivy) in CI and Helm/Kubernetes manifests for multi-replica deployments beyond Docker Compose.
