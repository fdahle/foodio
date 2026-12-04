<script setup>
import { ref, watch, onMounted } from 'vue'
import { api } from '../api.js'
import Avatar from './Avatar.vue'

// Settings → You: what friends see (display name, a dish as picture) and an optional email for password resets
// (api/account.js). A new email is only saved once it's confirmed through the link sent to it.
const profile = ref(null)
const error = ref('')
const saved = ref('')
const name = ref('')
const email = ref('')
const editingEmail = ref(false)

onMounted(async () => {
  try {
    profile.value = await api('/profile')
    name.value = profile.value.displayName || ''
  } catch (e) {
    error.value = e.message
  }
})

async function save(body, what) {
  error.value = ''
  saved.value = ''
  try {
    profile.value = { ...profile.value, ...(await api('/profile', { method: 'PUT', body })) }
    saved.value = what
    setTimeout(() => saved.value === what && (saved.value = ''), 1500)
  } catch (e) {
    error.value = e.message
  }
}
const saveName = () => {
  const n = name.value.trim()
  if (n !== (profile.value.displayName || '')) save({ displayName: n || null }, 'name')
}

// Picture: search any dish; without a search, your favourites are offered.
const picking = ref(false)
const query = ref('')
const results = ref([])
let timer
let seq = 0 // only the newest search shows, even if an older one answers later
watch(query, q => {
  clearTimeout(timer)
  const mine = ++seq
  timer = setTimeout(async () => {
    const found = q.trim().length >= 2
      ? (await api(`/search?q=${encodeURIComponent(q.trim())}`).catch(() => ({ results: [] }))).results.slice(0, 12)
      : await api('/favorites').then(f => f.slice(0, 12)).catch(() => [])
    if (mine === seq) results.value = found
  }, q ? 250 : 0)
})
function openPicker() {
  picking.value = true
  query.value = ''
  api('/favorites').then(f => (results.value = f.slice(0, 12))).catch(() => {})
}
async function pick(d) {
  await save({ avatarDishId: d?.id ?? null }, 'picture')
  picking.value = false
}

async function saveEmail(value) {
  error.value = ''
  try {
    profile.value = { ...profile.value, ...(await api('/profile/email', { method: 'PUT', body: { email: value } })) }
    editingEmail.value = false
    email.value = ''
  } catch (e) {
    error.value = e.message
  }
}
// A confirmation that's waiting: send the link again (at most once a minute), or cancel it.
const resent = ref(false)
async function resend() {
  await saveEmail(profile.value.pendingEmail)
  if (!error.value) {
    resent.value = true
    setTimeout(() => (resent.value = false), 3000)
  }
}
async function cancelPending() {
  error.value = ''
  try {
    profile.value = { ...profile.value, ...(await api('/profile/email/pending', { method: 'DELETE' })) }
  } catch (e) {
    error.value = e.message
  }
}
const removeEmail = () => confirm('Remove your email? Then you can’t reset a forgotten password yourself.') && saveEmail('')
</script>

<template>
  <section v-if="profile" class="card stack">
    <h3>You</h3>
    <div class="row who">
      <Avatar :avatar="profile.avatar" :name="profile.displayName || profile.username" size="4rem" />
      <div class="grow">
        <b>{{ profile.displayName || profile.username }}</b>
        <span class="muted block">@{{ profile.username }}<template v-if="profile.avatar"> · {{ profile.avatar.name }}</template></span>
        <div class="row actions">
          <button class="btn small" @click="picking ? (picking = false) : openPicker()">{{ profile.avatar ? 'Change picture' : 'Choose a dish as picture' }}</button>
          <button v-if="profile.avatar" class="link muted" @click="pick(null)">Remove</button>
          <span v-if="saved === 'picture'" class="ok">✓ Saved</span>
        </div>
      </div>
    </div>

    <div v-if="picking" class="picker stack">
      <input v-model="query" type="search" placeholder="Search a dish, e.g. ramen" autocomplete="off" />
      <p v-if="!query.trim()" class="muted small">{{ results.length ? 'Your favourites:' : 'Search for your favourite dish.' }}</p>
      <div class="choices">
        <button v-for="d in results" :key="d.id" class="choice" :title="d.name" @click="pick(d)">
          <Avatar :avatar="d" size="3.2rem" />
          <span>{{ d.name }}</span>
        </button>
      </div>
      <p v-if="query.trim().length >= 2 && !results.length" class="muted small">No dish found.</p>
    </div>

    <label class="field">
      Display name <span class="muted">(optional; friends see it instead of your username)</span>
      <input v-model="name" maxlength="30" :placeholder="profile.username" @blur="saveName" @keydown.enter.prevent="saveName" />
    </label>
    <span v-if="saved === 'name'" class="ok small">✓ Saved</span>

    <div class="field email">
      <span>Email <span class="muted">(optional; only for resetting a forgotten password)</span></span>
      <template v-if="!editingEmail">
        <div v-if="profile.email" class="row">
          <span class="grow">✓ {{ profile.email }}</span>
          <button class="link muted" @click="editingEmail = true">Change</button>
          <button class="link muted" @click="removeEmail">Remove</button>
        </div>
        <div v-if="profile.pendingEmail" class="pending">
          <p class="muted small">
            Waiting for you to confirm <b>{{ profile.pendingEmail }}</b>: check your inbox (and spam folder).
          </p>
          <div class="row">
            <button class="link muted" @click="resend">Send again</button>
            <button class="link muted" @click="cancelPending">Cancel</button>
            <span v-if="resent" class="ok">✓ Sent</span>
          </div>
        </div>
        <div v-if="!profile.email" class="row">
          <span v-if="!profile.pendingEmail" class="grow nudge">Without an email, you can’t reset a forgotten password yourself.</span>
          <button class="btn small" :class="{ primary: !profile.pendingEmail }" @click="editingEmail = true">
            {{ profile.pendingEmail ? 'Use another email' : 'Add email' }}
          </button>
        </div>
      </template>
      <form v-else class="row" @submit.prevent="saveEmail(email)">
        <input v-model="email" type="email" class="grow" placeholder="you@example.com" autocomplete="email" required />
        <button class="btn small primary">Send link</button>
        <button type="button" class="btn small" @click="editingEmail = false">Cancel</button>
      </form>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
h3, p { margin: 0; }
.who { align-items: center; gap: .8rem; }
.block { display: block; font-size: .85rem; }
.actions { margin-top: .4rem; gap: .6rem; }
.actions .link { padding: 0; font-size: .85rem; }
.ok { color: var(--green-dark); font-size: .85rem; }
.small { font-size: .8rem; }
.picker { background: var(--soft); border-radius: .7rem; padding: .7rem; gap: .5rem; }
.choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(5.2rem, 1fr)); gap: .4rem; max-height: 16rem; overflow-y: auto; }
.choice {
  display: flex; flex-direction: column; align-items: center; gap: .25rem; padding: .4rem .2rem; border-radius: .6rem;
  background: var(--card); border: 1px solid var(--border); color: var(--text); font-size: .72rem; line-height: 1.2;
}
.choice span { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.field.email { display: flex; flex-direction: column; gap: .35rem; font-size: .85rem; color: var(--muted); }
.field.email .row, .field.email form { color: var(--text); }
.field.email .link { padding: 0; font-size: .85rem; }
.nudge { color: var(--muted); font-size: .8rem; }
.pending .row { gap: .8rem; margin-top: .2rem; }
</style>
