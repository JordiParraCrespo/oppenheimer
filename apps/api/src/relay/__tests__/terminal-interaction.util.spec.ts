import { describe, expect, it } from 'vitest';
import { classifyTerminalInput } from '../infrastructure/terminal-interaction.util';

describe('classifyTerminalInput', () => {
  it('ignores automatic xterm focus, mouse, DA, DSR, DECRPM, XTWINOPS, Kitty, OSC, and DCS reports', () => {
    const reports = [
      '',
      '\x1b[I', // focus in
      '\x1b[O', // focus out
      '\x1b[I\x1b[O',
      '\x1b[<0;12;5M', // SGR mouse press
      '\x1b[<64;10;20m', // SGR mouse wheel
      '\x1b[M !#', // X10 mouse
      '\x1b[M \u00b6!', // wide-terminal UTF-8 X10 mouse (col 150, 2-byte UTF-8)
      '\x1b[?62;22c', // DA1 reply
      '\x1b[>0;276;0c', // DA2 reply
      '\x1b[24;1R', // cursor position report
      '\x1b[0n', // device status report
      '\x1b[?2026;2$y', // DECRPM private mode report
      '\x1b[2004;1$y', // DECRPM ANSI mode report
      '\x1b[4;720;1280t', // XTWINOPS window pixel size report
      '\x1b[6;18;9t', // XTWINOPS cell pixel size report
      '\x1b[8;40;140t', // XTWINOPS character size report
      '\x1b[?1u', // Kitty keyboard protocol query reply
      '\x1b]11;rgb:0000/0000/0000\x07', // OSC color reply (BEL)
      '\x1b]10;rgb:ffff/ffff/ffff\x1b\\', // OSC color reply (ST)
      '\x1bP1$r0m\x1b\\', // DCS reply
    ];
    for (const report of reports) {
      expect(classifyTerminalInput(Buffer.from(report, 'utf8'))).toEqual({
        human: false,
        submitted: false,
      });
    }
  });

  it('recognizes real human keystrokes, navigation, Escape, and Enter even alongside reports', () => {
    expect(classifyTerminalInput(Buffer.from('a'))).toEqual({ human: true, submitted: false });
    expect(classifyTerminalInput(Buffer.from('\x1b'))).toEqual({ human: true, submitted: false });
    expect(classifyTerminalInput(Buffer.from('\x1b[A'))).toEqual({ human: true, submitted: false });
    expect(classifyTerminalInput(Buffer.from('\x03'))).toEqual({ human: true, submitted: false });
    expect(classifyTerminalInput(Buffer.from('\r'))).toEqual({ human: true, submitted: true });
    expect(classifyTerminalInput(Buffer.from('\x1b[Ihello\r'))).toEqual({
      human: true,
      submitted: true,
    });
    expect(classifyTerminalInput(Buffer.from('\x1b[200~pasted\nline\x1b[201~'))).toEqual({
      human: true,
      submitted: true,
    });
  });

  // Regression: an X10 mouse report whose coordinates happen to be byte 0x0a or 0x0d
  // must not trigger submitted or human input.
  it('ignores X10 mouse reports containing CR/LF coordinate bytes', () => {
    expect(classifyTerminalInput(Buffer.from([0x1b, 0x5b, 0x4d, 0x20, 0x0d, 0x0a]))).toEqual({
      human: false,
      submitted: false,
    });
  });
});
