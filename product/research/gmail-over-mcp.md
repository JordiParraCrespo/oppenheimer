# Gmail over Google's MCP server, against what the bots do

Read on 2026-12-10, after a notice that the bots' Gmail is still on REST
ahead of Google's 1 February 2027 rule for agents. The question: should the
`mail` module (`design/channels/mail.md` §2) move from the Gmail REST API to
Google's Gmail MCP server or its CLI, and what does the move cost? This note
decides nothing.

**Sources.** Google's [usage tiers page](https://developers.google.com/workspace/guides/quota-usage-tiers),
the [Gmail MCP setup guide](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server)
and its per-tool reference (`search_threads`, `get_thread`, `get_message`,
`get_draft`, `list_drafts`, `create_draft`, `update_draft`, `send_message`,
`reply`, `forward`, `list_labels`, `label_thread`, `update_message_labels`,
`trash_thread`), and the [Workspace CLI page](https://developers.google.com/workspace/guides/workspace-cli),
all read on 2026-12-10, plus `apps/api/src/mail/`. Nothing here was run
against a real mailbox: the parity check (§5) is written, not run.

## 1. What Google's rule says

- **1 February 2027**, the Workspace AI Tools Addendum takes effect: external
  AI agents "must use Google Workspace MCP servers or the Google Workspace
  command-line interface".
- **What happens to REST.** The page does not describe a block. It says that
  from that date, external agents that call the REST APIs directly "are limited
  to Standard Tier quotas, regardless of the tier selected".
- **Who is exempt.** Internal use is exempt: "Internal agentic use cases
  aren't required to use MCP". The exception covers only projects whose users
  are in the same Workspace organization, with an internal OAuth audience, no
  external consent screen and no external clients.
- **We are not exempt.** Our deployment's project has an external consent
  screen, and anyone with a Gmail account signs in. By any reading the bots
  are an external agent.
- **The Addendum also forbids** "using AI agents to scrape Google Workspace
  APIs". Google may audit for that. We store no mail (`design/channels/mail.md`
  §2), so the data rule fits us already.
- **1 April 2027**, the second date: Standard limits are enforced on every
  project, and Scaled Tier billing starts. A project that has not opted in
  falls back to Standard.
- **Tiers.** Standard is free, takes no quota increases, and caps each GA MCP
  server at **5,000 requests a day per project**, with per-minute limits on
  top. A tool that makes several requests counts as several. Scaled is paid,
  and MCP on Scaled is charged "from the first successful MCP request". The
  page gives no prices and no numbers for REST on Standard.

So the date does not switch anything off. What it changes is that REST can
never be raised above Standard for us, whatever we pay. Whether that hurts
depends on numbers Google has not published (§4).

## 2. What the MCP server covers, call by call

`GmailProviderPort` (`apps/api/src/mail/infrastructure/gmail-provider.port.ts`)
against the 30 tools at `https://gmailmcp.googleapis.com/mcp/v1` (Streamable
HTTP, OAuth per user):

| Port call | What uses it | Over MCP |
|-----------|--------------|----------|
| `search` | `search_mail` | `search_threads`: threads, not messages, up to 50 a page, at most 5 messages each. The METADATA/MINIMAL views give no attachment names, so `search_mail` would also need a `get_thread` per hit to show them |
| `readThread` | `read_mail_thread` | `get_thread`, PLAIN_TEXT: bodies and attachment metadata. Not drafts |
| `readMessage` | answers, forwards | `get_message`. RAW is refused for any message with an attachment, so we cannot build a forward from the raw MIME |
| `listLabels` | `list_mail_labels` | `list_labels` |
| `listDrafts`, `readDraft` | `list_mail_drafts`, `update_draft` | `list_drafts`, `get_draft`. **`get_draft` has no attachments field** |
| `createDraft`, `updateDraft` | `create_draft`, `update_draft` | Covered, with structured fields in place of a raw message. `update_draft` drops a draft's attachments unless they are sent again, and attachments cannot be sent again because `get_draft` does not return them |
| `sendMessage` | `send_mail`, scheduled mail | `send_message`, `reply` and `forward` carry To, Cc, Bcc, HTML and base64 attachments up to 25 MB, plus threading |
| `sendDraft` | `send_draft` | `send_message` with `draftId`, which sends the draft "as is" |
| `listSendAs` | sending from an alias, the alias's signature | **None.** No tool takes a From address. `includeSignature` adds the default signature only |
| `readAttachment` | `read_attachment`, attachments carried into a reply | **None.** No tool returns an attachment's bytes |
| `modifyThreads`, `modifyMessages`, `trashThreads`, `createLabel` | §3.5 organizing | `label_thread`, `unlabel_thread`, `update_message_labels`, `trash_thread`, `untrash_thread`, `create_label` |
| `currentHistoryId`, `newMessages`, `readSummaries`, `matchingIds` | §5 waking on new mail | **None.** There is no history or watch tool |
| `exchange`, `revoke`, `authorizationUrl` | Settings → Mail | Plain OAuth, outside MCP |

The CLI (`gwscli`) has the same Gmail commands and the same gaps: no history,
no attachment download, no send-as. It is also built for one person on one
machine. It allows one signed-in account and one OAuth client per OS user,
and signs in through a browser on localhost. It does not fit a control plane
that holds several people's accounts.

What MCP has and we lack: spam marking, filters, and its own approval forms
for sensitive actions. We use none of them, because our approvals are the
Needs input cards. It also adds **omitted content**: search hides a message
it judges spam, confidential, suspicious or `PROMPT_INJECTION_SUSPECTED`, and
a retry does not bring it back. Today that mail reaches the bot inside
`<untrusted_external_data>` (§4 of the mail note). Over MCP the bot would
silently not see it. That changes what "search finds everything" means.

## 3. The OAuth client

- **A separate client.** Every client that calls the MCP server needs "Use
  this client for an AI-powered agent" set. Google says to create a new
  client when the existing one also serves features that are not agentic.
- **Ours serves everything.** `GOOGLE_CLIENT_ID` today is sign-in, the
  calendar and Gmail. The move therefore needs a second client, with
  `gmail.modify` and `access_type=offline`.
- **Everyone reconnects.** Every Gmail connection reconnects once, because a
  refresh token is tied to the client that minted it.
- **Calendar is in the same position.** The bots' calendar tools are on REST
  too, and Calendar has a GA MCP server.

## 4. The quota arithmetic

**Waking on new mail is what would break.** A routine that watches an account
reads its history every minute (`mail-minute.processor.ts`). That is 1,440
calls a day per watched account, before any bot turn.

- **Over MCP**, with no history tool, each tick becomes a `search_threads`
  poll and counts against the project's 5,000 a day. Four watched accounts
  use all of it, and the bots would have no requests left for chat.
- **On Scaled**, every one of those polls would be billed.

**Is the watch an agent's access at all?** The watch is our own code. It is
not a model turn, and it needs history, which only REST has. Whether it
counts as "agentic use" is Google's call, and the page does not settle it.

**What we cannot know yet.** Our REST volume against Standard is unknown:
Google publishes no Standard numbers for REST, and we do not count calls per
day. `UpstreamLimiter` counts Gmail's per-user quota units a second. It does
not count requests a day per project. Moving to Scaled without that count
would be the step the notice warned against.

## 5. How to run the parity check

`spikes/gmail-mcp/parity.mjs` puts the first question to a real mailbox: do
`search_mail` and `read_mail_thread` see the same mail over MCP as over
REST?

**What it does:**

1. Runs each query through today's REST path (`messages.list` and each
   message's envelope) and through `search_threads`.
2. Compares the thread ids, and prints those found by only one side and
   what MCP omitted.
3. For up to five shared threads, compares `threads.get` with `get_thread`
   message by message: present or missing, attachment names, and how much
   of the REST plain-text body the MCP body also has.
4. Prints how many MCP requests the run spent.

**To run it:**

1. In the deployment's Google project, enable the Gmail MCP API and create
   a second **Web application** OAuth client with the agent setting on.
2. Get an access token for one test account from it (`gmail.modify`), and
   one for the same account from today's client. The OAuth Playground with
   "use your own credentials" is enough.
3. Run:
   `GMAIL_REST_TOKEN=… GMAIL_MCP_TOKEN=… node parity.mjs '<query>' …`

**Picking queries.** Use queries that match fewer than 25 messages. REST
pages messages and MCP pages threads, so a larger result can differ only
by paging. Include `has:attachment`, a long thread, a thread with a draft,
and something in Spam with `in:anywhere`.

## 6. What this suggests

1. **Do not move the whole port.** MCP cannot read an attachment's bytes,
   send from an alias or read history. Moving everything would lose
   `read_attachment`, sending from an alias, forwards that carry their files,
   and every Gmail routine.
2. **Run the parity check first**, as the notice proposed, before any code
   moves.
3. **If it holds, split the port by caller.** Calls a model makes in a turn
   would go to MCP: search, read, labels, drafts, send and organize. Calls
   our own code makes would stay on REST under today's client: the watch,
   attachments, send-as, and the send of an approved card, which the person
   approved and Yes performs. The two clients would hold two grants per
   account, so Connect Gmail would show two consent screens unless Google
   lets one grant serve both clients. That is to test.
4. **Count before choosing a tier.** Count Gmail requests a day per
   project, and per caller kind (turn or watch), from the limiter's
   exchanges, and log Google's 429s. That tells us whether Standard is
   enough after 1 February, and what Scaled would cost after 1 April. No
   opt-in to Scaled until there is a month of counts.
5. **Watch for the gaps to close.** A history or attachment tool on
   Google's side would remove most of the split.

The decision belongs in `design/channels/mail.md` §1 and §2, with a line in
`decisions.md`, once the parity check has run.
