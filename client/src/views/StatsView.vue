<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { me } from '../session.js'
import { loadPref, savePref } from '../util.js'
import FriendsStats from '../components/FriendsStats.vue'
import EveryoneStats from '../components/EveryoneStats.vue'

// Two tabs: your friends by name, and everyone who shares their stats, anonymously. A waiting friend request
// opens the Friends tab.
// ?tab=friends (e.g. after adding someone through their friend link) opens that tab.
const tab = ref(useRoute().query.tab === 'friends' || me.friendRequests ? 'friends' : loadPref('statsTab', 'friends'))
watch(tab, v => savePref('statsTab', v))
</script>

<template>
  <h1>Friends</h1>
  <div class="chips tabs" role="tablist">
    <button class="chip" role="tab" :aria-selected="tab === 'friends'" :class="{ active: tab === 'friends' }" @click="tab = 'friends'">
      Friends<span v-if="me.friendRequests" class="count"> · {{ me.friendRequests }} new</span>
    </button>
    <button class="chip" role="tab" :aria-selected="tab === 'everyone'" :class="{ active: tab === 'everyone' }" @click="tab = 'everyone'">Everyone</button>
  </div>
  <FriendsStats v-if="tab === 'friends'" />
  <EveryoneStats v-else />
</template>

<style scoped>
h1 { font-size: 1.4rem; margin-bottom: .6rem; }
.tabs { margin-bottom: .9rem; }
.tabs .chip { font-size: .95rem; padding: .4rem 1rem; }
.count { opacity: .85; }
</style>
