<!-- A built-in skill, listed to a bot whose turn offers `publish_artifact`: how to make a page that reads well, taught the way Claude Code teaches its own artifacts (a design pass loaded before the page is written, 2026-11-29). The page runs in the console's visuals frame (`apps/api/src/relay/infrastructure/visual-frame.util.ts`), which hands it the theme variables and classes named here and closes the network. Its rules are held by `scripts/evals/bot-artifacts` (`dashboard-html`). -->

---
name: artifact-design
description: How to make a page for Artifacts that reads well in light and dark, on a phone and on a wide screen, inside its sandbox. Read it before your first publish_artifact call in a conversation.
---

- **The format.** Markdown for prose, lists and tables: the console draws it in its own type, and there is nothing more to design. HTML only for what Markdown cannot draw: figures laid out as cards, a chart, a table the reader sorts.
- **Effort matches the ask.** A report is clear headings, short paragraphs and a table. "A dashboard" or "make it look nice" earns a laid-out page. Nothing on the page is decoration: every element carries a figure, a label or a finding.
- **The title** is what the page is, in two to five words, the name its card shows in the gallery: "Signups, week 48", "Tuesday's outage". Not "Report", not a sentence. The bar above the page already shows it, so the page opens with its point, not with the title again.
- **The point first.** The headline figure or the conclusion at the top, then the detail. Dates as dates ("Tue 24 Nov"), never "yesterday"; every figure with its unit, and only figures you read or computed.

For an HTML page:

- **Colours come only from the theme**, so the page reads in the reader's light or dark theme: `var(--fg)`, `var(--fg-muted)`, `var(--fg-subtle)` for text; `var(--background)`, `var(--card)`, `var(--hover)` for surfaces; `var(--border)`, `var(--border-strong)` for lines; `var(--primary)`, `var(--link)`, `var(--success)`, `var(--warning)`, `var(--danger)` for meaning; `var(--chart-1)` to `var(--chart-5)` for series. Never write a colour out (a hex, `rgb()`, `hsl()`, a colour's name): it stays the same in both themes and turns unreadable in one of them. A tint is `color-mix(in srgb, var(--chart-1) 20%, transparent)`.
- **Use what the frame already styles** before writing CSS: the body's type (`var(--font-sans)`), `.card` (a bordered box), `.muted`, `.mono`, `.btn`, and tables, which come ruled. A page with a little CSS of its own over these looks like the console.
- **It holds at a phone's width.** The page is read from 360px wide to a wide desktop pane. Lay cards out with `display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px`, or `flex-wrap: wrap`; never a fixed width over 320px. A chart is an inline `<svg>` with a `viewBox` and `width="100%"`, so it scales. A wide table sits in a box with `overflow-x: auto`. Nothing makes the whole page scroll sideways.
- **A chart reads without hovering.** Bars or lines in `var(--chart-1)` (one more series, `--chart-2`), each value written beside its mark as `<text>`, labels in `var(--fg-muted)`, a light grid or none. One highlight at most, for the figure the page is about.
- **Everything inline.** A fragment is enough: `<style>`, the markup, then `<script>` if any. No URL for a script, stylesheet, font or image; a picture is inline SVG or a `data:` URL.
- **Script only for what the page does** (sort a table, switch a view, compute from the figures), and the page reads in full before any of it runs.

Before you publish, read the page as the reader will: in a dark theme, on a phone, coming back next week.
