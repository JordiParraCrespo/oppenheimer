import { Duration, Time } from '@oppenheimer/backend-core';
import { cpuMillisOf } from '../../__tests__/cpu-time.spec-support';
import { toldItems, trackedItemOf, trackedRead } from '../domain/mail-track.policy';

/**
 * Which item a mail is about and the state it says: the id after the
 * watch's words, with a digit in it, and the first state it names as a whole
 * word. What breaks this: a word such as "shipped" taken for an id,
 * "undelivered" read as delivered, an id told twice for its case, or a
 * sender's text that makes the matcher hang.
 */
const track = { keyAfter: 'Tracking number', states: ['delivered', 'shipped'], reconcileDays: 3 };
const at = new Date('2026-11-20T10:00:00Z');
const mail = (subject: string, snippet = '') => ({ id: 'm1', subject, snippet, date: at });

describe('trackedItemOf', () => {
  it('reads the id after the words, past a colon or a hash, and the state the mail says', () => {
    expect(trackedItemOf(mail('Tracking number: 1z-99A shipped'), track)).toEqual({
      key: '1Z-99A',
      state: 'shipped',
      messageId: 'm1',
      at,
    });
    expect(
      trackedItemOf(mail('Update', 'tracking  number #AB12 was delivered'), track),
    ).toMatchObject({
      key: 'AB12',
      state: 'delivered',
    });
  });

  it('takes no word without a digit for an id, and no state inside another word', () => {
    expect(trackedItemOf(mail('Tracking number shipped soon'), track)).toBeNull();
    expect(trackedItemOf(mail('Tracking number X1 undelivered'), track)).toBeNull();
    expect(trackedItemOf({ ...mail('Tracking number X1 shipped'), date: null }, track)).toBeNull();
  });

  // A carrier's "shipped" mail that says when it will be delivered was told as delivered,
  // and the real delivery then stayed quiet as a repeat.
  it('reads the state a mail says first, never one it only promises or denies', () => {
    const states = {
      ...track,
      keyAfter: 'Shipment',
      states: ['delivered', 'out for delivery', 'shipped'],
    };
    const stateOf = (subject: string, snippet = '') =>
      trackedItemOf(mail(subject, snippet), states)?.state ?? null;
    expect(stateOf('Shipment 1Z884 shipped, will be delivered Friday')).toBe('shipped');
    expect(stateOf('Shipment 1Z884 not delivered, shipped')).toBe('shipped');
    expect(stateOf('Shipment 1Z884: expected to be delivered on Friday')).toBeNull();
    expect(stateOf('Shipment 1Z884 has not been delivered')).toBeNull();
    expect(stateOf('Shipment 1Z884 not yet delivered, out for delivery')).toBe('out for delivery');
    expect(stateOf('Shipment 1Z884 isn’t delivered, shipped')).toBe('shipped');
    expect(stateOf("Shipment 1Z884 wasn't delivered")).toBeNull();
    expect(stateOf('Shipment 1Z884 is being delivered today')).toBeNull();
    expect(stateOf('Shipment 1Z884 has been delivered')).toBe('delivered');
    expect(stateOf('Shipment 1Z884 is on its way', 'It has been delivered to your door')).toBe(
      'delivered',
    );
    expect(stateOf('Out for delivery: shipment 1Z884 will be delivered today')).toBe(
      'out for delivery',
    );
  });

  it('reads a long hostile subject in bounded time', () => {
    const hostile = `${'Tracking number '.repeat(2000)}${'a-'.repeat(5000)}`;
    const stated = `Tracking number X1 ${'will be shipped '.repeat(3000)}`;
    const millis = cpuMillisOf(() => {
      expect(trackedItemOf(mail(hostile, 'İ'.repeat(5000)), track)).toBeNull();
      expect(trackedItemOf(mail(stated), track)).toBeNull();
    });
    expect(millis).toBeLessThan(1000);
  });
});

describe('trackedRead', () => {
  it('tells each id once, at its latest state, and nothing it already told', () => {
    const later = Time.fromDate(at).add(Duration.minutes(1)).toDate();
    const { changes } = trackedRead(
      [{ key: 'A1', state: 'shipped', messageId: 'm0', at }],
      [
        { id: 'm1', subject: 'Tracking number A1 shipped', snippet: '', date: at },
        { id: 'm2', subject: 'Tracking number B2 shipped', snippet: '', date: at },
        { id: 'm3', subject: 'Tracking number b2 delivered', snippet: '', date: later },
      ],
      track,
    );
    expect(changes).toEqual([
      { key: 'B2', state: 'delivered', previous: null, messageId: 'm3', at: later },
    ]);
  });

  // A repeat that kept the older time let a late "shipped" mail, older than the
  // repeat but newer than the first "delivered", put the item back to shipped.
  it('moves an item on in time when a newer mail repeats its state, so an older one cannot undo it', () => {
    const at = (hour: number) => new Date(`2026-11-20T${String(hour).padStart(2, '0')}:00:00Z`);
    const told = [{ key: 'A1', state: 'delivered', messageId: 'm10', at: at(10) }];
    const repeat = trackedRead(
      told,
      [{ id: 'm12', subject: 'Tracking number A1 delivered', snippet: '', date: at(12) }],
      track,
    );
    expect(repeat.changes).toEqual([]);
    const kept = toldItems(told, repeat.seen);
    expect(kept).toEqual([{ key: 'A1', state: 'delivered', messageId: 'm12', at: at(12) }]);

    const late = trackedRead(
      kept,
      [{ id: 'm11', subject: 'Tracking number A1 shipped', snippet: '', date: at(11) }],
      track,
    );
    expect(late).toEqual({ seen: [], changes: [] });
  });
});
