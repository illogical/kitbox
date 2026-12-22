// The five Status themes. Each is its own chunk, so a device downloads only the theme it shows.
import { lazy } from 'react';
import type { ComponentType } from 'react';
import type { StatusTheme } from '@kitbox/shared';
import type { StatusView } from '../model';

export interface ThemeInfo { id: StatusTheme; name: string; use: string }
export const themeInfo: ThemeInfo[] = [
  { id: 'bento', name: 'Bento', use: 'fits any screen' },
  { id: 'observatory', name: 'Observatory', use: 'balanced overview' },
  { id: 'flight-log', name: 'Flight log', use: 'dense run log' },
  { id: 'swimlanes', name: 'Swimlanes', use: 'parallel work over time' },
  { id: 'workbench', name: 'Workbench', use: 'VS Code-style workspace' },
];
export const themeName = (id: StatusTheme) => themeInfo.find(item => item.id === id)!.name;

export const themeViews: Record<StatusTheme, ComponentType<{ view: StatusView }>> = {
  bento: lazy(() => import('./bento')),
  observatory: lazy(() => import('./observatory')),
  'flight-log': lazy(() => import('./flight-log')),
  swimlanes: lazy(() => import('./swimlanes')),
  workbench: lazy(() => import('./workbench')),
};
