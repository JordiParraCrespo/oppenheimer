import type { ProblemDetailsDto } from '@oppenheimer/api-client';

/** What a generated SDK call resolves to when the API answered with `data`. */
export function ok<T>(data: T): { data: T; error: undefined; response: Response } {
  return { data, error: undefined, response: new Response() };
}

/** What a generated SDK call resolves to when the API refused: its problem document. */
export function refused(
  status: number,
  problem: Partial<ProblemDetailsDto> = {},
): { data: undefined; error: ProblemDetailsDto; response: Response } {
  return {
    data: undefined,
    error: { type: 'about:blank', title: 'Refused', status, ...problem },
    response: new Response(null, { status }),
  };
}
