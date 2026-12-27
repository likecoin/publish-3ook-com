/** The store fields that error reports carry, by store id; any other field is left out. */
const REPORTED_FIELDS: Record<string, string[]> = {
  'book-api': ['isShowLoginPanel', 'isRestoringSession'],
  'orders': ['isLoading'],
  'user': ['isFetchingUserLikerInfo'],
  'wallet': ['isLoginLoading'],
}

export function pickReportedState(states: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(REPORTED_FIELDS)
      .filter(([id]) => states[id])
      .map(([id, fields]) => {
        const state = states[id] as Record<string, unknown>
        return [id, Object.fromEntries(fields.map(field => [field, state[field]]))]
      }),
  )
}
