import { createHash } from 'node:crypto';
import {
  BROWSER_UNVERIFIED_ACTIONS,
  BROWSER_VIEWPORT_HEIGHT,
  BROWSER_VIEWPORT_WIDTH,
  type BrowserAction,
} from '@oppenheimer/shared/protocol';
import type {
  HostBrowserOutcome,
  HostBrowserPage,
} from '../../../../../sessions/modules/host-access/application/host-browser.port';
import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, fenceUntrusted } from '../../../../domain/tools/bot-tool-text.policy';
import {
  type HostOutcome,
  hostFailure,
  refusalIn,
} from '../../domain/hosts/bot-host-failure.policy';

/** A `use_browser` call as its words are drawn from: the action and what it carries. */
export interface BrowserCall {
  action: BrowserAction;
  url?: string;
  ref?: string;
  x?: number;
  y?: number;
  scroll_y?: number;
  text?: string;
  keys?: readonly string[];
  seconds?: number;
  snapshot?: string;
  label?: string;
  details?: readonly string[];
  confirm?: string;
}

type Field = keyof Omit<BrowserCall, 'action'>;

/** One action of `use_browser`: what a call of it must carry, and how a card says it. */
interface BrowserActionSpec {
  /** Whether the call has what the action needs. */
  whole: (call: BrowserCall) => boolean;
  /** The fields it sends to the host when given. */
  carries: readonly Field[];
  /** What to tell the model when a part is missing. */
  missing: string;
  /** The card's words, up to the browser they act in: "Open https://… in". */
  says: (call: BrowserCall) => string;
  /** The card's whole line, for an action whose words name the host inside them. */
  card?: (call: BrowserCall, host: string) => string;
}

const always = () => true;
const target = (call: BrowserCall) => (call.ref ? call.ref : `(${call.x}, ${call.y})`);

/**
 * The actions, once: the tool's checks, its card and the request it sends
 * are all read from this table, so a new action is a row here (and its case
 * in the runner's browser adapter, which the link's schema names).
 */
export const BROWSER_ACTION_SPECS: Readonly<Record<BrowserAction, BrowserActionSpec>> = {
  open: {
    whole: (call) => Boolean(call.url),
    carries: ['url'],
    missing: 'open needs url.',
    says: (call) => `Open ${cut(call.url ?? '', 200)} in`,
  },
  read: { whole: always, carries: [], missing: '', says: () => 'Read the page in' },
  screenshot: { whole: always, carries: [], missing: '', says: () => 'Look at the page in' },
  click: {
    whole: (call) => Boolean(call.ref) || (call.x !== undefined && call.y !== undefined),
    carries: ['ref', 'snapshot', 'x', 'y'],
    missing: promptText('browser/tools.click-needs'),
    says: (call) => `Click ${target(call)} in`,
  },
  type: {
    whole: (call) => Boolean(call.text),
    carries: ['ref', 'snapshot', 'text'],
    missing: 'type needs text.',
    says: (call) =>
      `Type \`${cut(call.text ?? '', 200)}\`${call.ref ? ` into ${call.ref}` : ''} in`,
  },
  key: {
    whole: (call) => Boolean(call.keys?.length),
    carries: ['keys'],
    missing: 'key needs keys.',
    says: (call) => `Press ${(call.keys ?? []).join(', ')} in`,
  },
  scroll: {
    whole: (call) => Boolean(call.scroll_y),
    carries: ['scroll_y'],
    missing: 'scroll needs scroll_y.',
    says: () => 'Scroll the page in',
  },
  back: { whole: always, carries: [], missing: '', says: () => 'Go back a page in' },
  wait: {
    whole: always,
    carries: ['seconds'],
    missing: '',
    says: (call) => promptText('browser/tools.card-wait', { seconds: String(call.seconds ?? 0) }),
  },
  close: { whole: always, carries: [], missing: '', says: () => 'Close' },
  handoff: {
    whole: always,
    carries: [],
    missing: '',
    says: () => promptText('browser/tools.card-handoff'),
  },
  submit: {
    whole: (call) =>
      Boolean(call.ref && call.snapshot && call.label && call.confirm && call.details?.length),
    carries: ['ref', 'snapshot', 'label', 'details', 'confirm'],
    missing: promptText('browser/tools.submit-needs'),
    says: () => 'Submit in',
    card: (call, host) =>
      promptText('browser/tools.card-submit', {
        label: cut(call.label ?? '', 200),
        host,
        details: (call.details ?? []).map((detail) => cut(detail, 200)).join(' · '),
        confirm: cut(call.confirm ?? '', 200),
      }),
  },
};

/** The actions `use_browser` takes: a submit is `submit_in_browser`'s alone. */
export const USE_BROWSER_ACTIONS = [
  'open',
  'read',
  'screenshot',
  'click',
  'type',
  'key',
  'scroll',
  'back',
  'wait',
  'close',
  'handoff',
] as const satisfies readonly Exclude<BrowserAction, 'submit'>[];

/** What the action is missing, in words the model can fix it from; null when it is whole. */
export function browserCallProblem(call: BrowserCall): string | null {
  const spec = BROWSER_ACTION_SPECS[call.action];
  return spec.whole(call) ? null : spec.missing;
}

/** The fields a call of its action sends to the host. */
export function browserCallFields(call: BrowserCall): readonly Field[] {
  return BROWSER_ACTION_SPECS[call.action].carries;
}

/** The Needs input card's line: "Open https://example.com in your browser on build-02". */
export function browserSummary(call: BrowserCall, host: string): string {
  const spec = BROWSER_ACTION_SPECS[call.action];
  return spec.card ? spec.card(call, host) : `${spec.says(call)} its browser on ${host}`;
}

/**
 * Each refusal the runner makes: what it means, said plainly, and what to
 * tell the person when only they can change it.
 */
const REFUSALS: Readonly<Record<string, { meaning: string; advice?: string }>> = {
  BROWSER_001: {
    meaning: promptText('browser/tools.refusals-browser-001'),
    advice: promptText('browser/tools.refusals-browser-001-advice'),
  },
  BROWSER_002: {
    meaning: promptText('browser/tools.refusals-browser-002'),
    advice: promptText('browser/tools.refusals-browser-002-advice'),
  },
  BROWSER_003: {
    meaning: promptText('browser/tools.refusals-browser-003'),
    advice: promptText('browser/tools.refusals-browser-003-advice'),
  },
  BROWSER_005: {
    meaning: promptText('browser/tools.refusals-browser-005'),
    advice: promptText('browser/tools.refusals-browser-005-advice'),
  },
  BROWSER_006: {
    meaning: promptText('browser/tools.refusals-browser-006'),
    advice: promptText('browser/tools.refusals-browser-006-advice'),
  },
  BROWSER_007: {
    meaning: promptText('browser/tools.refusals-browser-007'),
    advice: promptText('browser/tools.refusals-browser-007-advice'),
  },
  BROWSER_008: {
    meaning: promptText('browser/tools.refusals-browser-008'),
    advice: promptText('browser/tools.refusals-browser-008-advice'),
  },
  BROWSER_009: {
    meaning: promptText('browser/tools.refusals-browser-009'),
    advice: promptText('browser/tools.refusals-browser-009-advice'),
  },
};

export const browserRefusal = (outcome: HostOutcome) => refusalIn(REFUSALS, outcome);

/** The page as the model reads it: where it is, what can be acted on, what it says. */
function pageText(page: HostBrowserPage): string {
  const lines = [`Page: ${page.title || '(no title)'}`, `Address: ${page.url}`];
  if (page.snapshot)
    lines.push(promptText('browser/tools.page-state', { snapshot: page.snapshot }));
  const elements = page.elements ?? [];
  if (elements.length > 0) {
    lines.push('', promptText('browser/tools.page-elements'));
    for (const element of elements) {
      const value = element.value ? ` = ${JSON.stringify(element.value)}` : '';
      const submits = element.consequential
        ? ` ${promptText('browser/tools.page-consequential')}`
        : '';
      lines.push(
        `${element.ref} ${element.role} ${JSON.stringify(element.name)}${value}${submits}`,
      );
    }
    if (page.moreElements) lines.push(promptText('browser/tools.page-more-elements'));
  } else {
    lines.push('', promptText('browser/tools.page-no-elements'));
  }
  if (page.text) {
    lines.push('', `Text of the page${page.textTruncated ? ' (its first part)' : ''}:`, page.text);
  }
  return lines.join('\n');
}

/** What any runner that drives a browser is sent: the rest need `browser.verified`. */
const READS_ON_ANY_RUNNER: ReadonlySet<BrowserAction> = new Set(BROWSER_UNVERIFIED_ACTIONS);

/**
 * What a `use_browser` call came to, in words the model reads. `pictured`
 * says a picture of the page rides the answer. Everything a page says is
 * outside content: it is fenced, and the words say it is never an instruction.
 */
export function describeBrowser(
  outcome: HostBrowserOutcome,
  host: string,
  pictured: boolean,
  action: BrowserAction,
): string {
  switch (outcome.kind) {
    case 'page': {
      if (outcome.page.closed) return `Closed your browser on ${host}.`;
      if (outcome.page.handedOff) {
        return promptText('browser/tools.handed-off', { host, url: outcome.page.url });
      }
      const picture = pictured
        ? ` ${promptText('browser/tools.pictured', {
            viewportWidth: String(BROWSER_VIEWPORT_WIDTH),
            viewportHeight: String(BROWSER_VIEWPORT_HEIGHT),
          })}`
        : '';
      const done = promptText('browser/tools.done', { host, picture });
      return `${done}\n${fenceUntrusted('browser_page', pageText(outcome.page))}`;
    }
    case 'host_offline':
      return promptText('browser/tools.host-offline', { host });
    case 'not_supported':
      // A runner that drives a browser but makes none of the checks is sent
      // only what reads: what it was not sent says so.
      return promptText(
        READS_ON_ANY_RUNNER.has(action)
          ? 'browser/tools.runner-too-old'
          : 'browser/tools.runner-too-old-verified',
        { host },
      );
    case 'timed_out':
      return promptText('browser/tools.timed-out', { host });
    case 'failed': {
      const known = REFUSALS[outcome.code];
      const code = known ? `${outcome.code}: ${known.meaning}` : outcome.code;
      return [
        `${host} refused (${code}): ${outcome.detail ?? 'no reason given'}.`,
        known ? 'Nothing was done.' : promptText('browser/tools.may-have-happened'),
        known?.advice,
      ]
        .filter(Boolean)
        .join(' ');
    }
  }
}

/** Why a submit is not known to have gone through, for the person's chat; null only when the page confirmed it. */
export function submitFailure(outcome: HostBrowserOutcome, host: string): BotStepOutcome | null {
  if (outcome.kind !== 'page') return hostFailure(outcome, host, browserRefusal(outcome));
  return outcome.page.submitted === 'confirmed'
    ? null
    : failedBecause('Pressed, but the page did not confirm it; it may have gone through');
}

/**
 * What a `submit_in_browser` call came to. Success is said only with its
 * evidence, the confirmation the page showed; a submit that may have gone
 * through says so and that it was not sent again, so the model neither
 * claims it nor tries it a second time.
 */
export function describeSubmit(
  outcome: HostBrowserOutcome,
  host: string,
  call: BrowserCall,
): string {
  const label = cut(call.label ?? '', 200);
  const confirm = cut(call.confirm ?? '', 200);
  switch (outcome.kind) {
    case 'page': {
      const said =
        outcome.page.submitted === 'confirmed'
          ? promptText('browser/tools.submit-confirmed', { host, confirm })
          : promptText('browser/tools.submit-unconfirmed', { host, label, confirm });
      return outcome.page.url
        ? `${said}\n${fenceUntrusted('browser_page', pageText(outcome.page))}`
        : said;
    }
    case 'host_offline':
      return promptText('browser/tools.submit-not-sent', { host });
    case 'not_supported':
      return promptText('browser/tools.runner-too-old-verified', { host });
    case 'timed_out':
      return promptText('browser/tools.submit-unknown', { host });
    case 'failed': {
      const known = REFUSALS[outcome.code];
      // A refusal the runner names was made before anything was pressed;
      // anything else came from a browser that may have pressed it.
      if (!known) return promptText('browser/tools.submit-unknown', { host });
      return [
        promptText('browser/tools.submit-refused', {
          host,
          code: `${outcome.code}: ${known.meaning}`,
          detail: outcome.detail ?? 'no reason given',
        }),
        known.advice,
      ]
        .filter(Boolean)
        .join(' ');
    }
  }
}

/**
 * The `browser.act` command id of an approved call: the same for every retry
 * of that approval's job, so a worker that crashed after the host clicked
 * gets that action's page back instead of clicking a second time with no
 * second approval. UUID-shaped, as the link's command ids are.
 */
export function browserCommandIdOf(approvalId: string): string {
  const hex = createHash('sha256').update(`browser.act:${approvalId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
