import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { statSync, existsSync } from 'fs'
import { join } from 'path'
import db, { DATA_DIR } from '../db.js'
import { checkMail, mailStatus } from '../mail.js'
import { requireAdmin } from '../middleware/auth.js'
import { createInvite, listInvites, inviteNote, setInviteLimit, clearInviteAsk, dropAnsweredAsks, DEFAULT_INVITES } from '../invites.js'
import { temporaryPassword } from '../users.js'

const router = Router()
router.use(requireAdmin)

const toId = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null)
const adminCount = () => db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1').get().n

// With their invites (used, limit, asked for more). Only whether they have an email, not the address.
router.get('/users', (_req, res) => {
  dropAnsweredAsks()
  res.json(db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_dish_id IS NOT NULL AS has_avatar, u.email IS NOT NULL AS has_email,
      u.is_admin, u.suspended_at, u.created_at, u.last_seen, u.must_change_password,
      (SELECT c.username FROM invites i JOIN users c ON c.id = i.created_by WHERE i.used_by = u.id) AS invited_by,
      -- As on their profile: a dish listed under several cuisines counts once, hidden ones don't count.
      (SELECT COUNT(DISTINCT COALESCE(d.same_group, 'id:' || d.id)) FROM user_dishes x JOIN dishes d ON d.id = x.dish_id
        WHERE x.user_id = u.id AND x.status = 'tried' AND x.hidden = 0) AS tried,
      -- As inviteQuota() in invites.js, for everyone in one query.
      (SELECT COUNT(*) FROM invites i WHERE i.created_by = u.id AND (i.used_at IS NOT NULL OR i.expires_at > datetime('now'))) AS invites_used,
      CASE WHEN u.is_admin OR u.invite_limit = -1 THEN NULL ELSE COALESCE(u.invite_limit, ${DEFAULT_INVITES}) END AS invites_limit,
      EXISTS (SELECT 1 FROM user_settings s WHERE s.user_id = u.id AND s.key = 'moreInvites') AS invites_asked
    FROM users u ORDER BY u.is_admin DESC, u.username COLLATE NOCASE
  `).all().map(({ invites_used, invites_limit, invites_asked, ...u }) =>
    ({ ...u, invites: { used: invites_used, limit: invites_limit, asked: !!invites_asked } })))
})

// Rename, or make/unmake admin (never the last admin).
router.patch('/users/:id', (req, res) => {
  const id = toId(req.params.id)
  const user = id && db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) return res.status(404).json({ error: 'Not found' })
  if ('username' in req.body) {
    const name = String(req.body.username || '').trim()
    if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(name)) return res.status(400).json({ error: 'Username: 3–30 letters, digits, dots, dashes or underscores' })
    if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id != ?').get(name, id)) {
      return res.status(409).json({ error: 'That username is taken' })
    }
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, id)
  }
  // A number of invites in total, or null for no limit; declineInvites answers a request without a change.
  if ('inviteLimit' in req.body) {
    const n = req.body.inviteLimit
    if (n !== null && !(Number.isInteger(n) && n >= 0 && n <= 1000)) return res.status(400).json({ error: 'Invites: a number from 0 to 1000' })
    setInviteLimit(id, n)
  }
  if (req.body.declineInvites) clearInviteAsk(id)
  // Suspending logs them out everywhere and blocks login; admins have to lose admin rights first.
  if ('suspended' in req.body) {
    if (req.body.suspended && (user.is_admin || id === req.user.id)) return res.status(400).json({ error: 'Remove admin rights first' })
    db.prepare(req.body.suspended
      ? "UPDATE users SET suspended_at = datetime('now'), token_version = token_version + 1 WHERE id = ?"
      : 'UPDATE users SET suspended_at = NULL WHERE id = ?').run(id)
  }
  // For an offensive name or picture, without touching the rest of the account.
  if (req.body.clearDisplayName) db.prepare('UPDATE users SET display_name = NULL WHERE id = ?').run(id)
  if (req.body.clearAvatar) db.prepare('UPDATE users SET avatar_dish_id = NULL WHERE id = ?').run(id)
  if ('isAdmin' in req.body) {
    if (!req.body.isAdmin && user.is_admin && adminCount() === 1) return res.status(400).json({ error: 'There has to be at least one admin' })
    db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(req.body.isAdmin ? 1 : 0, id)
  }
  res.json({ ok: true })
})

// A temporary password, shown once to the admin to pass on. After logging in with it the user can do nothing
// but choose their own, which replaces it; all their sessions end now.
router.post('/users/:id/reset-password', async (req, res, next) => {
  try {
    const id = toId(req.params.id)
    if (!id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(404).json({ error: 'Not found' })
    if (id === req.user.id) return res.status(400).json({ error: 'Change your own password in Settings' })
    const password = temporaryPassword()
    const hash = await bcrypt.hash(password, 12)
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?')
      .run(hash, id)
    res.json({ password })
  } catch (err) { next(err) }
})

router.delete('/users/:id', (req, res) => {
  const id = toId(req.params.id)
  if (!id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(404).json({ error: 'Not found' })
  if (id === req.user.id) return res.status(400).json({ error: 'You can’t delete your own account here' })
  db.prepare('DELETE FROM users WHERE id = ?').run(id)
  res.json({ ok: true })
})

// Everyone's invites (each person sees their own under /api/invites).
router.get('/invites', (_req, res) => res.json(listInvites()))

router.post('/invites', (req, res) => res.status(201).json(createInvite(req.user.id, inviteNote(req.body))))

router.delete('/invites/:id', (req, res) => {
  db.prepare('DELETE FROM invites WHERE id = ? AND used_at IS NULL').run(toId(req.params.id))
  res.json({ ok: true })
})

router.get('/suggestions', (_req, res) => {
  res.json(db.prepare(`
    SELECT s.id, s.name, s.note, s.created_at, s.cuisine_id, c.name AS cuisine, c.emoji AS cuisine_emoji, u.username
    FROM suggestions s LEFT JOIN cuisines c ON c.id = s.cuisine_id LEFT JOIN users u ON u.id = s.user_id
    WHERE s.status = 'open' ORDER BY s.created_at
  `).all())
})

// Open reports about people, oldest first; handled ones drop off.
router.get('/reports', (_req, res) => {
  res.json(db.prepare(`
    SELECT r.id, r.reason, r.created_at, r.reported_id, t.username AS reported, t.display_name AS reported_display_name,
      f.username AS reporter
    FROM reports r JOIN users t ON t.id = r.reported_id LEFT JOIN users f ON f.id = r.reporter_id
    WHERE r.status = 'open' ORDER BY r.created_at
  `).all())
})

router.patch('/reports/:id', (req, res) => {
  db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(req.body?.status === 'open' ? 'open' : 'done', toId(req.params.id))
  res.json({ ok: true })
})

// Done (added) or dismissed; 'open' again to undo.
const TRIAGE = ['done', 'dismissed', 'open']
router.patch('/suggestions/:id', (req, res) => {
  const status = TRIAGE.includes(req.body?.status) ? req.body.status : null
  if (!status) return res.status(400).json({ error: 'Invalid status' })
  db.prepare('UPDATE suggestions SET status = ? WHERE id = ?').run(status, toId(req.params.id))
  res.json({ ok: true })
})

router.get('/feedback', (_req, res) => {
  res.json(db.prepare(`
    SELECT f.id, f.kind, f.note, f.created_at, f.dish_id, COALESCE(d.name, f.dish_name) AS dish, COALESCE(d.key, f.dish_key) AS dish_key,
      d.id IS NULL AND f.dish_key IS NOT NULL AS dish_gone, d.cuisine_id,
      c.emoji AS cuisine_emoji, u.username
    FROM feedback f LEFT JOIN dishes d ON d.id = f.dish_id LEFT JOIN cuisines c ON c.id = d.cuisine_id
      LEFT JOIN users u ON u.id = f.user_id
    WHERE f.status = 'open' ORDER BY f.created_at
  `).all())
})

// Done (fixed or answered) or dismissed; 'open' again to undo.
router.patch('/feedback/:id', (req, res) => {
  const status = TRIAGE.includes(req.body?.status) ? req.body.status : null
  if (!status) return res.status(400).json({ error: 'Invalid status' })
  db.prepare('UPDATE feedback SET status = ? WHERE id = ?').run(status, toId(req.params.id))
  res.json({ ok: true })
})

// The most recently handled dishes to add, feedback and reports (newest first), to look back or reopen one.
router.get('/handled', (_req, res) => {
  res.json({
    suggestions: db.prepare(`
      SELECT s.id, s.name, s.note, s.status, s.created_at, c.name AS cuisine, c.emoji AS cuisine_emoji, u.username
      FROM suggestions s LEFT JOIN cuisines c ON c.id = s.cuisine_id LEFT JOIN users u ON u.id = s.user_id
      WHERE s.status != 'open' ORDER BY s.id DESC LIMIT 30`).all(),
    feedback: db.prepare(`
      SELECT f.id, f.kind, f.note, f.status, f.created_at, COALESCE(d.name, f.dish_name) AS dish, COALESCE(d.key, f.dish_key) AS dish_key, u.username
      FROM feedback f LEFT JOIN dishes d ON d.id = f.dish_id LEFT JOIN users u ON u.id = f.user_id
      WHERE f.status != 'open' ORDER BY f.id DESC LIMIT 30`).all(),
    reports: db.prepare(`
      SELECT r.id, r.reason, r.status, r.created_at, t.username AS reported, f.username AS reporter
      FROM reports r JOIN users t ON t.id = r.reported_id LEFT JOIN users f ON f.id = r.reporter_id
      WHERE r.status != 'open' ORDER BY r.id DESC LIMIT 30`).all(),
  })
})

// Health at a glance for the top of the Users tab: who's around, mail, privacy page settings, database size and
// illustrations still to make. ?mail=1 checks the SMTP connection again.
const PRIVACY_VARS = ['PRIVACY_NAME', 'PRIVACY_CONTACT', 'PRIVACY_SERVER_LOCATION', 'PRIVACY_MAIL_PROVIDER']
router.get('/health', async (req, res) => {
  if (req.query.mail) await checkMail()
  const size = f => { try { return statSync(join(DATA_DIR, f)).size } catch { return 0 } }
  let missingImages = 0
  let missingWhite = 0
  const seen = new Set()
  for (const d of db.prepare('SELECT d.key, d.slug, d.same_group, c.slug AS cuisine FROM dishes d JOIN cuisines c ON c.id = d.cuisine_id').all()) {
    const file = `${d.key || `${d.cuisine}/${d.slug}`}.webp`
    if (existsSync(join(DATA_DIR, 'images', file))) {
      if (!existsSync(join(DATA_DIR, 'images-white', file))) missingWhite++
    } else if (!d.same_group || !seen.has(d.same_group)) {
      missingImages++ // linked dishes share one drawing, so a group counts once
    }
    if (d.same_group) seen.add(d.same_group)
  }
  res.json({
    activeWeek: db.prepare("SELECT COUNT(*) AS n FROM users WHERE last_seen > datetime('now', '-7 days') AND suspended_at IS NULL").get().n,
    users: db.prepare('SELECT COUNT(*) AS n FROM users WHERE suspended_at IS NULL').get().n,
    sharing: db.prepare("SELECT COUNT(*) AS n FROM user_settings WHERE key = 'shareStats'").get().n,
    mail: { ...mailStatus },
    privacyMissing: PRIVACY_VARS.filter(v => !process.env[v]),
    dbBytes: size('tasted.db') + size('tasted.db-wal'),
    missingImages,
    missingWhite,
  })
})

export default router
