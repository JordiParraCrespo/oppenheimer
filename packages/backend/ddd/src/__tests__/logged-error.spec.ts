import { describe, expect, it } from 'vitest';
import {
  boundLogText,
  LOGGED_STACK_MAX,
  loggedError,
  loggedStack,
  rootCauseOf,
} from '../logged-error';

const PRIVATE = 'payroll for Ana';

/** What `pg` raises, and TypeORM wraps with the same fields. */
function databaseError(code: string, message: string): Error {
  return Object.assign(new Error(message), {
    name: 'QueryFailedError',
    code,
    severity: 'ERROR',
  });
}

class ProviderError extends Error {
  logText(): string {
    return 'http 400';
  }
}

describe('loggedError', () => {
  it('keeps an ordinary fault its message, and anything thrown as a string', () => {
    expect(loggedError(new TypeError('boom'))).toBe('boom');
    expect(loggedError('plain')).toBe('plain');
    expect(loggedError(undefined)).toBe('undefined');
  });

  it.each([
    ['a cast error', databaseError('22P02', `invalid input syntax for type uuid: "${PRIVATE}"`)],
    ['a raised exception', databaseError('P0001', `refused ${PRIVATE}`)],
    ['a provider answer', new ProviderError(`400: <prompt>${PRIVATE}</prompt>`)],
    ['text that is not JSON', jsonFault(PRIVATE)],
    ['a wrapper repeating a database error', wrapped(databaseError('22P02', `bad "${PRIVATE}"`))],
    [
      'a wrapper cutting a long database error',
      wrapped(databaseError('22P02', `bad "${PRIVATE}" ${'x'.repeat(900)}`), 500),
    ],
    [
      'a wrapper repeating a database error two causes down',
      new Error(`could not save: bad "${PRIVATE}"`, {
        cause: new Error('step failed', { cause: databaseError('22P02', `bad "${PRIVATE}"`) }),
      }),
    ],
    [
      'a wrapper cutting a wrapper of a database error',
      wrapped(wrapped(databaseError('22P02', `bad "${PRIVATE}" ${'x'.repeat(900)}`)), 90),
    ],
    ['a wrapper repeating a provider answer', wrapped(new ProviderError(`400: ${PRIVATE}`))],
  ])('keeps what %s quotes out of the message and the stack', (_name, error) => {
    expect(error.message).toContain(PRIVATE);
    expect(loggedError(error)).not.toContain(PRIVATE);
    expect(loggedStack(error)).not.toContain(PRIVATE);
    expect(loggedStack(error)).toMatch(/\n\s+at /);
  });

  it('names a database error by its SQLSTATE, and keeps a message that quotes no value', () => {
    expect(loggedError(databaseError('22P02', 'x'))).toBe('database error 22P02');
    const missing = 'relation "host" does not exist';
    expect(loggedError(databaseError('42P01', missing))).toBe(missing);
  });

  it('reads a Node code of five letters as no SQLSTATE', () => {
    expect(loggedError(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))).toBe(
      'write EPIPE',
    );
  });

  it('names a fault with no message by its code: a connection refused on every address', () => {
    const refused = Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' });
    expect(loggedError(refused)).toBe('ECONNREFUSED');
    expect(loggedStack(refused)).toMatch(/^AggregateError: ECONNREFUSED\n\s+at /);
    expect(loggedError(new AggregateError([]))).toBe('AggregateError');
  });

  it('answers for a fault it cannot read, rather than throw over it', () => {
    const broken = Object.assign(new Error('boom'), {
      logText: () => {
        throw new Error('again');
      },
    });
    expect(loggedError(broken)).toBe('unreadable error');
    const unreadable = Object.defineProperty(new Error('boom'), 'message', {
      get: () => {
        throw new Error('again');
      },
    });
    for (const thrown of [unreadable, Object.create(null)]) {
      expect(loggedError(thrown)).toBe('unreadable error');
      expect(loggedStack(thrown)).toBe('unreadable error');
    }
  });

  it('keeps a wrapper its own words when what it wraps needed no cleaning', () => {
    expect(loggedError(wrapped(new Error('disk full')))).toBe('could not save: disk full');
  });

  it('bounds the message and the stack of a fault of any size', () => {
    const error = new Error('x'.repeat(1_000_000));
    expect(loggedError(error)).toHaveLength(500);
    expect(loggedStack(error).length).toBeLessThanOrEqual(8_000);
    expect(loggedStack(error)).toMatch(/\n\s+at /);
  });
});

describe('loggedStack', () => {
  it('is the stack as thrown for an ordinary fault', () => {
    const error = new Error('boom');
    expect(loggedStack(error)).toBe(error.stack);
  });

  it('bounds a stack whose message is short and whose frames are not', () => {
    const fault = new Error('too deep');
    fault.stack = `Error: too deep${'\n    at step (/srv/app.js:1:1)'.repeat(1_000)}`;
    expect(loggedStack(fault)).toHaveLength(LOGGED_STACK_MAX);
  });

  it('drops a stack that does not hold the message as thrown, rather than guess where it ends', () => {
    const error = databaseError('22P02', 'first');
    error.message = `rewritten ${PRIVATE}`;
    error.stack = `Error: other ${PRIVATE}\n    at somewhere`;
    expect(loggedStack(error)).toBe('QueryFailedError: database error 22P02');

    const renamed = new Error('saved nothing');
    renamed.stack = `Error: ${PRIVATE}\n    at somewhere`;
    expect(loggedStack(renamed)).toBe('Error: saved nothing');
  });
});

/** What a log that lists an error with its causes prints: each link through the helper. */
function loggedLinks(error: Error, max = 4): string[] {
  const links: string[] = [];
  let link: unknown = error;
  while (link instanceof Error && links.length < max) {
    links.push(loggedStack(link));
    link = link.cause;
  }
  return links;
}

describe('an error with causes', () => {
  it('keeps the message and frames of an error that is its own cause, or its cause’s', () => {
    const self = new Error('socket closed');
    self.cause = self;
    expect(loggedError(self)).toBe('socket closed');
    expect(loggedStack(self)).toBe(self.stack);

    const inner = new Error('terminated');
    const outer = new Error('no answer: terminated', { cause: inner });
    inner.cause = outer;
    expect(loggedLinks(outer, 3)).toEqual([outer.stack, inner.stack, outer.stack]);
  });

  it('reads a loop that never comes back to the error it starts from', () => {
    const outer = new Error('could not save: bad');
    const loop = new Error('bad', { cause: new Error('worse') });
    (loop.cause as Error).cause = loop;
    outer.cause = loop;
    expect(loggedError(outer)).toBe('could not save: bad');
  });

  it('still cleans an error that is its own cause', () => {
    const self = databaseError('22P02', `bad "${PRIVATE}"`);
    self.cause = self;
    expect(loggedStack(self)).toMatch(/^QueryFailedError: database error 22P02\n\s+at /);
  });

  it('keeps the message of an error at the top of a very long chain', () => {
    let error = new Error('root');
    for (let depth = 0; depth < 20_000; depth += 1) error = new Error('retry', { cause: error });
    expect(loggedError(error)).toBe('retry');
  });

  it('keeps the outer message when a cause cannot be read, however deep', () => {
    const throwing = (key: 'message' | 'cause') =>
      Object.defineProperty(new Error('deep'), key, {
        get: () => {
          throw new Error('again');
        },
      });
    for (const unreadable of [throwing('message'), throwing('cause')]) {
      const outer = new Error('no answer', { cause: new Error('lost', { cause: unreadable }) });
      expect(loggedStack(outer)).toBe(outer.stack);
    }
  });

  it('bounds each cause by itself, so a huge one hides neither the outer message nor its own', () => {
    const huge = new Error(`upstream said ${'x'.repeat(1_000_000)}`);
    const links = loggedLinks(new Error('no answer', { cause: huge }));
    expect(links[0]).toMatch(/^Error: no answer\n\s+at /);
    expect(links[1]).toMatch(/^Error: upstream said x+…\n\s+at /);
    for (const link of links) expect(link.length).toBeLessThanOrEqual(8_000);
  });

  it('keeps a private message out of every link, whichever level repeats it', () => {
    const root = databaseError('22P02', `bad "${PRIVATE}"`);
    const silent = new Error('could not save', { cause: root });
    const outer = new Error(`turn failed: ${root.message}`, { cause: silent });
    const links = loggedLinks(outer);
    expect(links.join('\n')).not.toContain(PRIVATE);
    expect(links.map((link) => link.split('\n')[0])).toEqual([
      'Error: database error 22P02',
      'Error: could not save',
      'QueryFailedError: database error 22P02',
    ]);
  });
});

describe('boundLogText', () => {
  it('never cuts through a surrogate pair', () => {
    expect(boundLogText('ab😀cd', 4)).toBe('ab…');
  });
});

function wrapped(cause: Error, max = Number.POSITIVE_INFINITY): Error {
  return new Error(`could not save: ${cause.message.slice(0, max)}`, { cause });
}

function jsonFault(text: string): Error {
  try {
    JSON.parse(text);
  } catch (error) {
    return error as Error;
  }
  throw new Error('parsed');
}

describe('rootCauseOf', () => {
  it('is the last cause of a chain, and null for an error with none or a value that is no error', () => {
    const root = new Error('other side closed');
    const error = new Error('no answer', { cause: new TypeError('fetch failed', { cause: root }) });

    expect(rootCauseOf(error)).toBe(root);
    expect(rootCauseOf(root)).toBeNull();
    expect(rootCauseOf('plain')).toBeNull();
  });

  it('ends on an error that is its own cause, or its cause’s', () => {
    const self = new Error('socket closed');
    self.cause = self;
    expect(rootCauseOf(self)).toBeNull();
    expect(rootCauseOf(new Error('no answer', { cause: self }))).toBe(self);

    const inner = new Error('terminated');
    const outer = new Error('no answer', { cause: inner });
    inner.cause = outer;
    expect(rootCauseOf(outer)).toBe(inner);
  });
});
