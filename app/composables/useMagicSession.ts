import { connect, disconnect } from '@wagmi/vue/actions'
import type { Magic } from 'magic-sdk'
import { recoverMagicSession } from '~/utils/wagmi/disconnect'

let pendingSessionCheck: Promise<void> | null = null

export function useMagicSession() {
  const { $wagmiConfig } = useNuxtApp()

  async function doEnsureMagicSession() {
    const currentKey = $wagmiConfig.state.current
    const currentConnection = currentKey
      ? $wagmiConfig.state.connections.get(currentKey)
      : undefined
    if (!currentConnection) { return }
    const { connector } = currentConnection
    if (connector.id !== 'magic' || !('getMagic' in connector)) { return }

    let needsReauth = false
    try {
      const magic = await (connector as unknown as { getMagic: () => Promise<Magic> }).getMagic()
      needsReauth = !(await magic.user.isLoggedIn())
    }
    catch {
      needsReauth = true
    }

    if (needsReauth) {
      await recoverMagicSession({
        wagmiConfig: $wagmiConfig,
        currentConnection,
        disconnectFn: () => disconnect($wagmiConfig, { connector }),
        connectFn: () => connect($wagmiConfig, { connector, chainId: $wagmiConfig.chains[0].id }),
      })
    }
  }

  function ensureMagicSession() {
    if (pendingSessionCheck) {
      return pendingSessionCheck
    }
    pendingSessionCheck = doEnsureMagicSession().finally(() => {
      pendingSessionCheck = null
    })
    return pendingSessionCheck
  }

  return { ensureMagicSession }
}
