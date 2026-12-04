<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { api } from '../api.js'
import Avatar from './Avatar.vue'
import DishRow from './DishRow.vue'
import StarRating from './StarRating.vue'

// You next to one friend, from tapping them in the ranking (api/friends.js compareWith). Notes stay private.
const props = defineProps({ friendId: { type: Number, required: true } })
const emit = defineEmits(['close'])

const data = ref(null)
const error = ref('')
const tab = ref('loved')

onMounted(async () => {
  try {
    data.value = await api(`/friends/${props.friendId}/compare`)
    if (!data.value.loved.length) tab.value = 'both'
  } catch (e) {
    error.value = e.message
  }
})

const shown = d => d.displayName || d.username

const onKey = e => { if (e.key === 'Escape') emit('close') }
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="sheet card stack" role="dialog" aria-modal="true" :aria-label="data ? `You and ${shown(data)}` : 'Friend'">
      <button type="button" class="close link" aria-label="Close" @click="emit('close')">✕</button>
      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="!data" class="muted">Loading…</p>
      <template v-else>
        <header class="row who">
          <Avatar :avatar="data.avatar" :name="shown(data)" size="3rem" />
          <div class="grow">
            <h2>{{ shown(data) }}</h2>
            <span class="muted">Level {{ data.level }} · {{ data.title }} · {{ data.tried }} dishes · {{ data.cuisines }} cuisines</span>
          </div>
        </header>

        <div v-if="data.topCuisines.length" class="stack">
          <span class="label muted">Their top cuisines</span>
          <div class="chips">
            <router-link v-for="c in data.topCuisines" :key="c.id" :to="`/cuisine/${c.id}`" class="chip" @click="emit('close')">
              {{ c.emoji }} {{ c.name }} <span class="muted">{{ c.tried }}/{{ c.total }}</span>
            </router-link>
          </div>
        </div>

        <div class="chips" role="tablist">
          <button class="chip" role="tab" :aria-selected="tab === 'loved'" :class="{ active: tab === 'loved' }" @click="tab = 'loved'">
            Loved, not tried by you <span class="muted">{{ data.loved.length }}</span>
          </button>
          <button class="chip" role="tab" :aria-selected="tab === 'both'" :class="{ active: tab === 'both' }" @click="tab = 'both'">
            You both tried <span class="muted">{{ data.bothCount }}</span>
          </button>
        </div>

        <div v-if="tab === 'loved'" class="list scroll">
          <DishRow v-for="d in data.loved" :key="d.id" :dish="d" :mark="false" wish @click="emit('close')">
            <StarRating :model-value="d.theirRating" readonly />
          </DishRow>
          <p v-if="!data.loved.length" class="empty">Nothing rated 4★ or more that you haven’t tried.</p>
        </div>
        <div v-else class="list scroll">
          <DishRow v-for="d in data.both" :key="d.id" :dish="d" :mark="false" @click="emit('close')">
            <span class="ratings">
              <span class="muted small">them</span><StarRating v-if="d.theirRating" :model-value="d.theirRating" readonly /><span v-else class="muted small">–</span>
              <span class="muted small">you</span><StarRating v-if="d.rating" :model-value="d.rating" readonly /><span v-else class="muted small">–</span>
            </span>
          </DishRow>
          <p v-if="!data.bothCount" class="empty">No dish you’ve both tried yet.</p>
          <p v-else-if="data.bothCount > data.both.length" class="muted small">And {{ data.bothCount - data.both.length }} more.</p>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed; inset: 0; z-index: 50; background: var(--overlay);
  display: flex; align-items: center; justify-content: center; padding: 1rem;
}
.sheet { position: relative; width: 100%; max-width: 560px; max-height: calc(100vh - 2rem); overflow-y: auto; border-radius: 1.1rem; padding: 1rem; }
h2 { margin: 0; padding-right: 2.4rem; font-size: 1.15rem; }
p { margin: 0; }
.who { gap: .7rem; }
.label { font-size: .85rem; }
.scroll { max-height: 22rem; overflow-y: auto; overscroll-behavior: contain; }
.ratings { display: grid; grid-template-columns: auto auto; gap: .1rem .35rem; align-items: center; justify-items: start; flex: none; }
.small { font-size: .75rem; }
.close {
  position: absolute; top: .6rem; right: .6rem;
  width: 2rem; height: 2rem; border-radius: 50%; background: var(--close-bg); color: var(--text); font-size: 1rem;
}
</style>
