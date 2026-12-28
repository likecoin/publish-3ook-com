<template>
  <PageContainer>
    <PageHeader :title="$t('menu.user_settings')" />
    <PageBody :ui="{ base: 'max-w-3xl! mx-auto pl-6!' }">
      <template v-if="bookstoreApiStore.isAuthenticated">
        <AccountAvatarSection />

        <UAlert
          v-if="!canEditProfile"
          icon="i-heroicons-lock-closed"
          color="neutral"
          variant="soft"
          :title="$t('user_settings.profile_permission_title')"
          :description="$t('user_settings.profile_permission_description')"
          :actions="[{
            label: $t('user_settings.profile_permission_action'),
            color: 'neutral',
            variant: 'solid',
            loading: isRequestingPermission,
            onClick: handleAuthorizeClick,
          }]"
        />

        <AccountIdentityCard />

        <AccountPreferencesCard />

        <AccountStripeConnectCard />

        <AuthorizedAppsCard />
      </template>
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
const { t: $t } = useI18n()

const bookstoreApiStore = useBookstoreApiStore()
const userStore = useUserStore()
const { canEditProfile, isRequestingPermission, requestProfilePermission } = useProfilePermission()

// The username and display name can be changed on 3ook.com while this tab stays open.
onMounted(() => {
  userStore.fetchUserLikerInfo()
})

async function handleAuthorizeClick() {
  await requestProfilePermission()
}
</script>
