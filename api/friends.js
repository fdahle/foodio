import db from './db.js'
import { computeStats } from './stats.js'
import { EXCLUDED } from './diet.js'

// Friends see each other's progress by name (the Friends tab in Stats). It takes both: someone asks by exact
// username (no search, so nobody can list who's on Foodio) and the other accepts. Inviting someone makes
// you friends straight away. Notes stay private.
// Anyone can be blocked or reported to the admins (which also blocks). A blocked person's requests are still
// stored, so to them they look like they're waiting, but they never show up for the one who blocked. Suspended accounts drop out of everyone's lists until the suspension is lifted.

const OTHER = 'CASE WHEN f.requester_id = $uid THEN f.addressee_id ELSE f.requester_id END'
const MINE = '(f.requester_id = $uid OR f.addressee_id = $uid)'
const NOT_BLOCKED = `AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = $uid AND b.blocked_id = ${OTHER})`

export const friendIds = uid => db.prepare(`
  SELECT ${OTHER} AS id FROM friendships f JOIN users u ON u.id = ${OTHER}
  WHERE ${MINE} AND f.accepted_at IS NOT NULL AND u.suspended_at IS NULL
`).all({ uid }).map(r => r.id)

const pair = (uid, other) => db.prepare(`
  SELECT * FROM friendships f WHERE (f.requester_id = $uid AND f.addressee_id = $other) OR (f.requester_id = $other AND f.addressee_id = $uid)
`).get({ uid, other })

export function listFriends(uid) {
  const rows = db.prepare(`
    SELECT ${OTHER} AS id, u.username, u.display_name AS displayName, f.requester_id = $uid AS asked, f.accepted_at
    FROM friendships f JOIN users u ON u.id = ${OTHER}
    WHERE ${MINE} AND u.suspended_at IS NULL ${NOT_BLOCKED}
    ORDER BY u.username COLLATE NOCASE
  `).all({ uid })
  const out = ({ id, username, displayName }) => ({ id, username, displayName })
  return {
    friends: rows.filter(r => r.accepted_at).map(out),
    incoming: rows.filter(r => !r.accepted_at && !r.asked).map(out),
    outgoing: rows.filter(r => !r.accepted_at && r.asked).map(out),
    blocked: db.prepare(`
      SELECT u.id, u.username, u.display_name AS displayName FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = ? ORDER BY u.username COLLATE NOCASE
    `).all(uid),
  }
}

export const incomingCount = uid => db.prepare(`
  SELECT COUNT(*) AS n FROM friendships f JOIN users u ON u.id = f.requester_id
  WHERE f.addressee_id = $uid AND f.accepted_at IS NULL AND u.suspended_at IS NULL ${NOT_BLOCKED}
`).get({ uid }).n

const blocked = (blocker, blockedId) => !!db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blocker, blockedId)

export function befriend(a, b) {
  if (a === b || pair(a, b)) return
  db.prepare("INSERT INTO friendships (requester_id, addressee_id, created_at, accepted_at) VALUES (?, ?, datetime('now'), datetime('now'))").run(a, b)
}

// Asking someone who already asked you accepts theirs. Returns 'requested' or 'friends', or an error message.
export function requestFriend(uid, username) {
  const name = String(username || '').trim()
  if (!name) return { error: 'Enter a username' }
  const other = db.prepare('SELECT id, suspended_at FROM users WHERE username = ? COLLATE NOCASE').get(name)
  if (!other) return { error: `Nobody is called “${name}” on Foodio. Check the spelling, or send them an invite.` }
  if (other.id === uid) return { error: 'That’s you 🙂' }
  if (blocked(uid, other.id)) return { error: 'You blocked them. Unblock them below first.' }
  const p = pair(uid, other.id)
  if (p?.accepted_at) return { error: 'You’re friends already' }
  if (p && p.requester_id === uid) return { error: 'You asked already; waiting for them to accept' }
  // Their own request to you counts as accepted, unless you were blocked (you can't see that it isn't).
  if (p && !blocked(other.id, uid)) {
    accept(uid, other.id)
    return { result: 'friends' }
  }
  db.prepare("INSERT INTO friendships (requester_id, addressee_id, created_at) VALUES (?, ?, datetime('now'))").run(uid, other.id)
  return { result: 'requested' }
}

export const accept = (uid, other) =>
  db.prepare("UPDATE friendships SET accepted_at = datetime('now') WHERE requester_id = ? AND addressee_id = ? AND accepted_at IS NULL").run(other, uid).changes > 0

// Unfriend, decline or withdraw a request: the row goes either way.
export const removeFriend = (uid, other) =>
  db.prepare('DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').run(uid, other, other, uid)

// Blocking ends a friendship or request between the two.
export function block(uid, other) {
  if (uid === other || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(other)) return false
  db.prepare("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, datetime('now'))").run(uid, other)
  removeFriend(uid, other)
  return true
}

export const unblock = (uid, other) => db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(uid, other)

// Only about someone you're connected to (friend, request either way, or blocked), with a few open at a time.
export function report(uid, other, reason) {
  const connected = pair(uid, other) || blocked(uid, other)
  if (!connected) return { error: 'You can only report people you’re in touch with' }
  const open = db.prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND status = 'open'").get(uid).n
  if (open >= 10) return { error: 'You have many open reports already; the admin will look at them soon' }
  db.prepare("INSERT INTO reports (reporter_id, reported_id, reason, created_at) VALUES (?, ?, ?, datetime('now'))")
    .run(uid, other, String(reason || '').trim().slice(0, 300) || null)
  block(uid, other)
  return {}
}

// The Friends tab. Dish rows carry key/slug/cuisine_slug for the image (withImage in routes/food.js).
export function friendsStats(uid) {
  const ids = friendIds(uid)
  const people = new Map(db.prepare(`SELECT id, username, display_name, avatar_dish_id FROM users WHERE id IN (${[uid, ...ids].join(',')})`)
    .all().map(u => [u.id, u]))
  // What friends see: the display name if there is one.
  const names = new Map([...people].map(([id, u]) => [id, u.display_name || u.username]))

  const ranking = [uid, ...ids].map(id => {
    const s = computeStats(id)
    const u = people.get(id)
    return { id, username: u.username, displayName: u.display_name, avatarDishId: u.avatar_dish_id, you: id === uid,
      level: s.level, title: s.title, tried: s.tried, cuisines: s.cuisinesStarted }
  }).sort((a, b) => b.tried - a.tried || b.level - a.level || names.get(a.id).localeCompare(names.get(b.id)))
  if (!ids.length) return { ranking, loved: [], recent: [] }

  const inFriends = `(${ids.join(',')})`
  const DISH_COLS = `d.id, d.name, d.emoji, c.id AS cuisine_id, c.name AS cuisine, c.emoji AS cuisine_emoji,
    d.key, d.slug, c.slug AS cuisine_slug`

  // Rated 4★+ by a friend, not tried by you (nor hidden by you or against your diet). A dish listed under
  // several cuisines shows once.
  const lovedRows = db.prepare(`
    SELECT ${DISH_COLS}, u.user_id, u.rating, COALESCE(d.same_group, 'id:' || d.id) AS ident
    FROM user_dishes u JOIN dishes d ON d.id = u.dish_id JOIN cuisines c ON c.id = d.cuisine_id
    LEFT JOIN user_dishes me ON me.dish_id = d.id AND me.user_id = $uid
    WHERE u.user_id IN ${inFriends} AND u.status = 'tried' AND u.rating >= 4 AND u.hidden = 0
      AND COALESCE(me.status, '') != 'tried' AND COALESCE(me.hidden, 0) = 0 AND NOT ${EXCLUDED}
    ORDER BY d.sort
  `).all({ uid })
  const loved = new Map()
  for (const { user_id, rating, ident, ...d } of lovedRows) {
    const e = loved.get(ident) ?? loved.set(ident, { ...d, by: [] }).get(ident)
    if (!e.by.some(b => b.username === names.get(user_id))) e.by.push({ username: names.get(user_id), rating })
  }
  const avg = e => e.by.reduce((s, b) => s + b.rating, 0) / e.by.length

  const recent = db.prepare(`
    SELECT ${DISH_COLS}, u.user_id, u.tried_on, u.rating
    FROM user_dishes u JOIN dishes d ON d.id = u.dish_id JOIN cuisines c ON c.id = d.cuisine_id
    WHERE u.user_id IN ${inFriends} AND u.status = 'tried' AND u.hidden = 0 AND u.tried_on IS NOT NULL
      AND (d.same_group IS NULL OR d.key = d.same_group)
    ORDER BY u.tried_on DESC, u.updated_at DESC LIMIT 30
  `).all().map(({ user_id, ...d }) => ({ ...d, username: names.get(user_id) }))

  return {
    ranking,
    loved: [...loved.values()].sort((a, b) => avg(b) - avg(a) || b.by.length - a.by.length).slice(0, 30),
    recent,
  }
}
