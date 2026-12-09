<script setup>
import { ref, computed, onMounted } from 'vue';
import { S, campus } from './store/state.js';
import { boot } from './store/boot.js';
import SearchBar from './components/SearchBar.vue';
import CategoryChips from './components/CategoryChips.vue';
import MapControls from './components/MapControls.vue';
import BottomSheet from './components/BottomSheet.vue';
import TabBar from './components/TabBar.vue';
import ToastMessage from './components/ToastMessage.vue';
import LoadingView from './components/views/LoadingView.vue';
import ExploreView from './components/views/ExploreView.vue';
import SearchView from './components/views/SearchView.vue';
import CategoryView from './components/views/CategoryView.vue';
import PlaceView from './components/views/PlaceView.vue';
import RouteView from './components/views/RouteView.vue';
import EventsView from './components/views/EventsView.vue';
import ScheduleView from './components/views/ScheduleView.vue';

const VIEWS = {
  explore: ExploreView,
  search: SearchView,
  category: CategoryView,
  place: PlaceView,
  route: RouteView,
  events: EventsView,
  schedule: ScheduleView
};

const mapEl = ref(null);
const ready = computed(() => S.status === 'ready');
const view = computed(() => (ready.value ? VIEWS[S.view] : LoadingView));
const viewKey = computed(() => `${S.view}:${S.place?.id || ''}`);
const mapLabel = computed(() => (ready.value ? `${campus.manifest.name} Map` : 'Campus map'));

onMounted(() => boot(mapEl.value));
</script>

<template>
  <div id="app" :class="{ ready }">
    <div id="map" ref="mapEl" :aria-label="mapLabel"></div>
    <header id="top">
      <SearchBar />
      <CategoryChips />
    </header>
    <MapControls />
    <BottomSheet>
      <component :is="view" :key="viewKey" />
    </BottomSheet>
    <TabBar />
    <ToastMessage />
  </div>
</template>

<style>
#top {
  position: absolute; top: 0; left: 0; width: var(--ui-w); z-index: 5;
  padding: calc(var(--safe-top) + 10px) 0 0; pointer-events: none;
}
#top > * { pointer-events: auto; }
@media (min-width: 760px) {
  #top { left: 12px; }
}
</style>
