import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const {
  NODE_ENV,
  SENTRY_ORG,
  SENTRY_PROJECT,
  SENTRY_AUTH_TOKEN,
  GA_TRACKING_ID,
  POSTHOG_PUBLIC_KEY,
  POSTHOG_HOST,
} = process.env

const isDevelopment = NODE_ENV === 'development'

const pdfjsPackage = createRequire(import.meta.url).resolve('pdfjs-dist/package.json')
const { version: pdfjsVersion } = createRequire(import.meta.url)(pdfjsPackage) as { version: string }

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({

  modules: [
    '@sentry/nuxt/module',
    '@pinia/nuxt',
    '@nuxt/eslint',
    '@nuxt/ui',
    'nuxt-security',
    '@nuxt/scripts',
    '@nuxtjs/i18n',
  ],

  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    layoutTransition: { name: 'page', mode: 'out-in' },
  },
  css: [
    '@/assets/styles/global.css',
  ],

  runtimeConfig: {
    public: {
      scripts: {
        intercom: {
          app_id: '',
        },
      },
      IS_MAINTENANCE: process.env.IS_MAINTENANCE,
      IS_TESTNET: process.env.IS_TESTNET === 'TRUE',

      SITE_URL: process.env.SITE_URL,

      CHAIN_EXPLORER_URL: process.env.CHAIN_EXPLORER_URL,
      OPENSEA_URL: process.env.OPENSEA_URL,
      NFT_ITEM_URL: process.env.NFT_ITEM_URL,

      LIKE_EVM_NFT_TARGET_ADDRESS: process.env.LIKE_EVM_NFT_TARGET_ADDRESS,

      MAGIC_LINK_API_KEY: process.env.MAGIC_LINK_API_KEY,
      MAGIC_LINK_CUSTOM_LOGO_URL: process.env.MAGIC_LINK_CUSTOM_LOGO_URL,
      WALLET_CONNECT_PROJECT_ID: process.env.WALLET_CONNECT_PROJECT_ID,
      ALCHEMY_GAS_POLICY_ID: process.env.ALCHEMY_GAS_POLICY_ID,
      CUSTOM_RPC_URL: process.env.CUSTOM_RPC_URL,

      LIKE_NFT_CONTRACT_ADDRESS: process.env.LIKE_NFT_CONTRACT_ADDRESS as `0x${string}`,

      LIKE_CO_API: process.env.LIKE_CO_API,
      LIKE_CO_STATIC_ENDPOINT: process.env.LIKE_CO_STATIC_ENDPOINT,

      ARWEAVE_ENDPOINT: process.env.ARWEAVE_ENDPOINT,
      // DRM-free ebooks upload to GCS first, then the server makes the Arweave
      // copy (ADR 0001 Phase 3 amendment). A separate flag from the protected
      // tier so the two roll out — and roll back — independently.
      LIKECOIN_V3_BOOK_MIGRATION_SITE_URL: process.env.LIKECOIN_V3_BOOK_MIGRATION_SITE_URL,
      BOOK3_URL: process.env.BOOK3_URL,
      // Handing files over for a manual check needs a bucket on the API's side.
      IS_DOCX_REVIEW_ENABLED: process.env.IS_DOCX_REVIEW_ENABLED === 'TRUE',
    },
  },

  sourcemap: { client: 'hidden' },

  experimental: {
    clientNodeCompat: true,
  },

  compatibilityDate: '2026-05-14',

  nitro: {
    // What pdf.js loads as it reads, each folder with its licences; `getPdfDocument` asks for them by version.
    publicAssets: ['cmaps', 'iccs', 'standard_fonts', 'wasm'].map(folder => ({
      dir: join(dirname(pdfjsPackage), folder),
      baseURL: `/pdfjs/${pdfjsVersion}/${folder}`,
      maxAge: 60 * 60 * 24 * 365,
    })),
  },

  vite: {
    define: {
      global: 'globalThis',
      __SENTRY_DEBUG__: false,
      __SENTRY_TRACING__: false,
    },
    optimizeDeps: {
      include: ['eventemitter3'],
    },
  },

  eslint: {
    config: {
      stylistic: true,
    },
  },

  i18n: {
    locales: [
      {
        code: 'en',
        name: 'English',
        language: 'en-US',
        file: 'en.json',
      },
      {
        code: 'zh',
        name: '繁體中文',
        language: 'zh-TW',
        file: 'zh-TW.json',
      },
    ],
    defaultLocale: 'zh',
  },

  scripts: {
    privacy: false,
    registry: {
      intercom: true,
      googleAnalytics: {
        bundle: false,
        proxy: false,
        id: GA_TRACKING_ID || 'placeholder_id_to_avoid_nuxt_module_error',
        trigger: 'onNuxtReady',
      },
      posthog: {
        apiKey: POSTHOG_PUBLIC_KEY || 'placeholder_key_to_avoid_nuxt_module_error',
        apiHost: POSTHOG_HOST,
        trigger: 'onNuxtReady',
        config: {
          person_profiles: 'identified_only',
        },
      },
    },
  },

  security: {
    headers: {
      crossOriginEmbedderPolicy: 'unsafe-none',
      crossOriginOpenerPolicy: 'same-origin-allow-popups',
      contentSecurityPolicy: {
        'script-src': [
          '\'self\'', // Fallback value, will be ignored by most modern browsers (level 3)
          'https:', // Fallback value, will be ignored by most modern browsers (level 3)
          '\'unsafe-inline\'', // Fallback value, will be ignored by almost any browser (level 2)
          '\'strict-dynamic\'', // Strict CSP via 'strict-dynamic', supported by most modern browsers (level 3)
          '\'nonce-{{nonce}}\'', // Enables CSP nonce support for scripts in SSR mode, supported by almost any browser (level 2)
          '\'wasm-unsafe-eval\'',
        ],
        'worker-src': ['\'self\'', 'blob:'],
        'img-src': ['\'self\'', 'data:', '*', 'blob:'],
        'base-uri': ['\'self\''],
        // NOTE: Resolve Safari force HTTPS in development
        'upgrade-insecure-requests': !isDevelopment,
      },
    },
    removeLoggers: false,
  },
  sentry: {
    sourceMapsUploadOptions: SENTRY_AUTH_TOKEN
      ? {
          org: SENTRY_ORG,
          project: SENTRY_PROJECT,
          authToken: SENTRY_AUTH_TOKEN,
        }
      : undefined,
  },
})
