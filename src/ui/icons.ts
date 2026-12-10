import type { GigType } from '../sim/types';

/** Simple 24x24 line icons (SVG path data) for gig types. Original artwork. */
const PATHS: Record<GigType, string> = {
  delivery: 'M3 8l9-4 9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9',
  pickup: 'M12 3a5 5 0 015 5c0 4-5 10-5 10S7 12 7 8a5 5 0 015-5zM12 8m-1.5 0a1.5 1.5 0 103 0 1.5 1.5 0 10-3 0M5 21h14',
  getaway: 'M12 2c1 4 5 6 5 11a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z',
  smash: 'M12 2l2 6 6-2-3 5 5 3-6 1 1 6-5-4-5 4 1-6-6-1 5-3-3-5 6 2z',
  tour: 'M5 21V4M5 4h13l-3 4 3 4H5',
  race: 'M4 20V5M4 5h4v4H4zM8 5h4v4H8zM12 5h4v4h-4zM8 9h4v4H8zM4 9h4v4H4zM12 9h4v4h-4zM16 5h4v4h-4zM16 9h4v4h-4z',
};

/** Inline SVG markup for a gig type icon. */
export function gigIcon(type: GigType, size = 28): string {
  const d = PATHS[type] ?? PATHS.tour;
  return `<svg class="gig-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

/** Human label for a gig type. */
export const GIG_TYPE_LABEL: Record<GigType, string> = {
  delivery: 'DELIVERY',
  pickup: 'PICKUP',
  getaway: 'GETAWAY',
  smash: 'SMASH JOB',
  tour: 'TOUR',
  race: 'RACE',
};

/** Badge text and CSS modifier for an AI tier id (or any source string). */
export function tierBadge(source: string): { label: string; cls: string; title: string } {
  switch (source) {
    case 'remote':
      return { label: 'CLOUD AI', cls: 'tier-remote', title: 'Written live by the cloud model' };
    case 'browser':
      return { label: 'LOCAL AI', cls: 'tier-browser', title: 'Written by a model running in your browser' };
    default:
      return { label: 'TEMPLATE', cls: 'tier-template', title: 'Built from the offline template generator' };
  }
}
