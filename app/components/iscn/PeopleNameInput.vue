<template>
  <!-- Free text with suggestions from books already on the store;
       picking one hands back what that book said about the person. -->
  <UInputMenu
    v-model="name"
    mode="autocomplete"
    :items="items"
    :placeholder="placeholder"
    :loading="isLoading"
    :content="{ hideWhenEmpty: true }"
    ignore-filter
  />
</template>

<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'

import type { BookPeopleSuggestion, BookPeopleType } from '~/composables/useBookPeopleSuggest'

const { type, placeholder = '' } = defineProps<{
  type: BookPeopleType
  placeholder?: string
}>()

const emit = defineEmits<{
  pick: [suggestion: BookPeopleSuggestion]
}>()

const name = defineModel<string>({ default: '' })

const suggestions = ref<BookPeopleSuggestion[]>([])
const isLoading = ref(false)
const items = computed(() => suggestions.value.map(suggestion => suggestion.name))

let latestQuery = ''

// In autocomplete mode the model is the typed text, so it doubles as the query.
watchDebounced(name, async (value) => {
  const q = value.trim()
  latestQuery = q
  // A name that matches a suggestion was just picked, not searched for.
  if (!q || suggestions.value.some(suggestion => suggestion.name === q)) {
    suggestions.value = []
    isLoading.value = false
    return
  }
  isLoading.value = true
  // Suggestions are a convenience; the field still takes whatever is typed.
  const list = await fetchBookPeopleSuggestions(type, q).catch(() => [])
  if (latestQuery !== q) { return }
  suggestions.value = list
  isLoading.value = false
}, { debounce: 250 })

watch(name, (value) => {
  const picked = suggestions.value.find(suggestion => suggestion.name === value)
  if (picked) { emit('pick', picked) }
})
</script>
