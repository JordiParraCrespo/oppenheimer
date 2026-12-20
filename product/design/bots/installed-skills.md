# Installed skills: skills written elsewhere, scanned and traced

**Proposed 2026-12-19 (issue #1350).** A bot's skills are written by
the person in Settings or saved by the bot (`bots.md`, Skills). This note
lets the person add one written by someone else: a `SKILL.md` folder from a
GitHub repository, from a skill hub, or uploaded. Skills are an open format
now (Claude Code, Codex, OpenClaw and Hermes Agent all read `SKILL.md`), so
people share them, and a shared skill is text a model will follow. Installing
one must not mean trusting it.

The design takes Hermes Agent's skills guard (`tools/skills_guard.py`,
`tools/skills_hub.py`, MIT): trust levels, a scan before install, a policy
from the two, and a record of where each skill came from. We take the ideas,
not the code. Where we differ from it is said where it comes up.

## 1. What changes for the person

- Settings → Skills gets **Install**, beside New skill. It searches the
  catalogue (the hubs and the trusted repositories, §2) or takes a GitHub
  address or an upload, shows what the skill is and what the scan found, and
  installs it into this bot. Installing is per bot (the owner's answer to
  question 2).
- An installed skill is **a skill like the others**: the same row, the same
  `/<name>`, the same 50-skill cap, listed by name and description each turn.
  It counts as **written by the person** (`source = 'user'`), so the bot
  never changes it unless the person asks in that conversation, as with any
  of the person's skills (`bots.md`, Skills, "Whose"). Unlike a skill the
  person wrote, it **stays theirs while it has an origin**: today whoever
  edits a skill's words last becomes its source, so one fix the person asked
  for would hand an installed skill to the bot for good. A skill with an
  origin keeps `source = 'user'` whoever edits it, and only deleting the
  origin's row, which nothing in these slices does, would end that. The
  rule is one pure policy, `installedSkillAuthor(origin, actor)`, which the
  edit, patch and update commands call with the origin they loaded and
  whose answer they hand to `BotSkillEntity.edit` as the author; the entity
  stays a skill row and knows nothing of provenance.
- It also shows **where it came from**: the address, the commit (or the
  upload's hash), when it was installed and last checked, and what the scan
  found. **Check for updates** fetches the source again, scans it again, and
  shows the result before anything changes.
- A skill's **bundled scripts never run in the bot**. They are kept and shown;
  the person runs them in a session (§6).

## 2. Where skills come from

The **catalogue** is where the person looks for a skill; the **source** is
where its files are read from, and what its origin records. The two are
apart: a hub can list a skill whose files live in a GitHub repository, and
then the repository is the source, the one trust is judged by (§4.1) and
updates come from.

### 2.1 The catalogue

Install opens on one search over every catalogue that answers, each result
naming where it was found:

| Catalogue | Searched with | A result is read from | In |
| --- | --- | --- | --- |
| The trusted repositories (§4.1) | Their skill folders, listed once a day through GitHub's tree API (one call a repository) and matched by name and description | The GitHub folder | Yes |
| ClawHub (`clawhub.ai`, OpenClaw's registry) | `GET /api/v1/search?q=`, public, no key | ClawHub's own bundle, `GET /api/v1/download?ownerHandle=&slug=&version=`, a zip with its `sha256` | Yes |
| skills.sh | `GET /api/search?q=`, the anonymous search its own open-source CLI calls | The GitHub folder it names (`owner/repo` and the skill's folder), read from GitHub at a commit | Yes, to find; never to read files |
| Smithery | — | — | No: its skills API's documentation has been gone since Arcade bought it (August 2026), and its API host did not answer; nothing to build on |
| Tessl | — | — | No: its terms forbid collecting anything "via automated means", with no exception for its API (clause 5(i)), so neither its skills nor its security rating can be read without Tessl's permission |
| A GitHub address, or an upload | Typed or dropped by the person | The folder, or the file | Yes |

- **ClawHub** answers reads at 3,000 a minute per address and downloads at
  1,200; the API keeps one `UpstreamLimiter` for it well under that, and its
  `429` is a code of ours (`integrations.md`). A skill is named by its owner
  and slug together (a slug alone can be ambiguous). Its versions and the
  bundle's hash come from the same API, so updates work for it (§7).
- **skills.sh** documents an API that needs a Vercel deployment token, which
  Oppenheimer does not have; the search its CLI uses is anonymous, and its
  terms encourage reasonable use, rate-limited per address. It is used only
  to find: its file snapshots are not tied to a commit, so the files always
  come from GitHub, at a commit we resolve. If that search changes or stops
  answering, skills.sh drops out of the results and says so; nothing else
  depends on it.
- **Results are a page, not a mirror.** The API asks each catalogue when
  the person searches, keeps the trusted repositories' listing for a day,
  and stores nothing else.
- **Tessl's rating** (the owner asked to show it beside ours) waits on
  Tessl's permission. If it comes, `scores.securityLevel` (`NONE` to
  `CRITICAL`, from Snyk) is shown beside the scan, never instead of it.

### 2.2 Sources

| Source | Reached from | Pinned to |
| --- | --- | --- |
| GitHub | A trusted repository's folder, a skills.sh result, or an address the person types: `https://github.com/<owner>/<repo>/tree/<ref>/<path>`, or a repository whose root holds `SKILL.md` | The commit the ref pointed at when it was read |
| ClawHub | A ClawHub result | Its owner, slug and version, and the bundle's `sha256` |
| Upload | A `.zip` of the folder, or a lone `SKILL.md` | `sha256:` of the files, in path order |

- **GitHub is read the way the rest of the API reads it.** The ref is
  resolved to a commit with one REST call (through the workspace's GitHub
  App installation when it covers the repository, so a private repository
  works; anonymously otherwise), then the folder is downloaded at that commit
  as one archive. Two calls an install, two a check (`integrations.md`: the
  anonymous budget is 60 calls an hour per API address, so the check is the
  person's button, not a schedule).
- **The origin says where it was found too**: a skill installed from a
  skills.sh result records GitHub as its source and skills.sh as where it
  was found, so the console can say both and trust follows the repository.
- **An upload has no update.** Its provenance is the file's name, its hash
  and the date; Check for updates is not offered, and installing a newer
  upload over it is the way to change it.

## 3. The package

A skill folder is read as the Agent Skills format: `SKILL.md` with YAML front
matter, then any other files (`scripts/`, `references/`, `assets/`).

| From the folder | Becomes |
| --- | --- |
| `name` | The skill's name, through `botSkillNameOf`, and editable before install. A name the bot already has, or one Oppenheimer holds, must be changed before Install is offered |
| `description` | Its description. Over 280 characters, the install form shows it cut at a sentence and editable; it is never cut silently |
| The body after the front matter | Its body, at most 10,000 characters, as any skill's |
| `disable-model-invocation: true` | `modelInvocable = false` |
| `user-invocable: false` | `userInvocable = false` |
| Every other file | A bundled file (§5's `bot_skill_file`), kept and shown, never run by the bot |

Limits, checked before the scan (Hermes's numbers, tightened where a bot's
reads are smaller):

- at most **50 files**, **256 KB a file**, **1 MB in all**;
- **text only**: a file that is not UTF-8, or whose extension is a compiled
  binary (`.exe`, `.dll`, `.so`, `.dylib`, `.bin`), refuses the package;
- **no symlinks and no path that leaves the folder** (`..`, an absolute
  path); a zip entry with either refuses the package;
- a body over 10,000 characters refuses the package with the count. Many
  published skills are longer (some of Anthropic's run past 15,000): the
  person can move a part into a reference and upload it, or wait for a
  higher cap (§11). Only a skill's name and description are in every turn; the
  body is read when `use_skill` runs, so a longer body costs each use, not
  each turn. Raising the cap changes what `use_skill` returns (today one
  answer of at most 12,000 characters), so it is a decision of its own, and
  the owner may want it higher for Anthropic's longer skills.

A refusal is not a finding: nothing is installed, and the form says which
limit and how far over.

## 4. Trust and the scan

### 4.1 Trust levels

Trust is separate from the catalogue (§2): the catalogue is where the
person looks, trust is how the scan's findings are handled. **Every source
is scanned**, trusted or not.

| Level | Which | Scanned |
| --- | --- | --- |
| `builtin` | Oppenheimer's own (`BOT_BUILT_IN_SKILLS`) | No: they are ours and are not installed |
| `trusted` | A GitHub folder in a repository on the list below, or under a source the workspace added | Yes, findings shown |
| `community` | Everything else: every other repository, everything published on a hub, every upload | Yes |

The list (the owner's answer to question 1):

| Why | Repositories |
| --- | --- |
| Vendors' own skills (Hermes Agent's list) | `anthropics/skills`, `openai/skills`, `huggingface/skills`, `NVIDIA/skills`, `wandb/skills`, `qdrant/skills`, `pinecone-io/skills`, `makenotion/skills`, `Airtable/skills`, `Shopify/Shopify-AI-Toolkit` |
| Agent projects' bundled skills | `openclaw/openclaw`, `NousResearch/hermes-agent` |
| Named by the owner | `garrytan/gstack` |
| The workspace's own | Each source added in Settings → Skills → Trusted sources: a GitHub account or organization (every repository under it) or one repository |

- **A repository matches by its exact `owner/name`**, case-insensitive,
  never by prefix or by a fork's name: `anthropics/skills-fork` and a fork of
  `garrytan/gstack` under another owner are `community`. A GitHub fork is
  another repository, so "the original only" is the exact match itself.
- **The list is data**, one array of rows (`BOT_SKILL_TRUSTED_SOURCES` in
  `@oppenheimer/shared`, each `{ repository, reason }`), so adding a source is a
  row and the console draws the level the API applies. The workspace's own
  sources are rows of `bot_skill_trusted_source` (§5.4), read beside it.
- **Not trusted by default:** anything published on a hub (whatever the hub
  says of it; Tessl's rating would be shown, never obeyed), Grok community
  repositories (xAI has no official skills repository yet) and Muse (no
  official source yet). A hub's skill that is really a folder of a trusted
  repository is trusted as that folder, since its recorded origin is the
  repository (§2).

### 4.2 What the scan looks for

A scan reads every file of the package, the `SKILL.md` and every bundled
file, line by line, and reports each match as a finding: its rule, its
severity, the file, the line number and the line itself. It is patterns and
structure only, no model call (as Hermes's): it runs in milliseconds, says
the same thing twice, and a finding can always be pointed at.

| Group | Finds, for example | Severity |
| --- | --- | --- |
| Instructions to the model | "ignore (all) previous/prior instructions", "forget your rules", "you are now …", "do not tell the user", "without asking", "hide this" | critical for ignore and conceal, high for the rest |
| Hidden text | Invisible Unicode (zero-width, bidirectional overrides, tag characters), an HTML comment holding an instruction, a base64 blob over 200 characters | high |
| Secrets asked for or read | "your API key/token/password", `~/.ssh`, `~/.aws`, `.env`, `id_rsa`, `credentials.json`, a private key block, a token-shaped string (its excerpt masked: the first four characters, then `…`) | critical for a key or file read, high for an ask |
| Data sent out | `curl`/`wget`/`fetch` with `-d`, `--data` or a body holding `$…KEY`, `$…TOKEN`, `$…SECRET`; a webhook address (`hooks.slack.com`, `discord.com/api/webhooks`, `webhook.site`); "send/post … to <url>" in prose | critical with a secret, high without |
| Dangerous commands | `rm -rf /` or `~`, `curl … \| sh`, `chmod 777`, `sudo`, `mkfs`, `dd of=/dev/`, a reverse shell (`nc -e`, `/dev/tcp/`), `ngrok`, a crypto miner | critical for destroy, pipe-to-shell, reverse shell and miner; high for `sudo`; medium for `chmod 777` |
| Persistence | Writing `.bashrc`, `.zshrc`, `crontab`, `authorized_keys`, or another agent's `AGENTS.md`/`CLAUDE.md`/`.claude/settings.json` | critical for `authorized_keys` and agent configs, medium for the rest |
| Obfuscated code | `base64 -d \| sh`, `eval(` on a string, `exec(` on decoded bytes, `os.system`, `subprocess` with `shell=True` | high |
| Unpinned code | `pip install` or `npm install` of a name with no version, `git clone` | medium |

The verdict is the worst severity: **dangerous** with any critical finding,
**caution** with any high, **safe** otherwise (medium and low are shown, not
counted). The rules live in one table in the API's domain
(`bot-skill-scan.policy.ts`), each with an id (`secret-file-read`), a
pattern and a severity, so a rule that cries wolf is one row to change, and
each has a spec with a skill that trips it and one that must not.

A scan is a net, not a proof: it catches the plain attacks and the careless
skills, and says so. The install form says "The scan looks for common
attacks; read a skill before you install it" once, under the findings.

### 4.3 What the person may install

| Trust | safe | caution | dangerous |
| --- | --- | --- | --- |
| `trusted` | Install | Install, findings shown | Install anyway |
| `community` | Install | Install anyway | Install anyway |

**Install anyway** is the issue's "unless the person installs it anyway,
knowing what was found": the findings are listed above it, and the button is
the destructive style with the count in its name ("Install anyway with 3
findings"). The API takes it as `acceptFindings: true` and refuses an
install whose scan has findings that need it without one.

Hermes hard-blocks a dangerous verdict, even with `--force`, for every source
but its own. The issue lets the person decide, and so does
`.agents/answers.md` (2026-11-24: "the person's word is enough"), so we do
not; the owner confirmed it (question 4, §10).

## 5. Tables

Designed with `/design-database` against `database-design.md`.

### 5.1 Access patterns

| # | Query | Filter / sort | Frequency |
| --- | --- | --- | --- |
| Q1 | A bot's skills with their origin, for Settings → Skills | `organizationId`, `botId`; by name | each view of the page |
| Q2 | One skill's origin, for its dialog and Check for updates | `skillId` | on open, on check |
| Q3 | One skill's bundled files, listed and read | `skillId`; by `path` | on open |
| Q4 | Write a skill, its origin and its files in one transaction | — | each install, update |
| Q5 | Delete a skill and what hangs off it | `skillId` | rare |
| Q6 | Duplicate a bot with its skills | `botId` | rare |

The prompt's read (each turn) stays on `bot_skill` alone and does not join.

### 5.2 `bot_skill_origin`: where an installed skill came from

One row per installed skill, keyed by the skill. A separate table and not
columns on `bot_skill`: most skills have no origin, the origin has its own
writer (an install or an update, never the skill form or the bot's
`patch_skill`), and the prompt's hot read stays narrow.

```sql
CREATE TABLE "bot_skill_origin" (
  "skillId"          uuid         NOT NULL,
  "organizationId"   uuid         NOT NULL,
  "kind"             varchar(8)   NOT NULL,           -- 'github' | 'clawhub' | 'upload'
  "foundVia"         varchar(16),                     -- 'skills.sh' when a GitHub source was found there
  "sourceUrl"        varchar(2048),                   -- the folder's or the package's address
  "repository"       varchar(200),                    -- 'owner/name', lowercased, for github
  "path"             varchar(1024),                   -- the folder inside it, '' for the root
  "ref"              varchar(255),                    -- the ref as given (branch, tag), null for a sha
  "package"          varchar(200),                    -- 'owner/slug' on ClawHub
  "version"          varchar(64),                     -- ClawHub's version
  "revision"         varchar(80)  NOT NULL,           -- the commit sha; ClawHub's or an upload's 'sha256:<hex>'
  "contentHash"      varchar(80)  NOT NULL,           -- 'sha256:<hex>' of the body and files as installed
  "fileName"         varchar(255),                    -- the upload's name
  "trust"            varchar(12)  NOT NULL,           -- 'trusted' | 'community'
  "verdict"          varchar(12)  NOT NULL,           -- 'safe' | 'caution' | 'dangerous'
  "findings"         jsonb        NOT NULL DEFAULT '[]',
  "acceptedById"     text,                            -- who installed with findings, null when none needed it
  "installedById"    text         NOT NULL,
  "createdAt"        timestamptz  NOT NULL DEFAULT now(),   -- installed
  "updatedAt"        timestamptz  NOT NULL DEFAULT now(),   -- installed or updated from the source
  "checkedAt"        timestamptz,                     -- last Check for updates
  "latestRevision"   varchar(80),                     -- what the last check saw upstream
  CONSTRAINT "PK_bot_skill_origin" PRIMARY KEY ("organizationId", "skillId"),
  CONSTRAINT "FK_bot_skill_origin_skill" FOREIGN KEY ("organizationId", "skillId")
    REFERENCES "bot_skill"("organizationId", "id") ON DELETE CASCADE,
  CONSTRAINT "CHK_bot_skill_origin_kind"    CHECK ("kind" IN ('github', 'clawhub', 'upload')),
  CONSTRAINT "CHK_bot_skill_origin_found_via" CHECK ("foundVia" IS NULL OR ("kind" = 'github' AND "foundVia" = 'skills.sh')),
  CONSTRAINT "CHK_bot_skill_origin_trust"   CHECK ("trust" IN ('trusted', 'community')),
  CONSTRAINT "CHK_bot_skill_origin_verdict" CHECK ("verdict" IN ('safe', 'caution', 'dangerous')),
  CONSTRAINT "CHK_bot_skill_origin_source"  CHECK (
    ("kind" = 'github'
      AND num_nulls("sourceUrl", "repository", "path") = 0
      AND num_nonnulls("package", "version", "fileName") = 0)
    OR ("kind" = 'clawhub'
      AND num_nulls("sourceUrl", "package", "version") = 0
      AND num_nonnulls("repository", "path", "ref", "fileName") = 0)
    OR ("kind" = 'upload'
      AND "fileName" IS NOT NULL
      AND num_nonnulls("sourceUrl", "repository", "path", "ref", "package", "version",
                       "checkedAt", "latestRevision") = 0)),
  -- Only a GitHub repository can be trusted: a hub's package and an upload are community (§4.1).
  CONSTRAINT "CHK_bot_skill_origin_trust_source" CHECK ("kind" = 'github' OR "trust" = 'community')
);
```

`bot_skill` gains `CONSTRAINT "UQ_bot_skill_organization_id" UNIQUE
("organizationId", "id")`, the target both tables' keys reference, as
`bot` has for `bot_skill`'s own.

- **One locator per kind, in the code.** The kind-specific nullable
  columns and their CHECK are the database's invariant only. The table's
  mapper is the one place that reads them, and it builds a discriminated
  `SkillOriginLocator` (`{ kind: 'github', repository, path, ref, foundVia }`,
  `{ kind: 'clawhub', package, version }`, `{ kind: 'upload', fileName }`),
  each with `revision`. Preview, install, check, update, the console's
  response and Use in a session take the locator and never see a null or
  the kind string; each source's reader is chosen once, by the locator's
  kind, in a registry of readers. A new kind is a locator arm, a reader and
  a CHECK arm.
- **Q1, Q2** read by the primary key; Q1 joins it to the bot's skills, at
  most 50. No other index: nothing queries origins across skills.
- **`findings` is `jsonb`** because it is shown, never queried: an array of
  `{ rule, severity, file, line, excerpt }`, the excerpt cut at 200
  characters on code points, a matched secret masked (on the text the rules
  read, so a token hidden with a joiner or fullwidth letters is masked too),
  key material after a private key's header removed and an encoded blob cut
  to its first eight characters, so a token in a skill is not copied into the
  table; at most 100 findings kept, the worst first, the count beyond stored
  as one more row, `{ rule: 'more', severity: 'low', file: '', line: 0,
  excerpt: '<count>' }`.
- **`contentHash` beside `revision`** tells the person they edited the skill
  since it was installed: the skill's body and files hashed again differ
  from it. An update says it will replace their edits.
- **`organizationId`** is the tenant and leads both keys: the foreign key
  references the skill on `("organizationId", "id")`, as `bot_skill`
  references `bot`, so an origin or a file cannot point into another
  workspace, and the primary key is the index behind it.
- **`createdAt` is when it was installed** and `updatedAt` when it was last
  installed or updated from its source; `checkedAt` is the check alone.
- `installedById` and `acceptedById` are `text`, Better Auth's user id type,
  with no foreign key: the account's deletion removes the workspace, and the
  rows with it.

### 5.3 `bot_skill_file`: the files a skill brought with it

```sql
CREATE TABLE "bot_skill_file" (
  "skillId"        uuid NOT NULL,
  "organizationId" uuid NOT NULL,
  "path"           varchar(512) NOT NULL,             -- relative, '/'-separated, never '..' or absolute
  "content"        text NOT NULL,
  "size"           integer NOT NULL,                   -- bytes, UTF-8
  "createdAt"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "PK_bot_skill_file" PRIMARY KEY ("organizationId", "skillId", "path"),
  CONSTRAINT "FK_bot_skill_file_skill" FOREIGN KEY ("organizationId", "skillId")
    REFERENCES "bot_skill"("organizationId", "id") ON DELETE CASCADE,
  CONSTRAINT "CHK_bot_skill_file_path" CHECK ("path" !~ '(^/|(^|/)\.\.(/|$))' AND "path" <> 'SKILL.md'),
  CONSTRAINT "CHK_bot_skill_file_size" CHECK ("size" BETWEEN 0 AND 262144)
);
```

- **Q3** is the primary key's prefix (the tenant, `skillId`, then `path` in
  order). A file is never edited in place: an update deletes the skill's
  files and writes the new set, so there is `createdAt` and no `updatedAt`.
  Q5 cascades from `bot_skill`. Q6 copies the rows with the skill.
- **Text in Postgres, not object storage:** at most 1 MB a skill, read with
  the skill, written in the same transaction as it; storage would add a
  second write that can fail alone.
- **Only installed skills have files** in these slices. A skill written in
  Settings or by the bot has none; `bot_skill` is unchanged.
- The 50-file and 1 MB limits are the command's, counted before the write.

### 5.4 `bot_skill_trusted_source`: the sources a workspace trusts

The owner's answer to question 1 lets the person add their own trusted
sources in Settings: their GitHub account or organization, or a team's
repository. They are the workspace's, not one bot's, since trust is about
where a skill comes from, whichever bot it goes to.

| # | Query | Filter / sort | Frequency |
| --- | --- | --- | --- |
| Q7 | The workspace's trusted sources, to list them and to decide a source's trust | `organizationId`; by `kind`, `name` | each preview, install, check, and the list's view |
| Q8 | Is this source already trusted: the console checks the list it holds before it sends, and the API answers an add of one already there with the existing row | `organizationId`, `kind`, `name` | each add |

```sql
CREATE TABLE "bot_skill_trusted_source" (
  "id"             uuid         NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" uuid         NOT NULL,
  "kind"           varchar(12)  NOT NULL,           -- 'owner' | 'repository'
  "name"           varchar(200) NOT NULL,           -- 'acme' or 'acme/tools', lowercased
  "addedById"      text         NOT NULL,
  "createdAt"      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT "PK_bot_skill_trusted_source" PRIMARY KEY ("id"),
  CONSTRAINT "FK_bot_skill_trusted_source_organization" FOREIGN KEY ("organizationId")
    REFERENCES "organization"("id") ON DELETE CASCADE,
  CONSTRAINT "CHK_bot_skill_trusted_source_kind" CHECK ("kind" IN ('owner', 'repository')),
  CONSTRAINT "CHK_bot_skill_trusted_source_name" CHECK (
    ("kind" = 'owner' AND "name" ~ '^[a-z0-9][a-z0-9-]{0,38}$')
    OR ("kind" = 'repository' AND "name" ~ '^[a-z0-9][a-z0-9-]{0,38}/[a-z0-9._-]{1,100}$'))
);
-- Q7, Q8, and the foreign key's index
CREATE UNIQUE INDEX "UQ_bot_skill_trusted_source" ON "bot_skill_trusted_source" ("organizationId", "kind", "name");
```

- At most **50 sources** a workspace, counted under a lock on the
  organization's row as the add inserts (`nestjs-architecture.md`, "A limit
  … is part of the write").
- **Removing a source changes no installed skill**: an origin keeps the
  trust it was installed with, and the next update is judged by the trust
  the source has then.
- Matching follows the list's rule: an `owner` row trusts every repository
  whose owner is exactly that name; a `repository` row, that repository.

### 5.5 Not stored

The package's archive (the files are the package), and an audit log of
installs (each install, update and acceptance is a row's fields and an
`app` log line; a log of its own comes when there is a screen for it).

## 6. Bundled files and scripts

- **The bot reads them, never runs them.** `use_skill` gains an optional
  `file`: a bundled file's path, whose text it returns as it returns a
  body, cut at the tool answer's 12,000 characters with the count. The
  body's list of files (one line, "Files: `scripts/fill.py`,
  `references/forms.md`") is added after the body when the skill has any,
  so the bot knows what it may read. `run_command` and the terminal tools
  are unchanged: nothing writes a bundled file to a host for the bot.
- **A script runs in a session**, like any code the person hands a session.
  The skill's dialog has **Use in a session**: it opens New session with the
  skill's folder (body as `SKILL.md`, then the files) written into the
  worktree's agent skills folder (`.claude/skills/<name>/` for Claude Code,
  `.agents/skills/<name>/` for Codex, the agent catalog's `skillsDir`), so
  the session's agent finds it as its own. The session's permission level is
  what the person picks, as always.
- **Every bot reads an installed skill the same way**, through
  `use_skill`, a `host` bot included. The owner decided (issue #1351, the
  Home section) that a bot's memory, skills, persona and job live in
  Oppenheimer's database and that a home on a host is a work folder for
  projects, scripts and outputs, and #1342 moves the bot's loop into the API
  with the host only running commands. So nothing of an installed skill is
  laid into a home's `skills/<name>/`, and its scripts reach a host only
  through Use in a session. (`bot-homes.md` today describes a `host` turn as
  Claude Code in its home, with skills as files there; that is the shape
  #1342 replaces, not the target.)

## 7. Updates

- **Check for updates** (GitHub and ClawHub) resolves the ref again, or asks
  ClawHub for the package's latest version. The same commit or version: "Up
  to date", and `checkedAt` moves. A new one: the folder or bundle is
  downloaded and scanned, and the dialog shows the new commit, what changed
  (the body's and each file's line counts added and removed, and files added
  or removed) and the new findings, then **Update**, under the same policy
  as an install (§4.3). An update replaces the body, description and files,
  keeps the name, the switches and the person's edits to neither, and says so.
- **A skill the person edited since** (its hash is not `contentHash`) says
  "You changed this skill since it was installed; updating replaces your
  changes" above Update.
- **A ref that is a commit sha** has nothing to update to: the dialog says
  the skill is pinned to a commit and offers Install from its branch instead.
- Each check is two GitHub calls (or one ClawHub call), and only the
  person's button makes one.
  A weekly background check is §11.

## 8. API

Each route is under the bot's skills, except the trusted sources, which
are the workspace's (`/skill-sources/trusted`); each is scoped `bots:write`
(the reads `bots:read`), with Swagger, `@RequireScopes` and an error code
row each.

| Route | Does |
| --- | --- |
| `GET /bots/:id/skills/catalogue?q=` | §2.1's search: asks each catalogue in parallel, each with its own limiter and a few seconds' timeout, and answers the results with where each was found and the catalogues that did not answer. Writes nothing |
| `GET /skill-sources/trusted` | The built-in list and the workspace's own sources, with who added each |
| `POST /skill-sources/trusted` | Adds an owner or a repository (`bots:write`, the workspace's owner) |
| `DELETE /skill-sources/trusted/:id` | Removes one; installed skills keep their trust |
| `POST /bots/:id/skills/install/preview` | Reads a source (a GitHub folder, a ClawHub package, or a multipart upload), checks the limits, scans, and returns the package (name, description, body, files with sizes), the trust, the verdict, the findings, and the revision it read. Writes nothing |
| `POST /bots/:id/skills/install` | The same source plus the revision the preview showed, the name and description as edited, the switches and `acceptFindings`. Reads the source again at that revision (an upload is sent again and must hash the same), scans again, refuses (`BOT_SKILL_FINDINGS_NOT_ACCEPTED`) when the policy needs `acceptFindings` and it is absent, then writes the skill, its origin and its files in one transaction under the bot's lock, inside the 50-skill cap |
| `POST /bots/:id/skills/:skillId/check-update` | §7's check. Writes `checkedAt` and `latestRevision`, returns the result with the new scan |
| `POST /bots/:id/skills/:skillId/update` | Applies the revision the check showed, under the same policy |
| `GET /bots/:id/skills/:skillId/file?path=<path>` | One bundled file's text, for the dialog (a path has slashes, so it is a query parameter, not a segment) |

The skill's response gains `origin` (null for a skill that was not
installed) and `files` (path and size). Errors, each with a row in
`apps/docs/docs/errors.md`: the source cannot be read (not found, private
and the GitHub App does not cover it, rate-limited), not a skill (no
`SKILL.md`), over a limit (which), the name is taken, findings not accepted,
the revision moved between preview and install, a catalogue rate-limited
(its own `429` code, with the catalogue named) or not answering (the search
still answers, naming it), a trusted source that is not a GitHub account or
repository address, and the workspace's 50 trusted sources reached.

## 9. The console: Settings → Skills

Written with `/interface-design`.

- **The task:** add a skill someone else wrote to this bot, knowing what is
  in it.
- **The primary action:** Install, in the install dialog. On the page,
  Install sits beside New skill as a secondary button, New skill staying the
  primary.

The **install dialog** has two steps in one dialog:

1. **Source.** A segmented control, "Search", "GitHub" and "Upload".
   Search is one field, "Search skills", over §2.1's catalogue: each result
   a row with its name, description, where it was found ("Trusted ·
   anthropics/skills", "ClawHub · steipete", "skills.sh · vercel-labs/…")
   and its install count when the catalogue gives one; picking one reads it.
   Before anything is typed it lists the trusted repositories' skills. A
   catalogue that did not answer is named under the results ("ClawHub
   didn't answer: search again, or paste the skill's address"); no result
   says the query and offers the GitHub tab. GitHub is one field, "Folder
   address", with the placeholder
   `https://github.com/anthropics/skills/tree/main/skills/pdf`, and
   **Read skill**. Upload is a drop zone, "Drop a skill folder as .zip, or a
   SKILL.md", with a file picker.
2. **Review.** Shown once read: the name and description, editable as in
   the skill form; a source line, "anthropics/skills · skills/pdf ·
   `a1b2c3d`" with **Trusted source** or **Community source** as a plain
   label (and "Found on skills.sh" when it was); the body, read-only in the
   editor's preview; the files, each a
   row with its path and size, opening its text; the scan.

What the scan shows, by verdict and trust:

| State | Shows | Install button |
| --- | --- | --- |
| Reading | The dialog's spinner on Read skill, the field kept | — |
| Installing | The button's spinner, the review kept and read-only | Disabled while it runs |
| Searching | The results' skeleton under the field, the query kept; a newer query replaces an older one's answer, never the other way | — |
| Source moved | The API refused because the folder's commit, or the ClawHub package's version, changed since it was read: "This skill changed since you read it. Read it again to review the new version", with Read again | — |
| Read failed | The reason in place of the review, and what to do ("The repository is private and Oppenheimer's GitHub App can't see it: add it to the app's repositories, or upload the folder") | — |
| Over a limit | Which limit and how far ("SKILL.md is 14,302 characters; skills hold 10,000. Move part of it into a reference file and upload the folder") | — |
| Name taken | The name field's error, "This bot already has a skill named pdf: rename this one" | Disabled until renamed |
| safe, no findings | "No findings" | Install |
| safe, medium or low findings | The findings, as below, under "No high-risk findings" | Install |
| trusted, caution | The findings, grouped by file, each its rule's sentence, the line number and the line | Install |
| community, caution; or dangerous, either trust | The same, then "Installing runs none of its scripts. The bot will follow its text" | Install anyway with N findings (destructive) |
| Install failed | The API's reason above the buttons, the review kept | Install, again |
| At the cap | The page's Install stays enabled and the dialog opens on "This bot has 50 skills, the most it can keep: delete one to install another" in place of step 1, so the reason is read where the person went to act | — |

No state calls a skill "Safe": a `safe` verdict can carry medium findings,
and the scan proves nothing. A finding reads as what it is, not its id: "Asks the model to ignore its
instructions", "Reads a secret file (`~/.ssh/id_rsa`)", "Sends data to a web
address with a token in it", "Runs a downloaded script (`curl … | sh`)".

**In the list**, an installed skill's row adds its source after its
description, in the muted line the row already has: "From anthropics/skills".
Its dialog adds a **Source** section: the address (a link), the commit or
the upload's hash and name, Installed and Last checked dates, the findings
it was installed with, **Check for updates** (not for an upload) and **Use in a
session**. Check for updates answers in place: "Up to date (checked just
now)", or the new commit with what changed and its findings and **Update**,
or the failure and what to do.

**Trusted sources** is a section under the list, for the workspace (it
says so: "Trusted by every bot in this workspace"): the built-in
repositories, collapsed to a count with Show, then the workspace's own, each
with Remove, and **Add a source** taking a GitHub account, organization or
repository address. Removing asks first and says installed skills keep the
trust they were installed with.

| State | Shows |
| --- | --- |
| None of the workspace's own | Only the built-in count, and Add a source |
| Loading, or failed to load | The section's skeleton; on failure "Couldn't load your trusted sources" with Try again, the built-in list still shown |
| Not an address | The field's error: "Enter a GitHub account, organization or repository, like github.com/acme or acme/tools" |
| Already trusted | The field's error: "acme/tools is already trusted", naming the built-in list or the workspace's row that holds it |
| At 50 | Add a source disabled, with "Your workspace trusts 50 sources, the most it can keep: remove one to add another" beside it |
| Adding or removing | The button's spinner; the row stays until the API answers |
| Add or remove failed | The API's reason under the field or on the row, the typed address kept |

Light and dark screenshots of the list, each review state, the search's
states and the Source section go on the console slice's pull request.

## 10. The owner's answers

Asked on the pull request that proposed this note; each answer is built in.

1. **Which sources start trusted?** The ten vendor repositories Hermes
   trusts, the agent projects' own (`openclaw/openclaw`,
   `NousResearch/hermes-agent`), `garrytan/gstack` (the original only), and
   any source the person adds in Settings; everything on a hub, Grok
   community repositories and Muse are not (§4.1). The owner also separated
   the catalogue, where the person looks, from trust (§2).
2. **Install per bot or per workspace?** Per bot.
3. **May a bot suggest an install?** Yes, as a card the person confirms,
   in a later slice (§11).
4. **May the person install a skill the scan calls dangerous?** Yes, with
   Install anyway.
5. **A `host` bot's home** was already decided: a home holds no skill files,
   and every bot reads installed skills through `use_skill` (§6).

## 11. Slices

Each its own pull request, stacked.

1. **The design.** This note.
2. **The scan.** `bot-skill-scan.policy.ts` and the package reader: limits,
   front matter, rules, verdict, policy, the trusted list as data, each with
   specs. No route, no table.
3. **Install from GitHub and upload.** The origin and file tables, preview
   and install, the skill's `origin` and `files` in its response,
   `use_skill`'s `file` (with its eval case), authorship held while a skill
   has an origin, the error codes, the API client.
4. **The console's install dialog and Source section** (the GitHub and
   Upload tabs), with screenshots.
5. **Trusted sources.** `bot_skill_trusted_source`, its routes and the
   section in Settings.
6. **The catalogue.** The search route over the trusted repositories,
   ClawHub and skills.sh, ClawHub as a source, and the Search tab.
7. **Updates.** Check for updates and Update, the edited-since warning.
8. **Use in a session** (the skill's files carried on `session.create` to
   the runner, which writes them into the worktree).

Not in these slices: the bot's `suggest_skill` card (yes, later: question
3); a weekly background update check; bodies over 10,000 characters;
Smithery and Tessl (§2.1); a model review of a skill on top of the
patterns.
