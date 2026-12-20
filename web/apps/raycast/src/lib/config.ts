export function validateOrigin(value: string): string {
  // Require an origin as entered, including rejecting empty query/fragment and
  // normalized-away paths or credentials.
  if (!/^https:\/\/[^/?#\\\s@]+\/?$/i.test(value)) {
    throw new Error(
      'Enter a private HTTPS origin with no path, query or credentials.',
    );
  }
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    !url.hostname
  ) {
    throw new Error('Enter a private HTTPS origin on the standard HTTPS port.');
  }
  return url.origin;
}

export type Configuration =
  { mode: 'live'; origin: string } | { mode: 'demo'; origin: string };

export function configure(
  preferences: { talkOrigin?: string; demo?: boolean },
  development: boolean,
): Configuration {
  if (preferences.demo) {
    if (!development)
      throw new Error('Demo data is available only in development.');
    return { mode: 'demo', origin: 'http://127.0.0.1:5173' };
  }
  return { mode: 'live', origin: validateOrigin(preferences.talkOrigin ?? '') };
}

export async function openTalk(
  config: Configuration,
  open: (url: string) => Promise<void>,
) {
  await open(config.origin + '/');
}
