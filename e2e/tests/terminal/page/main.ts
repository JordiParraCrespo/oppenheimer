import '@xterm/xterm/css/xterm.css';
import { mountSessionTerminal } from '../../../../apps/web/src/sessions/session-terminal/lib/terminal-runtime';

type SessionStream = Parameters<typeof mountSessionTerminal>[1];

/**
 * The page `typing-pixels.spec.ts` drives: the console's own session
 * terminal (`mountSessionTerminal`, predictive echo and all) on a fake host
 * whose echo the test holds back and lets go, so it can photograph a
 * prediction and then the echo that replaces it.
 *
 * Two hosts, the two ways an agent shows where the reader types:
 * - `caret`: the terminal's cursor stays visible, as a shell and Codex leave
 *   it; tmux frames each redraw in a hide and show.
 * - `inverse`: the cursor is hidden and the program paints one inverse cell,
 *   as Claude Code (Ink) does.
 */
type Mode = 'caret' | 'inverse';

// Claude Code's own: the mark and a no-break space, not a space.
const PROMPT = '❯\u00a0';

class FakeHost implements SessionStream {
  private readonly listeners = new Set<
    (chunk: Uint8Array | string, consumed: () => void) => void
  >();
  private typed = '';
  private pending = '';
  private holding = false;
  /** How long an echo takes when nothing holds it: a far host, above the typeahead's 30 ms. */
  delayMs = 60;
  /** Echoes written so far. */
  echoes = 0;

  constructor(private readonly mode: Mode) {}

  start(): void {
    this.write(this.mode === 'inverse' ? `\u001b[?25l${this.line()}` : PROMPT);
  }

  /**
   * Output that is not the line: a spinner two rows down, redrawn every 25 ms
   * as a busy agent's status is, in tmux's hide-and-show frame, the cursor
   * saved and put back around it.
   */
  spin(): void {
    const glyphs = '|/-\\';
    let at = 0;
    setInterval(() => {
      at = (at + 1) % glyphs.length;
      this.write(`\u001b[?25l\u001b7\u001b[3;1H${glyphs[at]}\u001b8\u001b[?25h`);
    }, 25);
  }

  /** Output from the program, written as the host would stream it. */
  print(text: string): void {
    this.write(text);
  }

  hold(): void {
    this.holding = true;
  }

  release(): void {
    this.holding = false;
    this.flush();
  }

  onData(listener: (chunk: Uint8Array | string, consumed: () => void) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  onEnd() {
    return () => {};
  }
  onStatus(listener: (status: 'live') => void) {
    listener('live');
    return () => {};
  }
  send(data: string): void {
    // Focus reports and the like are not keys.
    if (data.startsWith('\u001b')) return;
    this.pending += data;
    if (!this.holding) setTimeout(() => this.flush(), this.delayMs);
  }
  resize(): void {}
  reconnectNow(): void {}
  dispose(): void {}

  private flush(): void {
    if (this.holding || this.pending === '') return;
    const keys = this.pending;
    this.pending = '';
    // What the line editor does with the keys: Backspace takes back what was
    // typed and stops at the prompt, which is not the reader's to delete. The
    // typeahead predicts the same (`skipLeadingPrompt` and Backspace at the
    // start of the text in `typeahead-model.ts`); this is the host it is
    // checked against, so the two say it independently on purpose.
    let echo = '';
    for (const key of keys) {
      if (key !== '\u007f') {
        this.typed += key;
        echo += key;
      } else if (this.typed.length > 0) {
        this.typed = this.typed.slice(0, -1);
        echo += '\b \b';
      }
    }
    this.echoes += 1;
    if (this.mode === 'inverse') this.write(this.line());
    else this.write(`\u001b[?25l${echo}\u001b[?25h`);
  }

  /** The whole prompt line as Ink redraws it, the cursor an inverse blank. */
  private line(): string {
    return `\r\u001b[2K${PROMPT}${this.typed}\u001b[7m \u001b[27m`;
  }

  private write(text: string): void {
    for (const listener of this.listeners) listener(text, () => {});
  }
}

const params = new URLSearchParams(location.search);
const mode = (params.get('mode') ?? 'caret') as Mode;

// An installed face served under a name the terminal's stack asks for first
// (`TERMINAL_FONT`), so its metrics are the ones measured. With `late`, it
// arrives once the terminal is open, as a web font or a slow local face does.
const face = params.get('face');
const late = params.get('late') === '1';
let faceReady = !face;
const loadFace = async () => {
  if (!face) return;
  const style = document.createElement('style');
  style.textContent = `@font-face { font-family: "SF Mono"; src: local("${face}"); }`;
  document.head.appendChild(style);
  await document.fonts.load('13px "SF Mono"');
  faceReady = true;
};
if (!late) await loadFace();

const host = new FakeHost(mode);
const container = document.getElementById('terminal') as HTMLElement;
mountSessionTerminal(container, host, {
  typeahead: () => true,
  // The agent's window draws the reader's messages as bubbles (`user-turns.ts`).
  agentWindow: params.get('agent') === '1',
});
host.start();
if (params.get('spin')) host.spin();
if (late) setTimeout(() => void loadFace(), 300);

let watching = false;
let frames: number[] = [];
let bubbleFrames: { grid: number; bubble: number | null }[] = [];
let bubbleObserver: MutationObserver | null = null;

/** Everything the spec reads or does, on `window.harness`. */
const harness = {
  host,
  /** Which renderer draws: the WebGL addon leaves no DOM rows behind. */
  renderer: () => (container.querySelector('.xterm-rows') ? 'dom' : 'webgl'),
  /** Whether the case's face has loaded, late or not. */
  faceReady: () => faceReady,
  /**
   * Starts counting the cursors on screen in every painted frame: the
   * terminal's own (the DOM renderer's cursor element, unless a typeahead
   * cell covers it) and the typeahead's (the cell its painter marks
   * `data-cursor`). `stopWatching` hands the counts
   * back.
   */
  watchCursors(): void {
    watching = true;
    frames = [];
    const sample = () => {
      // After the frame's callbacks, so what is counted is what was painted.
      setTimeout(() => {
        const cells = Array.from(container.querySelectorAll('[data-typeahead] > *'));
        // The terminal's cursor counts where it can be seen: a typeahead
        // cell painted over it hides it.
        const covered = (cursor: Element) => {
          const box = cursor.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          return cells.some((cell) => {
            const over = cell.getBoundingClientRect();
            return x >= over.left && x <= over.right && y >= over.top && y <= over.bottom;
          });
        };
        const own = Array.from(container.querySelectorAll('.xterm-rows .xterm-cursor')).filter(
          (cursor) => !covered(cursor),
        ).length;
        const guessed = container.querySelectorAll('[data-typeahead] > [data-cursor]').length;
        frames.push(own + guessed);
      });
      if (watching) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  },
  stopWatching(): number[] {
    watching = false;
    return frames;
  },
  /**
   * Starts noting, in every painted frame, the row the grid draws the
   * reader's message on (the DOM row holding `text`) and the row the bubble
   * laid over it starts on. `stopWatchingBubbles` hands them back.
   */
  watchBubbles(text: string): void {
    bubbleFrames = [];
    // Sampled as xterm draws the rows, in the frame it draws them: what is
    // painted is that grid with the bubble as it stands then. A sample taken
    // on a timer could fall between output being parsed and the frame that
    // draws it, a state never painted.
    const rowsElement = container.querySelector('.xterm-rows') as HTMLElement;
    bubbleObserver?.disconnect();
    bubbleObserver = new MutationObserver(() => {
      const rows = Array.from(rowsElement.children);
      const grid = rows.findIndex((row) => row.textContent?.includes(text));
      const screen = container.querySelector('.xterm-screen') as HTMLElement;
      const cellHeight = screen.getBoundingClientRect().height / rows.length;
      // The bubble is the overlay's rounded box, reaching the inset above
      // its first row (`user-turns.ts`).
      const bubble = Array.from(screen.querySelectorAll<HTMLElement>('div[style*="border-radius"]'))
        .map((element) => Math.round((Number.parseFloat(element.style.top) + 8) / cellHeight))
        .at(0);
      bubbleFrames.push({ grid, bubble: bubble ?? null });
    });
    bubbleObserver.observe(rowsElement, { childList: true, subtree: true, characterData: true });
  },
  stopWatchingBubbles(): { grid: number; bubble: number | null }[] {
    bubbleObserver?.disconnect();
    return bubbleFrames;
  },
  /**
   * The terminal's screen in page CSS pixels. Only the prompt line changes
   * between a prediction and its echo, so the whole screen is compared.
   */
  screen(): { x: number; y: number; width: number; height: number } {
    const box = (container.querySelector('.xterm-screen') as HTMLElement).getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  },
};

Object.assign(window, { harness });
