import type { OrderData, BookListingItem } from '~/utils/api'

export interface ReaderData {
  readerEmail: string
  readerWallet?: string
  firstPurchaseTime: string
  lastPurchaseTime: string
  lifetimeValue: number
  hasMessage: boolean
  purchasedBooks: Record<string, boolean>
  [key: string]: string | number | boolean | Record<string, boolean> | undefined
}

export interface BookInfo {
  name: string
  classId: string
}

// Order statuses that represent a real, paid sale and should count toward a
// reader's lifetime value. Mirrors the "paid" states surfaced in
// my-books/status/[classId].vue. Anything else (e.g. unpaid/abandoned orders
// or refunds) is excluded.
const PAID_ORDER_STATUSES = new Set(['paid', 'pendingNFT', 'completed'])

export const useOrdersStore = defineStore('orders', () => {
  const bookstoreAPIStore = useBookstoreAPIStore()
  const { isAuthenticated } = storeToRefs(bookstoreAPIStore)

  const booksInfo = ref<Record<string, BookInfo>>({})
  const allOrders = ref<(OrderData & { classId: string })[]>([])
  const isLoading = ref(false)
  const error = ref('')

  watch(isAuthenticated, () => {
    if (isAuthenticated.value) {
      lazyFetchReaders()
    }
    else {
      clearCache()
    }
  })

  const ordersByClassIdMap = computed(() => {
    const map = new Map<string, (OrderData & { classId: string })[]>()
    allOrders.value.forEach((order) => {
      const classId = order.classId
      if (!map.has(classId)) {
        map.set(classId, [])
      }
      map.get(classId)!.push(order)
    })
    return map
  })

  const readers = computed(() => {
    const uniqueClassIds = Object.keys(booksInfo.value)
    if (uniqueClassIds.length === 0 || allOrders.value.length === 0) {
      return []
    }

    const readersMap = new Map<string, ReaderData>()
    // A reader's orders can span wallets: legacy `like1` claims,
    // plus EVM ones made after they migrated.
    // Pick the best address separately so the row shows where the books live.
    const walletChoiceMap = new Map<string, { wallet: string, isEvm: boolean, time: number }>()

    allOrders.value.forEach((order) => {
      const readerEmail = order.email
      if (!readerEmail) { return }
      if (!PAID_ORDER_STATUSES.has(order.status)) { return }

      const purchaseTime = new Date(order.timestamp).toISOString()
      const amount = (order.price || 0) * (order.quantity || 1)
      const hasMessage = !!(order.message && order.message.trim())
      const wallet = order.wallet

      // Gift orders record the recipient's wallet against the buyer's email,
      // so they can't speak for this reader's own address.
      if (wallet && !order.giftInfo) {
        const isEVM = wallet.startsWith('0x')
        const time = order.timestamp
        const chosen = walletChoiceMap.get(readerEmail)
        // An EVM address always wins; between two of a kind, the later one does.
        if (!chosen || (isEVM === chosen.isEvm ? time > chosen.time : isEVM)) {
          walletChoiceMap.set(readerEmail, { wallet, isEvm: isEVM, time })
        }
      }

      if (readersMap.has(readerEmail)) {
        const existing = readersMap.get(readerEmail)
        if (!existing) { return }

        if (new Date(purchaseTime) < new Date(existing.firstPurchaseTime)) {
          existing.firstPurchaseTime = purchaseTime
        }
        if (new Date(purchaseTime) > new Date(existing.lastPurchaseTime)) {
          existing.lastPurchaseTime = purchaseTime
        }

        existing.lifetimeValue += amount

        if (hasMessage) {
          existing.hasMessage = true
        }

        existing.purchasedBooks[order.classId] = true
      }
      else {
        const purchasedBooks: Record<string, boolean> = {}
        uniqueClassIds.forEach((classId) => {
          purchasedBooks[classId] = false
        })
        purchasedBooks[order.classId] = true

        readersMap.set(readerEmail, {
          readerEmail,
          firstPurchaseTime: purchaseTime,
          lastPurchaseTime: purchaseTime,
          lifetimeValue: amount,
          hasMessage,
          purchasedBooks,
        })
      }
    })

    return Array.from(readersMap.values()).map((reader) => {
      const bookSortFields: Record<string, number> = {}
      uniqueClassIds.forEach((classId) => {
        bookSortFields[`book_${classId}`] = reader.purchasedBooks[classId] ? 1 : 0
      })

      return {
        ...reader,
        readerWallet: walletChoiceMap.get(reader.readerEmail)?.wallet,
        ...bookSortFields,
      }
    })
  })

  async function fetchOrdersByClassId(classIds: string[]) {
    const orders: (OrderData & { classId: string })[] = []

    for (const classId of classIds) {
      try {
        const ordersData = await fetchBookOrders(classId)
        const classOrders = ordersData?.orders || []
        if (classOrders.length > 0) {
          orders.push(...classOrders.map(order => ({ ...order, classId })))
        }
      }
      catch (err) {
        console.error(`Failed to fetch orders for classId ${classId}:`, err)
      }
    }

    allOrders.value = orders
    return orders
  }

  async function lazyFetchOrdersByClassId(classIds: string[], force = false) {
    if (!force && allOrders.value.length > 0) {
      const fetchedClassIds = new Set(allOrders.value.map(order => order.classId))
      const hasAllClassIds = classIds.every(id => fetchedClassIds.has(id))
      if (hasAllClassIds) {
        return allOrders.value
      }
    }
    return await fetchOrdersByClassId(classIds)
  }

  async function fetchReaders(force = false) {
    if (!force && readers.value.length > 0) {
      return
    }

    try {
      isLoading.value = true
      error.value = ''

      await bookstoreAPIStore.fetchBookListing()
      await bookstoreAPIStore.fetchModeratedBookList()

      // A merch buyer has nothing to read, so merch orders stay off this page.
      const allClassIds = [...bookstoreAPIStore.listingList, ...bookstoreAPIStore.moderatedBookList]
        .filter((book: BookListingItem) => book.productType !== 'merch')
        .map((book: BookListingItem) => book.classId)

      const uniqueClassIds = [...new Set(allClassIds)]

      if (uniqueClassIds.length === 0) {
        booksInfo.value = {}
        return
      }

      const tempBooksInfo: Record<string, BookInfo> = {}

      bookstoreAPIStore.listingList.forEach((book: BookListingItem) => {
        if (uniqueClassIds.includes(book.classId)) {
          tempBooksInfo[book.classId] = {
            name: book.name || book.classId,
            classId: book.classId,
          }
        }
      })

      bookstoreAPIStore.moderatedBookList.forEach((book) => {
        if (uniqueClassIds.includes(book.classId)) {
          tempBooksInfo[book.classId] = {
            name: book.name || book.classId,
            classId: book.classId,
          }
        }
      })

      booksInfo.value = tempBooksInfo

      await lazyFetchOrdersByClassId(uniqueClassIds, force)
    }
    catch (err) {
      error.value = (err as Error).message || 'Failed to load readers data'
      throw err
    }
    finally {
      isLoading.value = false
    }
  }

  async function lazyFetchReaders() {
    if (readers.value.length > 0) {
      return readers.value
    }
    await fetchReaders()
    return readers.value
  }

  function clearError() {
    error.value = ''
  }

  function clearCache() {
    allOrders.value = []
    booksInfo.value = {}
  }

  // Orders are exposed behind `readonly()`, so optimistic status flips have to
  // go through the store rather than the caller's own copy.
  function findOrder(classId: string, orderId: string) {
    return allOrders.value.find(o => o.classId === classId && o.id === orderId)
  }

  function setOrderStatus(classId: string, orderId: string, status: OrderData['status']) {
    const order = findOrder(classId, orderId)
    if (!order) {
      return
    }
    order.status = status
  }

  // Status and tracking number land together, so a shipped row shows the number
  // the dialog just submitted rather than waiting for a refetch.
  function setOrderShipped(classId: string, orderId: string, trackingNumber: string) {
    const order = findOrder(classId, orderId)
    if (!order) {
      return
    }
    order.status = 'shipped'
    order.trackingNumber = trackingNumber
  }

  return {
    readers,
    booksInfo: readonly(booksInfo),
    allOrders: readonly(allOrders),
    ordersByClassIdMap: readonly(ordersByClassIdMap),
    isLoading: readonly(isLoading),
    error: readonly(error),

    fetchReaders,
    lazyFetchReaders,
    fetchOrdersByClassId,
    lazyFetchOrdersByClassId,
    clearError,
    clearCache,
    setOrderStatus,
    setOrderShipped,
  }
})
