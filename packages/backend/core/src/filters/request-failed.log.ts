import type { ProblemDetails } from '../errors/problem-details';
import type { ReportedRequest } from './error-report';

/**
 * The structured record of a request answered with a 5xx. It names the route
 * as the router declares it, not the URL that was asked for: a query string
 * and a path parameter can each be a credential. The request's own line,
 * under the same correlation id, has its path.
 */
export interface RequestFailedLog {
  message: 'A request failed';
  status: number;
  method?: string;
  /** Absent when the request failed before a route matched. */
  route?: string;
  errorCode?: string;
  correlationId?: string;
}

export function requestFailedLog(
  problem: Pick<ProblemDetails, 'status' | 'code' | 'correlationId'>,
  request: ReportedRequest | undefined,
): RequestFailedLog {
  const route = request?.route?.path;
  return {
    message: 'A request failed',
    status: problem.status,
    ...(request?.method ? { method: request.method } : {}),
    ...(route ? { route } : {}),
    ...(problem.code ? { errorCode: problem.code } : {}),
    ...(problem.correlationId ? { correlationId: problem.correlationId } : {}),
  };
}
