<template>
  <div class="p-6 pt-8 rounded-[20px] bg-white shadow-[0_4px_4px_0_rgba(0,0,0,0.02)]">
    <div class="flex flex-col items-center">
      <AppLogo />
      <h2
        class="mt-[48px] text-theme-500 text-2xl font-bold"
        v-text="$t('login_panel_title')"
      />
    </div>
    <form
      class="mt-6 flex flex-col gap-2"
      @submit.prevent="handleConnect('magic', normalizedEmail)"
    >
      <UInput
        v-model="emailInput"
        type="email"
        name="email"
        autocomplete="email"
        autocapitalize="off"
        :placeholder="$t('login_panel_email_placeholder')"
        size="lg"
      />
      <UButton
        type="submit"
        icon="i-material-symbols-mail-outline-rounded"
        size="lg"
        block
        color="neutral"
        variant="solid"
        :disabled="!isEmailValid"
      >
        <span
          class="grow mr-[28px]"
          v-text="$t('login_panel_continue_with_email')"
        />
      </UButton>
    </form>

    <template v-if="othersConnectors.length">
      <USeparator
        class="my-4"
        :label="$t('login_panel_or_separator')"
        :ui="{ label: 'text-neutral-400' }"
      />

      <ul class="flex flex-col gap-2">
        <li
          v-for="connector in othersConnectors"
          :key="connector.id"
          type="button"
        >
          <UButton
            color="neutral"
            variant="soft"
            size="lg"
            block
            class="border border-neutral-300"
            @click="handleConnect(connector.id)"
          >
            <template #leading>
              <LoginConnectorIcon
                class="w-5 h-5"
                :connector-id="connector.id"
                :alt="connector.name"
              />
            </template>
            <span
              class="grow mr-[28px]"
              v-text="connector.name"
            />
          </UButton>
        </li>
      </ul>
    </template>

    <UAlert
      v-if="error"
      class="mt-4"
      :description="error?.message"
      variant="subtle"
    />
  </div>
</template>

<script setup lang="ts">
import { useConnect } from '@wagmi/vue'

const emit = defineEmits<{ connect: [connectorId: string, email?: string] }>()

const { t: $t } = useI18n()
const { connectors, error } = useConnect()

const emailInput = ref('')
const normalizedEmail = computed(() => emailInput.value.trim().toLowerCase())
const isEmailValid = computed(() => verifyEmail(normalizedEmail.value))

const othersConnectors = computed(() => connectors.filter(c => !['magic', 'injected'].includes(c.id)))

function handleConnect(connectorId: string, email?: string) {
  if (connectorId === 'magic' && !isEmailValid.value) { return }
  useLogEvent('login_panel_connect', { method: connectorId })
  emit('connect', connectorId, email)
}
</script>
