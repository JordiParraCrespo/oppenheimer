import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { z } from 'zod';
import {
  type BotToolArea,
  type BotToolDefinition,
  defineBotTool,
  notDone,
} from '../../../application/tools/bot-tool.factory';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { fenceUntrusted, formatToolTime } from '../../../domain/tools/bot-tool-text.policy';
import { productListingsOf } from '../domain/bot-product-listing.factory';
import {
  lookupAnswer,
  marketList,
  marketOf,
  type PageOutcome,
  verifyPage,
  whyNoneRead,
} from '../domain/bot-product-lookup.policy';
import { pagesSpent } from '../domain/web-reason.policy';
import type { WebPagePort } from '../infrastructure/web-page.port';
import { WEB_PAGE } from '../web.di-tokens';
import { WEB_FETCHES_PER_TURN } from './bot-web-tools.factory';

/** Retailer pages one `product_lookup` call checks. */
export const PRODUCT_PAGES_PER_CALL = 5;

/**
 * Work and the web: `product_lookup`, read-only. The bot finds candidate
 * retailer pages with web search; this reads each through `web_fetch`'s
 * guard (public addresses only, the same per-turn fetch budget) and keeps
 * only the offers the page's own structured data verifies for the exact
 * model and variant (`bot-product-lookup.policy.ts`). No checkout, no
 * basket, no price watching.
 */
@Injectable()
export class BotProductToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'web' as const;

  constructor(
    @Inject(WEB_PAGE) private readonly web: WebPagePort,
    private readonly clock: Clock,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'product_lookup',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('web/tools-product-lookup.description', {
          markets: marketList(),
          pagesPerCall: String(PRODUCT_PAGES_PER_CALL),
          webFetchesPerTurn: String(WEB_FETCHES_PER_TURN),
        }),
        input: z.object({
          model: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .describe(promptText('web/tools-product-lookup.model')),
          variant: z
            .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(80))
            .default({})
            .describe(promptText('web/tools-product-lookup.variant')),
          country: z
            .string()
            .trim()
            .min(2)
            .max(40)
            .describe(promptText('web/tools-product-lookup.country')),
          maxPrice: z
            .number()
            .positive()
            .max(10_000_000)
            .optional()
            .describe(promptText('web/tools-product-lookup.max-price')),
          urls: z
            .array(z.url().max(2_000))
            .min(1)
            .max(PRODUCT_PAGES_PER_CALL)
            .describe(promptText('web/tools-product-lookup.urls')),
        }),
        run: async (input, context, signal) => {
          const market = marketOf(input.country);
          if (!market) {
            return notDone(
              promptText('web/tools-product-lookup.market-not-covered', {
                markets: marketList(),
                country: input.country,
              }),
              causeOf('pricesNotCovered', { country: input.country }),
            );
          }
          const query = {
            model: input.model,
            variant: input.variant,
            market,
            maxPrice: input.maxPrice,
          };
          const pages: PageOutcome[] = [];
          for (const url of new Set(input.urls)) {
            if (!context.budget.take('web_fetch', WEB_FETCHES_PER_TURN)) {
              pages.push({
                url,
                verdict: {
                  failed: promptText('web/tools-product-lookup.refused-turn-has', {
                    webFetchesPerTurn: String(WEB_FETCHES_PER_TURN),
                  }),
                  cause: pagesSpent(WEB_FETCHES_PER_TURN),
                },
              });
              continue;
            }
            const result = await this.web.fetch(url, signal);
            if (result.kind !== 'page') {
              pages.push({
                url,
                verdict: {
                  failed: `${result.kind}: ${result.reason}`,
                  cause: result.cause,
                },
              });
              continue;
            }
            const { page } = result;
            if (page.status < 200 || page.status >= 300) {
              pages.push({
                url,
                verdict: {
                  failed: `the page answered ${page.status}.`,
                  cause: causeOf('pageAnswered', { status: String(page.status) }),
                },
              });
              continue;
            }
            const listings = productListingsOf(page.structuredData);
            const retailer = new URL(page.url).hostname.replace(/^www\./, '');
            pages.push({
              url: page.url,
              verdict: verifyPage(
                query,
                listings,
                { url: page.url, retailer },
                this.clock.now().toDate(),
              ),
            });
          }
          const { summary, details } = lookupAnswer(query, pages, (time) =>
            formatToolTime(time, context.timeZone),
          );
          const content = [
            summary,
            promptText('web/tools-product-lookup.pages-below-data'),
            fenceUntrusted('product_offers', details),
          ].join('\n');
          const missing = whyNoneRead(pages);
          return missing ? notDone(content, missing) : content;
        },
      }),
    ];
  }
}
