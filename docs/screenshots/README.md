# Status screenshots

These are reference images of the Status dashboard at the owner's two primary screens:
- **13″ MacBook Air**, 1470×956.
- **11″ iPad Air M4** in landscape, 1180×820 (Safari standalone).

Every image uses synthetic data, so none contains live presence, chat titles or private data. They are for reviewing layouts, not proof of live behaviour.

| Folder | What | Source |
|---|---|---|
| `status/macbook-air-13-1470x956/`, `status/ipad-air-11-1180x820/` | The five themes (Bento, Observatory, Flight log, Swimlanes, Workbench) × five scenarios (tour, parallel, attention, failure, quiet), plus Settings open | `/status` simulation fixtures at tier 2, the richest data the fixtures carry |
| same folders, `<theme>-live-presence.jpg` and `<theme>-live-talk.jpg` | What live `/status` can show without the S2 bridge fields: presence alone (Tier 0 facts, chart and seen stretches), and the same plus a Talk call's steps | Tier 0 fixture with `&talk=1` for the second; the data is synthetic and the real feed is unverified live |

Captured 2026-12-21 at 1× scale in Chromium with reduced motion, as JPEG at quality 90.

## Refresh

The `/status` set runs from `web/`, using the Playwright simulation server (it doesn't touch live Talk):

```sh
PLAYWRIGHT_BROWSERS_PATH=/tmp/kitbox-web-browsers DOC_SHOTS=1 pnpm test:e2e tests/doc-screenshots.spec.ts --project chromium
```

Every refresh adds about 6 MB to Git history, so refresh after a meaningful layout change, not on every edit.
