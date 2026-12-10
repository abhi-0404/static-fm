/** The fictional car catalogue of Port Halcyon. Speeds in m/s, masses in kg, sizes in metres. */
import type { VehicleModel } from './types';

export const VEHICLE_MODELS: readonly VehicleModel[] = [
  { id: 'pebble_pip', name: 'Pebble Pip', length: 3.7, width: 1.7, maxSpeed: 34, accel: 15, grip: 9, mass: 900, kind: 'compact' },
  { id: 'marlow_burgher', name: 'Marlow Burgher', length: 4.6, width: 1.82, maxSpeed: 39, accel: 14, grip: 8.5, mass: 1300, kind: 'sedan' },
  { id: 'vesta_comet', name: 'Vesta Comet', length: 4.4, width: 1.86, maxSpeed: 55, accel: 20, grip: 10.5, mass: 1250, kind: 'muscle' },
  { id: 'barnacle_bruiser', name: 'Barnacle Bruiser', length: 4.9, width: 1.98, maxSpeed: 48, accel: 18, grip: 8.5, mass: 1650, kind: 'muscle' },
  { id: 'zephyr_zing', name: 'Zephyr Zing', length: 4.2, width: 1.8, maxSpeed: 52, accel: 19, grip: 10, mass: 1150, kind: 'muscle' },
  { id: 'dozer_haulabout', name: 'Dozer Haulabout', length: 5.4, width: 2.1, maxSpeed: 31, accel: 10, grip: 7, mass: 2400, kind: 'van' },
  { id: 'canary_cab', name: 'Canary Cab', length: 4.7, width: 1.84, maxSpeed: 37, accel: 14, grip: 8.5, mass: 1350, kind: 'taxi' },
  { id: 'wardog_interceptor', name: 'Wardog Interceptor', length: 4.7, width: 1.92, maxSpeed: 50, accel: 19, grip: 10, mass: 1550, kind: 'police' },
];

export const POLICE_MODEL: VehicleModel = VEHICLE_MODELS.find((m) => m.kind === 'police')!;

/** Models that civilians drive and park. */
export const CIVILIAN_MODELS: readonly VehicleModel[] = VEHICLE_MODELS.filter((m) => m.kind !== 'police');

export const VEHICLE_COLORS: readonly string[] = [
  '#e63946',
  '#f4a261',
  '#e9c46a',
  '#2a9d8f',
  '#457b9d',
  '#8d99ae',
  '#6a4c93',
  '#f1faee',
  '#2b2d42',
  '#ff70a6',
  '#70d6ff',
  '#a7c957',
];

const COLOR_NAMES: Record<string, string> = {
  '#e63946': 'red',
  '#f4a261': 'orange',
  '#e9c46a': 'yellow',
  '#2a9d8f': 'teal',
  '#457b9d': 'blue',
  '#8d99ae': 'grey',
  '#6a4c93': 'purple',
  '#f1faee': 'white',
  '#2b2d42': 'black',
  '#ff70a6': 'pink',
  '#70d6ff': 'sky blue',
  '#a7c957': 'green',
};

/** Spoken colour name for a vehicle colour (the radio says "a red Vesta Comet", not a hex code). */
export function colorName(hex: string): string {
  return COLOR_NAMES[hex] ?? 'colourful';
}

export function getModel(id: string): VehicleModel {
  const m = VEHICLE_MODELS.find((v) => v.id === id);
  if (!m) throw new Error(`Unknown vehicle model: ${id}`);
  return m;
}
