<script setup>
import { ref, computed, onMounted, watchEffect } from 'vue'
import { api } from '../api.js'
import { me } from '../session.js'
import { ago, FEEDBACK, fold } from '../util.js'
import { showToast } from '../toast.js'
import InviteCard from '../components/InviteCard.vue'

// Admins only (router meta.admin): reports, everyone's invites, the user list, feedback and the dishes to add.
const users = ref([])
const suggestions = ref([])
const reports = ref([])
const feedback = ref([])
const health = ref(null)
const error = ref('')

async function load() {
  error.value = ''
  try {
    ;[users.value, suggestions.value, reports.value, feedback.value] = await Promise.all([
      api('/admin/users'), api('/admin/suggestions'), api('/admin/reports'), api('/admin/feedback'),
    ])
  } catch (e) {
    error.value = e.message
  }
}
onMounted(load)

// Health strip: loaded on its own so a slow check never holds up the lists.
const loadHealth = (mail = false) => api(`/admin/health${mail ? '?mail=1' : ''}`).then(h => (health.value = h)).catch(() => {})
onMounted(() => loadHealth())
const MAIL = { connected: '✓ Mail connected', 'log-only': '⚠️ No SMTP: emails only go to the log', error: '⚠️ Mail error', checking: '… Checking mail' }
const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`
const openAlerts = computed(() => users.value.filter(u => u.invites.asked).length + reports.value.length + feedback.value.length + suggestions.value.length)

// Handled items, for looking back and reopening one.
const handled = ref(null)
const showHandled = ref(false)
async function toggleHandled() {
  showHandled.value = !showHandled.value
  if (showHandled.value) await run(async () => { handled.value = await api('/admin/handled') })
}
const reopen = (kind, item) => run(async () => {
  await api(`/admin/${kind}/${item.id}`, { method: 'PATCH', body: { status: 'open' } })
  await load()
  handled.value = await api('/admin/handled')
})

// Ticking something off takes effect at once, with a few seconds to undo it.
function withUndo(message, kind, item) {
  showToast(message, {
    label: 'Undo',
    run: () => run(async () => {
      await api(`/admin/${kind}/${item.id}`, { method: 'PATCH', body: { status: 'open' } })
      await load()
    }),
  })
}
// The dot on the Users tab, kept up to date while things are handled here (as in /auth/me).
watchEffect(() => {
  if (!users.value.length) return
  me.adminAlerts = users.value.filter(u => u.invites.asked).length + reports.value.length + feedback.value.length
    + suggestions.value.length
})

async function run(fn) {
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = e.message
  }
}

const copied = ref('')
async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = what
    setTimeout(() => (copied.value = ''), 1500)
  } catch {
    prompt('Copy this:', text)
  }
}

// Dishes to add (friends' suggestions and the admins' own): they're added to the seed by hand, so the list
// copies as text to work from, and each one is ticked off as done or dismissed.
const setStatus = (s, status) => run(async () => {
  await api(`/admin/suggestions/${s.id}`, { method: 'PATCH', body: { status } })
  suggestions.value = suggestions.value.filter(x => x.id !== s.id)
  withUndo(`${status === 'done' ? 'Done' : 'Dismissed'}: ${s.name}`, 'suggestions', s)
})
const suggestionsText = () => suggestions.value
  .map(s => `- ${s.name} (${s.cuisine || 'no cuisine'})${s.note ? `: ${s.note}` : ''}`)
  .join('\n')

// Feedback: problems with a dish (fixed in the seed, by its key) and ideas and bugs. Copies like the dishes to add.
const setFeedbackStatus = (f, status) => run(async () => {
  await api(`/admin/feedback/${f.id}`, { method: 'PATCH', body: { status } })
  feedback.value = feedback.value.filter(x => x.id !== f.id)
  withUndo(`${status === 'done' ? 'Done' : 'Dismissed'}: ${FEEDBACK[f.kind] || f.kind}${f.dish ? ` · ${f.dish}` : ''}`, 'feedback', f)
})
const feedbackText = () => feedback.value
  .map(f => `- ${FEEDBACK[f.kind].replace(/^\S+\s/, '')}${f.dish_key ? ` (${f.dish_key})` : ''}${f.note ? `: ${f.note}` : ''}`)
  .join('\n')

// Users
const renaming = ref(null)
const newName = ref('')
const startRename = u => { renaming.value = u.id; newName.value = u.username }
const saveRename = u => run(async () => {
  await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { username: newName.value } })
  renaming.value = null
  if (u.id === me.id) me.username = newName.value.trim()
  await load()
})
const tempPassword = ref(null)
const resetPassword = u => run(async () => {
  if (!confirm(`Reset the password of ${u.username}? They get logged out everywhere and need the temporary password you get now.`)) return
  const { password } = await api(`/admin/users/${u.id}/reset-password`, { method: 'POST' })
  tempPassword.value = { user: u.username, password }
  await load()
})
const toggleAdmin = u => run(async () => {
  if (!confirm(u.is_admin ? `Remove admin rights from ${u.username}?` : `Make ${u.username} an admin? Admins can add and edit dishes and manage users.`)) return
  await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { isAdmin: !u.is_admin } })
  await load()
})
// Invites: everyone has a number in total (api/invites.js); asking for more shows here until it's answered.
const inviteText = ({ used, limit }) => (limit === null ? `${used} invited, no limit` : `${used} of ${limit} invites used`)
const setInvites = (u, inviteLimit) => run(async () => {
  await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { inviteLimit } })
  await load()
})
function editInvites(u) {
  const now = u.invites.limit === null ? '' : String(u.invites.limit)
  const answer = prompt(`How many people may ${u.username} invite in total? Leave empty for no limit.`, now)
  if (answer === null) return
  if (!answer.trim()) return setInvites(u, null)
  const n = Number(answer)
  if (!Number.isInteger(n) || n < 0) return (error.value = 'Invites: a whole number, or empty for no limit')
  setInvites(u, n)
}
const declineInvites = u => run(async () => {
  if (!confirm(`Decline ${u.username}’s request for more invites?`)) return
  await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { declineInvites: true } })
  await load()
})

// Moderation: suspending logs someone out and blocks login, keeping their data (reversible); a name or
// picture can be cleared on its own. Reports (which already blocked them for the reporter) are ticked off.
const patchUser = (id, body) => run(async () => {
  await api(`/admin/users/${id}`, { method: 'PATCH', body })
  await load()
})
const clearName = (id, name) => confirm(`Clear the display name of ${name}? They can choose a new one.`) && patchUser(id, { clearDisplayName: true })
const clearPicture = u => confirm(`Clear the profile picture of ${u.username}?`) && patchUser(u.id, { clearAvatar: true })
const suspend = (id, name, on) => {
  if (!on || confirm(`Suspend ${name}? They’re logged out, can’t log in, and drop out of their friends’ lists until you lift it. Nothing is deleted.`)) {
    patchUser(id, { suspended: on })
  }
}
const reportDone = r => run(async () => {
  await api(`/admin/reports/${r.id}`, { method: 'PATCH' })
  await load()
  withUndo(`Report on ${r.reported} done`, 'reports', r)
})
const userById = id => users.value.find(u => u.id === id)

// No use of the app for half a year (or never, for an account that old).
const inactive = u => {
  const at = u.last_seen || u.created_at
  return !!at && Date.now() - new Date(`${at.replace(' ', 'T')}Z`) > 182 * 86400000
}

// Finding people: a search, filters and a sort; "invited by" filters to everyone that person invited.
const userQuery = ref('')
const USER_FILTERS = { all: 'All', asked: 'Asked for invites', suspended: 'Suspended', inactive: 'Inactive', noEmail: 'No email' }
const userFilter = ref('all')
const invitedBy = ref(null)
const USER_SORTS = { name: 'A–Z', joined: 'Newest', active: 'Last active', tried: 'Most tried' }
const userSort = ref('name')
const FILTER_FNS = {
  asked: u => u.invites.asked, suspended: u => !!u.suspended_at, inactive: u => inactive(u) && !u.suspended_at, noEmail: u => !u.has_email,
}
const SORT_FNS = {
  joined: (a, b) => (b.created_at || '').localeCompare(a.created_at || ''),
  active: (a, b) => (b.last_seen || '').localeCompare(a.last_seen || ''),
  tried: (a, b) => b.tried - a.tried,
}
const shownUsers = computed(() => {
  const q = fold(userQuery.value.trim())
  const list = users.value.filter(u =>
    (!q || fold(u.username).includes(q) || fold(u.display_name || '').includes(q))
    && (!FILTER_FNS[userFilter.value] || FILTER_FNS[userFilter.value](u))
    && (!invitedBy.value || u.invited_by === invitedBy.value))
  return SORT_FNS[userSort.value] ? [...list].sort(SORT_FNS[userSort.value]) : list
})
const askingUsers = computed(() => users.value.filter(u => u.invites.asked))

const removeUser = u => run(async () => {
  if (!confirm(`Delete ${u.username} and all their progress, ratings and notes? This can’t be undone.`)) return
  await api(`/admin/users/${u.id}`, { method: 'DELETE' })
  await load()
})
</script>

<template>
  <h1>Users</h1>
  <p v-if="error" class="error">{{ error }}</p>

  <section v-if="health" class="card block health">
    <div class="chips">
      <span class="chip static">{{ health.activeWeek }} of {{ health.users }} active this week</span>
      <span class="chip static">{{ health.sharing }} sharing group stats</span>
      <span class="chip static" :class="{ warn: openAlerts }">{{ openAlerts }} open alert{{ openAlerts === 1 ? '' : 's' }}</span>
    </div>
    <div class="chips">
      <button class="chip" :class="{ warn: health.mail.state !== 'connected' }" :title="health.mail.detail || ''" @click="loadHealth(true)">
        {{ MAIL[health.mail.state] || health.mail.state }} ↻
      </button>
      <span class="chip static" :class="{ warn: health.privacyMissing.length }"
        :title="health.privacyMissing.join(', ')">{{ health.privacyMissing.length ? `⚠️ Privacy page: ${health.privacyMissing.length} setting${health.privacyMissing.length === 1 ? '' : 's'} missing` : '✓ Privacy page complete' }}</span>
      <span class="chip static">Database {{ mb(health.dbBytes) }}</span>
      <span class="chip static" :class="{ warn: health.missingImages || health.missingWhite }">
        {{ health.missingImages ? `🖼️ ${health.missingImages} to draw` : '✓ All illustrated' }}<template v-if="health.missingWhite"> · {{ health.missingWhite }} without white copy</template>
      </span>
    </div>
    <p v-if="health.mail.state === 'error'" class="error small-line">{{ health.mail.detail }}</p>
  </section>

  <section v-if="askingUsers.length" class="card block asks-box">
    <h3>Invite requests <span class="muted count">{{ askingUsers.length }}</span></h3>
    <div v-for="u in askingUsers" :key="u.id" class="asks row">
      <span class="grow"><b>{{ u.username }}</b> <span class="muted">· {{ inviteText(u.invites) }}<template v-if="u.invited_by"> · invited by {{ u.invited_by }}</template></span></span>
      <button class="btn small primary" @click="setInvites(u, Math.max(u.invites.limit ?? 0, u.invites.used) + 5)">+5</button>
      <button class="btn small" @click="setInvites(u, null)">Unlimited</button>
      <button class="btn small" @click="declineInvites(u)">Decline</button>
    </div>
  </section>

  <section v-if="reports.length" class="card block reports">
    <h3>Reports <span class="muted count">{{ reports.length }}</span></h3>
    <p class="muted">The person who reported has already blocked them. Look at the name, then decide.</p>
    <div class="list">
      <div v-for="r in reports" :key="r.id" class="report">
        <div>
          <b>{{ r.reported }}</b><span v-if="r.reported_display_name" class="muted"> · “{{ r.reported_display_name }}”</span>
          <span class="muted small-line">reported by {{ r.reporter || 'a removed user' }}, {{ ago(r.created_at) }}<template v-if="r.reason"> · “{{ r.reason }}”</template></span>
        </div>
        <div class="row actions">
          <button v-if="r.reported_display_name" class="link" @click="clearName(r.reported_id, r.reported)">Clear name</button>
          <button v-if="userById(r.reported_id) && !userById(r.reported_id).suspended_at && !userById(r.reported_id).is_admin" class="link danger-link"
            @click="suspend(r.reported_id, r.reported, true)">Suspend</button>
          <button class="btn small primary" @click="reportDone(r)">Done</button>
        </div>
      </div>
    </div>
  </section>

  <InviteCard admin class="block" />

  <section class="card block">
    <h3>Users <span class="muted count">{{ users.length }}</span></h3>
    <div v-if="tempPassword" class="created stack">
      <span>Temporary password for <b>{{ tempPassword.user }}</b> — pass it on now, it won’t be shown again. They choose their own after logging in.</span>
      <div class="row">
        <code class="grow">{{ tempPassword.password }}</code>
        <button class="btn small primary" @click="copy(tempPassword.password, 'password')">{{ copied === 'password' ? 'Copied!' : 'Copy' }}</button>
        <button class="btn small" @click="tempPassword = null">Done</button>
      </div>
    </div>
    <div class="row user-tools">
      <input v-model="userQuery" type="search" class="grow" placeholder="🔍 Find by name…" />
      <select v-model="userSort" aria-label="Sort users">
        <option v-for="(label, key) in USER_SORTS" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <div class="chips">
      <button v-for="(label, key) in USER_FILTERS" :key="key" class="chip" :class="{ active: userFilter === key }" @click="userFilter = key">{{ label }}</button>
      <button v-if="invitedBy" class="chip active" @click="invitedBy = null">Invited by {{ invitedBy }} ✕</button>
    </div>
    <p v-if="!shownUsers.length" class="muted empty-note">Nobody matches.</p>
    <div class="list scroll">
      <div v-for="u in shownUsers" :key="u.id" class="user">
        <div class="row between">
          <form v-if="renaming === u.id" class="row grow" @submit.prevent="saveRename(u)">
            <input v-model="newName" class="grow" maxlength="30" />
            <button class="btn small primary">Save</button>
            <button type="button" class="btn small" @click="renaming = null">Cancel</button>
          </form>
          <span v-else class="grow">
            <b>{{ u.username }}</b>
            <span v-if="u.display_name" class="muted"> · {{ u.display_name }}</span>
            <span v-if="u.is_admin" class="tag">admin</span>
            <span v-if="u.suspended_at" class="tag suspended">suspended</span>
            <span v-else-if="inactive(u)" class="tag inactive">inactive</span>
            <span v-if="u.has_email" title="Has a confirmed email, so can reset their password">📧</span>
            <span v-if="u.id === me.id" class="muted"> (you)</span>
          </span>
          <span class="muted">{{ u.tried }} tried</span>
        </div>
        <span class="muted small-line">
          joined {{ ago(u.created_at) }} · last active {{ ago(u.last_seen) }}<template v-if="u.must_change_password"> · waiting for new password</template>
          <template v-if="u.invited_by"> · invited by <button class="link inline" :title="`Everyone ${u.invited_by} invited`" @click="invitedBy = u.invited_by">{{ u.invited_by }}</button></template>
          <template v-if="!u.is_admin"> · {{ inviteText(u.invites) }}</template>
        </span>
        <span v-if="u.invites.asked" class="tag">asks for invites ↑</span>
        <div v-if="renaming !== u.id" class="row actions">
          <button class="link" @click="startRename(u)">Rename</button>
          <template v-if="u.id !== me.id">
            <button class="link" @click="resetPassword(u)">Reset password</button>
            <button v-if="!u.is_admin" class="link" @click="editInvites(u)">Invites…</button>
            <button v-if="u.display_name" class="link" @click="clearName(u.id, u.username)">Clear name</button>
            <button v-if="u.has_avatar" class="link" @click="clearPicture(u)">Clear picture</button>
            <button v-if="u.suspended_at" class="link" @click="suspend(u.id, u.username, false)">Lift suspension</button>
            <button v-else-if="!u.is_admin" class="link danger-link" @click="suspend(u.id, u.username, true)">Suspend</button>
            <button class="link" @click="toggleAdmin(u)">{{ u.is_admin ? 'Remove admin' : 'Make admin' }}</button>
            <button class="link danger-link" @click="removeUser(u)">Delete</button>
          </template>
        </div>
      </div>
    </div>
  </section>

  <section class="card block">
    <div class="row between">
      <h3>Feedback <span class="muted count">{{ feedback.length }}</span></h3>
      <button v-if="feedback.length" class="btn small" @click="copy(feedbackText(), 'feedback')">{{ copied === 'feedback' ? 'Copied!' : 'Copy list' }}</button>
    </div>
    <p class="muted">Sent with <i>Feedback</i> in the top bar, or <i>Report a problem</i> on a dish.
      Fix dishes in the seed (see CLAUDE.md), then tick them off.</p>
    <div v-if="feedback.length" class="list scroll">
      <div v-for="f in feedback" :key="f.id" class="list-item">
        <div class="grow">
          <b>{{ FEEDBACK[f.kind] || f.kind }}</b>
          <template v-if="f.dish_id">
            <span class="muted"> · </span>
            <router-link :to="`/cuisine/${f.cuisine_id}?dish=${f.dish_id}`" class="dish-link">{{ f.cuisine_emoji }} {{ f.dish }}</router-link>
          </template>
          <span v-else-if="f.dish_gone" class="muted"> · {{ f.dish }} <code>{{ f.dish_key }}</code> (no longer in the catalogue)</span>
          <span v-if="f.note" class="note">“{{ f.note }}”</span>
          <span class="muted small-line">from {{ f.username || 'a removed user' }}, {{ ago(f.created_at) }}</span>
        </div>
        <button class="btn small primary" @click="setFeedbackStatus(f, 'done')">Done</button>
        <button class="btn small" @click="setFeedbackStatus(f, 'dismissed')">Dismiss</button>
      </div>
    </div>
    <p v-else class="muted empty-note">No open feedback.</p>
  </section>

  <section class="card block">
    <div class="row between">
      <h3>Dishes to add <span class="muted count">{{ suggestions.length }}</span></h3>
      <button v-if="suggestions.length" class="btn small" @click="copy(suggestionsText(), 'suggestions')">{{ copied === 'suggestions' ? 'Copied!' : 'Copy list' }}</button>
    </div>
    <p class="muted">Suggested by friends with <i>Suggest a dish</i>, or by you with <i>Add a dish</i>, on a cuisine’s page.
      They’re added to the catalogue by hand (see CLAUDE.md).</p>
    <div v-if="suggestions.length" class="list scroll">
      <div v-for="s in suggestions" :key="s.id" class="list-item">
        <div class="grow">
          <b>{{ s.name }}</b>
          <span class="muted"> · {{ s.cuisine ? `${s.cuisine_emoji} ${s.cuisine}` : 'no cuisine' }}</span>
          <span class="muted small-line">from {{ s.username || 'a removed user' }}, {{ ago(s.created_at) }}<template v-if="s.note"> · “{{ s.note }}”</template></span>
        </div>
        <button class="btn small primary" @click="setStatus(s, 'done')">Done</button>
        <button class="btn small" @click="setStatus(s, 'dismissed')">Dismiss</button>
      </div>
    </div>
    <p v-else class="muted empty-note">Nothing suggested right now.</p>
  </section>

  <section class="card block">
    <button class="link muted toggle" :aria-expanded="showHandled" @click="toggleHandled">{{ showHandled ? '▾' : '▸' }} Recently handled</button>
    <template v-if="showHandled && handled">
      <p class="muted">The last 30 of each, newest first. Reopen one that was ticked off by mistake.</p>
      <h4>Dishes to add</h4>
      <div v-for="s in handled.suggestions" :key="`s${s.id}`" class="list-item">
        <span class="grow">{{ s.name }} <span class="muted">· {{ s.cuisine || 'no cuisine' }} · {{ s.status }} · from {{ s.username || 'a removed user' }}</span></span>
        <button class="btn small" @click="reopen('suggestions', s)">Reopen</button>
      </div>
      <p v-if="!handled.suggestions.length" class="muted empty-note">None.</p>
      <h4>Feedback</h4>
      <div v-for="f in handled.feedback" :key="`f${f.id}`" class="list-item">
        <span class="grow">{{ FEEDBACK[f.kind] || f.kind }}<template v-if="f.dish"> · {{ f.dish }}</template>
          <span class="muted"> · {{ f.status }} · from {{ f.username || 'a removed user' }}</span>
          <span v-if="f.note" class="note muted">“{{ f.note }}”</span></span>
        <button class="btn small" @click="reopen('feedback', f)">Reopen</button>
      </div>
      <p v-if="!handled.feedback.length" class="muted empty-note">None.</p>
      <h4>Reports</h4>
      <div v-for="r in handled.reports" :key="`r${r.id}`" class="list-item">
        <span class="grow">{{ r.reported }} <span class="muted">· reported by {{ r.reporter || 'a removed user' }}<template v-if="r.reason"> · “{{ r.reason }}”</template></span></span>
        <button class="btn small" @click="reopen('reports', r)">Reopen</button>
      </div>
      <p v-if="!handled.reports.length" class="muted empty-note">None.</p>
    </template>
  </section>
</template>

<style scoped>
h1 { font-size: 1.4rem; margin-bottom: .4rem; }
.block { margin-top: .75rem; display: flex; flex-direction: column; gap: .6rem; }
.block h3, .block p { margin: 0; }
.count { font-weight: 400; font-size: .85rem; }
.small-line { display: block; font-size: .8rem; margin-top: .1rem; }
.between { justify-content: space-between; }
.created { background: var(--soft); border-radius: .6rem; padding: .7rem; font-size: .9rem; }
.created code { font-size: 1.05rem; font-weight: 700; letter-spacing: .03em; white-space: nowrap; }
.user { padding: .7rem 0; border-bottom: 1px solid var(--border); }
.user:last-child { border-bottom: 0; }
.actions { gap: 1rem; margin-top: .3rem; font-size: .85rem; }
.actions .link { padding: 0; }
.danger-link { color: var(--red, #dc2626); }
.user .tag { margin-left: .35rem; }
.tag.inactive { background: var(--border); color: var(--muted); }
.tag.suspended { background: var(--danger); color: #fff; }
.reports { border-color: var(--danger-border); }
.report { padding: .6rem 0; border-bottom: 1px solid var(--border); }
.report:last-child { border-bottom: 0; }
.asks { margin-top: .4rem; background: var(--soft); border-radius: .6rem; padding: .45rem .6rem; font-size: .9rem; }
/* Long lists scroll inside their card instead of stretching the page. */
.scroll { max-height: 24rem; overflow-y: auto; overscroll-behavior: contain; }
.empty-note { font-style: italic; }
.note { display: block; margin-top: .15rem; white-space: pre-line; overflow-wrap: anywhere; }
.dish-link { color: var(--green-dark); }
.health .chips { gap: .4rem; }
.chip.static { cursor: default; }
.chip.warn { border-color: var(--amber); }
.asks-box { border-color: var(--amber); }
.user-tools { gap: .5rem; }
.user-tools input { min-width: 0; }
.link.inline { padding: 0; font-size: inherit; text-decoration: underline dotted; }
.toggle { padding: 0; text-align: left; }
h4 { margin: .4rem 0 0; font-size: .9rem; }
</style>
