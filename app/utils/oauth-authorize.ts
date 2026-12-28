export interface AuthorizeRequest {
  clientId: string
  redirectUri: string
  scope: string
  state?: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
  resource: string
}

export type AuthorizeQueryError = 'invalid_request' | 'unsupported_response_type'

export type AuthorizeErrorState
  = | 'login_required'
    | 'not_enabled'
    | 'rate_limited'
    | 'invalid_request'
    | 'failed'

// A repeated param arrives as an array, which is rejected rather than picking one.
function getParam(query: Record<string, unknown>, key: string): string | undefined {
  const value = query[key]
  return typeof value === 'string' && value ? value : undefined
}

export function parseAuthorizeQuery(
  query: Record<string, unknown>,
): { request: AuthorizeRequest } | { error: AuthorizeQueryError } {
  const responseType = getParam(query, 'response_type')
  if (responseType && responseType !== 'code') {
    return { error: 'unsupported_response_type' }
  }
  const clientId = getParam(query, 'client_id')
  const redirectUri = getParam(query, 'redirect_uri')
  const scope = getParam(query, 'scope')
  const codeChallenge = getParam(query, 'code_challenge')
  const resource = getParam(query, 'resource')
  const { state } = query
  if (
    !responseType
    || !clientId
    || !redirectUri
    || !scope
    || !codeChallenge
    || !resource
    || getParam(query, 'code_challenge_method') !== 'S256'
    || (state !== undefined && typeof state !== 'string')
  ) {
    return { error: 'invalid_request' }
  }
  return {
    request: {
      clientId,
      redirectUri,
      scope,
      state,
      codeChallenge,
      codeChallengeMethod: 'S256',
      resource,
    },
  }
}

const REJECTED_REQUEST_CODES = [
  'INVALID_REQUEST',
  'INVALID_TARGET',
  'INVALID_SCOPE',
  'INVALID_CLIENT',
  'INVALID_REDIRECT_URI',
]

export function getAuthorizeErrorState(status?: number, code?: string): AuthorizeErrorState {
  if (status === 401 || code === 'OAUTH_FIRST_PARTY_ONLY') { return 'login_required' }
  if (status === 429) { return 'rate_limited' }
  if (code === 'MCP_NOT_ENABLED') { return 'not_enabled' }
  if (code && REJECTED_REQUEST_CODES.includes(code)) { return 'invalid_request' }
  return 'failed'
}
