<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../api.js'
import { me } from '../session.js'
import Avatar from '../components/Avatar.vue'

// Opened from someone's "add me as a friend" link or QR code: /friend/<token>. Needs a login (the router
// sends you to log in first and back here).
const props = defineProps({ token: { type: String, required: true } })
const owner = ref(null)
const error = ref('')
const done = ref(false)
const busy = ref(false)

onMounted(async () => {
  try {
    owner.value = await api(`/friend-link/${encodeURIComponent(props.token)}`)
    done.value = owner.value.friends
  } catch (e) {
    error.value = e.message
  }
})

async function add() {
  busy.value = true
  error.value = ''
  try {
    await api(`/friend-link/${encodeURIComponent(props.token)}`, { method: 'POST' })
    done.value = true
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
const shown = u => u.displayName || u.username
</script>

<template>
  <div class="card friend">
    <template v-if="owner">
      <Avatar :avatar="owner.avatar" :name="shown(owner)" size="5rem" />
      <h2>{{ shown(owner) }}</h2>
      <p v-if="owner.displayName" class="muted">@{{ owner.username }}</p>
      <p v-if="owner.you" class="muted">This is your own friend link. Show it to friends, or send it to them.</p>
      <template v-else-if="done">
        <p>✓ You and {{ shown(owner) }} are friends on Tasted.</p>
        <router-link to="/stats?tab=friends" class="btn primary">See your friends</router-link>
      </template>
      <template v-else>
        <p class="muted">Become friends to see each other’s progress, ratings and recently tried dishes. Notes stay private.</p>
        <button class="btn primary" :disabled="busy || owner.youBlocked" @click="add">Add {{ shown(owner) }} as a friend</button>
        <p v-if="owner.youBlocked" class="muted small">You blocked them. Unblock them in Stats → Friends first.</p>
      </template>
    </template>
    <p v-if="error" class="error">{{ error }}</p>
    <router-link v-if="error || owner?.you" to="/" class="muted">Open Tasted</router-link>
    <p v-if="me.username" class="muted small">Logged in as {{ me.username }}</p>
  </div>
</template>

<style scoped>
.friend { max-width: 360px; margin: 3rem auto; display: flex; flex-direction: column; align-items: center; gap: .6rem; text-align: center; }
h2, p { margin: 0; }
.small { font-size: .8rem; }
</style>
