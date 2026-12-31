import test from 'node:test'
import assert from 'node:assert/strict'
import { FetchError } from 'ofetch'
import { setupOf, setUpNuxt } from './helpers/nuxt.mjs'
import { getApiErrorCode } from '../app/utils/apiError.ts'

/** What the API was asked, and how it and the sign-in answer. */
let asked = []
let reply
let signIn
setUpNuxt({
  globals: {
    useI18n: () => ({ t: key => key }),
    useUserStore: () => ({ lazyFetchBookUserProfile: async () => ({ notificationEmail: 'writer@example.com' }) }),
    useAuth: () => ({ isAuthenticating: ref(false), upgradeSessionPermissions: () => signIn.promise }),
    useLikeCoApiFetch: () => async (url, options) => {
      asked.push(url)
      return reply(options)
    },
    useDocxReview: () => useDocxReview(),
    getApiErrorCode,
  },
})
const { useDocxReview } = await import('~/composables/useDocxReview')
const refusal = (statusCode, data) => () => { throw Object.assign(new FetchError('refused'), { statusCode, data }) }

/** A form filled in and sent, whose login the API has refused, with the sign-in begun. */
async function refusedForm(refused = refusal(403, 'INSUFFICIENT_PERMISSION')) {
  asked = []
  reply = refused
  signIn = Promise.withResolvers()
  const files = [{ kind: 'docx', name: 'made-up.docx', data: new Blob(['x']) }, { kind: 'details', name: 'made-up.json', data: new Blob(['{}']) }]
  const form = await setupOf('components/DocxToEpubReview.vue', { title: '書', author: '甲', collect: () => files })
  await form.state.open()
  Object.assign(form.state, { message: '請看第一章', hasConsent: true })
  await form.state.send()
  assert.equal(asked.length, 1)
  assert.equal(form.state.failure, 'permission')
  return form
}
/** Ends the sign-in, and gives whatever follows it time to run. */
async function endSignIn(signing, isSignedIn = true) {
  signIn.resolve(isSignedIn)
  await signing
  await new Promise(resolve => setTimeout(resolve, 5))
}

for (const [name, change] of [
  ['nothing is changed', () => {}],
  ['the form is closed', ({ state }) => { state.isOpen = false }],
  ['consent is taken back', ({ state }) => { state.hasConsent = false }],
  ['the page is left', ({ stop }) => stop()],
  ['the form is closed and opened anew', async ({ state }) => {
    state.isOpen = false
    await state.open()
  }],
]) {
  test(`signing in sends nothing by itself where ${name} meanwhile`, async () => {
    const form = await refusedForm()
    const signing = form.state.signInAgain()
    await change(form)
    await endSignIn(signing)
    assert.equal(asked.length, 1)
    form.stop()
  })
}

test('what was filled in is sent once after signing in, when that is asked for again', async () => {
  const { state, stop } = await refusedForm()
  await endSignIn(state.signInAgain())
  assert.deepEqual([state.failure, state.isSignedInAgain, state.canSend], [null, true, true])
  reply = refusal(429, 'DAILY_QUOTA_EXCEEDED')
  await state.send()
  assert.equal(asked.length, 2)
  assert.deepEqual([state.failure, state.isSignedInAgain], ['quota', false])
  stop()
})

test('nothing is sent from a form that is closed or has no consent', async () => {
  const { state, stop } = await refusedForm()
  state.hasConsent = false
  await state.send()
  Object.assign(state, { hasConsent: true, isOpen: false })
  await state.send()
  assert.equal(asked.length, 1)
  stop()
})

test('a sign-in that fails leaves the offer to sign in', async () => {
  const { state, stop } = await refusedForm()
  await endSignIn(state.signInAgain(), false)
  assert.deepEqual([state.failure, state.isSignedInAgain], ['permission', false])
  stop()
})

test('a login that has expired is offered to be signed in again', async () => {
  const { stop } = await refusedForm(refusal(401, 'TOKEN_EXPIRED'))
  stop()
})

test('signing in leaves what a send made meanwhile came to', async () => {
  const { state, stop } = await refusedForm()
  const signing = state.signInAgain()
  reply = refusal(429, 'DAILY_QUOTA_EXCEEDED')
  await state.send()
  await endSignIn(signing)
  assert.deepEqual([state.failure, state.isSignedInAgain, asked.length], ['quota', false, 2])
  stop()
})

test('cancelling while the request is handed in says that it may be sent, and sending again asks after the same one', async () => {
  const { state, stop } = await refusedForm()
  reply = ({ signal }) => (asked.at(-1).endsWith('/complete')
    ? new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)) })
    : { id: 'A1', uploadUrls: [] })
  // With no file there is nothing to upload first.
  state.files = []
  const sending = state.send()
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(state.isFinishing, true)
  state.cancel()
  await sending
  assert.deepEqual([state.isOpen, state.isSending, state.failure], [true, false, 'unsure'])
  asked = []
  reply = () => ({})
  await state.send()
  assert.deepEqual([asked, state.sentId], [['/likernft/book/docx/review/A1/complete'], 'A1'])
  stop()
})
