---
paths:
  - "apps/web/**/__tests__/**"
  - "apps/web/src/**/*.tsx"
  - "packages/frontend/**/__tests__/**"
  - "packages/frontend/**/*.spec.{ts,tsx}"
---

# Frontend Testing Rules

The console and its packages test with **Vitest** and Testing Library. The bar
for a test is [`test-audit`](../skills/test-audit/SKILL.md): it names the
behavior it protects and the change that breaks it.

## Mount the real thing

- **Every place a change shows something has a rendered assertion.** A badge
  in a list and in a dialog is two places and two specs. A fixture that gains a
  field so an old spec still renders proves nothing.
- **Render the unit's entry, never a stand-in.** A hook that moves a highlight
  is proved on the table that draws it, not on a list the spec made up: what
  breaks is the wiring between them (an attribute dropped, a row disabled, a
  prop not passed).
- **Use the real query hooks over a fake API**, with a fresh `QueryClient`.
  Mocking the hook skips the wait, the failure and the refetch, which are half
  of what the unit draws.
- **A fake API answers from a variable the spec changes**, not from
  `mockResolvedValueOnce`: a read that refetches on mount uses up the first
  answer before the spec looks. Move a poll with fake timers.
- **A module mock keeps the rest of the module**: spread `await original()`
  first. A mock that replaces `@oppenheimer/frontend-core/react` whole takes
  the shared hooks with it.
- A route's guard or remembered filter is proved with that route's own
  `beforeLoad`, under a memory history. The spec goes in
  `apps/web/src/__tests__/`, since a module's own may not import a route.

## Which spec holds what

| What the change decides | The spec |
| --- | --- |
| a calculation, a rule of the product | plain, with the other specs of its package, and in the console in the module's `__tests__/`: each edge as a value |
| what a person reads, presses or hears | rendered, in the module's `__tests__/` |
| the wait, the first failure and its retry, the empty answer, a refetch that fails | rendered, one case each |
| what one keystroke, poll or tick redraws | `*-render.spec.tsx` ("a component whose cost is the point", `frontend-architecture.md`) |
| a screen wired to the API | `e2e/tests/web/` |

## Specs that share their modules

In `apps/web` and `packages/frontend/web`, a `*.spec.ts` that names no DOM and
no module mock runs in Node, in one module graph per worker (the `logic`
project of `vitest-frontend.mjs`, which picks them from their source).

- One that leaves fake timers on, `process.env` changed or a global replaced
  fails: undo it in `afterEach`, or use `vi.stubEnv`/`vi.stubGlobal`. State
  kept in a module (a store, a cache) reaches the next file too: reset it.
- One whose code needs a browser, or asks `typeof window` and is tested for
  the browser's answer, starts with `// @vitest-environment jsdom`.
- A `vi.mock` goes in the spec itself; one in a helper stops the run.

## Prove the spec

`node scripts/review/tests-prove.mjs` breaks the conditions and the values of the lines
you added, and lists the breaks that no spec noticed. It takes out no element
that is always drawn, and no prop. Do that by hand: for each thing the ticket
asks for, delete the line that mounts or wires it and run the spec. If nothing
fails, nothing is tested. Say in the summary which lines you broke.
