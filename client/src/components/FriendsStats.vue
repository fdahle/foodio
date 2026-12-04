<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../api.js'
import { me } from '../session.js'
import DishRow from './DishRow.vue'
import StarRating from './StarRating.vue'
import Avatar from './Avatar.vue'
import FriendLinkCard from './FriendLinkCard.vue'
import FriendCompare from './FriendCompare.vue'

// The Friends tab in Stats: you and your friends by name (api/friends.js). Friends are made by inviting someone,
// through someone's friend link, or by asking for an exact username, which the other has to accept.
const list = ref(null)
const stats = ref(null)
const error = ref('')
const note = ref('')
const username = ref('')
const busy = ref(false)

async function load() {
  error.value = ''
  try {
    ;[list.value, stats.value] = await Promise.all([api('/friends'), api('/friends/stats')])
    me.friendRequests = list.value.incoming.length
  } catch (e) {
    error.value = e.message
  }
}
onMounted(load)

async function run(fn) {
  busy.value = true
  error.value = ''
  note.value = ''
  try {
    await fn()
    await load()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

const ask = () => run(async () => {
  const name = username.value.trim()
  const { result } = await api('/friends', { method: 'POST', body: { username: name } })
  username.value = ''
  note.value = result === 'friends' ? `You and ${name} are friends now.` : `Asked ${name}. You’re friends once they accept.`
})
const acceptFrom = u => run(() => api(`/friends/${u.id}/accept`, { method: 'POST' }))
const decline = u => run(() => api(`/friends/${u.id}`, { method: 'DELETE' }))
const withdraw = u => run(() => api(`/friends/${u.id}`, { method: 'DELETE' }))
const unfriend = u => {
  if (confirm(`Remove ${shown(u)} from your friends? You stop seeing each other’s progress.`)) run(() => api(`/friends/${u.id}`, { method: 'DELETE' }))
}

// Block and report sit behind a ⋯ per person, so they're there when needed but not in the way.
const menu = ref(null)
const toggleMenu = id => (menu.value = menu.value === id ? null : id)
const blockUser = u => {
  if (!confirm(`Block ${shown(u)}? You stop being friends, and their friend requests no longer reach you. They aren’t told.`)) return
  run(async () => {
    await api(`/friends/${u.id}/block`, { method: 'POST' })
    note.value = `${shown(u)} is blocked.`
  })
}
const unblockUser = u => run(() => api(`/friends/${u.id}/block`, { method: 'DELETE' }))
const reportUser = u => {
  const reason = prompt(`Report ${shown(u)} to the person who runs Tasted? They’re blocked straight away.\n\nWhat’s wrong? (optional)`, '')
  if (reason === null) return
  run(async () => {
    await api(`/friends/${u.id}/report`, { method: 'POST', body: { reason } })
    note.value = `Reported, and ${shown(u)} is blocked. Thanks for letting us know.`
  })
}

// Tapping a friend in the ranking shows you next to them.
const comparing = ref(null)

// The display name if there is one, else the username.
const shown = u => u.displayName || u.username

const byList = d => d.by.map(b => `${b.username} ${'★'.repeat(b.rating)}`).join(' · ')
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>

  <section class="card block">
    <h3>Add a friend</h3>
    <p class="muted">Ask by their exact username; you’re friends once they accept. People you invite are your friends straight away,
      and so is anyone who opens your friend link.</p>
    <form class="row" @submit.prevent="ask">
      <input v-model="username" class="grow" maxlength="30" placeholder="Username" autocapitalize="none" autocomplete="off" spellcheck="false" />
      <button class="btn primary" :disabled="busy || !username.trim()">Ask</button>
    </form>
    <p v-if="note" class="ok">{{ note }}</p>
    <FriendLinkCard />

    <template v-if="list?.incoming.length">
      <div v-for="u in list.incoming" :key="u.id" class="request row">
        <span class="grow"><b>{{ shown(u) }}</b><span v-if="u.displayName" class="muted"> @{{ u.username }}</span> wants to be friends</span>
        <button class="btn small primary" :disabled="busy" @click="acceptFrom(u)">Accept</button>
        <button class="btn small" :disabled="busy" @click="decline(u)">Decline</button>
        <button class="link muted more" :aria-label="`More for ${shown(u)}`" @click="toggleMenu(`in-${u.id}`)">⋯</button>
        <div v-if="menu === `in-${u.id}`" class="menu">
          <button class="link" :disabled="busy" @click="blockUser(u)">Block</button>
          <button class="link danger-link" :disabled="busy" @click="reportUser(u)">Report</button>
        </div>
      </div>
    </template>
    <div v-for="u in list?.outgoing ?? []" :key="u.id" class="row waiting">
      <span class="grow muted">Waiting for <b>{{ shown(u) }}</b> to accept</span>
      <button class="link muted" :disabled="busy" @click="withdraw(u)">Withdraw</button>
    </div>
  </section>

  <template v-if="stats">
    <section class="card block">
      <h3>You and your friends</h3>
      <ol class="ranking">
        <li v-for="(r, i) in stats.ranking" :key="r.id" :class="{ you: r.you, clickable: !r.you }"
          :role="r.you ? undefined : 'button'" :tabindex="r.you ? undefined : 0" :title="r.you ? undefined : `You and ${shown(r)}`"
          @click="!r.you && (comparing = r.id)" @keydown.enter.self="!r.you && (comparing = r.id)">
          <span class="place">{{ i + 1 }}</span>
          <Avatar :avatar="r.avatar" :name="shown(r)" />
          <span class="grow">
            <b>{{ shown(r) }}</b><span v-if="r.you" class="muted"> (you)</span><span v-else-if="r.displayName" class="muted"> @{{ r.username }}</span>
            <span class="muted small-line">Level {{ r.level }} · {{ r.title }} · {{ r.cuisines }} cuisines</span>
          </span>
          <span class="tried"><b>{{ r.tried }}</b> <span class="muted">dishes</span></span>
          <button v-if="!r.you" class="link muted more" :aria-label="`More for ${shown(r)}`" @click.stop="toggleMenu(r.id)">⋯</button>
          <div v-if="menu === r.id" class="menu" @click.stop>
            <button class="link" :disabled="busy" @click="unfriend(r)">Remove friend</button>
            <button class="link" :disabled="busy" @click="blockUser(r)">Block</button>
            <button class="link danger-link" :disabled="busy" @click="reportUser(r)">Report</button>
          </div>
        </li>
      </ol>
      <p v-if="stats.ranking.length > 1" class="muted hint">Tap a friend to see the dishes you’ve both tried and what they loved.</p>
      <p v-if="stats.ranking.length === 1" class="muted">
        No friends yet. Ask someone above, or invite a friend in Settings and you’re friends straight away.
      </p>
      <details v-if="list?.blocked.length" class="blocked">
        <summary class="muted">Blocked ({{ list.blocked.length }})</summary>
        <div v-for="u in list.blocked" :key="u.id" class="row">
          <span class="grow">{{ shown(u) }}<span v-if="u.displayName" class="muted"> @{{ u.username }}</span></span>
          <button class="link muted" :disabled="busy" @click="unblockUser(u)">Unblock</button>
          <button class="link danger-link" :disabled="busy" @click="reportUser(u)">Report</button>
        </div>
      </details>
    </section>

    <div v-if="stats.ranking.length > 1" class="two">
      <section class="card block">
        <h3>Loved by your friends</h3>
        <p class="muted note">Rated 4★ or more, and you haven’t tried them yet.</p>
        <div class="list scroll">
          <DishRow v-for="d in stats.loved" :key="d.id" :dish="d" :mark="false" wish>
            <span class="muted by">{{ byList(d) }}</span>
          </DishRow>
          <p v-if="!stats.loved.length" class="empty">Nothing yet.</p>
        </div>
      </section>
      <section class="card block">
        <h3>Recently tried by friends</h3>
        <div class="list scroll">
          <DishRow v-for="d in stats.recent" :key="`${d.userId}-${d.id}`" :dish="d" :mark="false">
            <span class="who">
              <b>{{ d.username }}</b>
              <StarRating v-if="d.rating" :model-value="d.rating" readonly />
            </span>
          </DishRow>
          <p v-if="!stats.recent.length" class="empty">Nothing yet.</p>
        </div>
      </section>
      <FriendCompare v-if="comparing" :friend-id="comparing" @close="comparing = null" />
    </div>
  </template>
</template>

<style scoped>
.hint { margin: .3rem 0 0; font-size: .82rem; }
.ranking li.clickable { cursor: pointer; }
.ranking li.clickable:hover { background: var(--soft); }
h3, p { margin: 0; }
.block { margin-top: .75rem; display: flex; flex-direction: column; gap: .6rem; }
.block:first-of-type { margin-top: 0; }
.note { font-size: .8rem; margin-top: -.3rem; }
.ok { color: var(--green-dark); }
.small-line { display: block; font-size: .8rem; margin-top: .1rem; }
.request { background: var(--soft); border-radius: .6rem; padding: .5rem .7rem; }
.waiting .link { padding: 0; font-size: .85rem; }
.ranking { list-style: none; margin: 0; padding: 0; }
.ranking li { display: flex; gap: .6rem; align-items: center; padding: .55rem .2rem; border-bottom: 1px solid var(--border); }
.ranking li:last-child { border-bottom: 0; }
.ranking .you { background: var(--soft); border-radius: .5rem; }
.place { width: 1.4rem; text-align: center; font-weight: 800; color: var(--muted); }
.tried { white-space: nowrap; }
.ranking li, .request { flex-wrap: wrap; }
.more { padding: .1rem .4rem; font-size: 1.1rem; line-height: 1; }
/* The ⋯ actions, on a line of their own under the person. */
.menu { flex-basis: 100%; display: flex; gap: 1.2rem; justify-content: flex-end; padding: .3rem .4rem 0; font-size: .85rem; }
.menu .link, .blocked .link { padding: 0; }
.danger-link { color: var(--danger); }
.blocked summary { cursor: pointer; font-size: .85rem; }
.blocked .row { padding: .4rem 0; gap: 1rem; font-size: .9rem; }
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 0 .75rem; }
.by { font-size: .8rem; text-align: right; max-width: 40%; }
.who { display: flex; flex-direction: column; align-items: flex-end; gap: .1rem; font-size: .85rem; white-space: nowrap; }
/* Long lists scroll inside their card instead of stretching the page. */
.scroll { max-height: 22rem; overflow-y: auto; overscroll-behavior: contain; }
</style>
