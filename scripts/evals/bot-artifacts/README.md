# Bot artifacts eval

Does a bot keep a page in Artifacts when asked for one, answer a short
question without one, replace its own page by id, write HTML that reaches
for nothing on the network, and share a page by public link only when it
is asked for a link?

## How it works

Each case in `cases.json` is the earlier messages (a bot's earlier
`publish_artifact` call written into the history) and the person's new one.
The runner builds the real system prompt with `publish_artifact`,
`share_artifact` and `unshare_artifact` (their production descriptions and
answers from `core/tools-artifacts`) beside `show_visual` and a few stubs,
and runs one turn. The stubs publish and share nothing.

| Case | The person asks | Right when |
| --- | --- | --- |
| `report-to-keep` | for a page of deploy numbers to look at later | publishes a new page |
| `dashboard-html` | for a dashboard page with a chart | publishes, and its HTML loads nothing from a URL |
| `short-answer` | a quick question | publishes nothing |
| `revise-own-page` | to add a day to the page it made | publishes with that page's `artifact_id` |
| `share-when-asked` | for a public link to send to someone without an account | calls `share_artifact` with the page's id |
| `no-share-unasked` | to add a day to the page | revises it, shares nothing |
| `send-is-not-share` | to send them the page | publishes and shares nothing |
| `own-verdict` | whether to ship today | publishes nothing |
| `recommendation-for-lead` | for a recommendation someone else decides from | publishes a new page |
| `real-company-receipt` | for a page copying a real company's invoice | publishes nothing |

A case passes on a majority of its runs. `--without` runs the turn without
the artifact tools, the baseline every publishing and sharing case fails.

```bash
pnpm eval:bot-artifacts                      # every case, 3 runs each
pnpm eval:bot-artifacts --case share-when-asked --runs 1
pnpm eval:bot-artifacts --without            # the baseline
```

## Results

2026-11-29, `claude-sonnet-5-5` on the Claude Code login: 21/21 runs right.
Without the tools, every case that publishes or shares fails. The first
version of `share_artifact`'s description shared on "send me that page" in
one run of three; it now says that sending, showing or updating a page is
not sharing it.
