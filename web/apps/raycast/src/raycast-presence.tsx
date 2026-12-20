import {
  Action,
  Color,
  Icon,
  environment,
  getPreferenceValues,
} from '@raycast/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { configure } from './lib/config';
import type { Configuration } from './lib/config';
import { readFixture } from './lib/fixture';
import { fetchPresence, observePresence } from './lib/presence';
import type { PresenceView } from './lib/presence';
import { formatPresence } from './lib/format';
import { launchTalk } from './raycast-talk';

export function OpenTalkAction() {
  return <Action title="Open Talk" icon={Icon.Globe} onAction={launchTalk} />;
}

export function usePresence(continuous: boolean) {
  const preferences = getPreferenceValues<{
    talkOrigin?: string;
    demo?: boolean;
  }>();
  const config = useMemo(() => {
    try {
      return configure(preferences, environment.isDevelopment);
    } catch {
      return undefined;
    }
  }, [preferences.talkOrigin, preferences.demo]);
  const [sample, setSample] = useState<{
    config?: Configuration;
    view: PresenceView;
  }>();
  const observer = useRef<ReturnType<typeof observePresence> | undefined>(
    undefined,
  );
  useEffect(() => {
    const subscription = observePresence(
      (signal) =>
        !config
          ? Promise.resolve({ ok: false, failure: 'configuration' })
          : config.mode === 'demo'
            ? readFixture()
            : fetchPresence(config, signal),
      (view) => setSample({ config, view }),
      continuous && !!config,
    );
    observer.current = subscription;
    return () => {
      subscription.stop();
      observer.current = undefined;
    };
  }, [config, continuous]);
  const view =
    sample && sample.config === config ? sample.view : { loading: true };
  const formatted = formatPresence(view, Date.now(), config?.mode === 'demo');
  return {
    view,
    formatted,
    refresh: () => {
      void observer.current?.refresh();
    },
  };
}

export const activityIcons = {
  unknown: { source: Icon.ExclamationMark, tintColor: Color.SecondaryText },
  standing_by: { source: Icon.Circle, tintColor: Color.SecondaryText },
  quiet: { source: Icon.Circle, tintColor: Color.SecondaryText },
  working: { source: Icon.Hammer, tintColor: Color.Blue },
  finished: { source: Icon.CheckCircle, tintColor: Color.Green },
  interrupted: { source: Icon.Stop, tintColor: Color.Orange },
  failed: { source: Icon.XMarkCircle, tintColor: Color.Red },
  notice: { source: Icon.Info, tintColor: Color.SecondaryText },
  initializing: { source: Icon.Clock, tintColor: Color.SecondaryText },
};
