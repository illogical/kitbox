# KitBox · webhooks

KitBox can tell other systems what Kit is doing, as it happens. It sends to any URL you list and does not know or care who is listening. Removing a receiver means deleting it from a file. Off by default.

The device bridge sends them, because it runs all the time and already receives sanitized events from the [Hermes observer](../integrations/hermes/README.md). It needs the `profile` presence provider and the Kit agent. Simulated activity is never sent.

## Turn it on

Create a private file (mode `0600`, owned by the bridge user, outside this repository) and set `KITBOX_WEBHOOKS_FILE` to its absolute path. Restarting the bridge needs its usual [approval](DEPLOYMENT.md).

```json
[{ "name": "hub", "urls": ["http://192.0.2.10:17111/api/v1/events"], "token": "from-the-receiver" }]
```

- `urls` are ways to reach the same receiver, tried in order. The address above is an example: plain `http` works only with a private or Tailscale IPv4 address. Anything else needs `https`.
- `token` is sent as `Authorization: Bearer …`.
- The log says when a receiver starts or stops answering, by `name` only.

## What is sent

A [CloudEvents](https://github.com/cloudevents/spec) JSON message of type `activity.status.v0`, by POST. It holds everything going on now, not just what changed, so a lost message is corrected by the next one.

```json
{
  "specversion": "1.0", "id": "6f0c…", "source": "kitbox", "type": "activity.status.v0",
  "time": "2026-12-31T19:31:50Z", "datacontenttype": "application/json",
  "data": {
    "sees": "all",
    "turns":   [{ "key": "81c2…", "agent": "kit", "startedAt": "2026-12-31T19:31:02Z", "step": "reading_file" }],
    "waiting": [{ "key": "09aa…", "agent": "kit", "since": "2026-12-31T19:31:40Z" }],
    "ended":   [{ "key": "77b0…", "agent": "kit", "outcome": "success", "startedAt": "2026-12-31T19:30:10Z", "endedAt": "2026-12-31T19:31:01Z", "session": "4d1e…" }]
  }
}
```

- Sent on every change, and every 20 seconds so silence means trouble. Treat KitBox as unknown after 60 seconds without one.
- `sees` is `all`, `some` or `none`: how much of Hermes the bridge is connected to. Unless it is `all`, missing work is unknown, not finished.
- `ended` keeps each result for a minute, and until it has arrived once. `outcome` is `success`, `failed` or `ended`.
- `step` needs the observer's `tools` feature and `waiting` needs `prompts`. Both are off in the live pilot.
- `waiting` does not say whether it is an approval or a question. The observer does not pass that on.
- A receiver that is slow or down affects nothing else. It is tried again every 5 seconds.
- The observer drops a turn after 30 minutes and a prompt after 5, whether or not they ended. `sees` is then `some` for as long again.

**Never sent:** titles, messages, paths, commands, error text, or Hermes identifiers. Keys are one-way hashes.

`activity-webhook.mjs` is the general sender and holds nothing about KitBox or any receiver. [webhooks.mjs](../webhooks.mjs) reads the settings and connects it to the bridge.
