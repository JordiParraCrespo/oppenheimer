import { FileRule } from '../../../lib/rule-check.mjs';
import { SLICE_CONTROLLER } from './layout.mjs';

const HTTP_METHOD = /^\s*@(Get|Post|Put|Patch|Delete|All|Head|Options)\s*\(/m;
/**
 * A probe is not a use case. `/health` and `/ready` report on the process,
 * have no command or query behind them and never will, so the contract gives
 * them a shape of their own rather than pretending they owe a slice.
 */
const PROBE = /\/probes\/[^/]+\.probe\.controller\.ts$/;

/** An HTTP route is declared in the controller of a use case, and nowhere else. */
export class Routes extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(
      ({ path }) => !SLICE_CONTROLLER.test(path) && !PROBE.test(path),
    );
  }

  *breachesIn({ text }) {
    if (!HTTP_METHOD.test(text)) return;
    yield {
      kind: 'route-outside-slice',
      says: 'declares an HTTP route outside a use-case controller. A route is the front door of one use case — put it in commands/<use-case>/ or queries/<use-case>/, or make it a probe under probes/',
    };
  }
}
