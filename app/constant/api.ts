export function getApiEndpoints() {
  const { LIKE_CO_API } = useRuntimeConfig().public

  return {
    API_POST_OAUTH_AUTHORIZE_PREVIEW: `${LIKE_CO_API}/oauth/authorize/preview`,
    API_POST_OAUTH_AUTHORIZE_APPROVE: `${LIKE_CO_API}/oauth/authorize/approve`,
    API_POST_OAUTH_AUTHORIZE_DENY: `${LIKE_CO_API}/oauth/authorize/deny`,
    API_OAUTH_GRANTS: `${LIKE_CO_API}/oauth/grants`,
    API_POST_ARWEAVE_V2_ESTIMATE: `${LIKE_CO_API}/arweave/v2/estimate`,
    API_GET_ARWEAVE_V2_LINK: `${LIKE_CO_API}/arweave/v2/link`,
    API_GET_ARWEAVE_V2_CONTENT: `${LIKE_CO_API}/arweave/v2/content`,
    API_POST_ARWEAVE_V2_GCS_UPLOAD_INIT: `${LIKE_CO_API}/arweave/v2/gcs/upload_init`,
    API_POST_ARWEAVE_V2_GCS_FINALIZE: `${LIKE_CO_API}/arweave/v2/gcs/finalize`,
    API_POST_ARWEAVE_V2_GCS_ARWEAVE: `${LIKE_CO_API}/arweave/v2/gcs/arweave`,
  }
}
