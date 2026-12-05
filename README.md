# Next.js + .NET 10 gRPC Testing Pyramid Demo

A compact, runnable reference project validating an enterprise layered testing pyramid for **Next.js (React 19 + TypeScript)** communicating over **gRPC-Web (`@connectrpc/connect-web`)** with a **.NET 10 gRPC** backend (`Grpc.AspNetCore.Web` + EF Core).

## Project Layout

```text
├── protos/tasks/v1/tasks.proto         # Shared Protobuf contract
├── buf.yaml / buf.gen.yaml             # Buf lint, breaking-change, and TS codegen config
├── backend/
│   ├── Tasks.Api/                      # .NET 10 gRPC + gRPC-Web + Reflection + EF Core (SQLite/PostgreSQL)
│   ├── Tasks.UnitTests/                # xUnit + NSubstitute + Shouldly
│   └── Tasks.IntegrationTests/         # WebApplicationFactory<Program> + GrpcChannel + Testcontainers
├── frontend/
│   ├── src/components/TaskBoard.tsx    # Client Component talking to .NET via gRPC-Web
│   ├── src/mocks/                      # MSW network-level gRPC-Web binary handlers
│   ├── src/components/TaskBoard.test.tsx # Vitest + React Testing Library + MSW
│   └── e2e/tasks.spec.ts               # Playwright E2E (stubbed or live backend via E2E_REAL_BACKEND=1)
├── perf/
│   ├── k6-grpc-load.js                 # Grafana k6 native gRPC + Next.js load test
│   └── ghz-config.json                 # ghz gRPC benchmark config
└── .github/workflows/ci.yml            # GitHub Actions CI pipeline
```

## Quick Commands

### 1. Contract Lint & TypeScript Codegen (Buf)
```powershell
cd frontend
npm run proto:lint
npm run proto:gen
```

### 2. .NET 10 Backend Tests
```powershell
cd backend
dotnet test Tasks.UnitTests/Tasks.UnitTests.csproj
dotnet test Tasks.IntegrationTests/Tasks.IntegrationTests.csproj --filter "Category!=Docker"
# With Docker Desktop running (Testcontainers PostgreSQL):
dotnet test Tasks.IntegrationTests/Tasks.IntegrationTests.csproj --filter "Category=Docker"
```

### 3. Next.js Frontend Tests (Vitest + MSW & Playwright)
```powershell
cd frontend
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

### 4. Run Full Stack Locally
Terminal 1 (.NET 10 gRPC + gRPC-Web on `http://127.0.0.1:5055`):
```powershell
dotnet run --project backend/Tasks.Api/Tasks.Api.csproj --urls http://127.0.0.1:5055
```
Terminal 2 (Next.js on `http://127.0.0.1:3000`):
```powershell
cd frontend
npm run dev
```
Live full-stack Playwright E2E against the running .NET backend:
```powershell
cd frontend
$env:E2E_REAL_BACKEND="1"; npm run test:e2e
```
