import { Router } from 'express'
import bcrypt from 'bcryptjs'
import db from '../db.js'
import { requireLogin, setAuthCookie, clearAuthCookie } from '../middleware/auth.js'
import { findInvite, dropAnsweredAsks } from '../invites.js'
import { applyDiet } from '../diet.js'
import { catchUpUntil } from '../catchup.js'
import { sharesStats } from '../group.js'
import { befriend, incomingCount } from '../friends.js'
import { normalizeEmail, emailError, sendVerification, confirmEmail, sendReset, findToken, dropTokens } from '../account.js'

const router = Router()

const USERNAME = /^[a-zA-Z0-9_.-]{3,30}$/
const usernameError = name => (USERNAME.test(name) ? '' : 'Username: 3–30 letters, digits, dots, dashes or underscores')
// bcrypt ignores everything after 72 bytes, so longer passwords are refused rather than silently cut.
const passwordError = pw => (typeof pw !== 'string' || pw.length < 8 ? 'Password must be at least 8 characters'
  : Buffer.byteLength(pw) > 72 ? 'Password can be at most 72 characters' : '')
const byName = name => db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(name)
// Logging in works with the username or a confirmed email.
const byLogin = s => byName(s) ?? db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(normalizeEmail(s))

// Compared against when the username doesn't exist, so a wrong name takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12)

// Takes the bcrypt hash, made beforehand with the async bcrypt.hash: hashing blocks for a while and shouldn't
// happen inside a transaction.
function createUser(username, hash, { isAdmin = false } = {}) {
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?, ?, ?, datetime('now'))
  `).run(username, hash, isAdmin ? 1 : 0)
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(lastInsertRowid))
}

// privacy: who runs this app, for the privacy page (PRIVACY_* in .env).
router.get('/config', (_req, res) => {
  const user = db.prepare('SELECT id FROM users LIMIT 1').get()
  const { PRIVACY_NAME, PRIVACY_CONTACT, PRIVACY_SERVER_LOCATION, PRIVACY_MAIL_PROVIDER, PRIVACY_PROXY } = process.env
  res.json({
    setupRequired: !user,
    privacy: { name: PRIVACY_NAME || null, contact: PRIVACY_CONTACT || null, serverLocation: PRIVACY_SERVER_LOCATION || null,
      mailProvider: PRIVACY_MAIL_PROVIDER || null, proxy: PRIVACY_PROXY || null },
  })
})

// First start: the first account is the admin.
router.post('/setup', async (req, res, next) => {
  try {
    const setUp = () => !!db.prepare('SELECT id FROM users LIMIT 1').get()
    if (setUp()) return res.status(409).json({ error: 'Already set up' })
    const username = String(req.body.username || '').trim()
    const err = usernameError(username) || passwordError(req.body.password)
    if (err) return res.status(400).json({ error: err })
    const hash = await bcrypt.hash(req.body.password, 12)
    // Checked again: someone else may have finished setting up while this one was hashing.
    if (setUp()) return res.status(409).json({ error: 'Already set up' })
    const user = createUser(username, hash, { isAdmin: true })
    setAuthCookie(res, user)
    res.json({ ok: true })
  } catch (err) { next(err) }
})

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'Username and password required' })
    }
    const user = byLogin(username.trim())
    const valid = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH)
    if (!user || !valid) return res.status(401).json({ error: 'Wrong username or password' })
    if (user.suspended_at) return res.status(403).json({ error: 'This account is suspended. Ask the person who runs Tasted (see Privacy).' })
    setAuthCookie(res, user)
    res.json({ ok: true, mustChangePassword: !!user.must_change_password })
  } catch (err) { next(err) }
})

// Lets the register page say straight away whether a link still works.
router.get('/invite/:code', (req, res) => {
  res.json({ valid: !!findInvite(req.params.code) })
})

router.post('/register', async (req, res, next) => {
  const invite = findInvite(req.body.code)
  if (!invite) return res.status(400).json({ error: 'This invite link is not valid (anymore). Ask for a new one.' })
  const username = String(req.body.username || '').trim()
  // Optional; confirmed through a link before it's stored (account.js).
  const email = normalizeEmail(req.body.email)
  const err = usernameError(username) || passwordError(req.body.password) || (email && emailError(email))
  if (err) return res.status(400).json({ error: err })
  if (byName(username)) return res.status(409).json({ error: 'That username is taken' })
  let hash
  try {
    hash = await bcrypt.hash(req.body.password, 12)
  } catch (e) { return next(e) }
  // Again: someone may have taken the name while this one was hashing.
  if (byName(username)) return res.status(409).json({ error: 'That username is taken' })

  db.exec('BEGIN')
  let user
  try {
    user = createUser(username, hash)
    // Only one registration per invite, even if two arrive at the same time.
    const used = db.prepare("UPDATE invites SET used_by = ?, used_at = datetime('now') WHERE id = ? AND used_at IS NULL").run(user.id, invite.id)
    if (!used.changes) throw new Error('invite used')
    // Whoever invited you is your friend from the start.
    if (invite.created_by) befriend(invite.created_by, user.id)
    db.exec('COMMIT')
  } catch {
    db.exec('ROLLBACK')
    return res.status(400).json({ error: 'This invite link is not valid (anymore). Ask for a new one.' })
  }
  applyDiet(user.id)
  if (email) sendVerification(req, user, email)
  setAuthCookie(res, user)
  res.json({ ok: true })
})

// Forgot password: a link by email, if the account has a confirmed one. Always the same answer, so nobody
// learns who has an account.
router.post('/forgot', (req, res) => {
  sendReset(req, req.body?.login)
  res.json({ ok: true })
})

router.get('/reset/:token', (req, res) => {
  const t = findToken(req.params.token, 'reset')
  res.json({ valid: !!t && !db.prepare('SELECT suspended_at FROM users WHERE id = ?').get(t.user_id)?.suspended_at })
})

// Sets the new password, ends all other sessions and logs this device in.
// Not for a suspended account (the link may have been sent before the suspension).
router.post('/reset', async (req, res, next) => {
  try {
    const invalid = () => res.status(400).json({ error: 'This link is not valid (anymore). Ask for a new one on the login page.' })
    const valid = token => {
      const t = findToken(token, 'reset')
      return t && !db.prepare('SELECT suspended_at FROM users WHERE id = ?').get(t.user_id)?.suspended_at ? t : null
    }
    if (!valid(req.body?.token)) return invalid()
    const err = passwordError(req.body.password)
    if (err) return res.status(400).json({ error: err })
    const hash = await bcrypt.hash(req.body.password, 12)
    // Looked up again after hashing: the link works once, also when it's sent twice at the same time.
    const t = valid(req.body.token)
    if (!t) return invalid()
    dropTokens(t.user_id, 'reset')
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?')
      .run(hash, t.user_id)
    setAuthCookie(res, db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id))
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// The link from the confirmation email; works without being logged in (e.g. opened on another device).
router.post('/verify-email', (req, res) => {
  const { error } = confirmEmail(req.body?.token)
  if (error) return res.status(400).json({ error })
  res.json({ ok: true })
})

router.post('/logout', (_req, res) => {
  clearAuthCookie(res)
  res.json({ ok: true })
})

router.get('/me', requireLogin, (req, res) => {
  const { id, username, isAdmin, mustChangePassword } = req.user
  const welcomed = !!db.prepare("SELECT 1 FROM user_settings WHERE user_id = ? AND key = 'welcomed'").get(id)
  // adminAlerts: things waiting for an admin (requests for more invites, reports, feedback, dishes to add), for
  // the dot on the Users tab.
  if (isAdmin) dropAnsweredAsks()
  const adminAlerts = isAdmin
    ? db.prepare(`SELECT
        (SELECT COUNT(*) FROM user_settings WHERE key = 'moreInvites')
        + (SELECT COUNT(*) FROM reports WHERE status = 'open')
        + (SELECT COUNT(*) FROM feedback WHERE status = 'open')
        + (SELECT COUNT(*) FROM suggestions WHERE status = 'open') AS n`).get().n
    : 0
  res.json({ loggedIn: true, id, username, isAdmin, mustChangePassword, welcomed, catchUpUntil: catchUpUntil(id), shareStats: sharesStats(id),
    friendRequests: incomingCount(id), adminAlerts })
})

// The welcome is shown once per account, on whichever device they log in first.
router.post('/welcomed', requireLogin, (req, res) => {
  db.prepare("INSERT OR IGNORE INTO user_settings (user_id, key, value) VALUES (?, 'welcomed', '1')").run(req.user.id)
  res.json({ ok: true })
})

// Ends every other session; this device stays logged in. After a reset (temporary password) the current
// password isn't asked again, since it was just typed to log in.
router.post('/change-password', requireLogin, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body
    const err = passwordError(newPassword)
    if (err) return res.status(400).json({ error: err })
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (!user.must_change_password) {
      if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.password_hash))) {
        return res.status(401).json({ error: 'Current password is incorrect' })
      }
    }
    if (await bcrypt.compare(newPassword, user.password_hash)) return res.status(400).json({ error: 'Choose a password different from the current one' })
    const hash = await bcrypt.hash(newPassword, 12)
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?')
      .run(hash, user.id)
    setAuthCookie(res, db.prepare('SELECT * FROM users WHERE id = ?').get(user.id))
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// Deletes your own account and everything in it. The last admin can't, so the app always has one.
router.delete('/account', requireLogin, async (req, res, next) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, user.password_hash))) {
      return res.status(401).json({ error: 'Password is incorrect' })
    }
    if (user.is_admin && db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1').get().n === 1) {
      return res.status(400).json({ error: 'You are the only admin, so this account can’t be deleted' })
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
    clearAuthCookie(res)
    res.json({ ok: true })
  } catch (err) { next(err) }
})

export default router
