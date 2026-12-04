<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../api.js'

// Public. Who runs the app comes from the server's .env (PRIVACY_*); until it's set the page shows placeholders.
// Keep this in step with what the app stores: it's the promise made to everyone who signs up.
const p = ref({})
onMounted(async () => {
  p.value = (await api('/auth/config').catch(() => ({}))).privacy ?? {}
})
const or = (v, placeholder) => v || placeholder
</script>

<template>
  <article class="card privacy">
    <h1>Privacy</h1>
    <p class="muted">Last updated 4 December 2026</p>

    <p>
      Tasted is a small, non-commercial app for friends to keep track of the dishes they try. There are no ads, no
      tracking and no analytics, and nothing is sold or shared with anyone for their purposes.
    </p>

    <h2>Who is responsible</h2>
    <p>
      <b :class="{ placeholder: !p.name }">{{ or(p.name, '[Name of the person running Tasted]') }}</b>,
      reachable at <b :class="{ placeholder: !p.contact }">{{ or(p.contact, '[contact email]') }}</b>.
      Ask there about your data, or to have something corrected or deleted.
    </p>

    <h2>What is stored, and why</h2>
    <ul>
      <li><b>Your account:</b> username, password (only as a secure hash, nobody can read it), when you joined and
        when you last used the app, who invited you, and the invite links you made. Needed to run your account.</li>
      <li><b>Email (optional):</b> only stored once you confirm it, and only used to send you a link if you forget
        your password. Nothing else is ever sent to it.</li>
      <li><b>Display name and picture (optional):</b> what your friends see. The picture is one of the app’s dish
        illustrations, never a photo.</li>
      <li><b>Your food diary:</b> dishes you tried or want to try, dates, ratings, notes, places and hidden dishes,
        your monthly challenges, the badges you’ve earned and app settings.</li>
      <li><b>Diet and allergies (optional):</b> these can say something about your health or beliefs, so they’re
        only stored because you choose them, and only used to hide dishes for you. Nobody else sees them, not even in
        the group stats. Clearing them in Settings deletes them.</li>
      <li><b>Friends:</b> who you’re friends with, open friend requests, and your friend link if you make one.</li>
      <li><b>Blocks and reports:</b> who you blocked, and reports you send about someone (with the reason you
        give), so the person running Tasted can act on them. If you’re suspended, the date is stored; your data stays
        until the suspension is lifted or the account deleted.</li>
      <li><b>Dish suggestions and feedback</b> you send (a problem with a dish, an idea, a bug), with your username,
        so they can be acted on.</li>
    </ul>
    <p>
      The legal basis is providing the app you signed up for (GDPR Art. 6(1)(b)); for diet and allergies it’s your
      consent (Art. 9(2)(a)), which you can withdraw any time by clearing them.
    </p>

    <h2>Who sees what</h2>
    <ul>
      <li><b>Your friends</b> (only people you accepted, or invited) see your name, picture, level, how many dishes you
        tried, your ratings and recently tried dishes. Never your notes, places, diet or email.</li>
      <li><b>Group stats</b> only include you if you turn them on, never with your name, and only as numbers with at
        least 3 people behind them.</li>
      <li><b>A share link</b>, if you make one, shows your map, stats and badges to whoever has it, until you turn it
        off.</li>
      <li><b>Your friend link</b>, if you make one, lets anyone on Tasted who opens it (or scans its QR code) become
        your friend, until you make a new one or turn it off.</li>
      <li><b>The person running Tasted</b> manages the server and can technically access the database. In the app
        they only see usernames, display names, whether someone has an email (not the address), how many dishes
        they tried, when they joined and were last active, who invited whom, invites, reports, and the suggestions and
        feedback you send.</li>
    </ul>

    <h2>Where it’s kept</h2>
    <p>
      On a server in <b :class="{ placeholder: !p.serverLocation }">{{ or(p.serverLocation, '[country of the server]') }}</b>.
      Emails are sent through <b :class="{ placeholder: !p.mailProvider }">{{ or(p.mailProvider, '[email provider]') }}</b>.
      <template v-if="p.proxy">All connections to Tasted go through <b>{{ p.proxy }}</b>,
        to protect the server from attacks. It handles the encrypted connection, so it processes your requests and IP
        address on Tasted’s behalf.</template>
      The app uses one cookie, to keep you logged in; your IP address is kept briefly in memory to limit login
      attempts.
    </p>

    <h2>How long</h2>
    <p>
      Until you delete your account (Settings → Delete account), which removes everything above for good; it’s also
      gone from the server’s backups within 30 days. Password reset links expire after 1 hour, email confirmation
      links after 24 hours.
    </p>

    <h2>Your rights</h2>
    <p>
      You can download all your data (Settings → Export backup: everything above except your password), correct it in the app, and delete your account
      yourself. For anything else, such as questions or objections, use the contact above. You can also complain to
      your national data protection authority.
    </p>

    <router-link to="/" class="muted">← Back to Tasted</router-link>
  </article>
</template>

<style scoped>
.privacy { max-width: 680px; margin: 1rem auto; line-height: 1.55; }
h1 { margin: 0; font-size: 1.5rem; }
h2 { font-size: 1.05rem; margin: 1.4rem 0 .4rem; }
p { margin: .5rem 0; }
ul { margin: .4rem 0; padding-left: 1.2rem; }
li { margin: .35rem 0; }
.placeholder { background: var(--amber); color: #000; padding: 0 .25rem; border-radius: .25rem; }
</style>
