<template>
  <section class="flex flex-col gap-3">
    <UAlert
      v-if="isStoppable"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-photo"
      :title="$t('indd_to_epub.describe_running')"
      :actions="[{ label: $t('indd_to_epub.judge_stop'), color: 'neutral', variant: 'outline', icon: 'i-heroicons-stop', onClick: stop }]"
    />
    <UAlert
      v-else-if="failure === 'permission'"
      color="warning"
      variant="subtle"
      icon="i-heroicons-lock-closed"
      :title="$t('docx_to_epub.ai_permission')"
      :actions="[{ label: $t('docx_to_epub.ai_permission_action'), color: 'neutral', variant: 'solid', loading: isAuthenticating, disabled, onClick: upgradeAndRetry }]"
    />
    <UAlert
      v-else-if="failure === 'wallet'"
      color="warning"
      variant="subtle"
      icon="i-heroicons-lock-closed"
      :title="$t('docx_to_epub.review_failed_wallet')"
    />
    <UAlert
      v-else-if="title"
      :color="pending.length ? 'primary' : 'neutral'"
      variant="subtle"
      icon="i-heroicons-photo"
      :title="title"
      :description="description"
      :actions="actions"
      :ui="{ description: 'whitespace-pre-line' }"
    />

    <details class="rounded-lg ring ring-default p-4">
      <summary
        class="cursor-pointer text-sm font-medium"
        v-text="$t('indd_to_epub.describe_list', { n: pictures.length })"
      />
      <p
        class="mt-2 text-xs text-muted"
        v-text="$t('indd_to_epub.describe_list_hint')"
      />
      <ul class="mt-3 flex flex-col gap-3 max-h-96 overflow-y-auto">
        <li
          v-for="row in rows"
          :key="row.id"
          class="flex items-center gap-3"
        >
          <img
            :src="row.url"
            alt=""
            loading="lazy"
            class="size-16 shrink-0 object-contain bg-white rounded ring ring-default"
          >
          <UFormField
            :label="row.label"
            class="grow min-w-0 px-1"
          >
            <UInput
              :model-value="drafts[row.id] ?? row.description"
              :placeholder="$t('indd_to_epub.describe_plain')"
              :disabled="disabled"
              class="w-full"
              @update:model-value="drafts = { ...drafts, [row.id]: String($event) }"
            />
          </UFormField>
        </li>
      </ul>
    </details>
    <UButton
      v-if="isDirty"
      class="self-start"
      :label="$t('indd_to_epub.describe_apply')"
      :disabled="disabled"
      @click="emit('apply')"
    />
  </section>
</template>

<script setup lang="ts">
import { minutesToDescribe } from '~/utils/inddDescriptions'
import type { PagesOfFiles } from '~/utils/inddFiles'
import { nameFilePages } from '~/utils/inddFiles'
import { PICTURE_PAGES_MAX } from '~/utils/inddToEpub'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const { describing, places, disabled } = defineProps<{ describing: ReturnType<typeof usePictureDescribing>, places: PagesOfFiles, disabled?: boolean }>()
const emit = defineEmits<{ describe: [], apply: [] }>()
const { pictures, plain, pending, beyond, unanswered, untold, written, sent, failure, isStoppable, drafts, isDirty, stop } = describing

const rows = shallowRef<{ id: string, url: string, label: string, description: string }[]>([])
function release() {
  for (const { url } of rows.value) { URL.revokeObjectURL(url) }
}
watch(pictures, (next) => {
  release()
  rows.value = next.map(({ id, number, description, image: { data, mediaType } }) => ({
    id, description,
    label: nameFilePages($t('indd_to_epub.describe_label', { page: number }), places),
    url: URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mediaType })),
  }))
}, { immediate: true })
onScopeDispose(release)

const isStarted = computed(() => sent.value > 0)
const title = computed(() => {
  if (failure.value === 'quota') { return $t('docx_to_epub.ai_quota') }
  if (failure.value === 'unavailable') { return $t('indd_to_epub.describe_unavailable') }
  if (written.value.length) { return $t('indd_to_epub.describe_done', { n: written.value.length }) }
  return plain.value.length ? $t('indd_to_epub.describe_title', { n: plain.value.length }) : ''
})
const listed = (numbers: number[]) => numbers.join($t('docx_to_epub.list_separator'))
const description = computed(() => [
  $t('indd_to_epub.describe_use'),
  written.value.length && plain.value.length && $t('indd_to_epub.describe_title', { n: plain.value.length }),
  pending.value.length && $t('indd_to_epub.describe_description', { pages: pending.value.length, minutes: minutesToDescribe(pending.value.length) }),
  untold.value.length && $t('indd_to_epub.describe_untold', { n: untold.value.length }),
  unanswered.value.length && $t('indd_to_epub.describe_unanswered', { pages: listed(unanswered.value) }),
  beyond.value.length && $t('indd_to_epub.describe_beyond', { n: PICTURE_PAGES_MAX, pages: listed(beyond.value) }),
].filter(line => !!line).map(line => nameFilePages(line as string, places)).join('\n'))
const actions = computed(() => pending.value.length
  ? [{
      color: 'primary' as const, variant: 'solid' as const, disabled,
      label: isStarted.value ? $t('indd_to_epub.describe_rest', { n: pending.value.length }) : $t('indd_to_epub.describe_start'),
      onClick: () => { emit('describe') },
    }]
  : [])

async function upgradeAndRetry() {
  if (await upgradeSessionPermissions()) { emit('describe') }
}
</script>
