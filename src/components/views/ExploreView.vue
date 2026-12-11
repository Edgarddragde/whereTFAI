<script setup>
import { computed } from 'vue';
import { ArrowRight, CalendarDays } from '@lucide/vue';
import SheetPanel from '../SheetPanel.vue';
import PlaceRow from '../rows/PlaceRow.vue';
import EventRow from '../rows/EventRow.vue';
import { S, campus } from '../../store/state.js';
import { pickPlace, setTab, showRoute } from '../../store/navigation.js';
import { currentEvents, eventsLabel, plural } from '../../store/display.js';
import { haversine } from '../../lib/geo.js';

const man = campus.manifest;
const featured = (man.featured || []).map(n => campus.byBldg.get(String(n))).filter(Boolean);
const upcoming = computed(() => currentEvents().slice(0, 3));
const when = computed(() => (eventsLabel() === 'Today' ? 'today' : eventsLabel()));
const nearby = computed(() => {
  if (!S.me || !S.onCampus) return [];
  return campus.places.map(p => [haversine(S.me, p.center), p]).sort((a, b) => a[0] - b[0]).slice(0, 4).map(([, p]) => p);
});
</script>

<template>
  <SheetPanel :title="man.name" sub="Tap a building or search to get around">
    <button v-if="S.stops.length" class="banner" @click="showRoute">Continue your route · {{ plural(S.stops.length, 'stop') }} <ArrowRight :size="16" /></button>

    <h3>Popular spots</h3>
    <div class="cards">
      <button v-for="p in featured" :key="p.id" class="card" @click="pickPlace(p)">
        <span class="card-num">{{ p.bldg }}</span>
        <b>{{ p.name }}</b>
      </button>
    </div>

    <template v-if="nearby.length">
      <h3>Near you</h3>
      <PlaceRow v-for="p in nearby" :key="p.id" :place="p" />
    </template>

    <template v-if="upcoming.length">
      <h3>Happening {{ when }} <button class="link" @click="setTab('events')">See all</button></h3>
      <EventRow v-for="e in upcoming" :key="e.id" :event="e" />
    </template>

    <h3>Your day</h3>
    <button class="row" @click="setTab('schedule')">
      <span class="badge building"><CalendarDays :size="20" /></span>
      <span class="row-main">
        <b>{{ S.classes.length ? 'My class schedule' : 'Add your class schedule' }}</b>
        <small>{{ S.classes.length ? `${S.classes.length} classes · see the walk between them` : 'Import a calendar file to map the walk between classes' }}</small>
      </span>
    </button>
  </SheetPanel>
</template>

<style>
.cards { display: flex; gap: 10px; overflow-x: auto; margin: 0 -16px; padding: 2px 16px 4px; scrollbar-width: none; }
.cards::-webkit-scrollbar { display: none; }
.card {
  flex: none; width: 132px; min-height: 92px; padding: 12px; border-radius: 14px; background: var(--bg-2);
  text-align: left; display: flex; flex-direction: column; justify-content: space-between; gap: 8px;
}
.card b { font-size: 14px; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.card-num { align-self: flex-start; padding: 2px 8px; border-radius: 8px; background: var(--accent); color: #fff; font-size: 12px; font-weight: 700; }
.banner { width: 100%; margin: 2px 0 6px; padding: 12px 14px; border-radius: 12px; background: var(--accent); color: #fff; font-weight: 600; text-align: left; display: flex; align-items: center; gap: 6px; }
</style>
