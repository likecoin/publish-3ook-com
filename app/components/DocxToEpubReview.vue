<template>
  <div class="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg ring ring-default">
    <div class="min-w-0">
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.review_title')"
      />
      <p
        class="mt-1 text-xs text-muted"
        v-text="description"
      />
    </div>
    <UButton
      color="neutral"
      variant="outline"
      icon="i-heroicons-chat-bubble-left-ellipsis"
      :label="$t('docx_to_epub.review_title')"
      :disabled="disabled"
      @click="open"
    />

    <UModal
      v-model:open="isOpen"
      :title="$t('docx_to_epub.review_title')"
      :description="sentId ? undefined : description"
      :dismissible="false"
      :close="!isSending"
      :ui="{ title: 'text-lg font-bold', footer: 'flex sm:justify-end gap-3' }"
    >
      <template #body>
        <p
          v-if="sentId"
          class="flex items-start gap-2 text-sm"
          role="status"
        >
          <UIcon
            name="i-heroicons-check-circle"
            class="size-5 text-success shrink-0"
          />
          <span v-text="$t('docx_to_epub.review_sent', { id: sentId })" />
        </p>
        <div
          v-else
          class="flex flex-col gap-4"
        >
          <UFormField
            :label="$t('docx_to_epub.review_message_label')"
            required
          >
            <UTextarea
              v-model="message"
              :rows="5"
              :maxlength="REVIEW_MESSAGE_MAX"
              :placeholder="$t('docx_to_epub.review_message_placeholder')"
              :disabled="isSending"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="$t('docx_to_epub.review_email_label')"
            :error="email.trim() && !isEmail(email) ? $t('docx_to_epub.review_email_invalid') : undefined"
            required
          >
            <UInput
              v-model="email"
              type="email"
              autocomplete="email"
              :disabled="isSending"
              class="w-full"
            />
          </UFormField>

          <UCheckbox
            v-model="hasConsent"
            :label="$t('docx_to_epub.review_consent')"
            :disabled="isSending"
            required
          />
          <ul class="border border-default rounded-lg divide-y divide-default max-h-48 overflow-y-auto text-sm">
            <li
              v-for="(file, index) in files"
              :key="index"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span
                class="min-w-0 break-all"
                v-text="file.name"
              />
              <span
                class="shrink-0 text-xs text-muted"
                v-text="formatBytes(file.data.size)"
              />
            </li>
          </ul>

          <UAlert
            v-if="problem"
            color="error"
            variant="subtle"
            icon="i-heroicons-x-circle"
            :title="$t(`docx_to_epub.review_${problem}`)"
          />
          <UAlert
            v-if="failure"
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-circle"
            :title="$t(`docx_to_epub.review_failed_${failure}`)"
            :actions="failure === 'permission' ? [{
              label: $t('docx_to_epub.ai_permission_action'),
              color: 'neutral',
              variant: 'solid',
              loading: isAuthenticating,
              onClick: signInAgain,
            }] : []"
          />
          <UAlert
            v-if="isSignedInAgain"
            color="success"
            variant="subtle"
            icon="i-heroicons-check-circle"
            role="status"
            :title="$t('docx_to_epub.review_signed_in')"
          />
          <div
            v-if="isSending"
            class="flex flex-col gap-1"
          >
            <UProgress :model-value="percent" />
            <p
              class="text-xs text-muted"
              v-text="isFinishing ? $t('docx_to_epub.review_finishing') : $t('docx_to_epub.review_sending', { n: percent })"
            />
          </div>
        </div>
      </template>

      <template #footer>
        <UButton
          v-if="sentId"
          :label="$t('common.close')"
          @click="isOpen = false"
        />
        <template v-else>
          <UButton
            color="neutral"
            variant="outline"
            :label="isFinishing ? $t('common.close') : $t('common.cancel')"
            @click="leave"
          />
          <UButton
            :label="$t('docx_to_epub.review_send')"
            :loading="isSending"
            :disabled="!canSend"
            @click="send"
          />
        </template>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type { ReviewFile } from '~/utils/docxReview'
import { isEmail, REVIEW_MESSAGE_MAX, reviewProblem } from '~/utils/docxReview'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()
const userStore = useUserStore()

const { title, author, collect, isBroken } = defineProps<{
  title: string
  author: string
  /** Whether the conversion broke off, so that there may be no EPUB. */
  isBroken?: boolean
  /** Gives the files as they stand; the same array while nothing has changed. */
  collect: () => ReviewFile[]
  disabled?: boolean
}>()

const { isSending, isFinishing, percent, failure, sentId, submit, cancel, reset } = useDocxReview()

const description = computed(() => $t(`docx_to_epub.review_description${isBroken ? '_broken' : ''}`))

const isOpen = ref(false)
const files = shallowRef<ReviewFile[]>([])
const message = ref('')
const email = ref('')
const hasConsent = ref(false)
const isSignedInAgain = ref(false)
// Closed while the request was being handed in, so how that ended is still to be shown.
const isOutcomeUnseen = ref(false)

const problem = computed(() => reviewProblem(files.value))
const canSend = computed(() => (
  !isSending.value && !problem.value && hasConsent.value && !!message.value.trim() && isEmail(email.value)
))

async function open() {
  if (isOutcomeUnseen.value) {
    isOutcomeUnseen.value = false
    isOpen.value = true
    return
  }
  if (sentId.value) { message.value = '' }
  reset()
  isSignedInAgain.value = false
  // Consent is to the files listed, which may be others than last time.
  hasConsent.value = false
  files.value = collect()
  isOpen.value = true
  if (!email.value) {
    const profile = await userStore.lazyFetchBookUserProfile()
    email.value ||= profile?.notificationEmail ?? ''
  }
}

// Once the files are being handed in it is too late to cancel, but not to close the form.
function leave() {
  if (isSending.value && !isFinishing.value) {
    cancel()
    return
  }
  isOutcomeUnseen.value = isFinishing.value
  isOpen.value = false
}

async function send() {
  if (!isOpen.value || !canSend.value) { return }
  isSignedInAgain.value = false
  await submit(files.value, { title, author, email: email.value.trim(), message: message.value.trim() })
}

// Much may change while signing in, so sending is always asked for again.
async function signInAgain() {
  if (!await upgradeSessionPermissions() || failure.value !== 'permission') { return }
  reset()
  isSignedInAgain.value = true
}
</script>
