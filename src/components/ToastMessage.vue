<script setup>
import { toastState } from '../store/toast.js';
</script>

<template>
  <div id="toast" role="status" :class="{ show: toastState.show }">{{ toastState.msg }}</div>
</template>

<style>
#toast {
  position: absolute; left: 50%; top: calc(var(--safe-top) + var(--top-h) + 8px); z-index: 9;
  transform: translate(-50%, -10px); max-width: min(88vw, 360px); padding: 10px 16px; border-radius: 12px;
  background: #23262b; color: #fff; font-size: 14px; text-align: center;
  opacity: 0; pointer-events: none; transition: opacity 0.2s, transform 0.2s;
}
#toast.show { opacity: 1; transform: translate(-50%, 0); }
@media (prefers-reduced-motion: reduce) {
  #toast { transition: none; }
}
</style>
