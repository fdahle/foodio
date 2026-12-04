<script setup>
import { ref, watch } from 'vue'
import StarRating from './StarRating.vue'
import { api } from '../api.js'
import { showToast } from '../toast.js'
import { formatDate } from '../util.js'

// wish: a ☆ button to put an untried dish on the wishlist (or take it off) without opening it.
const props = defineProps({
  dish: { type: Object, required: true }, link: { type: Boolean, default: true }, desc: Boolean,
  mark: { type: Boolean, default: true }, wish: Boolean,
})

const status = ref(props.dish.status)
watch(() => props.dish.status, s => (status.value = s))
const saving = ref(false)
async function toggleWish() {
  if (saving.value) return
  const next = status.value === 'wishlist' ? null : 'wishlist'
  saving.value = true
  try {
    await api(`/dishes/${props.dish.id}/user`, { method: 'PATCH', body: { status: next } })
    status.value = next
    showToast(next ? `Added ${props.dish.name} to your wishlist ☆` : `Removed ${props.dish.name} from your wishlist`)
  } catch (e) {
    showToast(e.message)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <component :is="link ? 'router-link' : 'div'" :to="link ? `/cuisine/${dish.cuisine_id}?dish=${dish.id}` : undefined" class="list-item">
    <span class="thumb">
      <img v-if="dish.image" :src="dish.image" alt="" loading="lazy" />
      <template v-else>{{ dish.emoji || '🍽️' }}</template>
    </span>
    <span class="grow">
      <span class="name">{{ dish.name }}</span>
      <span class="muted"> · {{ dish.cuisine_emoji }} {{ dish.cuisine }}</span>
      <span v-if="dish.tried_on" class="muted"> · {{ formatDate(dish.tried_on) }}</span>
      <span v-if="desc && dish.description" class="muted desc">{{ dish.description }}</span>
      <span v-if="desc && dish.place" class="muted desc">📍 {{ dish.place }}</span>
    </span>
    <button v-if="wish && status !== 'tried'" class="wish-btn" :class="{ on: status === 'wishlist' }" :disabled="saving"
      :title="status === 'wishlist' ? 'Remove from wishlist' : 'Want to try'" :aria-label="status === 'wishlist' ? 'Remove from wishlist' : 'Want to try'"
      :aria-pressed="status === 'wishlist'" @click.prevent.stop="toggleWish">{{ status === 'wishlist' ? '★' : '☆' }}</button>
    <template v-else-if="mark">
      <StarRating v-if="dish.rating" :model-value="dish.rating" readonly />
      <span v-else-if="status === 'tried'" class="mark tried">✓</span>
      <span v-else-if="status === 'wishlist'" class="mark wish">☆</span>
    </template>
    <slot />
  </component>
</template>

<style scoped>
/* 4:3 like the illustrations, so nothing is cropped off the sides. */
.thumb {
  flex: none; width: 3.6rem; aspect-ratio: 4 / 3; border-radius: .5rem; overflow: hidden;
  background: var(--soft); display: grid; place-items: center; font-size: 1.4rem;
}
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.name { font-weight: 600; }
.desc { display: block; margin-top: .15rem; }
.mark { font-weight: 700; }
.mark.tried { color: var(--green); }
.mark.wish { color: var(--amber); }
.wish-btn {
  flex: none; width: 2.2rem; height: 2.2rem; border-radius: 50%; border: 1px solid var(--border);
  background: var(--card, transparent); color: var(--amber); font-size: 1.1rem; cursor: pointer; line-height: 1;
}
.wish-btn.on { background: var(--soft); }
</style>
