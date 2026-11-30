<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api.js'

// Opened from the confirmation email: /verify-email?token=… Works without being logged in.
const route = useRoute()
const done = ref(false)
const error = ref('')

onMounted(async () => {
  try {
    await api('/auth/verify-email', { method: 'POST', body: { token: String(route.query.token || '') } })
    done.value = true
  } catch (e) {
    error.value = e.message
  }
})
</script>

<template>
  <div class="card login">
    <h1>🍽️ Foodio</h1>
    <p v-if="done">✓ Your email is confirmed. If you ever forget your password, you can reset it from the login page.</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <p v-else class="muted">Confirming…</p>
    <router-link to="/" class="btn primary center">Open Foodio</router-link>
  </div>
</template>

<style scoped>
.login { max-width: 360px; margin: 4rem auto; display: flex; flex-direction: column; gap: .75rem; }
h1 { margin: 0; text-align: center; }
p { margin: 0; }
.center { text-align: center; }
</style>
