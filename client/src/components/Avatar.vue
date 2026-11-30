<script setup>
// Someone's picture: the illustration of the dish they chose, its emoji while there's no illustration, or the
// first letter of their name without one.
defineProps({ avatar: { type: Object, default: null }, name: { type: String, default: '' }, size: { type: String, default: '2.4rem' } })
</script>

<template>
  <span class="avatar" :style="{ width: size, height: size, fontSize: `calc(${size} * .5)` }" aria-hidden="true">
    <img v-if="avatar?.image" :src="avatar.image" alt="" loading="lazy" />
    <template v-else-if="avatar">{{ avatar.emoji || '🍽️' }}</template>
    <b v-else>{{ name.slice(0, 1).toUpperCase() }}</b>
  </span>
</template>

<style scoped>
.avatar {
  flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center;
  background: var(--soft); color: var(--green-dark); border: 1px solid var(--border);
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
</style>
