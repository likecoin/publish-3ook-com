<template>
  <!-- One list for everyone credited: an author is a contributor whose role
  is「作者」, so a second author and a translator are added the same way. -->
  <UFormField
    name="author.name"
    :label="$t('iscn_form.contributors')"
    :help="prefilledHint('author.name')"
    class="w-full text-left"
    required
  >
    <div class="flex flex-col items-start gap-3">
      <!-- Role first and remove last on every width;
           on a phone the bio drops to its own line under the name. -->
      <div
        v-for="(row, index) of rows"
        :key="index"
        class="grid w-full grid-cols-[auto_1fr_auto] items-center gap-2 sm:grid-cols-[auto_1fr_1fr_auto]"
      >
        <USelect
          :model-value="row.role"
          :items="roleItems"
          class="w-24 sm:w-28"
          :aria-label="$t('iscn_form.contributor_role')"
          @update:model-value="updateRow(index, { role: $event })"
        />
        <IscnPeopleNameInput
          :model-value="row.name"
          type="author"
          class="min-w-0"
          :placeholder="row.role === BOOK_AUTHOR_ROLE
            ? $t('iscn_form.enter_author_name')
            : $t('iscn_form.contributor_name_placeholder')"
          @update:model-value="updateRow(index, { name: $event })"
          @pick="fillRowDescription(index, $event.description)"
        />
        <IscnDescriptionField
          :model-value="row.description"
          class="order-last col-span-full sm:order-none sm:col-span-1"
          :title="$t('iscn_form.contributor_description')"
          :placeholder="$t('iscn_form.enter_contributor_description')"
          @update:model-value="updateRow(index, { description: $event })"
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
      <UButton
        icon="i-heroicons-plus"
        variant="soft"
        :label="$t('iscn_form.add_contributor')"
        :disabled="!canAddRow"
        @click="addRow"
      />
    </div>
  </UFormField>

  <!-- Publisher Info -->
  <div class="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
    <UFormField
      :label="$t('form.publisher')"
      class="text-left"
    >
      <IscnPeopleNameInput
        v-model="formData.publisher.name"
        type="publisher"
        class="w-full"
        :placeholder="$t('form.enter_publisher_name')"
        @pick="fillPublisherDescription($event.description)"
      />
    </UFormField>

    <UFormField :label="$t('iscn_form.publisher_description')">
      <IscnDescriptionField
        v-model="formData.publisher.description"
        :title="$t('iscn_form.publisher_description')"
        :placeholder="$t('iscn_form.enter_publisher_description')"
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

// A picked suggestion fills an empty description only: what was already written stays.
function fillRowDescription(index: number, description: string) {
  if (description && !rows.value[index]?.description) { updateRow(index, { description }) }
}

function fillPublisherDescription(description: string) {
  if (description && !formData.value.publisher.description) {
    formData.value.publisher.description = description
  }
}

function addRow() {
  setContributors([...rows.value, { name: '', role: BOOK_AUTHOR_ROLE, description: '' }])
}

function removeRow(index: number) {
  setContributors(rows.value.filter((_row, i) => i !== index))
}
</script>
