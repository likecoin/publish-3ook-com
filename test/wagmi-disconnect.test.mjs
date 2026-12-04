import test from 'node:test'
import assert from 'node:assert/strict'

import { clearWagmiConnectionState, safeDisconnectWagmi } from '../app/utils/wagmi/disconnect.ts'

function createMockWagmiConfig(initialState) {
  let state = initialState
  let setStateCallCount = 0

  return {
    get state() {
      return state
    },
    setState(updater) {
      setStateCallCount += 1
      state = typeof updater === 'function' ? updater(state) : updater
    },
    get setStateCallCount() {
      return setStateCallCount
    },
  }
}

async function withMutedConsoleWarn(fn) {
  /* eslint-disable no-console */
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    await fn()
  }
  finally {
    console.warn = originalWarn
  }
  /* eslint-enable no-console */
}

test('safeDisconnectWagmi resolves without fallback cleanup when disconnect succeeds', async () => {
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([['uid-1', { connector: { uid: 'uid-1', emitter: { listenerCount: () => 0 } } }]]),
    current: 'uid-1',
    status: 'connected',
  })

  await safeDisconnectWagmi(config, async () => {})

  assert.equal(config.setStateCallCount, 0)
  assert.equal(config.state.status, 'connected')
})

test('safeDisconnectWagmi emits disconnect on the original connector when disconnect rejects', async () => {
  await withMutedConsoleWarn(async () => {
    let emittedDisconnect = false
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([[
        'uid-mm',
        {
          connector: {
            uid: 'uid-mm',
            emitter: {
              listenerCount: event => (event === 'disconnect' ? 1 : 0),
              emit: (event) => {
                if (event === 'disconnect') {
                  emittedDisconnect = true
                  config.setState(prev => ({
                    ...prev,
                    connections: new Map(),
                    current: null,
                    status: 'disconnected',
                  }))
                }
              },
            },
          },
        },
      ]]),
      current: 'uid-mm',
      status: 'connected',
    })

    await safeDisconnectWagmi(config, async () => {
      throw new Error('Chrome port not connected')
    })

    assert.equal(emittedDisconnect, true)
    assert.equal(config.state.status, 'disconnected')
    assert.equal(config.state.current, null)
    assert.equal(config.state.connections.size, 0)
  })
})

test('safeDisconnectWagmi preserves a newer active wallet if disconnect rejects late', async () => {
  await withMutedConsoleWarn(async () => {
    let emittedOnNewConnector = false
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([[
        'uid-a',
        {
          connector: {
            uid: 'uid-a',
            emitter: {
              listenerCount: event => (event === 'disconnect' ? 1 : 0),
              emit: () => {
                assert.fail('should not emit disconnect on old connector when a newer wallet is active')
              },
            },
          },
        },
      ]]),
      current: 'uid-a',
      status: 'connected',
    })

    await safeDisconnectWagmi(config, async () => {
      config.setState(prev => ({
        ...prev,
        connections: new Map(prev.connections).set('uid-b', {
          connector: {
            uid: 'uid-b',
            emitter: {
              listenerCount: event => (event === 'disconnect' ? 1 : 0),
              emit: () => {
                emittedOnNewConnector = true
              },
            },
          },
        }),
        current: 'uid-b',
        status: 'connected',
      }))
      throw new Error('Chrome port not connected')
    })

    assert.equal(emittedOnNewConnector, false)
    assert.equal(config.state.status, 'connected')
    assert.equal(config.state.current, 'uid-b')
    assert.equal(config.state.connections.has('uid-a'), false)
    assert.equal(config.state.connections.has('uid-b'), true)
  })
})

test('safeDisconnectWagmi does not clear a wallet connected while an idle disconnect fails', async () => {
  await withMutedConsoleWarn(async () => {
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map(),
      current: null,
      status: 'disconnected',
    })

    await safeDisconnectWagmi(config, async () => {
      config.setState({
        chainId: 8453,
        connections: new Map([['uid-b', { connector: { uid: 'uid-b', emitter: { listenerCount: () => 0 } } }]]),
        current: 'uid-b',
        status: 'connected',
      })
      throw new Error('Chrome port not connected')
    })

    assert.equal(config.state.status, 'connected')
    assert.equal(config.state.current, 'uid-b')
    assert.equal(config.state.connections.has('uid-b'), true)
  })
})

test('safeDisconnectWagmi preserves a reconnected session reusing the same connector UID', async () => {
  await withMutedConsoleWarn(async () => {
    let emittedOnReconnected = false
    const oldConnection = {
      accounts: ['0x111'],
      chainId: 8453,
      connector: {
        uid: 'uid-shared',
        emitter: {
          listenerCount: event => (event === 'disconnect' ? 1 : 0),
          emit: () => {
            emittedOnReconnected = true
          },
        },
      },
    }
    const reconnectedConnection = {
      accounts: ['0x222'],
      chainId: 8453,
      connector: oldConnection.connector,
    }
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([['uid-shared', oldConnection]]),
      current: 'uid-shared',
      status: 'connected',
    })

    await safeDisconnectWagmi(config, async () => {
      config.setState(prev => ({
        ...prev,
        connections: new Map(prev.connections).set('uid-shared', reconnectedConnection),
        current: 'uid-shared',
        status: 'connected',
      }))
      throw new Error('Chrome port not connected')
    })

    assert.equal(emittedOnReconnected, false)
    assert.equal(config.state.status, 'connected')
    assert.equal(config.state.current, 'uid-shared')
    assert.equal(config.state.connections.get('uid-shared'), reconnectedConnection)
  })
})

test('clearWagmiConnectionState falls back to setState when connector has no disconnect listener', () => {
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([['uid-1', { connector: { uid: 'uid-1', emitter: { listenerCount: () => 0 } } }]]),
    current: 'uid-1',
    status: 'connected',
  })

  clearWagmiConnectionState(config)

  assert.equal(config.state.status, 'disconnected')
  assert.equal(config.state.current, null)
  assert.equal(config.state.connections.size, 0)
})

test('clearWagmiConnectionState switches current to next connection when others remain', () => {
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([
      ['uid-1', { connector: { uid: 'uid-1', emitter: { listenerCount: () => 0 } } }],
      ['uid-2', { connector: { uid: 'uid-2', emitter: { listenerCount: () => 0 } } }],
    ]),
    current: 'uid-1',
    status: 'connected',
  })

  clearWagmiConnectionState(config)

  assert.equal(config.state.status, 'connected')
  assert.equal(config.state.current, 'uid-2')
  assert.equal(config.state.connections.size, 1)
  assert.equal(config.state.connections.has('uid-2'), true)
})
