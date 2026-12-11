import type { Config, Connection } from '@wagmi/core'

export function clearWagmiConnectionState(
  wagmiConfig: Pick<Config, 'state' | 'setState'>,
  targetUid: string | null = wagmiConfig.state.current,
  targetConnection: Connection | undefined = targetUid
    ? wagmiConfig.state.connections.get(targetUid)
    : undefined,
) {
  if (!targetUid || !targetConnection) {
    return
  }

  if (wagmiConfig.state.connections.get(targetUid) !== targetConnection) {
    return
  }

  const targetConnector = targetConnection.connector
  // Let wagmi's built-in disconnect listener detach emitter handlers and update store state.
  if (wagmiConfig.state.current === targetUid && targetConnector?.emitter.listenerCount('disconnect')) {
    targetConnector.emitter.emit('disconnect')
    return
  }

  wagmiConfig.setState((state) => {
    if (state.connections.get(targetUid) !== targetConnection) {
      return state
    }

    const connections = new Map(state.connections)
    connections.delete(targetUid)
    const nextConnection = connections.values().next().value
    if (!nextConnection) {
      return {
        ...state,
        connections: new Map(),
        current: null,
        status: 'disconnected',
      }
    }

    return {
      ...state,
      connections,
      current: state.current === targetUid ? nextConnection.connector.uid : state.current,
    }
  })
}

export async function safeDisconnectWagmi(
  wagmiConfig: Pick<Config, 'state' | 'setState'>,
  disconnectFn: () => Promise<unknown>,
) {
  const targetUid = wagmiConfig.state.current
  const targetConnection = targetUid
    ? wagmiConfig.state.connections.get(targetUid)
    : undefined
  try {
    await disconnectFn()
  }
  catch (error) {
    // Extension ports (e.g. MetaMask) can disconnect before wallet_revokeSession runs,
    // leaving wagmi's local connection state dirty if the rejection propagates.
    // eslint-disable-next-line no-console
    console.warn('Failed to disconnect wallet cleanly', error)
    clearWagmiConnectionState(wagmiConfig, targetUid, targetConnection)
  }
}

export async function recoverMagicSession({
  wagmiConfig,
  currentConnection,
  disconnectFn,
  connectFn,
}: {
  wagmiConfig: Pick<Config, 'state' | 'setState'>
  currentConnection: Connection
  disconnectFn: () => Promise<unknown>
  connectFn: () => Promise<unknown>
}) {
  // A reconnect through the same connector reuses its UID,
  // so the connection object is what identifies the session being recovered.
  const { current, connections } = wagmiConfig.state
  if (!current || connections.get(current) !== currentConnection) {
    throw new Error('WALLET_CHANGED_DURING_REAUTH')
  }

  await safeDisconnectWagmi(wagmiConfig, disconnectFn)

  // Reconnect only into a fully idle store. A null `current` alone is not enough:
  // wagmi sets `connecting` before `current`, so another wallet may be mid-connection.
  const { current: currentAfterDisconnect, status } = wagmiConfig.state
  if (currentAfterDisconnect || status !== 'disconnected') {
    throw new Error('WALLET_CHANGED_DURING_REAUTH')
  }

  await connectFn()
}
