import { Router } from 'express'
import db from '../db.js'
import { cuisineProgress, computeStats, computeBadges } from '../stats.js'

const router = Router()

// A share link shows one user's map, stats and earned badges (not while they're suspended). Tokens are long random strings with a unique
// index, so looking one up doesn't reveal anything about other tokens.
router.get('/profile/:token', (req, res) => {
  const token = String(req.params.token)
  const row = /^[0-9a-f]{48}$/.test(token) && db.prepare(`
    SELECT s.user_id, COALESCE(u.display_name, u.username) AS name FROM shares s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND u.suspended_at IS NULL
  `).get(token)
  if (!row) return res.status(404).json({ error: 'Not found' })
  const cuisines = cuisineProgress(row.user_id)
  const stats = computeStats(row.user_id, cuisines)
  res.json({ name: row.name, stats, badges: computeBadges(stats, row.user_id), cuisines })
})

// For the landing page (logged out): the catalogue's size and each cuisine's countries, for an example map.
// Nothing about users.
router.get('/overview', (_req, res) => {
  const cuisines = db.prepare(`
    SELECT c.slug, c.name, c.countries, COUNT(d.id) AS total FROM cuisines c LEFT JOIN dishes d ON d.cuisine_id = c.id
    WHERE c.is_custom = 0 GROUP BY c.id ORDER BY c.name
  `).all().map(c => ({ ...c, countries: JSON.parse(c.countries) }))
  const dishes = db.prepare('SELECT COUNT(DISTINCT COALESCE(same_group, id)) AS n FROM dishes WHERE is_custom = 0').get().n
  res.json({ dishes, cuisines })
})

export default router
