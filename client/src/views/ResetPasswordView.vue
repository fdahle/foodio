<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api.js'
import { resetSession } from '../session.js'

// Opened from the reset email: /reset-password?token=… Choosing a new password logs you in.
const route = useRoute()
const router = useRouter()
const token = String(route.query.token || '')
const valid = ref(null)
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  valid.value = token ? (await api(`/auth/reset/${encodeURIComponent(token)}`).catch(() => ({ valid: false }))).valid : false
})

async function submit() {
  error.value = ''
  if (password.value !== confirm.value) {
    error.value = 'Passwords do not match'
    return
  }
  busy.value = true
  try {
    await api('/auth/reset', { method: 'POST', body: { token, password: password.value } })
    resetSession()
    router.push('/')
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="card login" @submit.prevent="submit">
    <h1>🍽️ Foodio</h1>
    <template v-if="valid">
      <p class="muted">Choose a new password. You’ll be logged out everywhere else.</p>
      <input v-model="password" type="password" placeholder="New password (min. 12 characters)" autocomplete="new-password" minlength="12" required />
      <input v-model="confirm" type="password" placeholder="Repeat new password" autocomplete="new-password" required />
      <p v-if="error" class="error">{{ error }}</p>
      <button class="btn primary" :disabled="busy">Save password</button>
    </template>
    <p v-else-if="valid === false" class="muted">This link is not valid (anymore). Links work once, for 1 hour; ask for a new one on the login page.</p>
    <router-link to="/login" class="muted center">Back to log in</router-link>
  </form>
</template>

<style scoped>
.login { max-width: 360px; margin: 4rem auto; display: flex; flex-direction: column; gap: .75rem; }
h1 { margin: 0; text-align: center; }
p { margin: 0; }
.center { text-align: center; font-size: .85rem; }
</style>
