import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { fold, compact } from './search.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const DATA_DIR = process.env.DATA_DIR || join(__dirname, '..', 'data')

mkdirSync(DATA_DIR, { recursive: true })

const db = new DatabaseSync(join(DATA_DIR, 'tasted.db'))

db.exec('PRAGMA journal_mode = WAL')
// Wait for a lock (another write, or `sqlite3 .backup`) instead of failing straight away with SQLITE_BUSY.
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA foreign_keys = ON')
// For accent-insensitive search (see search.js).
db.function('fold', { deterministic: true }, fold)
db.function('compact', { deterministic: true }, compact)

db.exec(`
  -- AUTOINCREMENT: ids are never reused, so a deleted user's old login can't match a new account.
  CREATE TABLE IF NOT EXISTS users (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    username             TEXT,
    password_hash        TEXT NOT NULL,
    is_admin             INTEGER NOT NULL DEFAULT 0,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    token_version        INTEGER NOT NULL DEFAULT 0,
    created_at           TEXT,
    last_seen            TEXT
  );

  CREATE TABLE IF NOT EXISTS cuisines (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    slug      TEXT NOT NULL UNIQUE,
    name      TEXT NOT NULL,
    emoji     TEXT NOT NULL DEFAULT '🍽️',
    countries TEXT NOT NULL DEFAULT '[]',
    continent TEXT NOT NULL DEFAULT 'Other',
    is_custom INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS regions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    cuisine_id INTEGER NOT NULL REFERENCES cuisines(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    is_custom  INTEGER NOT NULL DEFAULT 0,
    UNIQUE (cuisine_id, name)
  );

  CREATE TABLE IF NOT EXISTS dishes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    key        TEXT UNIQUE,
    cuisine_id INTEGER NOT NULL REFERENCES cuisines(id) ON DELETE CASCADE,
    region_id  INTEGER REFERENCES regions(id) ON DELETE SET NULL,
    slug       TEXT NOT NULL,
    name       TEXT NOT NULL,
    emoji      TEXT,
    tags       TEXT NOT NULL DEFAULT '[]',
    sort       INTEGER NOT NULL DEFAULT 0,
    is_custom  INTEGER NOT NULL DEFAULT 0,
    moved      INTEGER NOT NULL DEFAULT 0,
    UNIQUE (cuisine_id, slug)
  );

  -- Everything below is per user and goes when the user is deleted.
  CREATE TABLE IF NOT EXISTS user_dishes (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dish_id    INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    status     TEXT CHECK (status IN ('tried', 'wishlist')),
    hidden     INTEGER NOT NULL DEFAULT 0,
    tried_on   TEXT,
    rating     INTEGER CHECK (rating BETWEEN 1 AND 5),
    note       TEXT,
    place      TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, dish_id)
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key     TEXT NOT NULL,
    value   TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );

  -- Dishes that don't fit the user's diet (diet.js).
  CREATE TABLE IF NOT EXISTS user_excluded (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, dish_id)
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS user_challenges (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    month    TEXT NOT NULL,
    tag      TEXT NOT NULL,
    dish_ids TEXT NOT NULL,
    PRIMARY KEY (user_id, month)
  );

  CREATE TABLE IF NOT EXISTS shares (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS suggestions (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    cuisine_id INTEGER REFERENCES cuisines(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    note       TEXT,
    status     TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
  );

  -- Problems with a dish (dish_id set) or general ideas and bugs; admins see them in the Users tab.
  CREATE TABLE IF NOT EXISTS feedback (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    dish_id    INTEGER REFERENCES dishes(id) ON DELETE SET NULL,
    kind       TEXT NOT NULL,
    note       TEXT,
    status     TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
  );

  -- Only a hash of the code is stored (invites.js).
  CREATE TABLE IF NOT EXISTS invites (
    id         INTEGER PRIMARY KEY,
    code_hash  TEXT NOT NULL UNIQUE,
    note       TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_at    TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_dishes_cuisine ON dishes(cuisine_id);
`)

// Columns added after the first release; CREATE TABLE IF NOT EXISTS does not add them to existing databases.
const MIGRATIONS = {
  dishes: { description: 'TEXT', wiki: 'TEXT', same_group: 'TEXT', contains: 'TEXT', aka: 'TEXT', related_group: 'TEXT' },
  users: {
    username: 'TEXT', is_admin: 'INTEGER NOT NULL DEFAULT 0', must_change_password: 'INTEGER NOT NULL DEFAULT 0',
    token_version: 'INTEGER NOT NULL DEFAULT 0', created_at: 'TEXT', last_seen: 'TEXT',
    // How many people they may invite (invites.js): NULL is the default, -1 no limit.
    invite_limit: 'INTEGER',
    // Optional, see account.js: email only once confirmed; the avatar is a dish's illustration.
    email: 'TEXT', display_name: 'TEXT', avatar_dish_id: 'INTEGER',
    // Set by an admin: can't log in, and is gone from others' friends lists, until lifted. Data stays.
    suspended_at: 'TEXT',
  },
  // The dish a report was about, by key and name, kept in case the dish leaves the seed before it's handled.
  feedback: { dish_key: 'TEXT', dish_name: 'TEXT' },
}
function addColumns() {
  for (const [table, cols] of Object.entries(MIGRATIONS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name))
    for (const [col, type] of Object.entries(cols)) {
      if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`)
    }
  }
}
addColumns()
db.exec('CREATE INDEX IF NOT EXISTS idx_dishes_same ON dishes(same_group)')
db.exec('CREATE INDEX IF NOT EXISTS idx_dishes_related ON dishes(related_group)')

// From one user to several: the data from before belongs to the first account, which becomes the admin
// (username "admin" until renamed). Tables that had no user column are rebuilt with one.
function migrateToUsers() {
  const cols = t => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name))
  const exists = t => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)
  const reusesIds = !db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get().sql.includes('AUTOINCREMENT')
  const needed = reusesIds || !cols('user_dishes').has('user_id') || cols('shares').has('id') || exists('challenges') || exists('settings')
    || cols('dishes').has('excluded') || !db.prepare('SELECT 1 FROM users WHERE is_admin = 1').get()
  if (!needed) return

  db.exec('PRAGMA foreign_keys = OFF')
  db.exec('BEGIN')
  try {
    if (reusesIds) {
      db.exec(`
        CREATE TABLE users_new (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          username             TEXT,
          password_hash        TEXT NOT NULL,
          is_admin             INTEGER NOT NULL DEFAULT 0,
          must_change_password INTEGER NOT NULL DEFAULT 0,
          token_version        INTEGER NOT NULL DEFAULT 0,
          created_at           TEXT,
          last_seen            TEXT
        );
        INSERT INTO users_new (id, username, password_hash, is_admin, must_change_password, token_version, created_at, last_seen)
          SELECT id, username, password_hash, is_admin, must_change_password, token_version, created_at, last_seen FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `)
    }
    const first = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get()
    if (first && !db.prepare('SELECT 1 FROM users WHERE is_admin = 1').get()) {
      db.prepare("UPDATE users SET is_admin = 1, username = COALESCE(username, 'admin'), created_at = COALESCE(created_at, datetime('now')) WHERE id = ?")
        .run(first.id)
    }
    // Without any account yet (e.g. after an old reset) the data waits for the first one, which gets id 1.
    const owner = first?.id ?? 1

    if (!cols('user_dishes').has('user_id')) {
      db.exec(`
        ALTER TABLE user_dishes RENAME TO user_dishes_old;
        CREATE TABLE user_dishes (
          user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          dish_id    INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
          status     TEXT CHECK (status IN ('tried', 'wishlist')),
          hidden     INTEGER NOT NULL DEFAULT 0,
          tried_on   TEXT,
          rating     INTEGER CHECK (rating BETWEEN 1 AND 5),
          note       TEXT,
          place      TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, dish_id)
        );
      `)
      db.prepare(`
        INSERT INTO user_dishes (user_id, dish_id, status, hidden, tried_on, rating, note, place, updated_at)
        SELECT ?, dish_id, status, hidden, tried_on, rating, note, place, updated_at FROM user_dishes_old
      `).run(owner)
      db.exec('DROP TABLE user_dishes_old')
    }
    if (cols('shares').has('id')) {
      const old = db.prepare('SELECT token, created_at FROM shares').get()
      db.exec(`
        DROP TABLE shares;
        CREATE TABLE shares (
          user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          token      TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `)
      if (old) db.prepare('INSERT INTO shares (user_id, token, created_at) VALUES (?, ?, ?)').run(owner, old.token, old.created_at)
    }
    if (exists('challenges')) {
      db.prepare('INSERT OR IGNORE INTO user_challenges (user_id, month, tag, dish_ids) SELECT ?, month, tag, dish_ids FROM challenges').run(owner)
      db.exec('DROP TABLE challenges')
    }
    if (exists('settings')) {
      db.prepare('INSERT OR IGNORE INTO user_settings (user_id, key, value) SELECT ?, key, value FROM settings').run(owner)
      db.exec('DROP TABLE settings')
    }
    if (cols('dishes').has('excluded')) db.exec('ALTER TABLE dishes DROP COLUMN excluded')
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
}
migrateToUsers()
// Rebuilding users (above) leaves out the columns added since; add them again.
addColumns()
db.exec(`UPDATE feedback SET dish_key = (SELECT key FROM dishes WHERE id = feedback.dish_id),
  dish_name = (SELECT name FROM dishes WHERE id = feedback.dish_id) WHERE dish_id IS NOT NULL AND dish_key IS NULL`)
// Users' own photos of dishes were removed; the files lived in data/photos.
if (db.prepare('PRAGMA table_info(user_dishes)').all().some(c => c.name === 'photo')) db.exec('ALTER TABLE user_dishes DROP COLUMN photo')
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE) WHERE email IS NOT NULL;

  -- Links sent by email (account.js): confirming an address, resetting a password. Only a hash is stored.
  CREATE TABLE IF NOT EXISTS email_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL CHECK (kind IN ('verify', 'reset')),
    email      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_user_dishes_dish ON user_dishes(dish_id);
`)

// Friends (friends.js): one row per pair, from whoever asked; friends once accepted. Whoever invited someone
// is their friend from the start. When the table is new, invites used before that are made friendships once
// (not on every start, or an unfriended inviter would come back).
const hadFriendships = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'friendships'").get()
db.exec(`
  CREATE TABLE IF NOT EXISTS friendships (
    requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    accepted_at  TEXT,
    PRIMARY KEY (requester_id, addressee_id),
    CHECK (requester_id != addressee_id)
  );
  CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id);

  -- Blocking someone (friends.js): their friend requests no longer arrive, without them being told.
  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id)
  );

  -- Reported to the admins (a report also blocks). Kept when the reporter's account goes.
  CREATE TABLE IF NOT EXISTS reports (
    id          INTEGER PRIMARY KEY,
    reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason      TEXT,
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  TEXT NOT NULL
  );
`)
if (!hadFriendships) {
  db.exec(`
    INSERT OR IGNORE INTO friendships (requester_id, addressee_id, created_at, accepted_at)
    SELECT i.created_by, i.used_by, i.used_at, i.used_at FROM invites i
    WHERE i.created_by IS NOT NULL AND i.used_by IS NOT NULL AND i.created_by != i.used_by
      AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.requester_id = i.used_by AND f.addressee_id = i.created_by)
  `)
}

export default db
