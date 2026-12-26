---
sidebar_position: 1
---

# Architecture Overview

Oppenheimer follows a monorepo architecture with clear separation of concerns.

## Backend

The API (`apps/api`) is built with NestJS and consumes the reusable backend packages from `packages/backend/`:

- **Authentication**: Better Auth (email/password + Google/GitHub OAuth), cookie sessions
- **Authorization**: CASL (role-based + attribute-based)
- **Database**: PostgreSQL with TypeORM
- **Caching**: Redis via [`@oppenheimer/backend-cache`](./backend-packages#oppenheimerbackend-cache)
- **Queues**: BullMQ, registered in the API's `queue` module, with a Bull Board dashboard ([Queues](./backend-packages#queues))
- **Email**: Pluggable with React Email templates via [`@oppenheimer/backend-email`](./backend-packages#oppenheimerbackend-email)
- **LLM calls**: Pluggable (OpenRouter / Together / Anthropic / OpenAI-compatible) via [`@oppenheimer/backend-llm`](./backend-packages#oppenheimerbackend-llm)
- **Bot turns**: Claude Agent SDK (Anthropic, GLM, DeepSeek) and OpenAI Agents SDK behind one port via [`@oppenheimer/backend-agents`](./backend-packages#oppenheimerbackend-agents)
- **Storage**: Pluggable (Local / S3) via [`@oppenheimer/backend-storage`](./backend-packages#oppenheimerbackend-storage)
- **Cross-cutting**: Structured errors, correlation IDs, input sanitization via [`@oppenheimer/backend-core`](./backend-packages#oppenheimerbackend-core)
- **Logging**: Pino structured JSON logs
- **Rate limiting**: @nestjs/throttler
- **Health checks**: a dependency-free liveness probe and a readiness probe (PostgreSQL `SELECT 1`, Redis `PING`, each under its own deadline)

See [Backend Packages](./backend-packages) for the shared package details and [API Architecture](./api-architecture) for the full API module breakdown.

## Pluggable service pattern

The pluggable backend packages (`email`, `storage`, `cache`, `llm`) follow the
same pattern; `core`, `ddd`, `authz` and the rest are libraries:

1. **Abstract class** defines the interface (e.g. `EmailService`)
2. **Concrete implementations** provide behavior (e.g. `ConsoleEmailService`, `ResendEmailService`)
3. **`@Global` DynamicModule** with a factory reads config to select the active implementation

This allows swapping providers (e.g. console email in dev, Resend in prod) without changing any consumer code.

## Frontend

The console (`apps/web`) builds on the `packages/frontend` tier, which splits by product for logic and by platform for UI:

- **`core` and `consumer`**: each module's entities, repositories and, when there is a use case to hold, a service
- **Their `react/` folders**: the query and mutation hooks over those modules
- **`web` and `mobile`**: the platform kits, with no product logic

Dependency injection is handled by InversifyJS, allowing platform-specific implementations (storage, auth client, analytics) to be swapped in.

See [Frontend Architecture](./frontend-architecture) for details.
