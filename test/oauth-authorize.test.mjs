// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/app-loader.mjs'

const {
  parseAuthorizeQuery,
  getAuthorizeErrorState,
  isFramed,
  isSafeRedirectUrl,
  hasOnlyKnownScopes,
  toConnectedApps,
  getClientDisplayName,
  isLoopbackRedirectUri,
} = await import('../app/utils/oauth-authorize.ts')

const ok = {
  response_type: 'code',
  client_id: 'https://client.example/meta.json',
  redirect_uri: 'https://client.example/cb',
  scope: 'books:read sales:read',
  state: 'xyz',
  code_challenge: 'abc',
  code_challenge_method: 'S256',
  resource: 'https://api.like.co/mcp',
}

const parsed = {
  clientId: ok.client_id,
  redirectUri: ok.redirect_uri,
  scope: ok.scope,
  state: 'xyz',
  codeChallenge: 'abc',
  codeChallengeMethod: 'S256',
  resource: ok.resource,
}

const without = key => Object.fromEntries(Object.entries(ok).filter(([name]) => name !== key))

test('parseAuthorizeQuery parses a complete authorization request', () => {
  assert.deepEqual(parseAuthorizeQuery(ok), parsed)
})

test('parseAuthorizeQuery treats state as optional', () => {
  assert.equal(parseAuthorizeQuery(without('state')).state, undefined)
})

test('parseAuthorizeQuery ignores unknown params', () => {
  assert.deepEqual(parseAuthorizeQuery({ ...ok, prompt: 'consent', ui: ['a', 'b'] }), parsed)
})

test('parseAuthorizeQuery rejects missing or empty required params', () => {
  const required = [
    'response_type', 'client_id', 'redirect_uri', 'scope',
    'code_challenge', 'code_challenge_method', 'resource',
  ]
  for (const key of required) {
    assert.deepEqual(parseAuthorizeQuery(without(key)), null, `missing ${key}`)
    assert.deepEqual(parseAuthorizeQuery({ ...ok, [key]: '' }), null, `empty ${key}`)
  }
})

test('parseAuthorizeQuery rejects repeated params', () => {
  for (const [key, value] of Object.entries(ok)) {
    assert.deepEqual(parseAuthorizeQuery({ ...ok, [key]: [value, value] }), null, key)
  }
})

test('parseAuthorizeQuery accepts only S256 and response_type code', () => {
  assert.deepEqual(parseAuthorizeQuery({ ...ok, code_challenge_method: 'plain' }), null)
  assert.deepEqual(parseAuthorizeQuery({ ...ok, response_type: 'token' }), null)
})

test('getAuthorizeErrorState asks for a new login on a non first-party session', () => {
  assert.equal(getAuthorizeErrorState(401, undefined), 'login_required')
  assert.equal(getAuthorizeErrorState(403, 'OAUTH_FIRST_PARTY_ONLY'), 'login_required')
})

test('getAuthorizeErrorState asks for a new login when the session lacks the permission', () => {
  assert.equal(getAuthorizeErrorState(403, 'INSUFFICIENT_PERMISSION'), 'login_required')
})

test('isLoopbackRedirectUri recognises only loopback hosts', () => {
  for (const uri of ['http://localhost:1234/cb', 'http://127.0.0.1/cb', 'http://[::1]:8080/cb']) {
    assert.equal(isLoopbackRedirectUri(uri), true, uri)
  }
  for (const uri of ['https://client.example/cb', 'http://localhost.example/cb', 'http://127.0.0.1.example/cb', 'not a url']) {
    assert.equal(isLoopbackRedirectUri(uri), false, uri)
  }
})

test('getAuthorizeErrorState separates not enabled and rate limited', () => {
  assert.equal(getAuthorizeErrorState(403, 'MCP_NOT_ENABLED'), 'not_enabled')
  assert.equal(getAuthorizeErrorState(429, 'TOO_MANY_REQUESTS'), 'rate_limited')
})

test('getAuthorizeErrorState marks a rejected request as invalid', () => {
  for (const code of ['INVALID_REQUEST', 'INVALID_TARGET', 'INVALID_SCOPE', 'INVALID_CLIENT', 'INVALID_REDIRECT_URI']) {
    assert.equal(getAuthorizeErrorState(400, code), 'invalid_request', code)
  }
})

test('getAuthorizeErrorState falls back to a retryable failure', () => {
  assert.equal(getAuthorizeErrorState(undefined, undefined), 'failed')
  assert.equal(getAuthorizeErrorState(500, 'INTERNAL'), 'failed')
  assert.equal(getAuthorizeErrorState(403, 'WALLET_NOT_SET'), 'failed')
})

test('isFramed is false for a top-level window', () => {
  const win = {}
  assert.equal(isFramed(Object.assign(win, { self: win, top: win })), false)
})

test('isFramed is true when the top window differs', () => {
  assert.equal(isFramed({ self: {}, top: {} }), true)
})

test('isFramed is true when reading the top window throws', () => {
  const win = {
    self: {},
    get top() { throw new Error('SecurityError') },
  }
  assert.equal(isFramed(win), true)
})

test('isSafeRedirectUrl accepts absolute http and https URLs', () => {
  assert.equal(isSafeRedirectUrl('https://client.example/cb?code=a'), true)
  assert.equal(isSafeRedirectUrl('http://localhost:1234/cb'), true)
})

test('isSafeRedirectUrl rejects other schemes, relative paths and non-strings', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,x', '', '/cb', '//client.example/cb', undefined, null, {}]) {
    assert.equal(isSafeRedirectUrl(value), false, String(value))
  }
})

test('hasOnlyKnownScopes accepts the described scopes', () => {
  assert.equal(hasOnlyKnownScopes(['books:read', 'sales:read']), true)
  assert.equal(hasOnlyKnownScopes(['sales:read']), true)
})

test('hasOnlyKnownScopes refuses anything it cannot describe', () => {
  for (const scopes of [['books:read', 'books:write'], ['toString'], [], undefined, 'books:read']) {
    assert.equal(hasOnlyKnownScopes(scopes), false, String(scopes))
  }
})

const grant = {
  id: 'grant-1',
  clientId: 'https://claude.ai/oauth/client.json',
  clientName: 'Claude',
  scopes: ['books:read', 'sales:read'],
  createdAt: 1000,
  lastUsedAt: 2000,
}

test('toConnectedApps describes a grant by name, client host and scope labels', () => {
  assert.deepEqual(toConnectedApps([grant]), [{
    id: 'grant-1',
    name: 'Claude',
    host: 'claude.ai',
    scopes: [
      { scope: 'books:read', labelKey: 'oauth_authorize.scope_books_read' },
      { scope: 'sales:read', labelKey: 'oauth_authorize.scope_sales_read' },
    ],
    createdAt: 1000,
    lastUsedAt: 2000,
  }])
})

test('toConnectedApps keeps a scope it cannot describe, without a label', () => {
  const [app] = toConnectedApps([{ ...grant, scopes: ['books:write', 'toString'] }])
  assert.deepEqual(app.scopes, [
    { scope: 'books:write', labelKey: undefined },
    { scope: 'toString', labelKey: undefined },
  ])
})

test('toConnectedApps shows the whole client id when it has no host', () => {
  for (const clientId of ['not a url', 'urn:client:abc']) {
    assert.equal(toConnectedApps([{ ...grant, clientId }])[0].host, clientId)
  }
})

test('toConnectedApps reports a grant that was never used', () => {
  assert.equal(toConnectedApps([{ ...grant, lastUsedAt: null }])[0].lastUsedAt, null)
})

test('toConnectedApps falls back to the host for a nameless client', () => {
  assert.equal(toConnectedApps([{ ...grant, clientName: '' }])[0].name, 'claude.ai')
})

test('toConnectedApps lists the newest connection first', () => {
  const apps = toConnectedApps([grant, { ...grant, id: 'grant-2', createdAt: 3000 }])
  assert.deepEqual(apps.map(app => app.id), ['grant-2', 'grant-1'])
})

test('getClientDisplayName falls back to the host for a blank name', () => {
  assert.equal(getClientDisplayName('  Claude  ', 'claude.ai'), 'Claude')
  for (const name of ['', '   ', '\n\t', undefined]) {
    assert.equal(getClientDisplayName(name, 'claude.ai'), 'claude.ai')
  }
})

test('toConnectedApps does not render a whitespace-only name', () => {
  assert.equal(toConnectedApps([{ ...grant, clientName: '   ' }])[0].name, 'claude.ai')
})
