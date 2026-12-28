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

const invalid = { error: 'invalid_request' }

const without = key => Object.fromEntries(Object.entries(ok).filter(([name]) => name !== key))

test('parseAuthorizeQuery parses a complete authorization request', () => {
  assert.deepEqual(parseAuthorizeQuery(ok), { request: parsed })
})

test('parseAuthorizeQuery treats state as optional', () => {
  assert.equal(parseAuthorizeQuery(without('state')).request.state, undefined)
})

test('parseAuthorizeQuery ignores unknown params', () => {
  assert.deepEqual(parseAuthorizeQuery({ ...ok, prompt: 'consent', ui: ['a', 'b'] }), { request: parsed })
})

test('parseAuthorizeQuery rejects missing or empty required params', () => {
  const required = [
    'response_type', 'client_id', 'redirect_uri', 'scope',
    'code_challenge', 'code_challenge_method', 'resource',
  ]
  for (const key of required) {
    assert.deepEqual(parseAuthorizeQuery(without(key)), invalid, `missing ${key}`)
    assert.deepEqual(parseAuthorizeQuery({ ...ok, [key]: '' }), invalid, `empty ${key}`)
  }
})

test('parseAuthorizeQuery rejects repeated params', () => {
  for (const [key, value] of Object.entries(ok)) {
    assert.deepEqual(parseAuthorizeQuery({ ...ok, [key]: [value, value] }), invalid, key)
  }
})

test('parseAuthorizeQuery accepts only S256 and response_type code', () => {
  assert.deepEqual(parseAuthorizeQuery({ ...ok, code_challenge_method: 'plain' }), invalid)
  assert.deepEqual(parseAuthorizeQuery({ ...ok, response_type: 'token' }), { error: 'unsupported_response_type' })
})

test('getAuthorizeErrorState asks for a new login on a non first-party session', () => {
  assert.equal(getAuthorizeErrorState(401, undefined), 'login_required')
  assert.equal(getAuthorizeErrorState(403, 'OAUTH_FIRST_PARTY_ONLY'), 'login_required')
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
