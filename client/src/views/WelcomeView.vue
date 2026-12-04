<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api.js'
import { me, loadMe, session } from '../session.js'
import WorldMap from '../components/WorldMap.vue'

// What logged-out visitors of tasted.world see (and where link previews lead). Tasted is invite-only, so
// there's no sign-up here: just what it is, an example map, and the way in. The illustrations are copies in
// client/public/welcome, since /images needs a login.
const overview = ref(null)
const router = useRouter()
onMounted(async () => {
  // First start: straight to creating the admin account.
  api('/auth/config').then(c => c.setupRequired && router.replace('/login')).catch(() => {})
  // A public page, so the router didn't look the session up: do it here to offer "Open Tasted" to someone logged in.
  if (!session.checked) loadMe().then(() => { session.checked = true }).catch(() => {})
  overview.value = await api('/public/overview').catch(() => null)
})

// An example traveller's map: a share of each of these cuisines tried (the rest untouched).
const EXAMPLE = {
  Italian: .7, Japanese: .5, Mexican: .6, Thai: .4, Indian: .35, French: .45, Spanish: .3, Greek: .55, Vietnamese: .25,
  Turkish: .2, Chinese: .3, Korean: .2, American: .4, German: .5, Peruvian: .1, Moroccan: .15, Ethiopian: .1,
  Lebanese: .25, Portuguese: 1, British: .3, Brazilian: .1, Indonesian: .1, Georgian: .2, Australian: .15,
}
const example = computed(() => (overview.value?.cuisines ?? []).map(c => ({
  ...c, tried: Math.round((EXAMPLE[c.name] ?? 0) * c.total),
})))
const dishes = computed(() => overview.value ? `${(Math.floor(overview.value.dishes / 100) * 100).toLocaleString('en')}+` : '3,000+')
const cuisines = computed(() => overview.value?.cuisines.length ?? 120)

const PICTURES = [
  ['ramen-tonkotsu', 'Tonkotsu ramen'], ['tacos-al-pastor', 'Tacos al pastor'], ['pizza-margherita', 'Pizza margherita'],
  ['masala-dosa', 'Masala dosa'], ['pho-bo', 'Phở bò'], ['baklava', 'Baklava'],
]
</script>

<template>
  <div class="welcome">
    <header class="hero">
      <h1>🍽️ Tasted</h1>
      <p class="tagline">Eat your way around the world.</p>
      <p class="muted lead">
        {{ dishes }} dishes from {{ cuisines }} cuisines, from ramen to baklava. Tick off what you’ve tried, rate it,
        remember where, and watch your map fill up.
      </p>
      <div class="cta">
        <router-link v-if="me.id" to="/" class="btn primary">Open Tasted</router-link>
        <router-link v-else to="/login" class="btn primary">Log in</router-link>
      </div>
      <p class="muted small">Tasted is invite-only: to join, ask a friend who’s on it for an invite link.</p>
    </header>

    <div class="pictures">
      <figure v-for="[file, name] in PICTURES" :key="file">
        <img :src="`/welcome/${file}.webp`" :alt="name" width="400" height="300" loading="lazy" />
        <figcaption>{{ name }}</figcaption>
      </figure>
    </div>

    <section class="features">
      <div class="card">
        <h3>🗺️ Your map</h3>
        <p class="muted">Every cuisine is a place on the map, getting greener with each dish you try.</p>
      </div>
      <div class="card">
        <h3>⭐ Ratings & notes</h3>
        <p class="muted">Rate dishes, note where you had them, and keep a wishlist for the next trip or restaurant.</p>
      </div>
      <div class="card">
        <h3>🏅 Badges & levels</h3>
        <p class="muted">Level up as you explore, earn badges, and take on a new challenge every month.</p>
      </div>
      <div class="card">
        <h3>👋 With friends</h3>
        <p class="muted">See what your friends loved and tried lately. Your notes stay private.</p>
      </div>
    </section>

    <WorldMap v-if="example.length" :cuisines="example" title="An example map" class="map" />

    <footer class="muted small">
      No ads, no tracking. <router-link to="/privacy">Privacy</router-link>
    </footer>
  </div>
</template>

<style scoped>
.welcome { max-width: 760px; margin: 0 auto; padding: 2rem 0 3rem; display: flex; flex-direction: column; gap: 1.5rem; }
.hero { text-align: center; display: flex; flex-direction: column; align-items: center; gap: .6rem; }
h1 { margin: 0; font-size: 2.4rem; color: var(--green-dark); }
.tagline { margin: 0; font-size: 1.3rem; font-weight: 600; }
.lead { margin: 0; max-width: 34rem; line-height: 1.5; }
.cta { margin-top: .4rem; }
.cta .btn { padding: .6rem 2rem; font-size: 1.05rem; }
.small { font-size: .85rem; margin: 0; }
.pictures { display: grid; grid-template-columns: repeat(3, 1fr); gap: .6rem; }
figure { margin: 0; border-radius: .9rem; overflow: hidden; background: #ffeedd; position: relative; }
figure img { display: block; width: 100%; height: auto; }
figcaption {
  position: absolute; left: .5rem; bottom: .4rem; font-size: .75rem; color: #1f2937;
  background: rgb(255 255 255 / .8); padding: .1rem .45rem; border-radius: .4rem;
}
.features { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: .6rem; }
.features h3 { margin: 0 0 .3rem; font-size: 1rem; }
.features p { margin: 0; font-size: .9rem; line-height: 1.45; }
footer { text-align: center; }
@media (max-width: 520px) {
  .pictures { grid-template-columns: repeat(2, 1fr); }
  h1 { font-size: 2rem; }
}
</style>
