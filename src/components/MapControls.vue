<script setup>
import { S, mv } from '../store/state.js';
import { sheet } from '../store/sheet.js';
import { locate } from '../store/location.js';

const toggleTerrain = () => { S.terrain = mv.toggleTerrain(); };
const toggle3D = () => { S.is3D = mv.toggle3D(); };
</script>

<template>
  <div id="fabs" :class="{ hide: sheet.snap === 'full' }">
    <button id="terrain" :class="{ on: S.terrain }" aria-label="Toggle hills" @click="toggleTerrain">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 19 7-11 4 6 3-4 6 9z" /></svg>
    </button>
    <button id="tilt" aria-label="Toggle 3D view" @click="toggle3D">{{ S.is3D ? '2D' : '3D' }}</button>
    <button id="locate" :class="{ on: S.locating === 'on', busy: S.locating === 'busy' }" aria-label="Show my location" @click="locate">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5" /><circle cx="12" cy="12" r="8" /><path d="M12 1v3M12 20v3M1 12h3M20 12h3" /></svg>
    </button>
  </div>
</template>

<style>
#fabs {
  position: absolute; right: 12px; z-index: 4; display: flex; flex-direction: column; gap: 10px;
  bottom: calc(var(--tabs-h) + var(--safe-bottom) + var(--sheet-visible, 40vh) + 12px);
  transition: bottom 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s;
}
#fabs.hide { opacity: 0; pointer-events: none; }
#fabs button {
  width: 46px; height: 46px; border-radius: 50%; background: var(--bg); box-shadow: var(--shadow);
  display: grid; place-items: center; font-weight: 700; font-size: 13px;
}
#terrain.on { color: var(--accent); }
#locate.on { color: #1a73e8; }
#locate.busy svg { animation: pulse 1s infinite alternate; }
@keyframes pulse { to { opacity: 0.3; } }
@media (min-width: 760px) {
  #fabs { bottom: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  #fabs { transition: none; }
}
</style>
