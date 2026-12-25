<template>
  <!-- One list for everyone credited: an author is a contributor whose role
  is「作者」, so a second author and a translator are added the same way. -->
  <div class="flex w-full flex-col gap-3">
    <div
      v-for="(row, index) of rows"
      :key="index"
      class="grid w-full grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2"
    >
      <UFormField
        :name="index === 0 ? 'author.name' : undefined"
        :label="index === 0 ? $t('iscn_form.contributors') : undefined"
        :help="index === 0 ? prefilledHint('author.name') : undefined"
        :required="index === 0"
        class="text-left"
      >
        <div class="flex items-center gap-2">
          <UInput
            :model-value="row.name"
            class="min-w-0 flex-1"
            :placeholder="row.role === BOOK_AUTHOR_ROLE
              ? $t('iscn_form.enter_author_name')
              : $t('iscn_form.contributor_name_placeholder')"
            @update:model-value="updateRow(index, { name: $event })"
          />
          <USelect
            :model-value="row.role"
            :items="roleItems"
            class="w-24 shrink-0 sm:w-28"
            :aria-label="$t('iscn_form.contributor_role')"
            @update:model-value="updateRow(index, { role: $event })"
          />
          <UButton
            icon="i-heroicons-x-mark"
            color="neutral"
            variant="ghost"
            :aria-label="$t('iscn_form.remove_contributor')"
            :disabled="rows.length === 1 && !row.name && !row.description"
            @click="removeRow(index)"
          />
        </div>
      </UFormField>

      <UFormField :label="index === 0 ? $t('iscn_form.contributor_description') : undefined">
        <UTextarea
          :model-value="row.description"
          class="w-full"
          :placeholder="$t('iscn_form.enter_contributor_description')"
          :aria-label="$t('iscn_form.contributor_description')"
          autoresize
          @update:model-value="updateRow(index, { description: $event })"
        />
      </UFormField>
    </div>
    <div>
      <UButton
        icon="i-heroicons-plus"
        variant="soft"
        :label="$t('iscn_form.add_contributor')"
        :disabled="!canAddRow"
        @click="addRow"
      />
    </div>
  </div>

  <!-- Publisher Info -->
  <div class="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
    <UFormField
      :label="$t('form.publisher')"
      class="text-left"
    >
      <UInput
        v-model="formData.publisher.name"
        :placeholder="$t('form.enter_publisher_name')"
      />
    </UFormField>

    <UFormField :label="$t('iscn_form.publisher_description')">
      <UTextarea
        v-model="formData.publisher.description"
        :placeholder="$t('iscn_form.enter_publisher_description')"
        autoresize
      />
    </UFormField>
  </div>
</template>

<script setup lang="ts">
import type { ISCNFormData } from '~/types'
import type { ISCNPrefillableField } from '~/types/iscn'
import type { BookContributor } from '~/utils/bookContributor'
import { BOOK_AUTHOR_ROLE, BOOK_CONTRIBUTOR_ROLES } from '~/utils/bookContributor'

const { t: $t } = useI18n()

const { prefilledFields = [] } = defineProps<{
  prefilledFields?: ISCNPrefillableField[]
}>()

const formData = defineModel<ISCNFormData>({ required: true })

const prefilledHint = useIscnPrefilledHint(() => prefilledFields)

const roleItems = computed<{ value: string, label: string }[]>(() => BOOK_CONTRIBUTOR_ROLES.map(role => ({
  value: role,
  label: $t(`iscn_form.contributor_role_${role}`),
})))

// A form that predates the list, or was filled from a file, has `author` alone.
const rows = computed<BookContributor[]>(() => {
  if (formData.value.contributors.length) { return formData.value.contributors }
  const resolved = resolveBookContributors(formData.value)
  return resolved.length ? resolved : [{ name: '', role: BOOK_AUTHOR_ROLE, description: '' }]
})

const canAddRow = computed(() => !!rows.value.at(-1)?.name.trim())

// `author` is rewritten too, so a list emptied on purpose does not fall back
// to the author it started from.
function setContributors(next: BookContributor[]) {
  formData.value.contributors = next
  formData.value.author = {
    ...formData.value.author,
    ...resolveBookAuthorSummary({ contributors: next, language: formData.value.language }),
  }
}

function updateRow(index: number, patch: Partial<BookContributor>) {
  setContributors(rows.value.map((row, i) => (i === index ? { ...row, ...patch } : row)))
}

function addRow() {
  setContributors([...rows.value, { name: '', role: BOOK_AUTHOR_ROLE, description: '' }])
}

function removeRow(index: number) {
  setContributors(rows.value.filter((_row, i) => i !== index))
}
</script>
