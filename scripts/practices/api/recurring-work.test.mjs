import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './recurring-work.mjs';

const at = (text, checked = practice) =>
  linesIn(checked, 'apps/api/src/notes/infrastructure/note-sweep.adapter.ts', text);

test('a timer a provider keeps is a hit: on itself, set at boot, or held by nobody', () => {
  const text = `@Injectable()
export class NoteSweep {
  private readonly timer = setInterval(() => void this.sweep(), HOUR_MS);
  start() { this.timer = setInterval(() => void this.sweep(), HOUR_MS); }
  watch() { setInterval(() => void this.sweep(), HOUR_MS).unref(); }
}
setInterval(sweep, HOUR_MS);
export function startSweeps() { setInterval(sweep, HOUR_MS); }`;
  assert.deepEqual(at(text), [3, 4, 5, 7, 8]);
});

test('a timer set where Nest starts a provider lasts with the process, in a name of its own too', () => {
  for (const hook of ['constructor', 'onModuleInit', 'onApplicationBootstrap']) {
    const text = `@Injectable()
export class NoteSweep {
  ${hook}() { const beat = setInterval(() => void this.sweep(), HOUR_MS); }
}`;
    assert.deepEqual(at(text), [3], hook);
  }
});

test('a timeout that sets itself again repeats too, at once or through the method it runs', () => {
  const text = `@Injectable()
export class NoteSweep {
  private async loop() { await this.sweep(); this.timer = setTimeout(() => void this.loop(), HOUR_MS); }
  private plan() { this.timer = setTimeout(() => void this.run(), HOUR_MS); }
  private async run() { await this.sweep(); this.plan(); }
}`;
  assert.deepEqual(at(text), [3, 4]);
});

test('a timer that goes with a connection, a stream or a call is not one, nor is a timeout that runs once', () => {
  const text = `export class Attachment {
  attach() { this.recheck = setInterval(() => void this.reauthorize(), MINUTE_MS); }
}
@Injectable()
export class NoteGateway {
  onApplicationBootstrap() {
    this.server.on('connection', (ws) => { const beat = setInterval(() => ws.ping(), MINUTE_MS); ws.on('close', () => clearInterval(beat)); });
  }
  watch(turn) {
    let timer;
    const look = async () => { if (await this.isCancelled(turn)) return; timer = setTimeout(() => void look(), SECOND_MS); };
    return () => clearTimeout(timer);
  }
  async pause() { await new Promise((resolve) => setTimeout(resolve, SECOND_MS)); }
  expire() { this.timer = setTimeout(() => this.close(), MINUTE_MS); }
}`;
  assert.deepEqual(at(text), []);
});

test('a package that repeats work inside the process is a hit', () => {
  for (const from of ['@nestjs/schedule', 'cron', 'node-cron', 'node-schedule']) {
    assert.deepEqual(at(`import { schedule } from '${from}';`), [1], from);
  }
});

test('a scheduler is set in a processor’s boot hook, and nothing else schedules', () => {
  const text = `@Processor(QUEUE_NAMES.NOTES)
export class NoteProcessor {
  async onApplicationBootstrap() { await this.queue.upsertJobScheduler('notes', { every: HOUR_MS }, { name: 'sweep' }); }
  async process() { await this.queue.add('sweep', {}, { repeat: { every: HOUR_MS } }); }
}
@CommandHandler(WatchNoteCommand)
export class WatchNoteCommandHandler {
  async execute({ id }) { await this.queue.upsertJobScheduler(id, { every: HOUR_MS }); }
}`;
  assert.deepEqual(at(text), [4, 8]);
});

test('a replica may refresh what it holds in memory, once the line above says so', () => {
  const text = `@Injectable()
export class NoteSnapshot {
  onApplicationBootstrap() {
    // allow(recurring-work): each replica refreshes its own copy of the notes
    this.timer = setInterval(() => void this.reload(), MINUTE_MS);
  }
}`;
  assert.deepEqual(at(text), [5]);
  assert.deepEqual(at(text, { ...practice, id: 'recurring-work' }), []);
});
