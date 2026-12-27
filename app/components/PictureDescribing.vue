<template>
  <section class="flex flex-col gap-3">
    <PictureAiAlert
      :failure="failure"
      :is-stoppable="isStoppable"
      :running="$t('indd_to_epub.describe_running')"
      :disabled="disabled"
      @stop="stop"
      @retry="emit('describe')"
    >
      <UAlert
        v-if="title"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-photo"
        :title="title"
        :description="description"
        :actions="actions"
        :ui="{ title: 'text-highlighted', description: 'text-default whitespace-pre-line' }"
      />
    </PictureAiAlert>

    <details
      class="rounded-lg ring ring-default p-4"
      @toggle="isOpen ||= ($event.target as HTMLDetailsElement).open"
    >
      <summary
        class="cursor-pointer text-sm font-medium"
        v-text="$t(pictures.length ? 'indd_to_epub.describe_list' : 'indd_to_epub.describe_list_captioned', { n: rows.length })"
      />
      <p
        v-if="pictures.length"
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
            :src="urls.get(row.id)?.url"
            alt=""
            loading="lazy"
            class="size-16 shrink-0 object-contain bg-white rounded ring ring-default"
          >
          <UFormField
            :label="row.label"
            class="grow min-w-0 px-1"
          >
            <p
              v-if="'caption' in row.picture"
              class="text-sm"
            >
              {{ row.picture.caption }}
              <span
                class="text-xs text-muted"
                v-text="$t('indd_to_epub.describe_captioned')"
              />
            </p>
            <UInput
              v-else
              :model-value="textOf(row.picture)"
              :placeholder="$t('indd_to_epub.describe_plain')"
              :disabled="disabled"
              class="w-full"
              @update:model-value="type(row.picture, String($event))"
            />
          </UFormField>
        </li>
      </ul>
    </details>
    <UButton
      v-if="isDirty || (isUnbuilt && !isStoppable)"
      class="self-start"
      :label="$t('indd_to_epub.describe_apply')"
      :disabled="disabled"
      @click="emit('apply')"
    />
  </section>
</template>

<script setup lang="ts">
import type { PagesOfFiles } from '~/utils/inddFiles'
import { nameFilePages } from '~/utils/inddFiles'
import { PICTURE_PAGES_MAX, minutesForPages } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { describing, places, disabled } = defineProps<{ describing: ReturnType<typeof usePictureDescribing>, places: PagesOfFiles, disabled?: boolean }>()
const emit = defineEmits<{ describe: [], apply: [] }>()
const { pictures, captioned, plain, pending, beyond, unanswered, untold, written, sent, failure, isStoppable, isDirty, isUnbuilt, stop, textOf, type } = describing

const listedPictures = computed(() => [...pictures.value, ...captioned.value].sort((a, b) => a.number - b.number))
const rows = computed(() => listedPictures.value.map(picture => ({ id: picture.id, picture, label: nameFilePages($t('indd_to_epub.describe_label', { page: picture.number }), places) })))
/** The pictures to show, made once the list is opened; one that stays the same keeps its own through another build. */
const isOpen = ref(false)
const urls = shallowRef(new Map<string, { url: string, data: Uint8Array }>())
watch([listedPictures, isOpen], () => {
  if (!isOpen.value) { return }
  const before = new Map(urls.value)
  urls.value = new Map(listedPictures.value.map(({ id, image: { data, mediaType } }) => {
    const own = before.get(id)
    if (own?.data === data) {
      before.delete(id)
      return [id, own]
    }
    return [id, { data, url: URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mediaType })) }]
  }))
  for (const { url } of before.values()) { URL.revokeObjectURL(url) }
})
onScopeDispose(() => { for (const { url } of urls.value.values()) { URL.revokeObjectURL(url) } })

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
  written.value.length && plain.value.length > untold.value.length && $t('indd_to_epub.describe_title', { n: plain.value.length }),
  pending.value.length && $t('indd_to_epub.describe_description', { pages: pending.value.length, minutes: minutesForPages(pending.value.length) }),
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
</script>
