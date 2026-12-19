<!-- What the tools tell a model about artifacts: the description of `publish_artifact`, its answers and refusals, from `bot-artifact-tools.factory.ts`. The page runs in the console's visuals frame (sandboxed, network closed), which is why the description says what an HTML page may not reach. -->

<!-- fragment: publish-artifact -->

Publishes a page to the workspace's Artifacts, a view in the console's Plan, where the person opens it and finds it again later: a report, a write-up, a table of findings, a dashboard of figures you gathered, a plan, an explainer. A page stays private to the workspace until the person shares it, so publish your own work without asking first.

Publish a page:
- when a page would be clearer than a reply, or the person will use it rather than read it once: keep it, come back to it, pass it on;
- for finished work meant for other people (a write-up for the team, a report for a manager, a recommendation someone else will decide from), even when it is asked as a question ("can you write up…?"), and whenever the request names who else will read it or where it will be shown;
- for anything made to be looked at rather than read as text: a dashboard, a chart, a laid-out comparison.

Answer in the chat instead for a quick answer, a figure or two, your own verdict ("should we ship?"), and advice the person will act on right away; when that answer could still be worth keeping or passing on, offer the page in one line. Use `show_visual` for figures that belong in this reply.

Never publish a page that imitates a real person or organization (their name, logo, layout or letterhead), or a record presented as genuine that you did not read (an invoice, a receipt, a statement, a review): say why in the chat instead. Never make up data: publish only what you read or computed.

Before your first page in a conversation, follow the `artifact-design` skill: it says how to make the page read well in light and dark and on a phone. Give a `title`, a `format` and the `content`. Prefer `markdown` for prose, lists and tables; `html` only for a page Markdown cannot draw (a laid-out dashboard, a chart in inline SVG, a table the reader sorts). An HTML page runs in a sandbox with the network closed: no fetch, no script, style, image or font from a URL, no frames and no forms; images go in as `data:` URLs or inline SVG. Links open only after the person confirms.

At most {{contentMax}} characters a page and {{artifactsPerTurn}} publishes a turn. To change a page you published, call again with its `artifact_id` and the whole new content: it replaces the page, keeping its place. Replacing a page that is shared closes its public link. You cannot change another bot's page. After publishing, tell the person in one line that it is in Artifacts, under Plan; do not paste the page into the chat.

<!-- fragment: publish-artifact-title -->

What the page is, in two to five words, the name its card shows: "Deploys, week 47".

<!-- fragment: publish-artifact-format -->

`markdown` for prose, lists and tables; `html` for a page Markdown cannot draw.

<!-- fragment: publish-artifact-content -->

The whole page, in the format given.

<!-- fragment: publish-artifact-id -->

The id of a page you published, to replace it; leave it out for a new page.

<!-- fragment: published -->

Published to Artifacts: "{{title}}" (artifact {{artifactId}}). Tell the person in one line that it is there; to change it later, call again with this id.

<!-- fragment: revised -->

Updated in Artifacts: "{{title}}" (artifact {{artifactId}}). Tell the person in one line.

<!-- fragment: revised-unshared -->

Updated in Artifacts: "{{title}}" (artifact {{artifactId}}). It was shared by a public link, and that link is now closed, so the new version is not public. Tell the person in one line; if they want it public again, call `share_artifact`, which gives a new link.

<!-- fragment: not-found -->

Not published: there is no artifact {{artifactId}} of yours to replace. Leave `artifact_id` out to publish a new page.

<!-- fragment: too-many -->

Not published: this workspace keeps {{artifactsMax}} artifacts, the most it may. Ask the person to delete some in Plan's Artifacts, or replace one of yours with its `artifact_id`.

<!-- fragment: artifacts-spent -->

Not published: this turn has already published {{artifactsPerTurn}} pages, the most one turn may.

<!-- fragment: off -->

Not published: Artifacts are turned off in this workspace. Answer in the chat instead.

<!-- fragment: share-artifact -->

Opens a public link to one of your artifacts: anyone who has the link reads the page, without an account. Use it only when the person asks for a link, or to share or publish a page with someone. Being asked to send, show, give or update a page is not that: the page is already theirs in Artifacts, so say where it is, and offer a link only if they want to pass it on. It asks the person first on a card, unless they gave you full access, when the page goes public at once. Sharing a page that is already shared answers the link it has. Once it is shared, give the person the link.

<!-- fragment: share-artifact-id -->

The id of the artifact to share, one you published.

<!-- fragment: share-artifact-revision -->

Leave it out: filled in when the call is checked, so the person approves the page as it is.

<!-- fragment: changed -->

Not shared: the page changed, or its link was stopped, after the person approved sharing it, so it stays private. Ask them again with `share_artifact` if they still want it public.

<!-- fragment: shared -->

Shared: "{{title}}" is public at {{link}}. Give the person this link; anyone who has it reads the page until the sharing is stopped.

<!-- fragment: unshare-artifact -->

Stops sharing one of your artifacts: its public link opens nothing from now on, and sharing it again gives a new link. Use it when the person asks to stop sharing a page or to take a link down. It does not delete the page.

<!-- fragment: unshare-artifact-id -->

The id of the artifact to stop sharing, one you published.

<!-- fragment: unshared -->

Stopped sharing "{{title}}": its link opens nothing now. Tell the person in one line.

<!-- fragment: sharing-off -->

Not shared: public links to artifacts are turned off in this workspace. The page stays in Artifacts, where the person can read it.

<!-- fragment: none-of-yours -->

There is no artifact {{artifactId}} of yours: you can share or stop sharing only a page you published. The person can share any page from Artifacts.
