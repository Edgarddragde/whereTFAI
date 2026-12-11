<script setup>
import { X, Search } from '@lucide/vue';
import { ref, computed, onMounted } from 'vue';
import { S, campus, ui } from '../store/state.js';
import { searchFocused, searchTyped, searchSubmit, focusSearch } from '../store/navigation.js';

const input = ref(null);
onMounted(() => { ui.searchEl = input.value; });

const placeholder = computed(() => (S.status === 'ready' ? `Search ${campus.manifest.name}` : 'Search campus'));

function clear() {
  S.query = '';
  focusSearch();
}
</script>

<template>
  <form id="search-form" role="search" autocomplete="off" @submit.prevent="searchSubmit">
    <Search :size="20" />
    <input
      id="search" ref="input" v-model="S.query" type="search" enterkeyhint="search"
      :placeholder="placeholder" aria-label="Search buildings and places"
      @focus="searchFocused" @input="searchTyped"
    />
    <button v-if="S.query" id="search-clear" type="button" aria-label="Clear search" @click="clear"><X :size="18" /></button>
  </form>
</template>

<style>
#search-form {
  display: flex; align-items: center; gap: 8px; height: 48px; margin: 0 12px; padding: 0 14px;
  background: var(--bg); border-radius: 24px; box-shadow: var(--shadow);
}
#search-form svg { color: var(--muted); flex: none; }
#search {
  flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: none;
  font-size: 16px;
  -webkit-appearance: none; appearance: none;
}
#search::-webkit-search-cancel-button { display: none; }
#search-clear { width: 32px; height: 32px; color: var(--muted); display: grid; place-items: center; }
</style>
