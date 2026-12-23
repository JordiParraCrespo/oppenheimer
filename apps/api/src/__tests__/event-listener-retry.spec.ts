import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Every `@OnEvent` listener says what becomes of its failure. Nest's default logs
 * the rejection and resolves, so the outbox marks the row delivered: a listener
 * that leaves the option out loses its effect for good, and nobody chose that.
 *
 * - `{ suppressErrors: false }`: the outbox delivers the event again. One row is one
 *   delivery to every listener of the event, so all of them have to be safe to repeat.
 *   An event emitted in process has no row: there the error reaches whoever emitted it.
 * - `{ suppressErrors: true }`: the loss is accepted, and `NOT_RETRIED` says why.
 * - An open case is in `NOT_RETRIED` with who has to settle it. It is not an accepted loss.
 */

const SRC = resolve(__dirname, '..');

type NotRetried = {
  why: string;
  /** Repeating it can undo what a person did since, so no sibling may ask for a redelivery. */
  unsafeToRepeat?: true;
} & ({ loss: 'accepted' } | { loss: 'unresolved'; owner: string });

const NOT_RETRIED: Readonly<Record<string, NotRetried>> = {
  'ApiTokenRevokedDomainEventHandler.handle:ApiTokenRevokedDomainEvent': {
    loss: 'accepted',
    why: 'The token is refused from its row on every request. The cached session it leaves behind expires within minutes, and the adapter already handles a failed eviction itself.',
  },
  'OrganizationCreatedDomainEventHandler.handle:OrganizationCreatedDomainEvent': {
    loss: 'accepted',
    why: 'The event is emitted in process after the organization is committed, so nothing can deliver it again. `ProjectLookupResolver.unassigned` provisions the project when a session or a task first needs it.',
  },
  'PullRequestTouchedDomainEventHandler.handle:PullRequestTouchedDomainEvent': {
    loss: 'accepted',
    why: 'Every watched repository is reconciled with GitHub each `RECONCILE_INTERVAL_MS`, which exists to bring back what a webhook missed. The event is emitted in process, so an error would fail the webhook request instead of delivering it again.',
  },
  'UserDeletedDomainEventHandler.handle:UserDeletedDomainEvent': {
    loss: 'accepted',
    why: 'It only logs. The command erased the account before the event was delivered.',
  },
  'SlackAccessLostPausesRoutinesDomainEventHandler.handle:SlackAccessLostDomainEvent': {
    loss: 'unresolved',
    owner: 'slack, with automations',
    unsafeToRepeat: true,
    why: 'Lost, a routine that can never run again looks healthy. Repeated late, it pauses a routine its owner resumed after reconnecting the app or inviting it back, and nothing stored says whether the app reads a channel now.',
  },
  'BotApprovalChangesDomainEventHandler.handle:BotApprovalChangedDomainEvent': {
    loss: 'unresolved',
    owner: 'bots-chat approvals',
    why: 'Lost, an open Inbox keeps an old approval until its next read. It publishes a refresh as its retried siblings do and looks safe to retry; the approval handlers were being changed elsewhere when the others were decided.',
  },
};

interface Listener {
  /** `Class.method:Event`. */
  id: string;
  event: string;
  /** What the decorator says in place; null when it leaves the choice out or somewhere else. */
  suppressErrors: boolean | null;
}

/** The `@OnEvent` listeners of one source file, whatever the import calls the decorator. */
function listenersIn(text: string): Listener[] {
  const source = ts.createSourceFile('listener.ts', text, ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  const found: Listener[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@nestjs/event-emitter'
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) names.add(`${bindings.name.text}.OnEvent`);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const { name, propertyName } of bindings.elements) {
          if ((propertyName ?? name).text === 'OnEvent') names.add(name.text);
        }
      }
    }
    if (ts.isMethodDeclaration(node) && ts.isClassLike(node.parent)) {
      for (const { expression: call } of ts.getDecorators(node) ?? []) {
        if (!ts.isCallExpression(call) || !names.has(call.expression.getText())) continue;
        const event = (call.arguments[0]?.getText() ?? '').replace(/\.name$/, '');
        const method = `${node.parent.name?.text ?? 'anonymous'}.${node.name.getText()}`;
        found.push({ id: `${method}:${event}`, event, suppressErrors: decisionIn(call) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function decisionIn(call: ts.CallExpression): boolean | null {
  const options = call.arguments[1];
  if (!options || !ts.isObjectLiteralExpression(options)) return null;
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) || property.name.getText() !== 'suppressErrors')
      continue;
    if (property.initializer.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (property.initializer.kind === ts.SyntaxKind.TrueKeyword) return true;
  }
  return null;
}

/** What is wrong with the decisions of `listeners`, given the ledger of those not retried. */
function problemsWith(
  listeners: readonly Listener[],
  ledger: Readonly<Record<string, NotRetried>>,
): string[] {
  const problems: string[] = [];
  const retriedEvents = new Set(
    listeners.filter(({ suppressErrors }) => suppressErrors === false).map(({ event }) => event),
  );
  for (const { id, event, suppressErrors } of listeners) {
    const entry = ledger[id];
    if (suppressErrors === false) {
      if (entry) problems.push(`${id} is retried; take it out of NOT_RETRIED`);
      continue;
    }
    if (suppressErrors === null && entry?.loss !== 'unresolved') {
      problems.push(`${id} does not say whether a failure is retried: write suppressErrors`);
    }
    if (suppressErrors === true && !entry) {
      problems.push(`${id} drops its failures and NOT_RETRIED does not say why`);
    }
    if (entry?.unsafeToRepeat && retriedEvents.has(event)) {
      problems.push(`${id} is not safe to repeat, and another listener of ${event} is retried`);
    }
  }
  const known = new Set(listeners.map(({ id }) => id));
  for (const id of Object.keys(ledger)) {
    if (!known.has(id)) problems.push(`NOT_RETRIED names ${id}, which is no listener`);
  }
  return problems;
}

function sourcesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourcesUnder(path);
    return /(?<!\.spec)\.ts$/.test(path) ? [path] : [];
  });
}

describe('the retry decision of every event listener', () => {
  it('is written on the listener, and a loss is explained', () => {
    const listeners = sourcesUnder(SRC)
      .map((file) => readFileSync(file, 'utf8'))
      .filter((text) => text.includes('@nestjs/event-emitter'))
      .flatMap(listenersIn);

    // Nothing below means anything if the scan stops finding listeners.
    expect(listeners.length).toBeGreaterThan(50);
    expect(problemsWith(listeners, NOT_RETRIED)).toEqual([]);
  });
});

describe('the check itself', () => {
  const file = (decorator: string, imported = 'OnEvent') => `
    import { ${imported} } from '@nestjs/event-emitter';
    export class Reacts {
      ${decorator}
      async handle() {}
    }`;
  const check = (text: string, ledger: Readonly<Record<string, NotRetried>> = {}) =>
    problemsWith(listenersIn(text), ledger);
  const ID = 'Reacts.handle:Happened';
  const accepted: NotRetried = { loss: 'accepted', why: 'it only logs' };
  const unresolved: NotRetried = { loss: 'unresolved', owner: 'someone', why: 'not settled' };

  it('accepts a retried listener, an explained loss and an open case with an owner', () => {
    expect(check(file('@OnEvent(Happened.name, { suppressErrors: false })'))).toEqual([]);
    const loss = file('@OnEvent(Happened.name, { suppressErrors: true })');
    expect(check(loss, { [ID]: accepted })).toEqual([]);
    expect(check(file('@OnEvent(Happened.name)'), { [ID]: unresolved })).toEqual([]);
  });

  it.each([
    ['no options', '@OnEvent(Happened.name)', 'OnEvent'],
    ['options that leave the choice out', '@OnEvent(Happened.name, { async: true })', 'OnEvent'],
    ['options written somewhere else', '@OnEvent(Happened.name, RETRIED)', 'OnEvent'],
    ['a decorator imported under another name', '@Hears(Happened.name)', 'OnEvent as Hears'],
  ])(
    'refuses a listener with %s, even one listed as an accepted loss',
    (_what, decorator, imported) => {
      const undecided = `${ID} does not say whether a failure is retried: write suppressErrors`;
      expect(check(file(decorator, imported))).toEqual([undecided]);
      expect(check(file(decorator, imported), { [ID]: accepted })).toEqual([undecided]);
    },
  );

  it('reads each decorator of a method that listens to several events', () => {
    const both = file('@OnEvent(Happened.name)\n@OnEvent(Other.name, { suppressErrors: false })');
    expect(check(both)).toEqual([
      `${ID} does not say whether a failure is retried: write suppressErrors`,
    ]);
  });

  it('refuses a dropped failure nobody explained, and an entry that no longer holds', () => {
    expect(check(file('@OnEvent(Happened.name, { suppressErrors: true })'))).toEqual([
      `${ID} drops its failures and NOT_RETRIED does not say why`,
    ]);
    expect(
      check(file('@OnEvent(Happened.name, { suppressErrors: false })'), {
        [ID]: accepted,
        'Gone.handle:Happened': accepted,
      }),
    ).toEqual([
      `${ID} is retried; take it out of NOT_RETRIED`,
      'NOT_RETRIED names Gone.handle:Happened, which is no listener',
    ]);
  });

  it('refuses a retry on an event another listener cannot repeat', () => {
    const siblings = file(`@OnEvent(Happened.name, { suppressErrors: true })
      async first() {}
      @OnEvent(Happened.name, { suppressErrors: false })`);
    expect(
      check(siblings, { 'Reacts.first:Happened': { ...unresolved, unsafeToRepeat: true } }),
    ).toEqual([
      'Reacts.first:Happened is not safe to repeat, and another listener of Happened is retried',
    ]);
  });
});
