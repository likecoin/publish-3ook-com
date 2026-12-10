import { disconnect } from '@wagmi/vue/actions'
import type { Connector } from '@wagmi/core'
import type { Magic } from 'magic-sdk'

let pendingSessionCheck: Promise<void> | null = null

export class MagicSessionExpiredError extends Error {}

export async function isMagicSessionAlive(connector: Connector) {
  if (!('getMagic' in connector)) { return false }
  try {
    const magic = await (connector as unknown as { getMagic: () => Promise<Magic> }).getMagic()
    return await magic.user.isLoggedIn()
  }
  catch {
    return false
  }
}

export function useMagicSession() {
  const { $wagmiConfig } = useNuxtApp()
  const bookstoreApiStore = useBookstoreApiStore()
  const { t: $t } = useI18n()

  // The Magic connector only takes an email from the login panel, so a lapsed
  // session cannot be renewed in place; send the user back to log in.
  async function expireMagicSession() {
    await disconnect($wagmiConfig).catch(() => {})
    bookstoreApiStore.clearSession()
    bookstoreApiStore.openLoginPanel()
    return new MagicSessionExpiredError($t('auth_state.session_expired'))
  }

  async function doEnsureMagicSession() {
    const currentKey = $wagmiConfig.state.current
    const connector = currentKey
      ? $wagmiConfig.state.connections.get(currentKey)?.connector
      : undefined
    if (!connector || connector.id !== 'magic') { return }

    if (!(await isMagicSessionAlive(connector))) {
      throw await expireMagicSession()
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

  return { ensureMagicSession, expireMagicSession }
}
