import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { OrganizationId } from '@oppenheimer/shared';
import { organizationIdSchema } from '@oppenheimer/shared';
import type { RequestTenant } from '../domain/request-tenant.types';
import { pinnedOrganizationIdOf, type ScopeContext } from '../domain/scope-context.types';
import { isOrganizationId } from '../domain/stored-id.policy';
import {
  AuthRouteOrganizationInvalidError,
  AuthRouteOrganizationMissingError,
} from './auth-errors.factory';
import {
  ORGANIZATION_PARAM_KEY,
  type OrganizationScope,
  type RequestTenantPort,
  type TenantSourceRequest,
} from './request-tenant.port';

/**
 * The `REQUEST_TENANT` adapter: the organization a route names through
 * `@OrganizationScoped`, otherwise the session's.
 */
@Injectable()
export class RequestTenantResolver implements RequestTenantPort {
  constructor(private readonly reflector: Reflector) {}

  stamp(
    context: ExecutionContext,
    request: TenantSourceRequest,
    credential?: ScopeContext | null,
  ): RequestTenant {
    if (request.tenant) return request.tenant;

    const tenant: RequestTenant = {
      organizationId:
        this.routeOrganizationId(context, request) ??
        this.sessionOrganizationId(request, credential),
    };
    Object.defineProperty(request, 'tenant', {
      value: Object.freeze(tenant),
      enumerable: true,
      writable: false,
      configurable: false,
    });
    return tenant;
  }

  /**
   * The organization the route names, checked; `undefined` when it names none
   * (or an optional query/body field is left out). Fails closed: a value that
   * is not a UUID is refused, never replaced by the session's organization.
   */
  private routeOrganizationId(
    context: ExecutionContext,
    request: TenantSourceRequest,
  ): OrganizationId | undefined {
    const scope = this.reflector.getAllAndOverride<OrganizationScope | undefined>(
      ORGANIZATION_PARAM_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!scope) return undefined;

    const value = fieldsOf(request, scope.from)?.[scope.param];
    if (value === undefined || value === null || value === '') {
      if (scope.from !== 'path') return undefined;
      // The decorator names a path parameter the route does not declare.
      // Nothing a client sent can cause this, so it is the server's fault.
      throw new AuthRouteOrganizationMissingError({
        detail: `The route declares @OrganizationScoped('${scope.param}') but has no "${scope.param}" parameter.`,
      });
    }
    // The same check `ParseUUIDPipe` makes, before anything reaches Postgres.
    const organizationId = organizationIdSchema.safeParse(value);
    if (!organizationId.success) {
      throw new AuthRouteOrganizationInvalidError({
        detail: `"${scope.param}" must be an organization id (a UUID).`,
        extensions: { param: scope.param },
      });
    }
    return organizationId.data;
  }

  /**
   * The session's active organization. A guard that runs before
   * `ApiAuthGuard` has written the session passes the scoped credential
   * instead: its delegated session is pinned to the same organization.
   */
  private sessionOrganizationId(
    request: TenantSourceRequest,
    credential: ScopeContext | null | undefined,
  ): OrganizationId | null {
    if (credential) return pinnedOrganizationIdOf(credential);
    const value = request.session?.activeOrganizationId;
    return isOrganizationId(value) ? value : null;
  }
}

function fieldsOf(
  request: TenantSourceRequest,
  from: OrganizationScope['from'],
): Record<string, unknown> | undefined {
  if (from === 'path') return request.params;
  if (from === 'query') return request.query;
  const body = request.body;
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined;
}
