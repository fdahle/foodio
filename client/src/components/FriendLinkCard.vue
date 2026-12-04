<script setup>
import { ref } from 'vue'
import { api } from '../api.js'

// Your "add me as a friend" link (api/friends.js), as a link to send or a QR code to scan in person. Whoever
// opens it while logged in becomes your friend straight away, so it's hidden until asked for, and can be
// renewed (the old one stops working) or turned off.
const open = ref(false)
const url = ref(null)
const qr = ref(0)
const error = ref('')
const copied = ref(false)

async function run(fn) {
  error.value = ''
  try {
    url.value = (await fn()).url
    qr.value = Date.now()
  } catch (e) {
    error.value = e.message
  }
}
async function show() {
  open.value = true
  await run(async () => {
    const current = await api('/friend-link')
    return current.url ? current : api('/friend-link', { method: 'POST' })
  })
}
const renew = () => confirm('Make a new link? The current one (and its QR code) stops working.')
  && run(() => api('/friend-link', { method: 'POST' }))
const turnOff = () => run(() => api('/friend-link', { method: 'DELETE' })).then(() => (open.value = false))

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    prompt('Copy this:', url.value)
  }
}
const canShare = typeof navigator !== 'undefined' && !!navigator.share
const share = () => navigator.share({ title: 'Tasted', text: 'Add me as a friend on Tasted:', url: url.value }).catch(() => {})
</script>

<template>
  <div class="friend-link">
    <button v-if="!open" class="link" @click="show">Show my friend link or QR code</button>
    <template v-else>
      <p class="muted small">
        Anyone on Tasted who opens this link, or scans the code, becomes your friend straight away.
        Only share it with people you know.
      </p>
      <template v-if="url">
        <img :src="`/api/friend-link/qr.svg?${qr}`" alt="QR code of your friend link" class="qr" width="180" height="180" />
        <div class="row">
          <input :value="url" readonly class="grow mono" @focus="$event.target.select()" />
          <button class="btn small" @click="copy">{{ copied ? '✓ Copied' : 'Copy' }}</button>
          <button v-if="canShare" class="btn small" @click="share">Share</button>
        </div>
        <div class="row actions">
          <button class="link muted" @click="renew">New link</button>
          <button class="link muted" @click="turnOff">Turn off</button>
          <button class="link muted" @click="open = false">Hide</button>
        </div>
      </template>
      <p v-if="error" class="error">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.friend-link { margin-top: .6rem; display: flex; flex-direction: column; gap: .5rem; }
.friend-link > .link { align-self: flex-start; padding: 0; }
.small { font-size: .8rem; margin: 0; }
.qr { align-self: center; background: #fff; border-radius: .5rem; padding: .3rem; }
.mono { font-family: ui-monospace, monospace; font-size: .8rem; }
.actions { gap: .8rem; }
.actions .link { padding: 0; font-size: .85rem; }
</style>
