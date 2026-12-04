<script setup>
import { ref, computed, onMounted } from 'vue'
import { api } from '../api.js'
import { fold } from '../util.js'
import { showToast, alsoIn } from '../toast.js'
import DishRow from '../components/DishRow.vue'

const dishes = ref(null)
const error = ref('')

onMounted(async () => {
  try {
    dishes.value = await api('/wishlist')
  } catch (e) {
    error.value = e.message
  }
})

// A long wishlist can be narrowed by dish, cuisine or place.
const filter = ref('')
const shown = computed(() => {
  const q = fold(filter.value)
  if (!q) return dishes.value ?? []
  return (dishes.value ?? []).filter(d => [d.name, d.cuisine, d.place].some(t => t && fold(t).includes(q)))
})

const groups = computed(() => {
  const out = new Map()
  for (const d of shown.value) {
    if (!out.has(d.cuisine_id)) out.set(d.cuisine_id, { id: d.cuisine_id, name: d.cuisine, emoji: d.cuisine_emoji, dishes: [] })
    out.get(d.cuisine_id).dishes.push(d)
  }
  return [...out.values()]
})

async function setStatus(d, status) {
  let synced
  try {
    ({ synced } = await api(`/dishes/${d.id}/user`, { method: 'PATCH', body: { status } }))
  } catch (e) {
    showToast(e.message)
    return
  }
  dishes.value = dishes.value.filter(x => x.id !== d.id)
  showToast([status === 'tried' ? `Tried: ${d.name} 🎉` : `Removed ${d.name} from wishlist`, alsoIn(synced)].filter(Boolean).join(' · '), {
    label: 'Undo',
    run: async () => {
      try {
        await api(`/dishes/${d.id}/user`, { method: 'PATCH', body: { status: 'wishlist' } })
        dishes.value = await api('/wishlist')
      } catch (e) {
        showToast(e.message)
      }
    },
  })
}
</script>

<template>
  <h1>Wishlist <span v-if="dishes" class="muted">{{ dishes.length }}</span></h1>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-if="dishes && !dishes.length" class="empty">
    Nothing here yet. Tap “☆ Want to try” on a dish to save it for later.
  </p>
  <input v-if="dishes && dishes.length > 8" v-model="filter" type="search" class="filter" placeholder="🔍 Filter by dish, cuisine or place…" />
  <p v-if="filter && dishes?.length && !shown.length" class="empty">Nothing on your wishlist matches.</p>
  <section v-for="g in groups" :key="g.id">
    <h2><router-link :to="`/cuisine/${g.id}`">{{ g.emoji }} {{ g.name }}</router-link></h2>
    <div class="card list">
      <DishRow v-for="d in g.dishes" :key="d.id" :dish="d" desc :mark="false">
        <div class="actions">
          <button class="btn small primary" title="Mark as tried" @click.prevent.stop="setStatus(d, 'tried')">✓ Tried</button>
          <button class="btn small" title="Remove from wishlist" aria-label="Remove from wishlist" @click.prevent.stop="setStatus(d, null)">✕</button>
        </div>
      </DishRow>
    </div>
  </section>
</template>

<style scoped>
h1 { font-size: 1.4rem; }
.filter { width: 100%; margin-bottom: .5rem; }
.list { padding: .2rem .8rem; }
.actions { display: flex; gap: .35rem; flex: none; }
@media (max-width: 520px) {
  .list-item { flex-wrap: wrap; }
  .actions { width: 100%; padding-left: 2.4rem; }
}
</style>
