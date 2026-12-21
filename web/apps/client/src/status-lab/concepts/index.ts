import type { ComponentType } from 'react';
import type { Snapshot } from '../model';
import { Observatory } from './observatory';
import { Bento } from './bento';
import { FlightLog } from './flight-log';
import { Orbit } from './orbit';
import { Swimlanes } from './swimlanes';

export interface Concept { name: string; blurb: string; view: ComponentType<{ snapshot: Snapshot }> }
export const concepts: Concept[] = [
  { name: 'Observatory', blurb: 'Hero state on the wave, then steps | now | telemetry, with today’s ribbon below. Calms into an ambient hero when quiet.', view: Observatory },
  { name: 'Bento', blurb: 'A tile grid that reflows by width; each tile is a candidate card for the future all-agents view.', view: Bento },
  { name: 'Flight log', blurb: 'Geek-first: a live tree of runs, steps and helpers like a CI or VS Code run view, with a slim status rail.', view: FlightLog },
  { name: 'Orbit', blurb: 'Talk’s dial grown into a radial clock: steps as colored arcs while working, today’s turns on a 24-hour face when quiet.', view: Orbit },
  { name: 'Swimlanes', blurb: 'A time axis with one lane per chat and helper; tool calls as blocks. Built for parallel work, and lanes can become agents.', view: Swimlanes },
];
