import { config } from 'dotenv'
import { fileURLToPath } from 'url'
import { join, dirname } from 'path'

// Loads .env. Has to be the first import of index.js: imports run before the importing module's own code,
// and db.js (DATA_DIR) and middleware/auth.js (NODE_ENV) read process.env as soon as they're imported.
// Variables already set (e.g. by Docker) win over .env.
config({ path: join(dirname(fileURLToPath(import.meta.url)), '..', '.env') })
