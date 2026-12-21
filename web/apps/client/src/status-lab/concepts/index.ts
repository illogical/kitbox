import type { ComponentType } from 'react';
import type { Snapshot } from '../model';
import { Observatory } from './observatory';
import { Bento } from './bento';
import { FlightLog } from './flight-log';
import { Swimlanes } from './swimlanes';
import { Workbench } from './workbench';
import { Departures } from './departures';
import { Kitfax } from './kitfax';

export interface Concept { name: string; blurb: string; view: ComponentType<{ snapshot: Snapshot }> }
export const concepts: Concept[] = [
  { name: 'Observatory', blurb: 'Hero state on the wave, then steps | now | telemetry, with today’s ribbon below. Stays on the activity layout when idle: the last turns remain as dim history.', view: Observatory },
  { name: 'Bento', blurb: 'A tile grid that reflows by width; each tile is a candidate card for the future all-agents view.', view: Bento },
  { name: 'Flight log', blurb: 'Geek-first: a live tree of runs, steps and helpers like a CI or VS Code run view, with a slim status rail.', view: FlightLog },
  { name: 'Swimlanes', blurb: 'A time axis with one lane per chat and helper; tool calls as blocks. Built for parallel work, and lanes can become agents.', view: Swimlanes },
  { name: 'Workbench', blurb: 'Blue-omarchy VS Code: the state is the H1 of a live document, steps are task lines, the minimap is today, Problems lists failures, and the status bar turns gold when Kit needs you.', view: Workbench },
  { name: 'Departures', blurb: 'A split-flap station board: each turn is a service, its steps are calling points on a line diagram, finished turns become Arrivals. One agent is one row.', view: Departures },
  { name: 'Kitfax', blurb: 'Experimental: a Ceefax-style teletext page. Mosaic block graphics, dotted index leaders, double-height state, Fastext keys that pick subpages on a phone, and a header that hunts for the page when the feed is lost.', view: Kitfax },
];
