<template>
  <!-- One line whatever the length, so rows of people stay the same height;
       the text itself is written in the dialog. -->
  <div>
    <UInput
      :model-value="summary"
      :placeholder="placeholder"
      class="w-full"
      :aria-label="title"
      :ui="{ base: 'cursor-pointer truncate' }"
      trailing-icon="i-heroicons-pencil-square"
      readonly
      @click="openEditor"
      @keydown.enter.prevent="openEditor"
    />
    <UModal
      v-model:open="isOpen"
      :title="title"
      :ui="{
        title: 'text-lg font-bold',
        footer: 'flex justify-end gap-3',
      }"
    >
      <template #body>
        <UTextarea
          v-model="draft"
          class="w-full"
          :placeholder="placeholder"
          :aria-label="title"
          :rows="6"
          :maxrows="12"
          autofocus
          autoresize
        />
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('common.cancel')"
          @click="isOpen = false"
        />
        <UButton
          :label="$t('common.confirm')"
          @click="confirm"
        />
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
const { t: $t } = useI18n()

const { title, placeholder = '' } = defineProps<{
  title: string
  placeholder?: string
}>()

const model = defineModel<string>({ default: '' })

const isOpen = ref(false)
const draft = ref('')

const summary = computed(() => model.value.replace(/\s+/g, ' ').trim())

function openEditor() {
  draft.value = model.value
  isOpen.value = true
}

function confirm() {
  model.value = draft.value.trim()
  isOpen.value = false
}
</script>
