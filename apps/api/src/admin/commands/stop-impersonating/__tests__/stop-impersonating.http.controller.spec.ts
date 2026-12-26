import { describe, expect, it, vi } from 'vitest';
import { expressExchange } from '../../../../__tests__/http-context.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import type { AdminUserResponseDto } from '../../../dtos/admin-user.response.dto';
import { StopImpersonatingHttpController } from '../stop-impersonating.http.controller';

describe('StopImpersonatingHttpController', () => {
  it('forwards the restored session cookie to the response', async () => {
    const user = { id: 'admin' } as AdminUserResponseDto;
    const execute = vi.fn().mockResolvedValue({ user, cookies: ['session=admin; Path=/'] });
    const controller = new StopImpersonatingHttpController(commandBusFake(execute));
    const { req, res } = expressExchange();
    const setHeader = vi.spyOn(res, 'setHeader');

    const result = await controller.stopImpersonating(req, res);

    expect(result).toBe(user);
    expect(setHeader).toHaveBeenCalledWith('set-cookie', ['session=admin; Path=/']);
  });
});
