import type { ChatImageRef } from '@oppenheimer/shared/protocol';
import type { ChatAskedImage } from './session-chat-types';

/** The host's answer for one image: its preview, a JPEG in base64, or no `data` when it has none to show. */
export interface ChatImageAnswer extends ChatImageRef {
  data?: string;
}

/**
 * Where an image asked for stands: on its way, there, `failed` when no answer
 * came (`retry` asks again), or `missing` when the host said it has none.
 */
export type ChatImageState =
  | { status: 'loading' }
  | { status: 'ready'; src: string }
  | { status: 'failed' }
  | { status: 'missing' };

/**
 * How many asks are on their way at once: under the relay's own bound, so
 * none is dropped there, and few enough that an image just opened is not
 * behind a long line of them.
 */
const IN_FLIGHT_MAX = 4;
/** How long an ask waits for its answer: the relay's own wait. */
const ANSWER_WITHIN_MS = 15_000;
/** How many images one chat keeps, at about 60KB each: the ones drawn longest ago go first. */
const KEPT_MAX = 100;

const LOADING: ChatImageState = { status: 'loading' };
const FAILED: ChatImageState = { status: 'failed' };
const MISSING: ChatImageState = { status: 'missing' };

const samePlace = (one: ChatImageRef, other: ChatImageRef): boolean =>
  one.at === other.at && one.index === other.index && one.agentId === other.agentId;

/**
 * The images a chat's entries name instead of carrying, each asked of the
 * host once something draws it, and kept for the next time it is drawn. An
 * external store: `snapshot` is a new map whenever an image moves.
 */
export class ChatImages {
  /** By `ChatAskedImage.id`, the one asked for or drawn longest ago first. */
  private states: ReadonlyMap<string, ChatImageState> = new Map();
  private waiting: ChatAskedImage[] = [];
  private readonly inFlight = new Map<ChatAskedImage, ReturnType<typeof setTimeout>>();
  private send: ((ref: ChatImageRef) => void) | null = null;
  /** The host follows the conversation on this connection, so an ask reaches it. */
  private open = false;
  private readonly listeners = new Set<() => void>();

  /** Asks for an image being drawn, unless it is held or on its way. */
  ask(image: ChatAskedImage): void {
    const held = this.states.get(image.id);
    if (held) {
      // The same state drawn again: no one is told, it only becomes the last to go.
      const states = new Map(this.states);
      states.delete(image.id);
      this.states = states.set(image.id, held);
      return;
    }
    this.waiting.push(image);
    this.set(image.id, LOADING);
    this.next();
  }

  /** Asks again for an image whose answer never came. */
  retry(image: ChatAskedImage): void {
    if (this.states.get(image.id)?.status !== 'failed') return;
    this.waiting.push(image);
    this.set(image.id, LOADING);
    this.next();
  }

  /** The host's answer; one nothing waits for any more is let go. */
  take(answer: ChatImageAnswer): void {
    for (const image of this.inFlight.keys()) {
      if (!samePlace(image.ref, answer)) continue;
      this.landed(
        image,
        answer.data ? { status: 'ready', src: `data:image/jpeg;base64,${answer.data}` } : MISSING,
      );
      return;
    }
  }

  /** Lends the way to ask, or takes it back (`null`); asks wait until the host is there (`attached`). */
  connect(send: ((ref: ChatImageRef) => void) | null): void {
    this.send = send;
    this.open = false;
    this.askAgain();
  }

  /** The host follows the conversation from here: what an earlier attachment did not answer is asked again. */
  attached(): void {
    this.open = true;
    this.askAgain();
    this.next();
  }

  /** The pane that drew the chat is gone: what it still waited for is forgotten, to be asked when drawn again. */
  detach(): void {
    this.askAgain();
    if (this.waiting.length === 0) return;
    const states = new Map(this.states);
    for (const image of this.waiting) states.delete(image.id);
    this.waiting = [];
    this.publish(states);
  }

  snapshot = (): ReadonlyMap<string, ChatImageState> => this.states;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Puts the asks on their way back at the head of the line. */
  private askAgain(): void {
    for (const timer of this.inFlight.values()) clearTimeout(timer);
    this.waiting = [...this.inFlight.keys(), ...this.waiting];
    this.inFlight.clear();
  }

  private next(): void {
    while (this.send && this.open && this.inFlight.size < IN_FLIGHT_MAX) {
      const image = this.waiting.shift();
      if (!image) return;
      this.inFlight.set(
        image,
        setTimeout(() => this.landed(image, FAILED), ANSWER_WITHIN_MS),
      );
      this.send(image.ref);
    }
  }

  private landed(image: ChatAskedImage, state: ChatImageState): void {
    clearTimeout(this.inFlight.get(image));
    this.inFlight.delete(image);
    this.set(image.id, state);
    this.next();
  }

  private set(id: string, state: ChatImageState): void {
    const states = new Map(this.states);
    states.delete(id);
    states.set(id, state);
    for (const [held, { status }] of states) {
      if (states.size <= KEPT_MAX) break;
      if (status !== 'loading') states.delete(held);
    }
    this.publish(states);
  }

  private publish(states: ReadonlyMap<string, ChatImageState>): void {
    this.states = states;
    for (const listener of this.listeners) listener();
  }
}
