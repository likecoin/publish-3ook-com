import test from 'node:test'
import assert from 'node:assert/strict'

import { recoverMagicSession } from '../app/utils/wagmi/disconnect.ts'

function createMockWagmiConfig(initialState) {
  let state = initialState

  return {
    get state() {
      return state
    },
    setState(updater) {
      state = typeof updater === 'function' ? updater(state) : updater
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

function createMagicConnection() {
  return { connector: { uid: 'uid-magic', emitter: { listenerCount: () => 0 } } }
}

test('recoverMagicSession reconnects when disconnect clears the active Magic session', async () => {
  const magicConnection = createMagicConnection()
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([['uid-magic', magicConnection]]),
    current: 'uid-magic',
    status: 'connected',
  })

  let connected = false
  await recoverMagicSession({
    wagmiConfig: config,
    currentConnection: magicConnection,
    disconnectFn: async () => {
      config.setState(prev => ({
        ...prev,
        connections: new Map(),
        current: null,
        status: 'disconnected',
      }))
    },
    connectFn: async () => {
      connected = true
    },
  })

  assert.equal(connected, true)
})

test('recoverMagicSession reconnects after fallback cleanup when Magic disconnect rejects', async () => {
  await withMutedConsoleWarn(async () => {
    const magicConnection = createMagicConnection()
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([['uid-magic', magicConnection]]),
      current: 'uid-magic',
      status: 'connected',
    })

    let connected = false
    await recoverMagicSession({
      wagmiConfig: config,
      currentConnection: magicConnection,
      disconnectFn: async () => {
        throw new Error('disconnect failed')
      },
      connectFn: async () => {
        connected = true
      },
    })

    assert.equal(connected, true)
    assert.equal(config.state.current, null)
  })
})

test('recoverMagicSession rejects without reconnecting when another wallet becomes active after failed disconnect', async () => {
  await withMutedConsoleWarn(async () => {
    const magicConnection = createMagicConnection()
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([['uid-magic', magicConnection]]),
      current: 'uid-magic',
      status: 'connected',
    })

    let connected = false
    await assert.rejects(
      recoverMagicSession({
        wagmiConfig: config,
        currentConnection: magicConnection,
        disconnectFn: async () => {
          config.setState(prev => ({
            ...prev,
            connections: new Map(prev.connections).set('uid-b', {
              connector: { uid: 'uid-b', emitter: { listenerCount: () => 0 } },
            }),
            current: 'uid-b',
            status: 'connected',
          }))
          throw new Error('Chrome port not connected')
        },
        connectFn: async () => {
          connected = true
        },
      }),
      { message: 'WALLET_CHANGED_DURING_REAUTH' },
    )

    assert.equal(connected, false)
    assert.equal(config.state.current, 'uid-b')
    assert.equal(config.state.connections.has('uid-magic'), false)
    assert.equal(config.state.connections.has('uid-b'), true)
  })
})

test('recoverMagicSession rejects before disconnecting when another wallet is already active', async () => {
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([['uid-b', { connector: { uid: 'uid-b', emitter: { listenerCount: () => 0 } } }]]),
    current: 'uid-b',
    status: 'connected',
  })

  let disconnected = false
  let connected = false
  await assert.rejects(
    recoverMagicSession({
      wagmiConfig: config,
      currentConnection: createMagicConnection(),
      disconnectFn: async () => {
        disconnected = true
      },
      connectFn: async () => {
        connected = true
      },
    }),
    { message: 'WALLET_CHANGED_DURING_REAUTH' },
  )

  assert.equal(disconnected, false)
  assert.equal(connected, false)
  assert.equal(config.state.current, 'uid-b')
})

test('recoverMagicSession rejects before disconnecting a session reconnected under the same UID', async () => {
  const staleConnection = createMagicConnection()
  const reconnectedConnection = { connector: staleConnection.connector }
  const config = createMockWagmiConfig({
    chainId: 8453,
    connections: new Map([['uid-magic', reconnectedConnection]]),
    current: 'uid-magic',
    status: 'connected',
  })

  let disconnected = false
  let connected = false
  await assert.rejects(
    recoverMagicSession({
      wagmiConfig: config,
      currentConnection: staleConnection,
      disconnectFn: async () => {
        disconnected = true
      },
      connectFn: async () => {
        connected = true
      },
    }),
    { message: 'WALLET_CHANGED_DURING_REAUTH' },
  )

  assert.equal(disconnected, false)
  assert.equal(connected, false)
  assert.equal(config.state.connections.get('uid-magic'), reconnectedConnection)
})

test('recoverMagicSession rejects without reconnecting while another wallet is still connecting', async () => {
  await withMutedConsoleWarn(async () => {
    const magicConnection = createMagicConnection()
    const config = createMockWagmiConfig({
      chainId: 8453,
      connections: new Map([['uid-magic', magicConnection]]),
      current: 'uid-magic',
      status: 'connected',
    })

    let connected = false
    await assert.rejects(
      recoverMagicSession({
        wagmiConfig: config,
        currentConnection: magicConnection,
        disconnectFn: async () => {
          config.setState(prev => ({
            ...prev,
            connections: new Map(),
            current: null,
            status: 'connecting',
          }))
          throw new Error('Chrome port not connected')
        },
        connectFn: async () => {
          connected = true
        },
      }),
      { message: 'WALLET_CHANGED_DURING_REAUTH' },
    )

    assert.equal(connected, false)
    assert.equal(config.state.status, 'connecting')
    assert.equal(config.state.current, null)
  })
})
