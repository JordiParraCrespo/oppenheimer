import { type ChatPermissionPrompt, readPermissionPrompt } from '@oppenheimer/frontend-consumer';
import type { PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import type { Terminal } from '@xterm/xterm';
import { goesOn } from './screen-rows';
import { watchScreen } from './screen-watch';

/**
 * Reads the permission dialog the agent draws before a tool runs off the
 * grid as output lands, with the agent's spec (`permissionPromptOf`), and
 * hands it to `onPermission` (`readPermissionPrompt`): none once it is gone.
 * Only the screen's rows are read, never the scrollback. A row xterm wrapped
 * onto is joined to the one it continues; the indented rows the agent wraps
 * a long label onto itself stay rows of their own. The colour behind each
 * character goes with them, for a dialog that shows its cursor only by it.
 */
export function bindPermissionPrompt(
  term: Terminal,
  spec: PermissionPromptSpec,
  onPermission: (permission: ChatPermissionPrompt | null) => void,
): () => void {
  const stop = watchScreen(term, () => {
    const buffer = term.buffer.active;
    // Not `screenRows`: the shade asked for below needs each row's place on the grid.
    const rows: string[] = [];
    // Where each row read starts on the grid: a wrapped one is several there.
    const starts: number[] = [];
    for (let row = 0; row < term.rows; row++) {
      const line = buffer.getLine(buffer.baseY + row);
      const text = line?.translateToString(false, 0, term.cols) ?? '';
      if (line?.isWrapped && goesOn(rows.at(-1), text)) rows[rows.length - 1] += text;
      else {
        rows.push(text);
        starts.push(row);
      }
    }
    onPermission(
      readPermissionPrompt(spec, rows, (row, column) => {
        const at = buffer.baseY + (starts[row] ?? 0) + Math.floor(column / term.cols);
        const cell = buffer.getLine(at)?.getCell(column % term.cols);
        // The mode with the colour: palette 1 and RGB 1 are two colours.
        return cell && `${cell.getBgColorMode()}:${cell.getBgColor()}`;
      }),
    );
  });
  return () => {
    stop();
    onPermission(null);
  };
}
