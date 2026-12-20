import { environment, getPreferenceValues, open, showHUD } from '@raycast/api';
import { configure, openTalk } from './lib/config';
import type { Configuration } from './lib/config';

function getConfiguration(): Configuration {
  return configure(
    getPreferenceValues<{ talkOrigin?: string; demo?: boolean }>(),
    environment.isDevelopment,
  );
}

export async function launchTalk() {
  let config: Configuration;
  try {
    config = getConfiguration();
  } catch {
    await showHUD(
      'Configure the private Talk HTTPS origin in KitBox settings.',
    );
    return;
  }
  try {
    await openTalk(config, async (url) => {
      await open(url);
    });
  } catch {
    await showHUD('Could not open Talk. Check your browser.');
  }
}
