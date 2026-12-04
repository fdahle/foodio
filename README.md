# Tasted

Live at [tasted.world](https://tasted.world). Formerly called Foodio; only the repo's name still says so.

Track the dishes you've tried from 120 cuisines around the world, with a progress map, ratings, notes, badges and levels.

## Run

```sh
cp .env.example .env        # set SESSION_SECRET (32+ chars, e.g. `openssl rand -hex 32`)
npm install && npm --prefix api install && npm --prefix client install
npm --prefix api run whiten # white-background copies of the illustrations (see below)
npm run dev                 # API on :3000, client on :5173
```

Production: `docker compose up -d --build` (serves on `127.0.0.1:3064` for a reverse proxy in front, data in `./data`,
settings from `.env`).
On first start the app asks you to create the admin account.

**Before hosting, run `npm --prefix api run whiten`** (or, with Docker running,
`docker compose exec app node api/scripts/whiten-images.js`). The illustrations in `data/images/` are in
the repo, but their white-background copies for list rows (`data/images-white/`) are generated, not
committed. Without them the app still works; lists just show the cream-background pictures. Run it again
after new illustrations are added (only missing or outdated copies are made).

The database (`data/tasted.db`) is created on first start; `.env` and everything else in `data/` stay
out of git.

## Users

Friends join through invite links: everyone can create them in Settings (5 in total unless an admin allows more; admins
in the **Users** tab, which lists everyone's).
Each link works once and for 7 days, and only a hash of it is stored. Each user has their own progress, ratings,
notes, diet settings, share link and monthly challenge; the catalogue of dishes is shared.

- The seeded catalogue is edited in `api/seed/` only (an admin's dish sheet shows the dish key to copy); admins can
  still edit dishes they added in the app and their pictures. Everyone can hide dishes for themselves and **suggest a dish**
  (for admins the button says *Add a dish*). Suggestions collect under *Dishes to add* at the bottom of the Users tab and
  are added to the seed by hand (see CLAUDE.md); *Copy list* copies them as text, *Done* ticks one off.
- **Accounts**: an email is optional and only used for "Forgot password?" on the login page; it's stored once
  confirmed through a link. Set `SMTP_*`, `MAIL_FROM` and `APP_URL` in `.env` to send emails (until then they're
  only written to the server log), and `PRIVACY_*` for the privacy page (`/privacy`). Users without an email
  still need an admin to reset their password (below). Everyone can set a display name and pick a dish as
  their picture (Settings).
- **Invites**: everyone can invite 5 people in total (used links and open ones count). Once they're all used
  they can ask for more; the Users tab shows the request and lets you give +5, no limit, or any number.
- **Friends**: whoever invited you is your friend straight away; others are asked by exact username (no
  search) and have to accept, or open your friend link / scan its QR code (Friends tab; renewable, can be
  turned off), which makes them friends straight away. Friends see each other by name in the Friends tab (ranking, dishes they loved,
  recently tried); notes stay private.
- **Moderation**: anyone can block someone (their friend requests then stop arriving; they aren't told) or report
  them (which also blocks); friend requests are capped at 20 a day. Reports show at the top of the Users tab,
  where you can clear a display name or picture, or suspend an account (logged out, can't log in, data kept,
  reversible). Each user shows who invited them, so you can lower that person's invites too.
- **Friends → Everyone** (group stats) is opt-in: only people who share their own progress and ratings see the group's,
  without names, and a number only shows with at least 3 people behind it (`api/group.js`).
- Forgotten password: *Reset password* in the Users tab gives a temporary password to pass on. It ends
  the user's sessions, and after logging in with it they have to choose their own.
- Locked out as the admin: start once with `RESET_PASSWORD=<temporary password, 12+ characters>`, log in
  with it, choose a new password, and remove the variable again.
- Databases from before user accounts are migrated on start: everything belongs to the first account,
  which becomes the admin with username `admin` (rename it in the Users tab).
- Back up `data/` (the SQLite database `tasted.db`, plus `images/` and `images-white/`);
  `sqlite3 data/tasted.db ".backup backup.db"` makes a consistent copy while the app runs.

### Behind nginx (HTTPS)

In production the login cookie is HTTPS-only, so serve it through a TLS proxy. Forward the client address
(used for rate limiting) and allow larger bodies for picture uploads and backup imports:

```nginx
location / {
    proxy_pass http://127.0.0.1:3064;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 10m;
}
```

## Dish illustrations

Dishes show an emoji until an illustration exists at `data/images/<cuisine>/<dish>.webp`.
Illustrations are made in the Gemini app as sheets of 12 dishes (4 × 3 grid) and cut up automatically:

```sh
npm run sheet               # copies the prompt for the next 12 dishes to the clipboard
                            # → paste into Gemini, download the image, run it again to import it
npm run sheet -- --redo     # regenerate the last sheet (e.g. wrong order or a dish looks off)
npm run sheet -- --redo --sheet 12   # the same for any other sheet
npm run sheet -- --reslice  # cut all imported sheets again (after a change to the slicer)
npm run sheet -- --status   # progress
npm run sheet -- --api      # generate the pending sheet through the Gemini API instead (paid,
                            # GEMINI_API_KEY in .env; SHEET_MODEL / SHEET_SIZE override model and 1K/2K/4K)
npm run sheet -- --batch 5  # submit the next 5 sheets as one Gemini batch job (half price, done within 24 h);
                            # any later `npm run sheet` checks the job and imports the sheets when it is done
```

Dishes you tried or wishlisted come first, then cuisines you started. Linked dishes (the same dish in
several cuisines) share one drawing. Sheets are kept in `data/sheets/`.

A one-off sheet with a hand-written manifest (`api/sheets/<name>.json`) can be cut with
`npm --prefix api run slice -- <image> <name>`. `npm --prefix api run images` generates images one by one
through the OpenAI API instead (needs `OPENAI_API_KEY`).

## Licence

[AGPL-3.0](LICENSE): use and change it freely; if you run a modified version for others, publish your changes.
