import db from './db.js'
import { EXCLUDED } from './diet.js'
// One theme per calendar month.
const THEMES = ['soup', 'dessert', 'vegetarian', 'street', 'noodles', 'seafood', 'drink', 'spicy', 'snack', 'bread', 'vegan', 'deli']

// Server-local time (set TZ in the container) so the challenge rolls over at local midnight.
const month = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Everyone gets the same theme in a month, but their own three dishes (fitting their diet and not tried yet,
// and never the same dish listed under two cuisines). `keep` are dishes already picked that stay; the rest
// fills up to three, from other parts of the world where possible.
const OPEN = `COALESCE(u.hidden, 0) = 0 AND NOT ${EXCLUDED} AND COALESCE(u.status, '') != 'tried'`
function pickDishes(uid, tag, keep = []) {
  const info = `SELECT d.id, COALESCE(d.same_group, 'id:' || d.id) AS dish, c.continent FROM dishes d
    JOIN cuisines c ON c.id = d.cuisine_id LEFT JOIN user_dishes u ON u.dish_id = d.id AND u.user_id = $uid`
  const kept = keep.length ? db.prepare(`${info} WHERE d.id IN (${keep.map(() => '?').join(',')})`).all({ uid }, ...keep) : []
  const candidates = shuffle(db.prepare(`${info} WHERE d.tags LIKE ? AND ${OPEN}`).all({ uid }, `%"${tag}"%`))

  const picked = []
  const continents = new Set()
  const dishes = new Set()
  const take = c => { picked.push(c.id); continents.add(c.continent); dishes.add(c.dish) }
  kept.forEach(take)
  for (const c of candidates) {
    if (picked.length >= 3) break
    if (!continents.has(c.continent) && !dishes.has(c.dish)) take(c)
  }
  for (const c of candidates) {
    if (picked.length >= 3) break
    if (!dishes.has(c.dish)) take(c)
  }
  return picked
}

// The month's theme, or when nothing of it fits someone (a vegan in the cheese & charcuterie month, a vegetarian in
// the seafood month) the next theme that does, so nobody gets an empty challenge or loses their streak.
function pickTheme(uid, m) {
  const start = Number(m.slice(5, 7)) - 1
  let first = null
  for (let i = 0; i < THEMES.length; i++) {
    const tag = THEMES[(start + i) % THEMES.length]
    const picked = pickDishes(uid, tag)
    first ??= { tag, picked }
    if (picked.length) return { tag, picked }
  }
  return first
}

function createChallenge(uid, m) {
  const { tag, picked } = pickTheme(uid, m)
  const ids = JSON.stringify(picked)
  db.prepare('INSERT INTO user_challenges (user_id, month, tag, dish_ids) VALUES (?, ?, ?, ?)').run(uid, m, tag, ids)
  return { month: m, tag, dish_ids: ids }
}

// The challenge's dishes that still count: tried, or still fitting the diet and not hidden.
function stillOpen(uid, ids) {
  if (!ids.length) return []
  const ok = new Set(db.prepare(`
    SELECT d.id FROM dishes d LEFT JOIN user_dishes u ON u.dish_id = d.id AND u.user_id = $uid
    WHERE d.id IN (${ids.map(() => '?').join(',')}) AND (u.status = 'tried' OR (COALESCE(u.hidden, 0) = 0 AND NOT ${EXCLUDED}))
  `).all({ uid }, ...ids).map(r => r.id))
  return ids.filter(id => ok.has(id))
}

export function currentChallenge(uid) {
  const m = month()
  const row = db.prepare('SELECT * FROM user_challenges WHERE user_id = ? AND month = ?').get(uid, m) || createChallenge(uid, m)
  let ids = JSON.parse(row.dish_ids)
  // Dishes that stopped fitting (the diet was set after the challenge was picked, e.g. right after joining; a
  // dish was hidden or deleted) are swapped for others; when nothing fitted, the theme is picked again.
  const kept = stillOpen(uid, ids)
  if (kept.length < ids.length || !ids.length) {
    let tag = row.tag
    let picked = pickDishes(uid, tag, kept)
    if (!picked.length) ({ tag, picked } = pickTheme(uid, m))
    if (tag !== row.tag || JSON.stringify(picked) !== row.dish_ids) {
      db.prepare('UPDATE user_challenges SET tag = ?, dish_ids = ? WHERE user_id = ? AND month = ?').run(tag, JSON.stringify(picked), uid, m)
    }
    row.tag = tag
    ids = picked
  }
  const dishes = ids.length
    ? db.prepare(`
        SELECT d.id, d.name, d.emoji, d.description, c.id AS cuisine_id, c.name AS cuisine, c.emoji AS cuisine_emoji, c.continent, u.status,
          d.key, d.slug, c.slug AS cuisine_slug
        FROM dishes d JOIN cuisines c ON c.id = d.cuisine_id
        LEFT JOIN user_dishes u ON u.dish_id = d.id AND u.user_id = $uid
        WHERE d.id IN (${ids.map(() => '?').join(',')})
      `).all({ uid }, ...ids)
    : []
  return { month: m, tag: row.tag, dishes, done: dishes.length > 0 && dishes.every(d => d.status === 'tried') }
}

// Months ('YYYY-MM') whose challenge dishes this user has all tried. Dishes deleted since don't count,
// the same as in currentChallenge.
export function completedChallengeMonths(uid) {
  const months = []
  for (const row of db.prepare('SELECT month, dish_ids FROM user_challenges WHERE user_id = ? ORDER BY month').all(uid)) {
    const ids = JSON.parse(row.dish_ids)
    if (!ids.length) continue
    const { total, tried } = db.prepare(`
      SELECT COUNT(*) AS total, COUNT(CASE WHEN u.status = 'tried' THEN 1 END) AS tried
      FROM dishes d LEFT JOIN user_dishes u ON u.dish_id = d.id AND u.user_id = ?
      WHERE d.id IN (${ids.map(() => '?').join(',')})
    `).get(uid, ...ids)
    if (total > 0 && tried === total) months.push(row.month)
  }
  return months
}

export const challengesCompleted = uid => completedChallengeMonths(uid).length

// Every month's challenge so far, newest first: its theme and how many of its dishes were tried.
export function pastChallenges(uid) {
  return db.prepare('SELECT month, tag, dish_ids FROM user_challenges WHERE user_id = ? ORDER BY month DESC').all(uid).map(row => {
    const ids = JSON.parse(row.dish_ids)
    const { total, tried } = ids.length
      ? db.prepare(`
          SELECT COUNT(*) AS total, COUNT(CASE WHEN u.status = 'tried' THEN 1 END) AS tried
          FROM dishes d LEFT JOIN user_dishes u ON u.dish_id = d.id AND u.user_id = ?
          WHERE d.id IN (${ids.map(() => '?').join(',')})`).get(uid, ...ids)
      : { total: 0, tried: 0 }
    return { month: row.month, tag: row.tag, total, tried, done: total > 0 && tried === total }
  })
}
