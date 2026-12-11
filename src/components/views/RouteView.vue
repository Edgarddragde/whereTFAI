<script setup>
import { computed } from 'vue';
import { X, LocateFixed } from '@lucide/vue';
import SheetPanel from '../SheetPanel.vue';
import { S } from '../../store/state.js';
import { openStop, pickStop, startFromMe, removeStop, reverseRoute, clearRoute } from '../../store/navigation.js';
import { locate } from '../../store/location.js';
import { walkLabel } from '../../store/display.js';
import { fmtDist } from '../../lib/geo.js';

const one = computed(() => S.stops.length === 1);
const located = computed(() => S.me && S.onCampus);
const total = computed(() => S.legs.reduce((s, l) => s + (l?.dist || 0), 0));
const title = computed(() => (one.value ? `To ${S.stops[0].name}` : 'Your route'));
const sub = computed(() => (one.value ? 'Choose where you are starting from' : `${walkLabel(total.value)} · ${fmtDist(total.value)}`));

const legText = leg => (leg?.same ? 'Same building' : leg ? `${walkLabel(leg.dist)} · ${fmtDist(leg.dist)}${leg.steps ? ' · stairs' : ''}` : 'No walking path found');
const letter = i => String.fromCharCode(65 + i);
const tapStop = p => (p.id === 'me' ? locate() : openStop(p));
</script>

<template>
  <SheetPanel :title="title" :sub="sub" closable>
    <ol class="stops">
      <template v-for="(p, i) in S.stops" :key="p.id">
        <li v-if="i > 0" class="leg">{{ legText(S.legs[i]) }}</li>
        <li class="stop">
          <span class="stop-n" :class="{ me: p.id === 'me' }"><LocateFixed v-if="p.id === 'me'" :size="16" /><template v-else>{{ letter(i) }}</template></span>
          <button class="stop-name" @click="tapStop(p)">{{ p.name }}</button>
          <button class="x" aria-label="Remove stop" @click="removeStop(i)"><X :size="18" /></button>
        </li>
      </template>
    </ol>
    <p v-if="one && !located" class="hint">Turn on location while you are on campus, or pick a starting building.</p>
    <div class="actions">
      <button class="btn primary" @click="pickStop">{{ one ? 'Choose start' : 'Add stop' }}</button>
      <button v-if="one && located" class="btn" @click="startFromMe">From my location</button>
      <button v-if="S.stops.length > 1" class="btn" @click="reverseRoute">Reverse</button>
      <button class="btn" @click="clearRoute">Clear</button>
    </div>
  </SheetPanel>
</template>

<style>
.stops { list-style: none; margin: 4px 0 14px; }
.stop { display: flex; align-items: center; gap: 12px; min-height: 48px; }
.stop-n { flex: none; width: 28px; height: 28px; border-radius: 50%; background: var(--accent); color: #fff; display: grid; place-items: center; font-size: 13px; font-weight: 700; }
.stop-n.me { background: #1a73e8; }
.stop-name { flex: 1; min-width: 0; text-align: left; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.x { flex: none; width: 36px; height: 36px; color: var(--muted); display: grid; place-items: center; }
.leg { margin-left: 13px; padding: 4px 0 4px 26px; border-left: 2px dotted var(--line); color: var(--muted); font-size: 13px; }
</style>
