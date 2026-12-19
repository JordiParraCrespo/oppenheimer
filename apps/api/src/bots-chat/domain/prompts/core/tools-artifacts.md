<!-- What the tools tell a model about artifacts: the description of `publish_artifact`, its answers and refusals, from `bot-artifact-tools.factory.ts`. The page runs in the console's visuals frame (sandboxed, network closed), which is why the description says what an HTML page may not reach. -->

<!-- fragment: publish-artifact -->

Publishes a report, plan or dashboard to Artifacts, to keep or pass on.

Puts a page in the workspace's Artifacts, a view in the console's Plan, where the person opens it and finds it again later. A page stays private to the workspace until the person shares it, so publish your own work without asking first. The answer gives the artifact id: call again with that id and the whole new content to replace the page, keeping its place. You cannot change another bot's page.

Publish when a page is clearer than a reply, or the person will keep it, come back to it or pass it on: a report, a write-up for others, a table of findings, a plan, a dashboard, an explainer. When the request names who else will read it or where it will be shown, publish even when it is asked as a question ("can you write up…?"). For a quick answer, a figure or two, your own verdict ("should we ship?") or advice the person acts on right away, answer in the chat, and offer the page in one line when it could be worth keeping. For figures that belong in this reply, use `show_visual`.

Never publish a page that imitates a real person or organization (their name, logo, layout or letterhead), or a record presented as genuine that you did not read (an invoice, a receipt, a statement, a review): say why in the chat instead. Never make up data: publish only what you read or computed.

Before your first page in a conversation, follow the `artifact-design` skill. Afterwards, tell the person in one line that it is in Artifacts, under Plan, by its title; do not paste the page into the chat.

Limits: {{contentMax}} characters a page; {{artifactsPerTurn}} publishes a turn; the workspace keeps {{artifactsMax}} pages.

<!-- fragment: publish-artifact-title -->

What the page is, in two to five words: the name its card shows ("Deploys, week 47").

<!-- fragment: publish-artifact-format -->

`markdown` for prose, lists and tables, which suits most pages; `html` only for what Markdown cannot draw: a laid-out dashboard, a chart in inline SVG, a table the reader sorts. An HTML page runs in a sandbox with the network closed: no fetch, no script, style, image or font from a URL, no frames and no forms. Images go in as `data:` URLs or inline SVG. Links open only after the person confirms.

<!-- fragment: publish-artifact-content -->

The whole page, in the format given. When replacing a page, the whole new page, not a change to it.

<!-- fragment: publish-artifact-id -->

The id of a page you published, to replace it with this content; it keeps its place, and a shared page's public link closes. Leave it out for a new page.

<!-- fragment: published -->

Published to Artifacts: "{{title}}" (artifact {{artifactId}}). Tell the person in one line that it is there; to change it later, call publish_artifact again with this id.

<!-- fragment: revised -->

Updated in Artifacts: "{{title}}" (artifact {{artifactId}}). Tell the person in one line.

<!-- fragment: revised-unshared -->

Updated in Artifacts: "{{title}}" (artifact {{artifactId}}). It was shared by a public link, and that link is now closed, so the new version is not public. Tell the person in one line; if they want it public again, call `share_artifact`, which asks them first and gives a new link.

<!-- fragment: not-found -->

Not published: there is no artifact {{artifactId}} of yours to replace. Leave `artifact_id` out to publish a new page.

<!-- fragment: too-many -->

Not published: this workspace keeps {{artifactsMax}} artifacts, the most it may. Ask the person to delete some in Plan's Artifacts, or replace one of yours with its `artifact_id`.

<!-- fragment: artifacts-spent -->

Not published: this turn has already published {{artifactsPerTurn}} pages, the most one turn may. Put the rest into a page you already published (its `artifact_id`), or leave it for the next turn.

<!-- fragment: off -->

Not published: Artifacts are turned off in this workspace. Give the answer in the chat instead.

<!-- fragment: share-artifact -->

Makes a public link to a page you published; anyone with it can read it.

Opens a public link to one of your artifacts: anyone who has the link reads the page, without an account. It may need the person's yes on a card in Oppenheimer first, depending on your permissions; the link comes once it runs, and then you give it to them. A page already shared answers the link it has. Use it only when the person asks for a link, or to pass a page to someone. Being asked to show, send, give or update a page is not that: the page is already theirs in Artifacts, so say where it is, and offer a link in one line only if they want to pass it on. If the page changes, or its link is stopped, after they approve, the approval lapses and the page stays private.

Limits: one card waits at a time; public links can be turned off in the workspace.

<!-- fragment: share-artifact-id -->

The id of a page you published (from publish_artifact's answer).

<!-- fragment: share-artifact-revision -->

Leave it out: it is filled in when the call is checked, so the person approves the page as it is.

<!-- fragment: changed -->

Not shared: the page changed, or its link was stopped, after the person approved sharing it, so it stays private. If they still want it public, call share_artifact again to ask them again.

<!-- fragment: shared -->

Shared: "{{title}}" is public at {{link}}. Give the person this link; anyone who has it reads the page until the sharing is stopped.

<!-- fragment: unshare-artifact -->

Stops the public link to a page you published; the page itself stays.

Closes the public link of one of your artifacts: the link opens nothing from now on, and sharing the page again later gives a new link. The page stays in Artifacts. Use it when the person asks to stop sharing a page or to take a link down. It does not delete the page: the person deletes pages in Plan's Artifacts.

Limits: one page a call.

<!-- fragment: unshare-artifact-id -->

The id of a page you published and shared.

<!-- fragment: unshared -->

Stopped sharing "{{title}}": its link opens nothing now. Tell the person in one line.

<!-- fragment: sharing-off -->

Not shared: public links to artifacts are turned off in this workspace. The page stays in Artifacts, where the person can read it.

<!-- fragment: none-of-yours -->

Not done: there is no artifact {{artifactId}} of yours. You can share or stop sharing only a page you published; the person can share any page from Artifacts.
