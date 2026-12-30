---
sidebar_position: 2
---

# Project Structure

```
oppenheimer/
├── apps/
│   ├── api/              # NestJS REST API (the control plane)
│   ├── cli/              # `opp`, the command line over the API
│   ├── desktop/          # The console in an Electron window, released like the runner
│   ├── docs/             # Docusaurus documentation
│   ├── extension/        # Chrome extension for Claude Code cloud sessions
│   ├── landing/          # The landing page: a static Astro site
│   ├── mcp/              # MCP server over the API
│   ├── mobile/           # Expo app
│   ├── runner/           # Go host agent
│   ├── web/              # The console: Vite + TanStack Router SPA
│   └── web-showcase/     # Next.js showcase of the web design system
├── packages/
│   ├── agents-sdk/       # One turn of an agent, in a browser or Node (@oppenheimer/agents-sdk)
│   ├── backend/
│   │   ├── agents/       # The bot engines behind one port (@oppenheimer/backend-agents)
│   │   ├── authz/        # Row-level authorization: scopes, grants, scoped repositories (@oppenheimer/backend-authz)
│   │   ├── cache/        # Redis cache abstraction (@oppenheimer/backend-cache)
│   │   ├── core/         # Errors, filters, pipes, interceptors (@oppenheimer/backend-core)
│   │   ├── ddd/          # Domain bases, repository bases, the outbox (@oppenheimer/backend-ddd)
│   │   ├── email/        # Pluggable email + React Email templates (@oppenheimer/backend-email)
│   │   ├── error-reporting/ # Sentry or nothing, behind one port (@oppenheimer/backend-error-reporting)
│   │   ├── i18n/         # Server-side copy and formatting (@oppenheimer/backend-i18n)
│   │   ├── llm/          # One interface over LLM providers (@oppenheimer/backend-llm)
│   │   └── storage/      # File storage Local/S3 (@oppenheimer/backend-storage)
│   ├── api-contracts/    # Zod schemas of what the API answers (@oppenheimer/api-contracts)
│   ├── auth/             # Shared Better Auth config (@oppenheimer/auth)
│   ├── env/              # Root .env loader (@oppenheimer/env)
│   ├── evals-sdk/        # Cases, checks and judges for what a model does (@oppenheimer/evals-sdk)
│   ├── frontend/
│   │   ├── core/         # Kernel every app loads: session, users, settings, DI (@oppenheimer/frontend-core)
│   │   ├── consumer/     # The console's domain: sessions, hosts, account (@oppenheimer/frontend-consumer)
│   │   ├── api-client/   # Auto-generated typed client from Swagger (@oppenheimer/api-client)
│   │   ├── web/          # Web platform kit: shell, auth chrome, forms, i18n (@oppenheimer/frontend-web)
│   │   ├── mobile/       # Expo platform kit (@oppenheimer/frontend-mobile)
│   │   └── design-system/ # Tokens + components, web/ and mobile/ (@oppenheimer/design-system-*)
│   ├── go/               # Shared Go modules (@oppenheimer/go-*)
│   ├── http-client/      # The transport cli and mcp call the API through (@oppenheimer/http-client)
│   ├── mascots/          # The bots' plush characters: stills, Blender scripts, the list of their clips (@oppenheimer/mascots)
│   ├── math/             # Exact decimals and money (@oppenheimer/math)
│   ├── shared/           # Zod schemas, types, permissions
│   ├── translations/     # Shared i18n JSON files
│   └── tsconfig/         # Shared TS configs + build helpers (@oppenheimer/tsconfig)
├── docker/               # Docker Compose files
├── .github/              # GitHub Actions workflows
├── turbo.json            # Turborepo config
└── pnpm-workspace.yaml   # pnpm workspace config
```

## Dependency flow

```
packages/tsconfig         → all apps and packages (tsconfig extends)
packages/shared           → every app but docs, auth, http-client, backend/core and authz, frontend/{core,consumer,web,mobile}, api-contracts
packages/backend/ddd      → api, backend/core, backend/error-reporting
packages/backend/authz    → api
packages/agents-sdk       → backend/agents
packages/mascots          → frontend/design-system/web
packages/api-contracts    → api
packages/math             → api, shared, backend/i18n
packages/http-client      → cli, mcp
packages/evals-sdk        → scripts/evals
packages/backend/core     → api, other backend packages
packages/backend/email    → api
packages/backend/cache    → api
packages/backend/llm      → api, backend/agents
packages/backend/agents   → api
packages/backend/storage  → api
packages/translations     → api (email copy), web, landing, mobile, extension, desktop, frontend/{web,mobile}
packages/frontend/design-system/web    → web, web-showcase, landing, extension, frontend/web
packages/frontend/api-client  → frontend/core, frontend/consumer
packages/frontend/core        → every frontend package and app
packages/frontend/consumer    → web, mobile
packages/frontend/web         → web
packages/go/core              → packages/go/httpx, runner
```
