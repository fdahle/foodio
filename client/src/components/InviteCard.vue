<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../api.js'
import { me } from '../session.js'
import { ago, daysLeft } from '../util.js'

// Invite links: everyone has this in Settings for their own invites; admins also get it in the Users tab,
// listing everyone's (admin). The code is only shown right after creating it (the server keeps just a hash).
// Everyone but admins has a number of invites in total (api/invites.js) and can ask an admin for more.
const props = defineProps({ admin: Boolean })
const base = props.admin ? '/admin/invites' : '/invites'

const invites = ref([])
const note = ref('')
const created = ref(null)
const error = ref('')
const copied = ref('')
const quota = ref(null)
const full = () => quota.value && quota.value.limit !== null && quota.value.used >= quota.value.limit

async function load() {
  ;[invites.value, quota.value] = await Promise.all([api(base), props.admin ? null : api('/invite-quota')])
}
const askMore = () => run(async () => (quota.value = await api('/invite-quota/ask', { method: 'POST' })))
onMounted(() => load().catch(e => (error.value = e.message)))

async function run(fn) {
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = e.message
  }
}

const inviteLink = code => `${location.origin}/register?code=${code}`
const inviteMessage = (code, name) =>
  `${name ? `Hi ${name}! ` : ''}Join me on Tasted to keep track of the dishes you try around the world: ${inviteLink(code)}\n(The link works once and for 7 days.)`

const createInvite = () => run(async () => {
  const { code } = await api(base, { method: 'POST', body: { note: note.value } })
  created.value = { code, note: note.value.trim() }
  note.value = ''
  await load()
})
const withdraw = i => run(async () => {
  if (!confirm('Withdraw this invite? The link stops working.')) return
  await api(`${base}/${i.id}`, { method: 'DELETE' })
  // Reloaded rather than filtered: a withdrawn link no longer counts, so the quota changes too.
  await load()
})

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = what
    setTimeout(() => (copied.value = ''), 1500)
  } catch {
    prompt('Copy this:', text)
  }
}
</script>

<template>
  <section class="card block">
    <h3>Invite a friend</h3>
    <p class="muted">Creates a link for one person. It works once and for 7 days, and you’re friends on Tasted straight away.</p>
    <p v-if="quota && quota.limit !== null" class="quota">
      <b>{{ quota.used }} of {{ quota.limit }}</b> invites used
      <span class="muted">· a link you withdraw, or that expires unused, doesn’t count</span>
    </p>
    <form v-if="!full()" class="row" @submit.prevent="createInvite">
      <input v-model="note" class="grow" maxlength="100" placeholder="Who is it for? (only for you, e.g. Anna)" />
      <button class="btn primary">Create link</button>
    </form>
    <div v-else class="row more">
      <template v-if="quota.asked">
        <span class="grow muted">You asked for more invites; you’ll get them once the admin agrees.</span>
      </template>
      <template v-else>
        <span class="grow muted">You’ve used all your invites.</span>
        <button class="btn small primary" @click="askMore">Ask for more</button>
      </template>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
    <div v-if="created" class="created stack">
      <span>Invite for <b>{{ created.note || 'a friend' }}</b> — send it now, it won’t be shown again:</span>
      <input :value="inviteLink(created.code)" readonly @focus="e => e.target.select()" />
      <div class="row">
        <button class="btn small primary" @click="copy(inviteMessage(created.code, created.note), 'message')">{{ copied === 'message' ? 'Copied!' : 'Copy message' }}</button>
        <button class="btn small" @click="copy(inviteLink(created.code), 'link')">{{ copied === 'link' ? 'Copied!' : 'Copy link only' }}</button>
      </div>
    </div>
    <div v-if="invites.length" class="list scroll">
      <div v-for="i in invites" :key="i.id" class="list-item">
        <div class="grow">
          {{ i.note || 'Invite' }}
          <span v-if="admin && i.created_by !== me.username" class="muted"> · by {{ i.created_by || 'a removed user' }}</span>
          <span class="muted small-line">
            <template v-if="i.used_at">used by {{ i.used_by || 'a removed user' }}, {{ ago(i.used_at) }}</template>
            <template v-else-if="i.open">open, {{ daysLeft(i.expires_at) }} day{{ daysLeft(i.expires_at) === 1 ? '' : 's' }} left</template>
            <template v-else>expired</template>
          </span>
        </div>
        <button v-if="i.open" class="btn small" @click="withdraw(i)">Withdraw</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.block { display: flex; flex-direction: column; gap: .6rem; }
.block h3, .block p { margin: 0; }
.small-line { display: block; font-size: .8rem; margin-top: .1rem; }
.quota { font-size: .9rem; }
.more { background: var(--soft); border-radius: .6rem; padding: .6rem .7rem; }
.created { background: var(--soft); border-radius: .6rem; padding: .7rem; font-size: .9rem; }
/* Long lists scroll inside their card instead of stretching the page. */
.scroll { max-height: 24rem; overflow-y: auto; overscroll-behavior: contain; }
</style>
