import { reactive } from 'vue'
import { api } from './api.js'

// Who is logged in: { id, username, isAdmin, mustChangePassword }, or null fields when nobody is.
// welcomed: they've seen the welcome. catchUpUntil: end of their catch-up hour (ms), while ticked dishes get no date.
// shareStats: they share their stats with the group (and so can see the group's). friendRequests: waiting for them.
// adminAlerts: things waiting for an admin (invite requests, reports, feedback, dishes to add).
const LOGGED_OUT = { id: null, username: '', isAdmin: false, mustChangePassword: false, welcomed: false, catchUpUntil: null, shareStats: false, friendRequests: 0, adminAlerts: 0 }
export const me = reactive({ ...LOGGED_OUT })

let lastLoaded = 0
export async function loadMe() {
  lastLoaded = Date.now()
  Object.assign(me, await api('/auth/me'))
  return me
}

export const clearMe = () => Object.assign(me, LOGGED_OUT)

export function markWelcomed() {
  me.welcomed = true
  api('/auth/welcomed', { method: 'POST' }).catch(() => {})
}

export async function setCatchUp(on) {
  me.catchUpUntil = (await api('/catch-up', { method: 'POST', body: { on } })).catchUpUntil
}

// The router looks the session up once per page load; after logging in, registering or changing the password
// it changed, so it's looked up again on the next navigation.
export const session = { checked: false }
export const resetSession = () => { session.checked = false }

// An installed app stays open for days: coming back to it looks up friend requests and admin alerts again
// (at most once a minute), so their dots show up without a reload.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !me.id || !session.checked || Date.now() - lastLoaded < 60_000) return
  loadMe().catch(() => {})
})
