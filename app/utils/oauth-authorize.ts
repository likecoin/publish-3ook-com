export interface AuthorizeRequest {
  clientId: string
  redirectUri: string
  scope: string
  state?: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
  resource: string
}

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
): AuthorizeRequest | null {
  const clientId = getParam(query, 'client_id')
  const redirectUri = getParam(query, 'redirect_uri')
  const scope = getParam(query, 'scope')
  const codeChallenge = getParam(query, 'code_challenge')
  const resource = getParam(query, 'resource')
  const { state } = query
  if (
    getParam(query, 'response_type') !== 'code'
    || !clientId
    || !redirectUri
    || !scope
    || !codeChallenge
    || !resource
    || getParam(query, 'code_challenge_method') !== 'S256'
    || (state !== undefined && typeof state !== 'string')
  ) {
    return null
  }
  return {
    clientId,
    redirectUri,
    scope,
    state,
    codeChallenge,
    codeChallengeMethod: 'S256',
    resource,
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
  // A session without the needed permission only recovers by signing in again.
  if (
    status === 401
    || code === 'OAUTH_FIRST_PARTY_ONLY'
    || (status === 403 && code === 'INSUFFICIENT_PERMISSION')
  ) {
    return 'login_required'
  }
  if (status === 429) { return 'rate_limited' }
  if (code === 'MCP_NOT_ENABLED') { return 'not_enabled' }
  if (code && REJECTED_REQUEST_CODES.includes(code)) { return 'invalid_request' }
  return 'failed'
}

export const SCOPE_I18N_KEYS: Record<string, string> = {
  'books:read': 'oauth_authorize.scope_books_read',
  'sales:read': 'oauth_authorize.scope_sales_read',
}

export interface OAuthGrant {
  id: string
  clientId: string
  clientName: string
  scopes: string[]
  createdAt: number
  lastUsedAt: number | null
}

export interface ConnectedApp {
  id: string
  name: string
  host: string
  scopes: { scope: string, labelKey?: string }[]
  createdAt: number
  lastUsedAt: number | null
}

// The client chooses its own name, so the host of its id is what tells who it really is.
function getClientHost(clientId: string): string {
  try {
    return new URL(clientId).host || clientId
  }
  catch {
    return clientId
  }
}

export function getClientDisplayName(name: string | undefined, host: string): string {
  return name?.trim() || host
}

export function toConnectedApps(grants: OAuthGrant[]): ConnectedApp[] {
  return grants
    .map(({ id, clientId, clientName, scopes, createdAt, lastUsedAt }) => {
      const host = getClientHost(clientId)
      return {
        id,
        name: getClientDisplayName(clientName, host),
        host,
        scopes: scopes.map(scope => ({
          scope,
          labelKey: Object.hasOwn(SCOPE_I18N_KEYS, scope) ? SCOPE_I18N_KEYS[scope] : undefined,
        })),
        createdAt,
        lastUsedAt,
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

// Consent is refused otherwise, so the read-only assurance never sits beside an unknown permission.
export function hasOnlyKnownScopes(scopes: unknown): boolean {
  return (
    Array.isArray(scopes)
    && scopes.length > 0
    && scopes.every(scope => Object.hasOwn(SCOPE_I18N_KEYS, scope))
  )
}

const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]']

export function isLoopbackRedirectUri(value: string): boolean {
  try {
    return LOOPBACK_HOSTNAMES.includes(new URL(value).hostname)
  }
  catch {
    return false
  }
}

// Static hosting cannot send frame-ancestors, so the consent page has to check for itself.
export function isFramed(win: { self: unknown, top: unknown }): boolean {
  try {
    return win.self !== win.top
  }
  catch {
    return true
  }
}

export function isSafeRedirectUrl(value: unknown): value is string {
  if (typeof value !== 'string') { return false }
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  }
  catch {
    return false
  }
}
