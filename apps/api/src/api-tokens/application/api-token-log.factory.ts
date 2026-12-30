/**
 * The structured records an API token's use and revocation hand their logger,
 * one builder per event. Each names the token by its row id, so the secret,
 * its digest and its prefix cannot ride along into the log.
 */

export interface ApiTokenRevokedLog {
  message: 'API token revoked';
  tokenId: string;
}

export function apiTokenRevokedLog(fields: { tokenId: string }): ApiTokenRevokedLog {
  return { message: 'API token revoked', tokenId: fields.tokenId };
}

export interface ApiTokenUsageNotRecordedLog {
  message: 'Could not record token usage';
  tokenId: string;
  error: string;
}

export function apiTokenUsageNotRecordedLog(fields: {
  tokenId: string;
  error: string;
}): ApiTokenUsageNotRecordedLog {
  return {
    message: 'Could not record token usage',
    tokenId: fields.tokenId,
    error: fields.error,
  };
}
