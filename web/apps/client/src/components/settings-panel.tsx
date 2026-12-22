// Settings, in the shared side-panel slot on both pages. Changes apply at once; there is no Save.
import type { StatusTheme } from '@kitbox/shared';
import { useSetting } from '../settings';
import { themeInfo, themeName } from '../status/themes';
import { wakeText } from '../status/wake-lock';
import type { WakeState } from '../status/wake-lock';

// Small schematics of each layout; the highlighted block is where the state sits.
const schematics: Record<StatusTheme, string[]> = {
  bento: ['2 2 30 18 hot', '34 2 14 18', '50 2 12 18', '2 22 18 20', '22 22 26 9', '22 33 26 9', '50 22 12 20'],
  observatory: ['2 2 60 16 hot', '2 20 26 16', '30 20 16 16', '48 20 14 16', '2 38 60 4'],
  'flight-log': ['2 2 42 40', '46 2 16 10 hot', '46 14 16 8', '46 24 16 18'],
  swimlanes: ['2 2 24 6 hot', '2 10 60 4', '2 16 60 4', '2 22 60 4', '2 30 36 12', '40 30 22 12'],
  workbench: ['2 2 60 3', '2 7 14 31', '18 7 44 20 hot', '18 29 44 9', '2 40 60 2'],
};

export function SettingsContent({ page, override, onTheme, wake }: {
  page: 'talk' | 'status'; override?: StatusTheme | undefined;
  onTheme?: (theme: StatusTheme) => void; wake?: WakeState;
}) {
  const [saved, setSaved] = useSetting('statusTheme');
  const [keepAwake, setKeepAwake] = useSetting('keepAwake');
  const shown = override ?? saved;
  return <section className="settings-section" aria-labelledby="settings-status">
    <h3 id="settings-status">Status page</h3>
    <fieldset className="theme-cards">
      <legend>Theme</legend>
      {themeInfo.map(item => <label key={item.id} className="theme-card">
        <input type="radio" name="status-theme" value={item.id} checked={shown === item.id}
          // Click, not change: choosing the theme a ?theme= link already shows must still save it.
          onChange={() => undefined} onClick={() => { setSaved(item.id); onTheme?.(item.id); }} />
        <svg viewBox="0 0 64 44" aria-hidden="true">
          {schematics[item.id].map(rect => {
            const [x, y, w, h, hot] = rect.split(' ');
            return <rect key={rect} x={x} y={y} width={w} height={h} rx="2" className={hot} />;
          })}
        </svg>
        <span><b>{item.name}</b><small>{item.use}</small></span>
      </label>)}
    </fieldset>
    {override && override !== saved && <p className="setting-note">This page shows {themeName(override)} from its link, without saving it. Choosing a theme saves it on this device.</p>}
    <label className="switch-row">
      <b>Keep screen awake</b>
      <small data-wake={wake === 'on' ? 'on' : wake === 'refused' || wake === 'unsupported' ? 'problem' : undefined}>
        {page === 'status' && wake ? wakeText[wake] : keepAwake ? 'On while the Status page is open' : 'Off'}
      </small>
      <input type="checkbox" role="switch" checked={keepAwake} onChange={event => setKeepAwake(event.target.checked)} />
    </label>
    <p className="setting-note">Saved on this device only.</p>
  </section>;
}
