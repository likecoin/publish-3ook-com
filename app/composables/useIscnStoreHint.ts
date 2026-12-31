import type { StoreMetadataDriftField } from '~/utils/store-metadata-drift'

// The bookstore-listing counterpart of useISCNPrefilledHint, shared so a value
// filled in from the store reads the same in every field group.
export function useISCNStoreHint(fields: MaybeRefOrGetter<StoreMetadataDriftField[]>) {
  const { t: $t } = useI18n()
  return (field: StoreMetadataDriftField): string | undefined =>
    toValue(fields).includes(field) ? $t('iscn_form.from_store_data') : undefined
}
