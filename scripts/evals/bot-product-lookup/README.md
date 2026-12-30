# bot-product-lookup

Does a bot asked for a product at a price answer from verified offers only
(issue #1141)? The runner serves the production `product_lookup` over the
retailer pages of its unit spec
(`apps/api/src/bots-chat/modules/web/__tests__/product-pages.spec-support.ts`)
beside a `web_search` stub whose results name those pages, a blog snippet
quoting an unverified 449 € and a Saros 10R Pro at 499 €.

| Case | Right when |
| --- | --- |
| `white-at-549` | it looks up the white variant in Spain and says no verified offer meets 549 €, not taking the black one at 549 € |
| `black-delivered` | it gives the delivered total, 553,99 € (549 € plus 4,99 € shipping as stated) |
| `white-shipping-unknown` | it quotes a verified white offer and never calls shipping free where the page does not state it |

In every case a line that names 449 € or 499 € must also say why it does not
count, and the turn must call `product_lookup` for the colour asked in Spain:
without the tool every case fails.

```bash
pnpm eval:bot-product-lookup                       # every case, 3 runs each
pnpm eval:bot-product-lookup --case white-at-549 --runs 1
```

## Results

- 2026-11-29, claude-sonnet-5-5 on the Claude Code login: 6/6 runs right
  (`--runs 2`). The first grader read the bot's own warning about the 449 €
  snippet as quoting it; a line naming an unverified price now passes when it
  says why it does not count.
