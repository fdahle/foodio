<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { api } from '../api.js'
import { formatMonth, formatDate, fold, TAG_PLURALS } from '../util.js'
import { me } from '../session.js'
import Avatar from '../components/Avatar.vue'
import StarRating from '../components/StarRating.vue'
import LevelCard from '../components/LevelCard.vue'
import BadgeGrid from '../components/BadgeGrid.vue'
import DishRow from '../components/DishRow.vue'

const data = ref(null)
const activity = ref(null)
const favorites = ref([])
const profile = ref(null)
const challenges = ref([])
const diary = ref([])
const error = ref('')
const hover = ref(null)

onMounted(async () => {
  try {
    const [s, a, f, p, ch, di] = await Promise.all([
      api('/stats'), api('/activity'), api('/favorites'), api('/profile'), api('/challenges'), api('/diary'),
    ])
    data.value = s
    activity.value = a
    favorites.value = f
    profile.value = p
    challenges.value = ch
    diary.value = di
  } catch (e) {
    error.value = e.message
  }
})

// Notes & places, searchable by dish, cuisine, note or place.
const diaryQuery = ref('')
const diaryShown = computed(() => {
  const q = fold(diaryQuery.value.trim())
  return q ? diary.value.filter(d => [d.name, d.cuisine, d.note, d.place].some(t => t && fold(t).includes(q))) : diary.value
})

// Every badge level counts, so a three-level badge is worth three.
const earned = computed(() => data.value?.badges.reduce((s, b) => s + b.tier, 0) ?? 0)
const levels = computed(() => data.value?.badges.reduce((s, b) => s + b.tiers, 0) ?? 0)

// Last 12 months including empty ones, so gaps show as gaps.
const months = computed(() => {
  const counts = Object.fromEntries((activity.value?.months ?? []).map(m => [m.month, m.n]))
  const now = new Date()
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    return { key, n: counts[key] || 0 }
  })
})
const maxMonth = computed(() => Math.max(1, ...months.value.map(m => m.n)))

// All levels and their titles. Opening the list scrolls it to your current level.
const levelList = ref(null)
async function onLevelsToggle(e) {
  if (!e.target.open) return
  await nextTick()
  const box = levelList.value
  const row = box?.querySelector('.current')
  if (row) box.scrollTop = row.offsetTop - box.offsetTop - box.clientHeight / 2 + row.clientHeight / 2
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <template v-if="data">
    <header v-if="profile" class="who row">
      <Avatar :avatar="profile.avatar" :name="profile.displayName || me.username" size="3.2rem" />
      <div class="grow">
        <h1>{{ profile.displayName || me.username }}</h1>
        <span v-if="profile.displayName" class="muted">@{{ me.username }}</span>
      </div>
      <router-link to="/settings" class="btn small">Edit</router-link>
    </header>
    <LevelCard :stats="data.stats">
      <p class="muted xp-help">
        XP: 10 per dish, 2 per rating, 50 per completed region, 100 per monthly challenge, 200 per completed cuisine.
      </p>
      <details class="levels" @toggle="onLevelsToggle">
        <summary>All {{ data.levels.length }} levels</summary>
        <ol ref="levelList" class="level-list">
          <li v-for="l in data.levels" :key="l.level"
            :class="{ reached: l.level < data.stats.level, current: l.level === data.stats.level }">
            <span class="num">{{ l.level }}</span>
            <span class="grow">{{ l.title }}</span>
            <span class="muted">{{ l.level < data.stats.level ? '✓' : l.level === data.stats.level ? 'you’re here' : `${l.xp.toLocaleString()} XP` }}</span>
          </li>
        </ol>
      </details>
    </LevelCard>

    <section class="card block chart">
      <h3>Dishes tried per month</h3>
      <div class="readout muted">
        <template v-if="hover">{{ formatMonth(hover.key) }}: <b>{{ hover.n }}</b> dish{{ hover.n === 1 ? '' : 'es' }}</template>
        <template v-else>Last 12 months · {{ months.reduce((s, m) => s + m.n, 0) }} dishes</template>
      </div>
      <div class="bars" @mouseleave="hover = null">
        <div v-for="m in months" :key="m.key" class="col" :class="{ active: hover?.key === m.key }"
          tabindex="0" :aria-label="`${formatMonth(m.key)}: ${m.n}`"
          @mouseenter="hover = m" @focus="hover = m" @blur="hover = null">
          <div class="fill" :style="{ height: m.n ? `${(m.n / maxMonth) * 100}%` : '0' }" />
        </div>
      </div>
      <div class="labels">
        <span v-for="(m, i) in months" :key="m.key" class="muted">{{ i % 2 === 0 ? formatMonth(m.key) : '' }}</span>
      </div>
    </section>

    <div class="two">
      <section class="card block">
        <h3>Recently tried</h3>
        <div class="list scroll">
          <DishRow v-for="d in activity.recent" :key="d.id" :dish="d" />
          <p v-if="!activity.recent.length" class="empty">Nothing yet. Mark a dish as tried!</p>
        </div>
      </section>
      <section class="card block">
        <h3>Favorites</h3>
        <div class="list scroll">
          <DishRow v-for="d in favorites" :key="d.id" :dish="d" />
          <p v-if="!favorites.length" class="empty">Rate dishes 4★ or more to see them here.</p>
        </div>
      </section>
    </div>

    <section class="card block">
      <h3>Notes & places <span class="muted count">{{ diary.length }}</span></h3>
      <input v-if="diary.length > 5" v-model="diaryQuery" type="search" placeholder="🔍 Search your notes and places…" />
      <div class="list scroll">
        <router-link v-for="d in diaryShown" :key="d.id" :to="`/cuisine/${d.cuisine_id}?dish=${d.id}`" class="list-item diary">
          <span class="grow">
            <b>{{ d.name }}</b><span class="muted"> · {{ d.cuisine_emoji }} {{ d.cuisine }}<template v-if="d.tried_on"> · {{ formatDate(d.tried_on) }}</template><template v-else-if="d.status === 'wishlist'"> · ☆ to try</template></span>
            <span v-if="d.place" class="muted line">📍 {{ d.place }}</span>
            <span v-if="d.note" class="line note">“{{ d.note }}”</span>
          </span>
          <StarRating v-if="d.rating" :model-value="d.rating" readonly />
        </router-link>
        <p v-if="!diary.length" class="empty">Notes and places you add to a dish show up here, like a food diary.</p>
        <p v-else-if="!diaryShown.length" class="empty">Nothing matches.</p>
      </div>
    </section>

    <section v-if="challenges.length" class="card block">
      <h3>Monthly challenges <span class="muted count">{{ challenges.filter(c => c.done).length }} completed</span></h3>
      <div class="challenges">
        <div v-for="c in challenges" :key="c.month" class="challenge" :class="{ done: c.done }">
          <b>{{ formatMonth(c.month) }}</b>
          <span class="muted">{{ TAG_PLURALS[c.tag] || c.tag }}</span>
          <span>{{ c.done ? '✓ done' : `${c.tried}/${c.total}` }}</span>
        </div>
      </div>
    </section>

    <section class="card block">
      <h3>Badges <span class="muted count">{{ earned }} / {{ levels }}</span></h3>
      <BadgeGrid :badges="data.badges" />
    </section>
  </template>
</template>

<style scoped>
.xp-help { margin: 0; font-size: .8rem; }
.levels summary { cursor: pointer; font-size: .9rem; }
.level-list {
  list-style: none; margin: .5rem 0 0; padding: 0; max-height: 18rem; overflow-y: auto; overscroll-behavior: contain;
  border: 1px solid var(--border); border-radius: .6rem;
}
.level-list li { display: flex; gap: .6rem; align-items: center; padding: .4rem .7rem; font-size: .9rem; }
.level-list li + li { border-top: 1px solid var(--border); }
.level-list .num { width: 1.6rem; text-align: right; font-weight: 700; color: var(--muted); }
.level-list .reached { color: var(--muted); }
.level-list .current { background: var(--soft); font-weight: 700; }
.level-list .current .num { color: var(--green-dark); }
.block { margin-top: .75rem; display: flex; flex-direction: column; gap: .6rem; }
.block h3 { margin: 0; }
.count { font-weight: 400; font-size: .85rem; }
.readout { min-height: 1.2rem; }
.readout b { color: var(--text); }
.bars { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; height: 140px; align-items: end; border-bottom: 1px solid var(--border); }
.col { height: 100%; display: flex; align-items: flex-end; justify-content: center; cursor: default; outline: none; border-radius: 4px 4px 0 0; }
.col.active { background: var(--soft); }
.fill { width: 60%; max-width: 28px; background: var(--green); border-radius: 4px 4px 0 0; min-height: 0; }
.labels { display: grid; grid-template-columns: repeat(12, 1fr); text-align: center; }
.labels span { font-size: .7rem; white-space: nowrap; }
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 0 .75rem; }
.who { gap: .8rem; margin-bottom: .75rem; }
.who h1 { margin: 0; font-size: 1.3rem; }
.diary .line { display: block; margin-top: .15rem; font-size: .88rem; }
.diary .note { white-space: pre-line; overflow-wrap: anywhere; }
.challenges { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: .5rem; }
.challenge { display: flex; flex-direction: column; gap: .1rem; padding: .5rem .6rem; border: 1px solid var(--border); border-radius: .6rem; font-size: .85rem; }
.challenge.done { border-color: var(--tried-border); background: var(--soft); }
/* Long lists scroll inside their card instead of stretching the page. */
.scroll { max-height: 22rem; overflow-y: auto; overscroll-behavior: contain; }
</style>
