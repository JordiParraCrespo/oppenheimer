# Artifacts

Pages a bot builds and keeps in the workspace (a report, a table of
findings, a dashboard of figures it gathered, a plan), opened from Plan's
sidebar and found again later (a rail item of their own until
2026-12-07). Proposed 2026-11-29, first
version built the same day. A bot publishes; the person reads and deletes.
Researched from Orca's artifacts (`stablyai/orca`, `src/main/artifacts/`):
what we took and what we did not is §5.

## Decided

- **Bots only, for now.** The one way in is the `publish_artifact` tool
  (`apps/api/src/bots-chat/application/messages/bot-artifact-tools.factory.ts`):
  a title, `markdown` or `html`, the whole page, and optionally the id of a
  page the same bot published, to replace it in place. No route publishes;
  `artifacts:read` and `artifacts:write` let a credential list, read,
  share and delete (`GET /v1/artifacts`, `GET /v1/artifacts/:id`,
  `POST`/`DELETE /v1/artifacts/:id/share`, `DELETE /v1/artifacts/:id`). An agent in a session, `opp` and MCP come
  later, through the same command.
- **Taught the way Claude Code teaches its own artifacts** (2026-11-29): two
  layers. *When*, in `publish_artifact`'s description: a page when it is
  clearer than a reply or the person will use it rather than read it once;
  finished work meant for other people is a page even when asked as a
  question, published unasked since a page is private until shared; a quick
  answer or advice to act on now stays in the chat. *How*, in a built-in
  skill, `artifact-design` (`prompts/artifacts/skill-artifact-design.md`),
  read with `use_skill` before the first page of a conversation (inlined
  when the turn has no `use_skill`), as Claude Code loads its design guide
  before writing one: a title of two to five words, the point first,
  colours only from the theme's variables so the page reads in light and
  dark, the frame's own classes, a layout that rewraps down to a phone,
  charts that read without hovering, everything inline. Held by
  `scripts/evals/bot-artifacts` (`dashboard-html`, `write-up-for-team`,
  `act-now-advice`). Since 2026-12-07 the description borrows more of how
  Claude Code's artifact server words its tools: a page when the request
  names who else will read it, a recommendation someone else decides from
  is a page, the bot's own verdict stays in the chat with the page offered
  in one line, and never a page that imitates a real person or
  organization or a record presented as genuine (`own-verdict`,
  `recommendation-for-lead`, `real-company-receipt`).
- **The workspace's, until shared.** An artifact is the workspace's like a
  session is; another workspace's id is not found.
- **Shared by a public link** (§Sharing): anyone with `/a/<slug>` reads the
  page, with no account, until the link is stopped.
- **One table, `artifact`**: the page in a `text` column, at most 500 000
  characters, at most 200 per workspace (counted under a lock per
  workspace, `ARTIFACTS_002` past it), at most 3 publishes a turn. The bot
  is a foreign key that is set to null when the bot is deleted: the page
  stays, and no bot may replace it any more.
- **A bot replaces only its own pages.** The replace is an `UPDATE … WHERE
  id AND "organizationId" AND "botId"`, so a bot that names another bot's
  id (or a page deleted meanwhile) is told it has none to replace
  (`ARTIFACTS_001`).
- **The console:** a view of Plan's sidebar, Artifacts, at
  `/plan/artifacts`, after Projects and with the workspace's page count
  (since 2026-12-07; it was a rail item of its own at `/artifacts`, and
  `/artifacts` and `/artifacts/<id>` now go on to the new addresses so a
  link passed on still opens): the pages as
  cards, last changed first, each with its kind, its title, its bot and
  when. A card opens the page at `/plan/artifacts/<id>`, filling the pane under a
  bar with its title, its bot, when it changed and Delete (asked first).
  Since 2026-12-05 the gallery narrows and deletes in place: a filter row
  (a search over titles, then Bot, Kind and Sharing, each with its count,
  and Clear), kept in the address (`?q=&bot=&kind=&shared=`); on hover or
  focus each card shows a Delete (asked first) and a checkbox, and while
  any is picked a click toggles a card and a bar at the foot deletes them
  all, as Projects' does. The delete route takes 250 a minute per caller,
  so a workspace's 200 pages go in one bulk delete.
- **One kill switch**, the `artifacts` flag (ops, on): off, the tool
  refuses, the routes answer as a flag that is off, and Plan's Artifacts view goes.
  Whether HTML runs at all is still `visual_html`'s, as for a visual.

## Sharing

- **One link per page**, `/a/<slug>` on the console: 16 random bytes in
  base64url, kept on the row (`shareSlug`, `sharedAt`) so the owner can copy
  it again. Sharing a shared page answers the link it has; two shares at once
  hand out the same one (the write only lands while the row has none, and
  the loser reads the winner's back). Stop sharing clears it, and the next
  share mints a new address. **Replacing a shared page closes its link**, in
  the same write: what a link shows was approved as it was, and a bot
  (perhaps steered by a mail or a web page it read) must not put new words
  behind it unasked; the bot is told, and sharing again is the person's yes
  again, at a new address. Deleting the page closes it too.
  A share is also bound to the page it was decided on: a bot's card carries
  the page's revision, and the write itself is conditioned on the page as
  read, so a revision landing after the approval or between the read and the
  write leaves the page unshared (`ARTIFACTS_004`). One approval opens one
  link: the page keeps every approval that opened a link to it
  (`shareApprovalIds`, kept when a link is stopped), so the approvals queue
  running a job again after the person stopped that link opens nothing,
  whatever was shared and stopped in between. An approval that got back a
  link already open (the person had shared the page) is kept against it too.
- **Who shares.** The person, from the page's bar: Share opens a popover
  with who has access (the person, as owner) and General access, **Only
  you** or **Anyone with the link**, which opens or closes the link the
  moment it is picked; its foot says what the link does and copies it (a
  private page's own console address, a shared page's public one). Beside
  it, a ⋯ menu holds **Download**, which saves the page as written, `.html`
  or `.md`, then **Delete**, apart and in red. No Export
  tab and no invite by email: Orca has neither (it shares from a "Share as
  artifact" popover, public links only, and has no artifact export).
  A bot, with `share_artifact`, only a page it published, and under Ask and
  Auto only from the person's yes on its card (`asks: 'pinned'`): sharing
  carries the page out of Oppenheimer. Full access shares it without a card,
  the page as it was when called (2026-12-19, #1352; until then it asked
  under every preset). `unshare_artifact` narrows who reads
  it, so it runs without asking. Asking a bot to send a page is not asking
  it to share one (`scripts/evals/bot-artifacts`, `send-is-not-share`).
- **The public read** is `POST /v1/shared-artifacts/lookup` with the slug in
  the body (never in a path an access log keeps), no credential, 60 a minute
  per caller. It answers the title, the format, the page and when it last
  changed: nothing about the workspace, the bot or the artifact's id. A link
  that opens nothing (never shared, stopped, deleted, or sharing off for its
  workspace) is `ARTIFACTS_003` and says no more.
- **Two switches.** `artifact_sharing` (ops, on) turns public links off
  alone: Share is gone, `share_artifact` refuses, every link opens nothing
  and comes back when it is on again. `artifacts` turns everything off.
- **The public page** is `/a/<slug>`, outside the console's sign-in: a bar
  with the mark, the title and "Shared from Oppenheimer · built by a bot",
  and the page drawn as the owner sees it, in the same sandbox. Whether its
  HTML runs is the page's workspace's `visual_html`, answered with the page
  (`runsHtml`), never the reader's: a workspace that turned HTML off shows
  its source to every reader of its links.

## Security: a bot cannot ship a page that does harm

The content is whatever a model wrote, and a model can be steered by what
it read (a web page, a mail, a chat a stranger wrote in). So nothing here
trusts the page; the safety is where and how it is drawn, the same place a
visual's `html` block already runs (`apps/api/src/relay/infrastructure/visual-frame.util.ts`).

| Threat | What stops it |
| --- | --- |
| The page runs script as the person (reads the session, calls the API with their cookie) | HTML never runs on the console's origin nor the API's. It runs in the visuals frame: its own origin (`visuals.<preview domain>`, a separate site from the console), framed with `sandbox="allow-scripts"` and no `allow-same-origin`, so it is an opaque origin with no cookies or storage, and inside that, a second `srcdoc` frame with the same sandbox. Where a deployment has no preview domain, or `visual_html` is off, the source is shown as text and never run. |
| The API serves the page as HTML (stored XSS on the API's origin) | The API hands the page out only as a string inside JSON (`application/json`, `nosniff` from helmet). No route answers `text/html` with it. |
| The page sends what it shows somewhere (exfiltration, beacons, tracking the reader's address) | The frame's CSP closes the network: `default-src 'none'`, `connect-src 'none'`, images, fonts and media only from `data:`/`blob:`, `form-action 'none'`, `frame-src 'none'`, `worker-src 'none'`, `base-uri 'none'`. WebRTC is taken away before the page runs; frames, objects, refreshes and prefetch hints are stripped from the markup and refused from script. What stays open is a DNS lookup a refused navigation starts (the visual frame's note says so); a bot that writes such a page can already reach the network through `web_fetch`, so it adds no reach. |
| The page phishes (a fake sign-in, a "session expired" form) | No form posts anywhere (`form-action 'none'`), no popup opens, the frame cannot navigate the console (no `allow-top-navigation`) nor itself to another site (`frame-src 'none'` in the shell; a second load ends it). A link only opens after the person confirms a dialog that names the host. The page sits under a bar the console draws, with a line that says a bot built it and it runs sandboxed. |
| Markdown carries HTML | The console's Markdown renderer builds React elements from tokens and never renders raw HTML (it keeps `<br>` and images); links are web and mail only. A Markdown image from a URL is fetched by the reader's browser, as in a bot's chat reply today: the one way a Markdown page reaches the network (§6). |
| One bot rewrites another's page, or a page in another workspace | Every read and write names the workspace; a replace is conditioned on the bot that published it. |
| A stranger makes the bot publish (a GitHub comment, a guest on a channel) | Not offered on a GitHub ask, which anyone who may comment can send. A channel's guest gets only the tools granted to them (`.agents/rules/scopes-and-credentials.md`). |
| A shared link guessed or crawled | 128 random bits; the lookup is throttled per caller; a link is closed by Stop sharing, by deleting the page, or by `artifact_sharing` for the whole workspace. |
| A public reader is attacked through the page (on the console's origin, where a signed-in reader has a session) | The public page draws it in the same visuals frame as the owner's view: the reader's console session is as out of reach as the owner's. The lookup answers JSON, never HTML. |
| A bot shares what the person did not mean to make public | `share_artifact` runs only from the person's yes on its card under Ask and Auto (Full access runs it, as it runs every tool); a bot shares only its own pages; replacing a shared page closes its link, so a revision never reaches a link unapproved. |
| Filling the database | 500 000 characters a page, 200 pages a workspace (under a lock), 3 publishes a turn. |
| Turning it off fast | `artifacts` flag (everything), `visual_html` (HTML stops running; its source shows). |

The test that holds the replace rule is
`apps/api/src/artifacts/commands/publish-artifact/__tests__/publish-artifact.command-handler.spec.ts`;
the eval that holds what the tool tells the model, including that its HTML
reaches for nothing on the network, is `scripts/evals/bot-artifacts`.

## What is built

The `artifacts` module (one table, its routes, the publish, share and
unshare commands, the public lookup), `publish_artifact`, `share_artifact`
and `unshare_artifact`, the console's gallery, page, Share popover, ⋯ menu and
public page `/a/<slug>`, the visuals frame's
page mode (the inner frame fills the shell and scrolls, instead of
growing to the visual's height), and `ArtifactCard` in the design system.

## Questions open

1. **A link that expires**, or one for named people only (as a session's
   share). Default: anyone with the link, until stopped.
2. **Markdown images from URLs.** Draw them only from `data:` in an
   artifact, as the frame does for HTML, at the cost of a page that links a
   chart it did not inline? Default: as in the chat today.
3. **Who else publishes.** An agent in a session (`runner sessions
   publish`), `opp` and MCP. Default: bots only.
4. **Thumbnails.** The cards draw a glyph, not the page: a preview would run
   the page once per card. A picture of the page taken where it runs is the
   way, later.
5. **Live, built.** Every change (published, replaced, shared, unshared,
   deleted) raises `artifact.changed` on the workspace's event stream, which
   re-reads an open gallery and an open page.

## 5. From Orca

Orca's artifacts are files an agent or the person writes (HTML or
Markdown) that the desktop app uploads to Orca's hosted service under the
signed-in account, which renders them and serves each at a public link.
Taken: a page has an identity a republish keeps (Orca's source key is the
file; ours is the artifact id the bot was told), and replacing is the
publisher's alone (Orca's edit token; ours is the bot in the write's
condition); publishing is one switch the person owns (Orca's "Allow
publishing public artifact links"; ours, the `artifacts` flag), and the
bot's rules say what a publish is for, and when sharing a public link is
(only when the owner asks for one, as Orca's bot preamble says). Not taken:
a CLI on a host, a renderer of its own for the public page (ours is the
console's own route, drawing the page in the same sandbox), and an
unguarded agent share: Orca's gate is a device setting the agent then uses
freely; ours asks on a card each time.

## 6. What remains

A Markdown image from a URL is fetched by the reader's browser, which tells
that host the reader's address and when they looked (a public reader's
too); the same is true of a bot's chat reply today. An HTML page's DNS lookups are the visual frame's
known leak. Neither reaches the person's account, session or data.
