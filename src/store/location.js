import { S, ME, campus, mv } from './state.js';
import { toast } from './toast.js';
import { updateRoute } from './navigation.js';
import { haversine, inBounds } from '../lib/geo.js';

let watchId = null;

export function locate() {
  if (!navigator.geolocation) return toast('Location is not available in this browser.');
  if (S.me) {
    if (S.onCampus) mv.focus(S.me, 17); else toast('You are not on campus right now.');
    return;
  }
  S.locating = 'busy';
  let first = true;
  watchId = navigator.geolocation.watchPosition(pos => {
    const next = [pos.coords.longitude, pos.coords.latitude];
    mv.setUser(next);
    S.locating = 'on';
    if (!first && haversine(S.me, next) <= 12) return;
    S.me = next;
    S.onCampus = inBounds(next, campus.manifest.bounds, 0.002);
    if (first) {
      first = false;
      if (S.onCampus) mv.focus(next, 17);
      else toast(`You are not at ${campus.manifest.name} yet. Showing the campus instead.`);
    } else if (S.stops.includes(ME)) updateRoute({ fit: false });
  }, err => {
    S.locating = S.me ? 'on' : 'off';
    toast(err.code === 1 ? 'Location permission was denied.' : 'Could not get your location.');
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
}
