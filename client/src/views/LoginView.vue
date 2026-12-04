<script setup>
import { ref, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { api } from '../api.js'
import { resetSession } from '../session.js'

const router = useRouter()
const route = useRoute()
// Back to the page that sent you here (only a path within the app).
const next = () => {
  const n = String(route.query.next || '')
  return n.startsWith('/') && !n.startsWith('//') ? n : '/'
}
const setupRequired = ref(false)
const username = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

// Forgot password: a link by email (only for accounts with a confirmed email). The answer is the same either
// way, so it can't be used to find out who has an account.
const forgot = ref(false)
const forgotSent = ref(false)
async function sendReset() {
  busy.value = true
  try {
    await api('/auth/forgot', { method: 'POST', body: { login: username.value } })
    forgotSent.value = true
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  setupRequired.value = (await api('/auth/config')).setupRequired
})

async function submit() {
  error.value = ''
  if (setupRequired.value && password.value !== confirm.value) {
    error.value = 'Passwords do not match'
    return
  }
  busy.value = true
  try {
    await api(setupRequired.value ? '/auth/setup' : '/auth/login', {
      method: 'POST',
      body: { username: username.value, password: password.value },
    })
    resetSession()
    router.push(next())
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form v-if="forgot" class="card login" @submit.prevent="sendReset">
    <h1>🍽️ Tasted</h1>
    <template v-if="!forgotSent">
      <p class="muted">Enter your username or email. If your account has a confirmed email, you get a link to choose a new password.</p>
      <input v-model="username" placeholder="Username or email" autocomplete="username" autocapitalize="none" spellcheck="false" required />
      <p v-if="error" class="error">{{ error }}</p>
      <button class="btn primary" :disabled="busy">Send link</button>
    </template>
    <p v-else class="muted">
      If that account has a confirmed email, a link is on its way. It works for 1 hour; check your spam folder too.
      No email on your account? Ask whoever runs Tasted (see <router-link to="/privacy">Privacy</router-link>) for a temporary password.
    </p>
    <button type="button" class="link muted hint" @click="forgot = false; forgotSent = false; error = ''">← Back to log in</button>
  </form>
  <form v-else class="card login" @submit.prevent="submit">
    <h1>🍽️ Tasted</h1>
    <p v-if="!setupRequired && next().startsWith('/friend/')" class="muted">Log in to add your friend.</p>
    <p v-if="setupRequired" class="muted">First start: create the admin account (password min. 8 characters).</p>
    <input v-model="username" :placeholder="setupRequired ? 'Username' : 'Username or email'" autocomplete="username" autocapitalize="none" spellcheck="false" required />
    <input v-model="password" type="password" placeholder="Password" :autocomplete="setupRequired ? 'new-password' : 'current-password'" required />
    <input v-if="setupRequired" v-model="confirm" type="password" placeholder="Repeat password" autocomplete="new-password" required />
    <p v-if="error" class="error">{{ error }}</p>
    <button class="btn primary" :disabled="busy">{{ setupRequired ? 'Create account' : 'Log in' }}</button>
    <button v-if="!setupRequired" type="button" class="link muted hint" @click="forgot = true; error = ''">Forgot password?</button>
    <p v-if="!setupRequired" class="muted hint">New here? You need an invite link from a friend on Tasted.</p>
    <router-link to="/privacy" class="muted hint">Privacy</router-link>
  </form>
</template>

<style scoped>
.login { max-width: 360px; margin: 4rem auto; display: flex; flex-direction: column; gap: .75rem; }
h1 { margin: 0; text-align: center; }
.hint { margin: 0; font-size: .8rem; text-align: center; }
</style>
