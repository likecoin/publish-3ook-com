<template>
  <PageContainer>
    <PageHeader :title="$t('indd_to_idml.page_title')" />

    <PageBody>
      <UAlert
        color="neutral"
        variant="subtle"
        icon="i-heroicons-information-circle"
      >
        <template #description>
          <ul class="list-disc pl-4 space-y-1">
            <li v-text="$t('indd_to_idml.note_local')" />
            <li v-text="$t('indd_to_idml.note_links')" />
            <li v-text="$t('indd_to_idml.note_endnotes')" />
          </ul>
        </template>
      </UAlert>

      <form
        :class="[
          'flex w-full flex-col items-center justify-between',
          'border border-dashed border-default rounded-[12px]',
          'text-muted cursor-pointer hover:bg-muted',
          items.length ? 'p-[16px]' : 'p-[28px]',
          isDragging ? 'bg-default' : 'bg-transparent',
        ]"
        @drop.prevent="onDrop"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @click="openFilePicker"
      >
        <UIcon
          name="i-heroicons-folder-arrow-down"
          class="w-5 h-5"
        />
        <p
          class="text-muted my-[16px]"
          v-text="$t('indd_to_idml.drop_hint')"
        />
        <UButton
          type="button"
          variant="subtle"
          :label="$t('common.select_file')"
        />
        <input
          ref="fileInput"
          type="file"
          multiple
          class="hidden"
          :accept="INDD_ACCEPT_ATTRIBUTE"
          @change="onSelect"
        >
      </form>

      <template v-if="items.length">
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-trash"
            :label="$t('indd_to_idml.clear')"
            @click="clear"
          />
          <UButton
            icon="i-heroicons-archive-box-arrow-down"
            :label="$t('indd_to_idml.download_all')"
            :disabled="!doneItems.length"
            :loading="isZipping"
            @click="downloadAll"
          />
        </div>

        <ul class="flex flex-col divide-y divide-default border border-default rounded-[12px]">
          <li
            v-for="item in items"
            :key="item.id"
            class="flex flex-col gap-2 p-3"
          >
            <div class="flex items-center gap-3">
              <div class="flex-1 min-w-0">
                <p
                  class="font-medium truncate"
                  v-text="item.file.name"
                />
                <p
                  class="text-xs text-muted"
                  v-text="formatBytes(item.file.size)"
                />
              </div>
              <UBadge
                :color="STATUS_COLORS[item.status]"
                variant="subtle"
                :label="$t(`indd_to_idml.status_${item.status}`)"
              />
              <UButton
                v-if="item.status === 'done'"
                variant="ghost"
                icon="i-heroicons-arrow-down-tray"
                :aria-label="$t('indd_to_idml.download')"
                @click="downloadItem(item)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                icon="i-heroicons-x-mark"
                :aria-label="$t('indd_to_idml.remove')"
                :disabled="item.status === 'converting'"
                @click="removeItem(item.id)"
              />
            </div>
            <p
              v-if="item.errorReason"
              class="text-sm text-error"
              v-text="$t(`indd_to_idml.error_${item.errorReason}`)"
            />
            <ul
              v-if="item.warningGroups.length"
              class="text-sm text-warning list-disc pl-4 space-y-1"
            >
              <li
                v-for="group in item.warningGroups"
                :key="group.kind"
                v-text="$t(`indd_to_idml.warning_${group.kind}`, group.count)"
              />
            </ul>
            <UCollapsible v-if="item.details.length">
              <UButton
                color="neutral"
                variant="link"
                size="xs"
                trailing-icon="i-heroicons-chevron-down"
                class="p-0"
                :label="$t('indd_to_idml.details')"
              />
              <template #content>
                <ul class="mt-1 text-xs text-muted font-mono space-y-1 max-h-60 overflow-y-auto">
                  <li
                    v-for="(detail, index) in item.details"
                    :key="index"
                    v-text="detail"
                  />
                </ul>
              </template>
            </UCollapsible>
          </li>
        </ul>
      </template>
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
import type { InddItem, InddItemStatus } from '~/composables/useInddConvert'

const { t: $t } = useI18n()
const { showInfoToast, showErrorToast } = useToastComposable()
const { items, addFiles, removeItem, clear } = useInddConvert()

useSeoMeta({
  title: () => $t('indd_to_idml.page_title'),
  ogTitle: () => $t('indd_to_idml.page_title'),
})

const STATUS_COLORS: Record<InddItemStatus, 'neutral' | 'info' | 'success' | 'error'> = {
  queued: 'neutral',
  converting: 'info',
  done: 'success',
  failed: 'error',
}

const fileInput = ref<HTMLInputElement>()
const isDragging = ref(false)
const isZipping = ref(false)

const doneItems = computed(() => items.value.filter(item => item.status === 'done'))

function openFilePicker() {
  fileInput.value?.click()
}

function enqueue(files: File[]) {
  const rejected = addFiles(files)
  if (rejected) {
    showInfoToast($t('indd_to_idml.rejected_files', rejected))
  }
}

function onDrop(event: DragEvent) {
  isDragging.value = false
  enqueue(Array.from(event.dataTransfer?.files ?? []))
}

function onSelect(event: Event) {
  const input = event.target as HTMLInputElement
  enqueue(Array.from(input.files ?? []))
  input.value = ''
}

async function downloadItem(item: InddItem) {
  if (!item.idml) return
  const { saveAs } = await import('file-saver')
  saveAs(item.idml, item.idmlName)
}

async function downloadAll() {
  isZipping.value = true
  try {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const names = dedupeFileNames(doneItems.value.map(item => item.idmlName))
    doneItems.value.forEach((item, index) => zip.file(names[index]!, item.idml!))
    // IDML is already a zip, so storing beats recompressing.
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
    const { saveAs } = await import('file-saver')
    saveAs(blob, 'idml.zip')
  }
  catch (error) {
    showErrorToast(error)
  }
  finally {
    isZipping.value = false
  }
}
</script>
