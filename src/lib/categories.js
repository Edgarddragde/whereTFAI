import { markRaw } from 'vue';
import { SquareParking, Bike, Banknote, Bus } from '@lucide/vue';

export const CATEGORIES = {
  parking:  { label: 'Parking',   one: 'Parking',        icon: markRaw(SquareParking), color: '#1864ab' },
  bike:     { label: 'Bike racks', one: 'Bike rack',     icon: markRaw(Bike), color: '#2b8a3e' },
  atm:      { label: 'ATMs',      one: 'ATM',            icon: markRaw(Banknote), color: '#087f5b' },
  transit:  { label: 'Bus stops', one: 'Bus stop',       icon: markRaw(Bus), color: '#d9480f' },
};
