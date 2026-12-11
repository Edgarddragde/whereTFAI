<script setup>
import { computed } from 'vue';
import { ArrowDown } from '@lucide/vue';
import SheetPanel from '../SheetPanel.vue';
import { S, campus, DAY_LABELS, DAY_ORDER } from '../../store/state.js';
import { openClass } from '../../store/navigation.js';
import { setSchedule, loadSampleSchedule, removeSchedule, classesOn, walkDay } from '../../store/schedule.js';
import { roomLabel, plural } from '../../store/display.js';
import { fmtClock, fmtDist, walkMinutes } from '../../lib/geo.js';

const days = computed(() => DAY_ORDER.filter(d => S.classes.some(c => c.days.includes(d))));
const today = computed(() => classesOn(S.day));

const items = computed(() => today.value.map((c, i) => {
  const prev = today.value[i - 1];
  let walk = null;
  if (prev?.place && c.place && prev.place !== c.place) {
    const leg = campus.graph.route(campus.target(prev.place), campus.target(c.place));
    if (leg) {
      const gap = c.startMin - prev.endMin, need = walkMinutes(leg.dist);
      walk = { tight: need > gap, text: `${need} min walk · ${fmtDist(leg.dist)}${need > gap ? ` · only ${Math.max(gap, 0)} min between classes` : ''}` };
    }
  }
  const where = c.place ? `${c.place.name}${roomLabel(c.place, c.room)}` : `${c.loc} · not on the map`;
  return { c, walk, where };
}));

const routable = computed(() => new Set(today.value.filter(c => c.place).map(c => c.place)).size);

async function onFile(ev) {
  const file = ev.target.files[0];
  if (file) setSchedule(await file.text());
}
</script>

<template>
  <SheetPanel v-if="!S.classes.length" title="My schedule" sub="See the walk between your classes">
    <p class="hint">Export your class schedule as a calendar (.ics) file from your student portal, then add it here. It stays on this device.</p>
    <div class="actions">
      <label class="btn primary">Add calendar file<input type="file" accept=".ics,text/calendar" hidden @change="onFile" /></label>
      <button v-if="campus.sampleScheduleUrl" class="btn" @click="loadSampleSchedule">Try a sample</button>
    </div>
  </SheetPanel>

  <SheetPanel v-else title="My schedule" :sub="`${plural(today.length, 'class', 'classes')} on ${DAY_LABELS[S.day]}`">
    <div class="days">
      <button v-for="d in days" :key="d" :class="{ on: d === S.day }" @click="S.day = d">{{ DAY_LABELS[d] }}</button>
    </div>
    <template v-for="({ c, walk, where }, i) in items" :key="i">
      <div v-if="walk" class="walk" :class="{ tight: walk.tight }"><ArrowDown :size="14" />{{ walk.text }}</div>
      <button class="row" :disabled="!c.place" @click="openClass(c)">
        <span class="time">{{ fmtClock(c.startMin) }}</span>
        <span class="row-main"><b>{{ c.code }}{{ c.title ? ` · ${c.title}` : '' }}</b><small>{{ where }}</small></span>
      </button>
    </template>
    <div class="actions">
      <button v-if="routable > 1" class="btn primary" @click="walkDay">Show {{ DAY_LABELS[S.day] }} route</button>
      <button class="btn" @click="removeSchedule">Remove schedule</button>
    </div>
  </SheetPanel>
</template>

<style>
.days { display: flex; gap: 6px; margin: 2px 0 8px; }
.days button { flex: 1; height: 38px; border-radius: 19px; background: var(--bg-2); font-weight: 600; font-size: 14px; }
.days button.on { background: var(--accent); color: #fff; }
.walk { display: flex; align-items: center; gap: 4px; padding: 6px 0 6px 78px; color: var(--muted); font-size: 13px; border-bottom: 1px solid var(--line); }
.walk.tight { color: var(--danger); font-weight: 600; }
</style>
