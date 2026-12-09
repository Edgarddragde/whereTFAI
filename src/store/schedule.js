import { markRaw } from 'vue';
import { S, campus, campusId, DAY_ORDER } from './state.js';
import { toast } from './toast.js';
import { parseSchedule } from '../lib/ics.js';
import { routeThrough, classStop } from './navigation.js';

const storeKey = () => `campusmap:ics:${campusId}`;

export function setSchedule(text, save = true) {
  const classes = parseSchedule(text).map(c => markRaw({ ...c, place: campus.findByLocation(c.loc) }));
  if (!classes.length) return toast('No classes found in that file.');
  S.classes = classes;
  const todayCode = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date().getDay()];
  S.day = classes.some(c => c.days.includes(todayCode)) ? todayCode : DAY_ORDER.find(d => classes.some(c => c.days.includes(d)));
  if (save) { try { localStorage.setItem(storeKey(), text); } catch { } }
}

export function loadSavedSchedule() {
  try {
    const text = localStorage.getItem(storeKey());
    if (text) setSchedule(text, false);
  } catch { }
}

export async function loadSampleSchedule() {
  setSchedule(await (await fetch(campus.sampleScheduleUrl)).text());
}

export function removeSchedule() {
  S.classes = [];
  try { localStorage.removeItem(storeKey()); } catch { }
}

export const classesOn = day => S.classes.filter(c => c.days.includes(day)).sort((a, b) => a.startMin - b.startMin);

export function walkDay() {
  routeThrough(classesOn(S.day).filter(c => c.place).map(classStop));
}
