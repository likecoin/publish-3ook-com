<template>
  <div class="flex flex-col gap-3">
    <UAlert
      v-if="orders"
      color="warning"
      variant="subtle"
      icon="i-heroicons-arrows-up-down"
      :title="$t('indd_to_epub.files_orders_title')"
      :ui="{ title: 'text-highlighted', description: 'text-default' }"
      role="status"
    >
      <template #description>
        <div class="flex flex-col gap-2">
          <div
            v-for="kind in (['pdf', 'name'] as const)"
            :key="kind"
            class="flex flex-wrap items-center gap-2"
          >
            <UButton
              :label="$t(`indd_to_epub.files_order_${kind}`)"
              :disabled="disabled"
              :data-sentry-element="`order-${kind}`"
              :color="orders.chosen === kind ? 'primary' : 'neutral'"
              :variant="orders.chosen === kind ? 'solid' : 'outline'"
              :icon="orders.chosen === kind ? 'i-heroicons-check' : undefined"
              :aria-pressed="orders.chosen === kind"
              size="xs"
              @click="putInOrder(kind)"
            />
            <span
              class="min-w-0 break-words"
              v-text="orders[kind].join(' → ')"
            />
          </div>
          <p v-text="$t(`indd_to_epub.files_order_now_${orders.chosen ?? 'own'}`)" />
        </div>
      </template>
    </UAlert>

    <div
      v-for="question in questions"
      :key="question.key"
      class="flex flex-col gap-2 rounded-md bg-elevated/50 p-3"
    >
      <p
        class="text-sm break-words"
        v-text="wordsOf(question)"
      />
      <ul
        v-if="question.pages.length"
        class="flex flex-wrap gap-2"
      >
        <li
          v-for="page in question.pages.slice(0, SHOWN_MAX)"
          :key="page"
          class="flex flex-col items-center gap-1 text-xs text-muted"
        >
          <canvas
            :ref="canvas => draw(canvas as HTMLCanvasElement | null, page)"
            class="h-28 min-w-12 ring ring-default bg-white"
            :aria-label="$t('indd_to_epub.files_page', { page })"
            role="img"
          />
          <span v-text="page" />
        </li>
      </ul>
      <p
        v-if="question.pages.length > SHOWN_MAX"
        class="text-xs text-muted"
        v-text="$t('indd_to_epub.files_spare_first', { n: SHOWN_MAX })"
      />
      <UCheckbox
        :model-value="answered.has(question.key)"
        :label="$t(question.kind === 'missing' || question.kind === 'unsure' ? 'indd_to_epub.files_missing_yes' : 'indd_to_epub.files_spare_yes')"
        :disabled="disabled"
        :data-sentry-element="`answer-${question.kind}`"
        @update:model-value="answer(question.key, $event === true)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PageQuestion } from '~/composables/useWholePdf'
import { pageList } from '~/utils/inddLeftOut'

const { files, disabled } = defineProps<{ files: ReturnType<typeof useInddFiles>, disabled?: boolean }>()
const { orders, questions, answered, answer, putInOrder, drawPage } = files
const { t: $t } = useI18n()

const SHOWN_MAX = 12
const HEIGHT = 224
const separator = computed(() => $t('docx_to_epub.list_separator'))

function wordsOf({ kind, pages, name, blanks, missing }: PageQuestion): string {
  if (!missing) {
    const said = $t(`indd_to_epub.files_spare_${kind}`, { pages: pageList(pages, separator.value), name })
    return blanks ? said + $t('indd_to_epub.files_spare_blank', { n: blanks }) : said
  }
  const { count, pictured } = missing
  const own = missing.pages.join(separator.value)
  return [
    // Where the pages beside them have no number, only how many are missing is known.
    count === missing.pages.length ? $t('indd_to_epub.files_missing', { name: missing.name, pages: own }) : $t('indd_to_epub.files_missing_among', { name: missing.name, pages: own, n: count }),
    pictured.length ? $t('indd_to_epub.files_missing_pictured', { pages: pictured.join(separator.value) }) : '',
    $t('indd_to_epub.files_missing_unmarked'),
  ].join('')
}

const drawn = new WeakMap<HTMLCanvasElement, number>()
/** Kept as the pages told of change with each range, and drawn one at a time so that those gone are passed over. */
const images = new Map<number, ImageData>()
let last = Promise.resolve()
function draw(canvas: HTMLCanvasElement | null, page: number) {
  if (!canvas || drawn.get(canvas) === page) { return }
  drawn.set(canvas, page)
  last = last.then(() => drawOn(canvas, page))
}
async function drawOn(canvas: HTMLCanvasElement, page: number) {
  if (!canvas.isConnected) { return }
  try {
    const image = images.get(page) ?? await drawPage(page, HEIGHT)
    if (!image) { return }
    images.set(page, image)
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d')!.putImageData(image, 0, 0)
  }
  catch { /* The number of the page stands below it. */ }
}
</script>
