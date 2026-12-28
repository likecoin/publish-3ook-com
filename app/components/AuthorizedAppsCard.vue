<template>
  <UCard :ui="{ header: 'px-4! py-3!', body: 'p-0! sm:p-0! divide-y-1 divide-(--ui-border)' }">
    <template #header>
      <div class="flex items-center gap-2 text-muted">
        <UIcon
          name="i-heroicons-cpu-chip"
          class="size-5 shrink-0"
        />
        <h2
          class="text-sm font-semibold"
          v-text="$t('authorized_apps.title')"
        />
      </div>
    </template>

    <UProgress
      v-if="isLoading"
      animation="carousel"
      class="px-4 py-3"
    />

    <div
      v-else-if="loadError"
      class="px-4 py-3"
    >
      <UAlert
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="soft"
        :title="loadError"
        :actions="[{
          label: $t('oauth_authorize.retry'),
          color: 'neutral',
          variant: 'solid',
          onClick: loadApps,
        }]"
      />
    </div>

    <p
      v-else-if="!apps.length"
      class="px-4 py-3 text-sm text-muted"
      v-text="$t('authorized_apps.empty')"
    />

    <template v-else>
      <div
        v-for="app in apps"
        :key="app.id"
        class="flex items-start justify-between gap-3 px-4 py-3"
      >
        <div class="min-w-0 space-y-1">
          <h3
            class="text-sm font-semibold text-highlighted break-words line-clamp-2"
            v-text="app.name"
          />
          <p
            class="text-sm break-all"
            v-text="$t('oauth_authorize.client_host', { host: app.host })"
          />
          <ul class="list-disc pl-4 text-sm text-muted">
            <li
              v-for="{ scope, labelKey } in app.scopes"
              :key="scope"
              class="break-words"
              v-text="labelKey ? $t(labelKey) : scope"
            />
          </ul>
          <div class="flex flex-wrap gap-x-3 text-xs text-muted">
            <span v-text="$t('authorized_apps.connected_at', { date: formatDate(app.createdAt) })" />
            <span
              v-text="app.lastUsedAt
                ? $t('authorized_apps.last_used_at', { date: formatDate(app.lastUsedAt) })
                : $t('authorized_apps.never_used')"
            />
          </div>
        </div>

        <UButton
          :label="$t('authorized_apps.revoke')"
          class="shrink-0"
          color="error"
          variant="outline"
          size="xs"
          :disabled="isRevoking"
          @click="openConfirm(app)"
        />
      </div>
    </template>

    <UModal
      v-model:open="isConfirmOpen"
      :title="$t('authorized_apps.revoke_confirm_title', { client: selectedApp?.name })"
      :dismissible="!isRevoking"
      :close="!isRevoking"
      :ui="{
        title: 'text-lg font-bold break-words line-clamp-2',
        body: 'space-y-4',
        footer: 'flex justify-end gap-3',
      }"
    >
      <template #body>
        <p v-text="$t('authorized_apps.revoke_confirm_description')" />
        <p
          class="text-sm text-muted break-all"
          v-text="$t('oauth_authorize.client_host', { host: selectedApp?.host })"
        />
        <UAlert
          v-if="revokeError"
          color="warning"
          variant="soft"
          :title="revokeError"
        />
      </template>

      <template #footer>
        <UButton
          :label="$t('common.cancel')"
          variant="outline"
          color="neutral"
          :disabled="isRevoking"
          @click="isConfirmOpen = false"
        />
        <UButton
          :label="$t('authorized_apps.revoke')"
          color="error"
          :loading="isRevoking"
          :disabled="isRevoking"
          @click="revoke"
        />
      </template>
    </UModal>
  </UCard>
</template>

<script setup lang="ts">
import { FetchError } from 'ofetch'
import { getApiEndpoints } from '~/constant/api'

const { t: $t, locale } = useI18n()

const apiFetch = useLikeCoApiFetch()
const endpoints = getApiEndpoints()
const bookstoreApiStore = useBookstoreApiStore()
const { wallet } = storeToRefs(bookstoreApiStore)
const { disconnect } = useWalletStore()
const { showSuccessToast } = useToastComposable()

const apps = ref<ConnectedApp[]>([])
const isLoading = ref(true)
const loadError = ref('')
const selectedApp = ref<ConnectedApp | null>(null)
const isConfirmOpen = ref(false)
const isRevoking = ref(false)
const revokeError = ref('')

const dateFormatter = computed(() => new Intl.DateTimeFormat(locale.value, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}))

function formatDate(timestamp: number) {
  return dateFormatter.value.format(timestamp)
}

// Returns the message to show, or nothing once the dead session has been dropped.
async function handleError(error: unknown, fallbackKey: string) {
  const status = error instanceof FetchError ? error.statusCode : undefined
  const state = getAuthorizeErrorState(status, getApiErrorCode(error))
  if (state === 'login_required') {
    bookstoreApiStore.clearSession()
    await disconnect()
    return ''
  }
  return $t(state === 'rate_limited' ? 'oauth_authorize.rate_limited' : fallbackKey)
}

async function loadApps() {
  const account = wallet.value
  if (!account) { return }
  isLoading.value = true
  loadError.value = ''
  try {
    const { grants } = await apiFetch<{ grants: OAuthGrant[] }>(endpoints.API_OAUTH_GRANTS)
    // The account may have changed while the request was in flight.
    if (account !== wallet.value) { return }
    apps.value = toConnectedApps(grants)
  }
  catch (error) {
    if (account !== wallet.value) { return }
    loadError.value = await handleError(error, 'authorized_apps.load_failed')
  }
  isLoading.value = false
}

function openConfirm(app: ConnectedApp) {
  selectedApp.value = app
  revokeError.value = ''
  isConfirmOpen.value = true
}

async function revoke() {
  const id = selectedApp.value?.id
  if (!id || isRevoking.value) { return }
  isRevoking.value = true
  revokeError.value = ''
  try {
    await apiFetch(`${endpoints.API_OAUTH_GRANTS}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    removeApp(id)
  }
  catch (error) {
    // Already revoked elsewhere, so the rest of the list may be stale too.
    if (error instanceof FetchError && error.statusCode === 404) {
      removeApp(id)
      loadApps()
    }
    else {
      revokeError.value = await handleError(error, 'authorized_apps.revoke_failed')
    }
  }
  isRevoking.value = false
}

function removeApp(id: string) {
  apps.value = apps.value.filter(app => app.id !== id)
  isConfirmOpen.value = false
  showSuccessToast($t('authorized_apps.revoked'))
}

watch(wallet, () => {
  apps.value = []
  isConfirmOpen.value = false
  loadApps()
})

onMounted(loadApps)
</script>
