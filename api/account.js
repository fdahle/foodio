import { randomBytes, createHash } from 'crypto'
import db from './db.js'
import { sendMail, appUrl } from './mail.js'

// Your own account details, all optional. An email is only for resetting a forgotten password: it's stored once
// confirmed through a link (until then it waits in email_tokens), and nothing else is sent to it.
// The display name and avatar (a dish's illustration) are what friends see.

const hash = t => createHash('sha256').update(String(t)).digest('hex')
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const normalizeEmail = e => String(e || '').trim().toLowerCase()
export const emailError = e => (EMAIL.test(e) && e.length <= 200 ? '' : 'That doesn’t look like an email address')

function newToken(userId, kind, email, minutes) {
  db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND kind = ?').run(userId, kind)
  const token = randomBytes(24).toString('base64url')
  db.prepare(`
    INSERT INTO email_tokens (token_hash, user_id, kind, email, created_at, expires_at)
    VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '+${minutes} minutes'))
  `).run(hash(token), userId, kind, email)
  return token
}

export const findToken = (token, kind) =>
  typeof token === 'string' && token.length >= 20
    ? db.prepare("SELECT * FROM email_tokens WHERE token_hash = ? AND kind = ? AND expires_at > datetime('now')").get(hash(token), kind)
    : null

export const dropTokens = (userId, kind) => db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND kind = ?').run(userId, kind)

// At most one mail of a kind a minute per person, so the app can't be used to flood an inbox.
const sentRecently = (userId, kind) =>
  !!db.prepare("SELECT 1 FROM email_tokens WHERE user_id = ? AND kind = ? AND created_at > datetime('now', '-1 minute')").get(userId, kind)

// Not awaited by the routes: the answer shouldn't wait for (or reveal anything through) the mail server.
// onFail runs when the mail server refuses it.
const send = (to, subject, text, onFail) => sendMail(to, subject, text).catch(err => {
  console.error(`Mail failed (${subject}):`, err.message)
  onFail?.()
})

// An address that's already another account's gets a note instead of a link (which could only fail), so
// whoever typed it doesn't learn whether it's in use. Either way it shows as waiting for confirmation.
export function sendVerification(req, user, email) {
  if (sentRecently(user.id, 'verify')) return { error: 'An email was just sent; wait a minute before trying again' }
  const token = newToken(user.id, 'verify', email, 24 * 60)
  const taken = !!db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ?').get(email, user.id)
  // If it doesn't go out, it isn't left waiting in Settings, and can be tried again straight away.
  const failed = () => db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND kind = 'verify' AND token_hash = ?").run(user.id, hash(token))
  send(email, 'Confirm your email for Tasted', (taken ? [
    'Hi,', '',
    `Someone (hopefully you) tried to add this email address to the Tasted account “${user.username}”.`,
    'It already belongs to another Tasted account, and an address can only be on one.',
    'To move it, log in to the other account and remove it under Settings first.', '',
    'Didn’t ask for this? Then just ignore this email.',
  ] : [
    `Hi ${user.username},`, '',
    'Confirm that this is your email address for Tasted:',
    `${appUrl(req)}/verify-email?token=${token}`, '',
    'The link works for 24 hours. Tasted only uses this address if you forget your password.',
    'Didn’t ask for this? Then just ignore this email.',
  ]).join('\n'), failed)
  return {}
}

export function confirmEmail(token) {
  const t = findToken(token, 'verify')
  if (!t) return { error: 'This link is not valid (anymore). Enter your email again in Settings.' }
  try {
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(t.email, t.user_id)
  } catch {
    return { error: 'This email address belongs to another account already' }
  }
  dropTokens(t.user_id, 'verify')
  return { ok: true }
}

export function removeEmail(uid) {
  db.prepare('UPDATE users SET email = NULL WHERE id = ?').run(uid)
  dropTokens(uid, 'verify')
  dropTokens(uid, 'reset')
}

// Forgot password, by username or email (not for suspended accounts). The caller always answers the same, so
// nobody can find out who has an account or an email.
export function sendReset(req, login) {
  const s = String(login || '').trim()
  if (!s) return
  const user = db.prepare(`
    SELECT id, username, email FROM users WHERE email IS NOT NULL AND suspended_at IS NULL AND (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)
  `).get(s, normalizeEmail(s))
  if (!user || sentRecently(user.id, 'reset')) return
  const token = newToken(user.id, 'reset', user.email, 60)
  send(user.email, 'Reset your Tasted password', [
    `Hi ${user.username},`, '',
    'Someone (hopefully you) asked to reset your Tasted password. Choose a new one here:',
    `${appUrl(req)}/reset-password?token=${token}`, '',
    'The link works once, for 1 hour. Didn’t ask for this? Then ignore this email; your password stays the same.',
  ].join('\n'))
}

// Display name: what friends see instead of the username; null clears it.
export function displayNameError(name) {
  if (name === null) return ''
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 30) return 'Display name: 1–30 characters'
  return /[\p{Cc}<>]/u.test(name) ? 'Display name: no special characters' : ''
}

export function profileOf(uid) {
  const u = db.prepare('SELECT username, email, display_name, avatar_dish_id FROM users WHERE id = ?').get(uid)
  const pending = db.prepare("SELECT email FROM email_tokens WHERE user_id = ? AND kind = 'verify' AND expires_at > datetime('now')").get(uid)
  return {
    username: u.username, displayName: u.display_name, email: u.email, pendingEmail: pending?.email ?? null,
    avatarDishId: u.avatar_dish_id,
  }
}

export function setProfile(uid, body) {
  if ('displayName' in body) {
    const err = displayNameError(body.displayName)
    if (err) return { error: err }
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(body.displayName?.trim() || null, uid)
  }
  if ('avatarDishId' in body) {
    const id = body.avatarDishId
    if (id !== null && !db.prepare('SELECT 1 FROM dishes WHERE id = ?').get(id)) return { error: 'Unknown dish' }
    db.prepare('UPDATE users SET avatar_dish_id = ? WHERE id = ?').run(id, uid)
  }
  return {}
}
