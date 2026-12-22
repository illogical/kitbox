# Status screenshots

These are reference images of the Status dashboard at the owner's two primary screens:
- **13″ MacBook Air**, 1470×956.
- **11″ iPad Air M4** in landscape, 1180×820 (Safari standalone).

Every image uses synthetic data, so none contains live presence, chat titles or private data. They are for reviewing layouts, not proof of live behaviour.

| Folder | What | Source |
|---|---|---|
| `status/macbook-air-13-1470x956/`, `status/ipad-air-11-1180x820/` | The four shipped themes (Bento, Observatory, Flight log, Swimlanes) × five scenarios (tour, parallel, attention, failure, quiet), plus Settings open | `/status` simulation fixtures at tier 2, the richest data the fixtures carry; live `/status` shows Tier 0 until S2 |
| `lab/macbook-air-13-1470x956/`, `lab/ipad-air-11-1180x820/` | Lab concepts 5–7 (Workbench, Departures, Kitfax) awaiting review, same scenarios | the dev-only [status lab](../plans/2026-12-21-presence-dashboard.md#lab), paused at the same moments, toolbar hidden |

Captured 2026-12-21 at 1× scale in Chromium with reduced motion, as JPEG at quality 90.

## Refresh

The `/status` set runs from `web/`, using the Playwright simulation server (it doesn't touch live Talk):

```sh
PLAYWRIGHT_BROWSERS_PATH=/tmp/kitbox-web-browsers DOC_SHOTS=1 pnpm test:e2e tests/doc-screenshots.spec.ts --project chromium
```

The lab set needs the lab running (`vite --config vite.lab.config.ts`). Open `status-lab.html?c=<5|6|7>&s=<scenario>&t=2&at=<seconds>&pause=1&bar=0` at each size; [doc-screenshots.spec.ts](../../web/tests/doc-screenshots.spec.ts) has the moments used.

Every refresh adds about 10 MB to Git history, so refresh after a meaningful layout change, not on every edit.
