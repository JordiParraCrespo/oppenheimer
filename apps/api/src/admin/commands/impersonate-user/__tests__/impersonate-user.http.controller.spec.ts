import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expressExchange } from '../../../../__tests__/http-context.spec-support';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import type { AdminUserResponseDto } from '../../../dtos/admin-user.response.dto';
import { GetUserQuery } from '../../../queries/get-user/get-user.query';
import { ImpersonateUserCommand } from '../impersonate-user.command';
import { ImpersonateUserHttpController } from '../impersonate-user.http.controller';

const user = { id: 'u1', email: 'a@b.com' } as AdminUserResponseDto;

/** The exchange the controller is handed, its response watched for the headers it sets. */
function exchange() {
  const { req, res } = expressExchange({ cookie: 'session=abc' });
  return { req, res, setHeader: vi.spyOn(res, 'setHeader') };
}

describe('ImpersonateUserHttpController', () => {
  const command = vi.fn();
  const query = vi.fn();
  let controller: ImpersonateUserHttpController;

  beforeEach(() => {
    command.mockReset();
    query.mockReset().mockResolvedValue(user);
    controller = new ImpersonateUserHttpController(commandBusFake(command), queryBusFake(query));
  });

  it('forwards the impersonation cookie and answers with the user it now acts as', async () => {
    command.mockResolvedValue(['session=impersonated; Path=/']);
    const { req, res, setHeader } = exchange();

    const result = await controller.impersonate(req, res, testId('u1'));

    expect(command.mock.calls[0][0]).toBeInstanceOf(ImpersonateUserCommand);
    expect(command.mock.calls[0][0].userId).toBe('u1');
    expect(setHeader).toHaveBeenCalledWith('set-cookie', ['session=impersonated; Path=/']);
    // The user is read back with a query; the command answers only the cookies.
    expect(query.mock.calls[0][0]).toBeInstanceOf(GetUserQuery);
    expect(result).toBe(user);
  });

  it('does not set a cookie header when Better Auth returns none', async () => {
    command.mockResolvedValue([]);
    const { req, res, setHeader } = exchange();

    await controller.impersonate(req, res, testId('u1'));

    expect(setHeader).not.toHaveBeenCalled();
  });
});
