# A bot with a computer, or a chatbot with tools (2026-12-12)

The owner asked whether a bot that can run scripts is worth more than one
that only calls our tools. Today's bots have no shell, no files and about
128 tools of our own (`../design/bots/bots.md` §2, §4;
`agent-stack-architecture.md` §1.1). The owner finds them buggy, and
proposed moving them toward OpenClaw's shape: a folder per bot on a host,
with its own scripts. This note gathers the evidence for and against.
It decides nothing. The proposal is `../design/bots/bot-homes.md`.

Sources were fetched on 2026-12-12 unless a date says otherwise. A figure
we could not trace to its source is marked unverified.

## 1. Evidence that code and a computer beat bespoke tools

| Source | What it found |
|--------|---------------|
| CodeAct, Wang et al., ICML 2024 (arXiv 2402.01030, 2024-02-01) | Across 17 models, actions written as Python beat JSON or text tool calls by up to 20 points of success rate (API-Bank, M³ToolEval) |
| Vercel, "We removed 80% of our agent's tools" (2025-12-22) | d0, a text-to-SQL agent, went from 17 tools to bash and SQL: success 4/5 → 5/5, 274.8 s → 77.4 s, about 102k → 61k tokens, about 12 → 7 steps. Only 5 queries, on Opus 4.5, over a well-documented semantic layer |
| Anthropic, "Code execution with MCP" (2025-11-04) | One worked example went from 150,000 to 2,000 tokens when the agent wrote code against tools instead of calling them. The same post: it "requires a secure execution environment with appropriate sandboxing, resource limits, and monitoring" |
| Anthropic, "Building agents with the Claude Agent SDK" (2025-09-29) | "Give your agents a computer": bash as the general tool, the file system as context the agent pulls in |
| Anthropic, Agent Skills (2025-10-16) | A skill is a folder with `SKILL.md` and scripts, loaded by progressive disclosure; "because code is deterministic, this workflow is consistent and repeatable" |
| Manus, "Context engineering" (2025-07-18) | "We treat the file system as the ultimate context": what does not fit the window is written to files and read back |
| Cloudflare, Code Mode (2025-09-26) | "LLMs are better at writing code to call MCP, than at calling MCP directly." No accuracy figures; the 1.17M → ~1,000 tokens figure in coverage is unverified |

What they share: a model writes code better than it fills in JSON for
tools it has never seen in training. Several calls folded into one script
cost one inference. A file keeps what the window cannot.

## 2. Evidence against, or for care

- **A purpose-built interface beat a raw shell.** SWE-agent (arXiv
  2405.15793): 18.0% against 11.0% on SWE-bench Lite with GPT-4 Turbo. A
  shell needs well-designed commands around it, here `opp` and the
  runner's.
- **Security, at scale.** Simon Willison's "lethal trifecta" (2025-06-16)
  is private data, untrusted content and a way out. A shell with a network
  has all three. OpenClaw shows what happens:
  - Censys counted 21,639 gateways exposed on the internet on 2026-01-31.
    Later counts say 30,000 to 40,000.
  - CVE-2026-25253 (fixed 2026-01-30) was a one-click RCE through a
    gateway URL taken from the query string.
  - Koi Security found 341 malicious skills of 2,857 on ClawHub
    (2026-02-01). 335 of them installed a macOS stealer.
  - Zenity showed a Google Doc that made OpenClaw add a Telegram bot as a
    backdoor (reported by Kaspersky; not read at source).
  - OpenClaw's exec security defaults to `full`, with no asking, on the
    host.
- **Uptime.** Orca: "Bots need the host computer to be awake and online";
  requests wait up to a day. OpenClaw's cron runs inside its gateway.
  Hermes avoids it with backends that hibernate (Modal, Daytona).
- **The gains depend on the model and the docs.** d0's result needed a
  frontier model and a documented layer. Weaker models are where today's
  bots are weakest too.

## 3. How the others lay a bot out

| | OpenClaw | Orca | Hermes |
|---|---|---|---|
| Home | `~/.openclaw/workspace`, one per agent (`agents.entries.*.workspace`) | A folder on one computer (`~/.orca/bots/<folder>` per `orca-bots.md` §6) | Not read |
| Persona | `SOUL.md`, `IDENTITY.md` | `SOUL.md` | `SOUL.md` |
| Manual | `AGENTS.md`, every session; tool notes in its `## Tools` | A generated `AGENTS.md` | Context files |
| About the person | `USER.md`, 4,000 characters | — | `USER.md` (seen in a search snippet only) |
| Memory | `MEMORY.md`, main private session only; `memory/YYYY-MM-DD.md`, today's and yesterday's read at start | `MEMORY.md`, first 200 lines; `memory/<topic>.md`; a nightly tidy with no tools | Agent-curated with nudges; search over past sessions |
| Skills | `skills/`, the workspace's winning over shared ones | Built-in skills, abilities | Skills it writes and improves, agentskills.io format |
| Private state | `agentDir` (auth, model registry, sessions in SQLite), "never reuse across agents" | Orca's app data | — |
| Runs on | A gateway daemon on the host; optional Docker sandbox for tools | Claude Code or Codex on the person's subscription | Six terminal backends |
| Approvals | `exec.security` deny, allowlist or full; `exec.ask` off, on-miss or always | The CLI's own modes; Full access by default; prompts, not code, for merge and send | Command approval, container isolation |

Since `orca-bots.md` (2026-11-20), Orca has added a model and effort per
bot (1.4.304), Permissions on existing chats (1.4.305), hand edits to
memory kept (1.4.307), and Allow once, Always allow and Not now for asks
(1.4.308).

## 4. What this adds up to (inferred)

1. The direction has support. Agents act better through code and files
   than through a long list of bespoke tools. A bot that keeps its own
   scripts and skills repeats work the same way each time.
2. The shell should not be the only interface. The evidence favours a
   small set of well-designed commands (`opp`, `runner sessions`) inside
   a computer, which is what SWE-agent and d0 both had.
3. Everyone who gave bots a computer paid in security or uptime.
   OpenClaw paid in security, with full exec by default and skills from a
   public hub. Orca pays in uptime and has prompt-only limits on merge and
   send. The two things worth keeping from today's design are limits
   enforced in code for outward actions, and an honest state when the host
   is away.
4. The folder is where these products agree most. They converge on
   `AGENTS.md` + `SOUL.md` + `USER.md` + `MEMORY.md` + daily logs +
   `skills/`, plus private state kept out of the folder.

## Sources

- docs.openclaw.ai: `concepts/agent-workspace`, `concepts/architecture`,
  `concepts/multi-agent`, `gateway/sandboxing`, `gateway/heartbeat`,
  `tools/exec-approvals`, `automation/cron-jobs`
- censys.com (2026-01-31); nvd.nist.gov CVE-2026-25253;
  thehackernews.com (2026-02, ClawHub); unit42.paloaltonetworks.com;
  kaspersky.com
- hermesagent.com/docs; orca.dev/docs/bots; github.com/stablyai/orca
  releases
- arXiv 2402.01030 (CodeAct), 2405.15793 (SWE-agent)
- anthropic.com/engineering/code-execution-with-mcp;
  claude.com/blog/building-agents-with-the-claude-agent-sdk;
  anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills
- vercel.com/blog/we-removed-80-percent-of-our-agents-tools;
  manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus;
  blog.cloudflare.com/code-mode;
  simonwillison.net/2025/Jun/16/the-lethal-trifecta
