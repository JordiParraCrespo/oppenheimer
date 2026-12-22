import type { Type } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';

/**
 * Nest's own execution context over one HTTP exchange: what a guard, an
 * interceptor or a filter is handed. It is Nest's class rather than a literal
 * of its interface, so `switchToHttp().getRequest()` answers as it does in the
 * app.
 */
export function httpContext(
  request: object,
  options: {
    response?: object;
    controller?: Type<unknown>;
    handler?: (...args: never[]) => unknown;
  } = {},
): ExecutionContextHost {
  const { response = {}, controller = class Controller {}, handler = () => undefined } = options;
  const context = new ExecutionContextHost([request, response], controller, handler);
  context.setType('http');
  return context;
}
