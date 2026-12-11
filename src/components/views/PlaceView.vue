<script setup>
import { computed, markRaw } from 'vue';
import { Footprints, Building2, Accessibility, Layers, ArrowUpRight } from '@lucide/vue';
import SheetPanel from '../SheetPanel.vue';
import PlaceRow from '../rows/PlaceRow.vue';
import EventTime from '../rows/EventTime.vue';
import EventCard from '../rows/EventCard.vue';
import FloorList from '../rows/FloorList.vue';
import { S, campus } from '../../store/state.js';
import { directionsTo, addStop, share } from '../../store/navigation.js';
import { placeSub, distFromMe, walkLabel, facility, currentEvents, eventsLabel, plural } from '../../store/display.js';
import { CATEGORIES } from '../../lib/categories.js';
import { fmtDist } from '../../lib/geo.js';

const p = S.place;
const isBuilding = p.kind === 'building';

const facts = computed(() => {
  const out = [];
  const d = distFromMe(p);
  const fac = facility(p);
  const t = p.tags || {};
  if (d != null) out.push({ icon: markRaw(Footprints), text: `${walkLabel(d)} · ${fmtDist(d)} away` });
  if (fac?.floors) out.push({ icon: markRaw(Building2), text: `${plural(fac.floors, 'floor')}${fac.year ? ` · opened ${fac.year}` : ''}` });
  if (t.level != null && p.kind === 'poi') out.push({ icon: markRaw(Layers), text: `Floor ${Number(t.level) + 1 || t.level}` });
  if (t.wheelchair === 'yes') out.push({ icon: markRaw(Accessibility), text: 'Wheelchair accessible' });
  return out;
});

const inside = isBuilding ? campus.poisIn(p).filter(x => !x.unnamed) : [];
const events = computed(() => (isBuilding ? currentEvents().filter(e => e.place === p) : []));
const canAdd = computed(() => S.stops.length && !S.stops.includes(p));
</script>

<template>
  <SheetPanel :title="p.name" :sub="placeSub(p)" closable>
    <EventCard v-if="S.card" :event="S.card" />

    <div class="actions">
      <button class="btn primary" @click="directionsTo(p)">Directions</button>
      <button v-if="canAdd" class="btn" @click="addStop(p)">Add to route</button>
      <button class="btn" @click="share(p)">Share</button>
    </div>

    <ul v-if="facts.length" class="facts">
      <li v-for="f in facts" :key="f.text"><component :is="f.icon" :size="18" />{{ f.text }}</li>
    </ul>

    <template v-if="p.host">
      <h3>Located in</h3>
      <PlaceRow :place="p.host" />
    </template>

    <template v-if="events.length">
      <h3>Events here {{ eventsLabel() === 'Today' ? 'today' : '' }}</h3>
      <a v-for="e in events" :key="e.id" class="row" :href="e.link" target="_blank" rel="noopener">
        <EventTime :event="e" />
        <span class="row-main"><b>{{ e.title }}</b><small>{{ e.room ? `Room ${e.room.replace(/^0+/, '')}` : 'Details' }}</small></span>
        <span class="row-meta"><ArrowUpRight :size="16" /></span>
      </a>
    </template>

    <FloorList :place="p" />

    <template v-if="inside.length">
      <h3>Inside</h3>
      <PlaceRow v-for="x in inside" :key="x.id" :place="x" :detail="CATEGORIES[x.cat].one" />
    </template>
  </SheetPanel>
</template>

<style>
.facts { list-style: none; margin: 4px 0 8px; }
.facts li { padding: 5px 0; display: flex; align-items: center; gap: 10px; }
.facts svg { flex: none; color: var(--muted); }
</style>
