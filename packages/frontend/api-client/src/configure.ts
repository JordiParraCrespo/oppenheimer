import { client } from './generated/client.gen';

export type AuthHeaders = Record<string, string> | Promise<Record<string, string>>;

export type ApiClientConfig = {
  baseUrl: string;
  credentials?: RequestCredentials;
  headers?: () => AuthHeaders;
};

let headersFn: (() => AuthHeaders) | undefined;

function getAuthHeaders(): AuthHeaders {
  return headersFn?.() ?? {};
}

let headersInterceptor: ((request: Request) => Promise<Request>) | undefined;

/**
 * The cookie rides on `credentials: 'include'`; whatever the auth client
 * returns from `headers` is set on every request too, for a client that cannot
 * rely on a cookie jar. Synchronous, so a repository called right after the app
 * is created already sends both.
 *
 * A call that sets one of those headers itself keeps its own value, and one
 * that sets it to `''` sends none: listing the accounts on a device must not
 * name the tab's account, which may be the one that just left it.
 */
export function applyApiClientConfig(config: ApiClientConfig): void {
  headersFn = config.headers;
  client.setConfig({
    baseUrl: config.baseUrl,
    credentials: config.credentials ?? 'include',
  });
  if (!headersInterceptor) {
    headersInterceptor = async (request) => {
      const omitted: string[] = [];
      request.headers.forEach((value, name) => {
        if (value === '') omitted.push(name);
      });
      for (const name of omitted) request.headers.delete(name);
      for (const [name, value] of Object.entries(await getAuthHeaders())) {
        if (omitted.includes(name.toLowerCase()) || request.headers.has(name)) continue;
        request.headers.set(name, value);
      }
      return request;
    };
    client.interceptors.request.use(headersInterceptor);
  }
}
