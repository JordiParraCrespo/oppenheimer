import type { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import { describe, expect, it, vi } from 'vitest';
import {
  bindTerminalRenderer,
  type RendererEnvironment,
} from '../session-terminal/lib/terminal-renderer';

/**
 * Wiping xterm's WebGL glyph atlas while output streams draws letters as
 * blocks (xterm.js #4480). The regressions guarded here are WebGL attaching
 * before the terminal's faces load, a face that arrives later wiping
 * the atlas in place instead of rebuilding the renderer, and xterm keeping
 * the box it measured on the fallback face once the real one has loaded.
 */

function fakeTerminal() {
  // Each value `fontFamily` is set to: a change is what has xterm measure.
  const familyWrites: string[] = [];
  const term = new Terminal({ fontFamily: 'mono', rows: 24 });
  const options = new Proxy(term.options, {
    set(target, name, value) {
      if (name === 'fontFamily') familyWrites.push(value);
      return Reflect.set(target, name, value);
    },
  });
  vi.spyOn(term, 'options', 'get').mockReturnValue(options);
  vi.spyOn(term, 'loadAddon').mockImplementation(() => {});
  vi.spyOn(term, 'refresh').mockImplementation(() => {});
  vi.spyOn(term, 'clearTextureAtlas').mockImplementation(() => {});
  return { term, familyWrites };
}

/** WebGL as far as the page sees it: jsdom has no context to draw with, or to lose. */
class WebglAddonStub implements WebglAddon {
  private lose: () => void = () => {};
  readonly dispose = vi.fn();
  readonly clearTextureAtlas = vi.fn();
  readonly onContextLoss = vi.fn((listener: () => void) => {
    this.lose = listener;
    return { dispose: () => {} };
  });
  readonly onChangeTextureAtlas = () => ({ dispose: () => {} });
  readonly onAddTextureAtlasCanvas = () => ({ dispose: () => {} });
  readonly onRemoveTextureAtlasCanvas = () => ({ dispose: () => {} });
  activate(): void {
    throw new Error('WebglAddon.activate: the terminal here loads no addon');
  }
  loseContext(): void {
    this.lose();
  }
}

function harness(options: { allowed?: boolean } = {}) {
  let fontsLoaded: () => void = () => {};
  const fonts = new EventTarget();
  const addons: WebglAddonStub[] = [];
  const env: RendererEnvironment = {
    webglAllowed: () => options.allowed ?? true,
    fontsReady: () =>
      new Promise<void>((resolve) => {
        fontsLoaded = resolve;
      }),
    createWebgl: () => {
      const addon = new WebglAddonStub();
      addons.push(addon);
      return addon;
    },
    fonts,
  };
  const { term, familyWrites } = fakeTerminal();
  const onCellsChanged = vi.fn();
  const unbind = bindTerminalRenderer(term, onCellsChanged, env);
  const faceLoaded = (family: string) => {
    const event = Object.assign(new Event('loadingdone'), { fontfaces: [{ family }] });
    fonts.dispatchEvent(event);
  };
  return {
    term,
    familyWrites,
    addons,
    onCellsChanged,
    unbind,
    faceLoaded,
    fontsReady: async () => {
      fontsLoaded();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('bindTerminalRenderer', () => {
  it('attaches WebGL only once the faces are ready', async () => {
    const h = harness();
    expect(h.term.loadAddon).not.toHaveBeenCalled();

    await h.fontsReady();

    expect(h.term.loadAddon).toHaveBeenCalledTimes(1);
    // What the typeahead draws by: told wrong, a guess sits off the echo.
    expect(h.onCellsChanged).toHaveBeenLastCalledWith('webgl');
  });

  it('never attaches WebGL where the policy refuses it', async () => {
    const h = harness({ allowed: false });
    await h.fontsReady();
    expect(h.term.loadAddon).not.toHaveBeenCalled();
  });

  it('rebuilds the renderer for a late face rather than wiping the atlas', async () => {
    const h = harness();
    await h.fontsReady();

    h.faceLoaded('"Oppenheimer Symbols"');

    expect(h.term.clearTextureAtlas).not.toHaveBeenCalled();
    expect(h.addons[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(h.term.loadAddon).toHaveBeenCalledTimes(2);
  });

  // Measured on the fallback, the WebGL grid set each letter a few pixels
  // off the typeahead's guess, which measures the face it draws with.
  it('has xterm measure its cells again when a face arrives, on either renderer', async () => {
    const h = harness();
    await h.fontsReady();
    h.familyWrites.length = 0;

    h.faceLoaded('"SF Mono"');
    expect(h.familyWrites).toEqual(['mono ', 'mono']);
    expect(h.term.options.fontFamily).toBe('mono');

    h.addons[1]?.loseContext();
    h.familyWrites.length = 0;
    h.faceLoaded('"SF Mono"');
    expect(h.familyWrites).toEqual(['mono ', 'mono']);
  });

  it('ignores a face the terminal does not draw with', async () => {
    const h = harness();
    await h.fontsReady();
    h.onCellsChanged.mockClear();

    h.faceLoaded('Inter');

    expect(h.term.loadAddon).toHaveBeenCalledTimes(1);
    expect(h.onCellsChanged).not.toHaveBeenCalled();
  });

  it('stays on the DOM renderer after the GPU takes the context back', async () => {
    const h = harness();
    await h.fontsReady();

    h.addons[0]?.loseContext();
    expect(h.onCellsChanged).toHaveBeenLastCalledWith('dom');
    h.faceLoaded('"Oppenheimer Symbols"');

    expect(h.term.loadAddon).toHaveBeenCalledTimes(1);
    expect(h.term.clearTextureAtlas).not.toHaveBeenCalled();
  });

  it('attaches nothing once unbound before the faces are ready', async () => {
    const h = harness();
    h.unbind();
    await h.fontsReady();
    expect(h.term.loadAddon).not.toHaveBeenCalled();
  });
});
