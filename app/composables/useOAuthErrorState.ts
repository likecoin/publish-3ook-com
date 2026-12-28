import { FetchError } from 'ofetch'

export function useOAuthErrorState() {
  const bookstoreApiStore = useBookstoreApiStore()
  const { disconnect } = useWalletStore()

  // A dead session is dropped before returning, so `login_required` leaves nothing to show.
  async function resolveOAuthErrorState(error: unknown) {
    const status = error instanceof FetchError ? error.statusCode : undefined
    const state = getAuthorizeErrorState(status, getApiErrorCode(error))
    if (state === 'login_required') {
      bookstoreApiStore.clearSession()
      await disconnect()
    }
    return state
  }

  return { resolveOAuthErrorState }
}
