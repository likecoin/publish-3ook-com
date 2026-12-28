<template>
  <PageContainer>
    <PageHeader :title="$t('oauth_authorize.title')" />
    <PageBody :ui="{ base: 'max-w-xl! mx-auto pl-6!' }">
      <UProgress
        v-if="view === 'loading'"
        animation="carousel"
      />

      <UAlert
        v-else-if="view === 'framed' || view === 'unknown_scope'"
        icon="i-heroicons-shield-exclamation"
        color="error"
        variant="soft"
        :title="$t(`oauth_authorize.${view}`)"
      />

      <UAlert
        v-else-if="view === 'invalid_request'"
        icon="i-heroicons-exclamation-triangle"
        color="error"
        variant="soft"
        :title="$t('oauth_authorize.invalid_title')"
        :description="$t('oauth_authorize.invalid_description')"
      />

      <UCard v-else-if="view === 'sign_in'">
        <div class="flex flex-col items-center gap-4 text-center">
          <p v-text="$t('oauth_authorize.sign_in_prompt')" />
          <UButton
            :label="$t('auth.signin')"
            size="lg"
            @click="bookstoreApiStore.openLoginPanel()"
          />
        </div>
      </UCard>

      <UAlert
        v-else-if="view === 'not_enabled'"
        icon="i-heroicons-lock-closed"
        color="neutral"
        variant="soft"
        :title="$t('oauth_authorize.not_enabled')"
        :description="wallet"
      />

      <UAlert
        v-else-if="view === 'error'"
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="soft"
        :title="errorMessage"
        :actions="[{
          label: $t('oauth_authorize.retry'),
          color: 'neutral',
          variant: 'solid',
          onClick: loadPreview,
        }]"
      />

      <UCard v-else-if="preview">
        <div class="space-y-6">
          <div class="space-y-2">
            <h2
              class="text-sm text-muted"
              v-text="$t('oauth_authorize.request_heading')"
            />
            <div>
              <!-- The client picks its own name, so it is clamped to keep the verified host in view. -->
              <p
                class="text-lg font-bold break-words line-clamp-2"
                v-text="getClientDisplayName(preview.clientName, preview.clientHost)"
              />
              <p
                class="text-sm font-medium text-default break-all"
                v-text="$t('oauth_authorize.verified_domain', { host: preview.clientHost })"
              />
            </div>
            <p
              v-if="authorizeRequest && isLoopbackRedirectUri(authorizeRequest.redirectUri)"
              class="text-sm"
              v-text="$t('oauth_authorize.loopback_notice')"
            />
          </div>

          <div class="space-y-2">
            <h3
              class="text-sm font-semibold"
              v-text="$t('oauth_authorize.permissions_heading')"
            />
            <ul class="space-y-2">
              <li
                v-for="scope in preview.scopes"
                :key="scope"
                class="flex items-start gap-2"
              >
                <UIcon
                  name="i-heroicons-check-circle"
                  class="shrink-0 size-5 text-primary"
                />
                <span v-text="$t(SCOPE_I18N_KEYS[scope]!)" />
              </li>
            </ul>
          </div>

          <UAlert
            icon="i-heroicons-shield-check"
            color="neutral"
            variant="soft"
            :description="$t('oauth_authorize.read_only_notice')"
          />

          <div>
            <h3
              class="text-sm font-semibold"
              v-text="$t('oauth_authorize.account_heading')"
            />
            <p
              v-if="userLikerInfo?.displayName"
              v-text="userLikerInfo.displayName"
            />
            <p
              class="text-sm text-muted font-mono break-all"
              v-text="wallet"
            />
          </div>

          <UAlert
            v-if="errorState"
            color="warning"
            variant="soft"
            :title="errorMessage"
          />

          <div class="flex justify-end gap-2">
            <UButton
              :label="$t('oauth_authorize.deny')"
              color="neutral"
              variant="ghost"
              :loading="pendingDecision === 'deny'"
              :disabled="!!pendingDecision"
              @click="decide('deny')"
            />
            <UButton
              :label="$t('oauth_authorize.approve')"
              :loading="pendingDecision === 'approve'"
              :disabled="!!pendingDecision"
              @click="decide('approve')"
            />
          </div>
        </div>
      </UCard>
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
import { getApiEndpoints } from '~/constant/api'

interface AuthorizePreview {
  clientName: string
  clientHost: string
  scopes: string[]
}

type Decision = 'approve' | 'deny'

// Signing in happens on this page, so the authorization query is never lost.
definePageMeta({ requiresAuth: false })

const { t: $t } = useI18n()
const route = useRoute()
const apiFetch = useLikeCoApiFetch()
const endpoints = getApiEndpoints()
const bookstoreApiStore = useBookstoreApiStore()
const { isAuthenticated, isRestoringSession, wallet } = storeToRefs(bookstoreApiStore)
const { userLikerInfo } = storeToRefs(useUserStore())
const { resolveOAuthErrorState } = useOAuthErrorState()

useSeoMeta({
  title: () => $t('oauth_authorize.title'),
})

const preview = ref<AuthorizePreview | null>(null)
const errorState = ref<AuthorizeErrorState | null>(null)
const pendingDecision = ref<Decision | null>(null)
const isPageFramed = ref(false)

const authorizeRequest = computed(() => parseAuthorizeQuery(route.query))

// Changes whenever the request or the granting account does, voiding what was previewed.
const previewKey = computed(() => {
  if (!isAuthenticated.value || !authorizeRequest.value) { return '' }
  return JSON.stringify([wallet.value, authorizeRequest.value])
})

const view = computed(() => {
  if (isPageFramed.value) { return 'framed' }
  // The session check comes first, since the prerendered page has no query to parse.
  if (!isAuthenticated.value && isRestoringSession.value) { return 'loading' }
  if (!authorizeRequest.value || errorState.value === 'invalid_request') { return 'invalid_request' }
  if (!isAuthenticated.value) { return 'sign_in' }
  if (errorState.value === 'not_enabled') { return 'not_enabled' }
  if (preview.value) { return hasOnlyKnownScopes(preview.value.scopes) ? 'consent' : 'unknown_scope' }
  return errorState.value ? 'error' : 'loading'
})

const errorMessage = computed(() => errorState.value === 'rate_limited'
  ? $t('oauth_authorize.rate_limited')
  : $t('oauth_authorize.failed'))

async function handleError(error: unknown) {
  const state = await resolveOAuthErrorState(error)
  if (state === 'login_required') { return }
  if (state === 'invalid_request' || state === 'not_enabled') {
    preview.value = null
  }
  errorState.value = state
}

async function loadPreview() {
  const key = previewKey.value
  const request = authorizeRequest.value
  if (!key || !request) { return }
  errorState.value = null
  try {
    const data = await apiFetch<AuthorizePreview>(endpoints.API_POST_OAUTH_AUTHORIZE_PREVIEW, {
      method: 'POST',
      body: {
        client_id: request.clientId,
        redirect_uri: request.redirectUri,
        scope: request.scope,
        resource: request.resource,
      },
    })
    if (key === previewKey.value) {
      preview.value = data
    }
  }
  catch (error) {
    if (key === previewKey.value) {
      await handleError(error)
    }
  }
}

// The API builds the whole redirect URL, so it is followed as is and never assembled here.
async function decide(decision: Decision) {
  const key = previewKey.value
  const request = authorizeRequest.value
  if (!key || !request || pendingDecision.value) { return }
  pendingDecision.value = decision
  errorState.value = null
  const body = {
    client_id: request.clientId,
    redirect_uri: request.redirectUri,
    state: request.state,
  }
  try {
    const response = await apiFetch<{ redirectTo?: unknown }>(
      decision === 'approve'
        ? endpoints.API_POST_OAUTH_AUTHORIZE_APPROVE
        : endpoints.API_POST_OAUTH_AUTHORIZE_DENY,
      {
        method: 'POST',
        body: decision === 'approve'
          ? {
              ...body,
              scope: request.scope,
              resource: request.resource,
              code_challenge: request.codeChallenge,
              code_challenge_method: request.codeChallengeMethod,
            }
          : body,
      },
    )
    // The account may have changed while the request was in flight.
    if (key === previewKey.value) {
      if (isSafeRedirectUrl(response?.redirectTo)) {
        // The buttons stay disabled while the browser leaves the page.
        window.location.assign(response.redirectTo)
        return
      }
      preview.value = null
      errorState.value = 'failed'
    }
  }
  catch (error) {
    if (key === previewKey.value) {
      await handleError(error)
    }
  }
  // Released only once this request settles, so two decisions are never outstanding.
  pendingDecision.value = null
}

onMounted(() => {
  isPageFramed.value = isFramed(window)
  if (isPageFramed.value) { return }
  watch(previewKey, () => {
    preview.value = null
    errorState.value = null
    loadPreview()
  }, { immediate: true })
})
</script>
