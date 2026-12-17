#pragma once
// Pure Wi-Fi connection policy. The ESP driver performs the returned action and
// reports events; nothing here touches the radio, NVS or credentials. The radio
// stays off in DISABLED and UNPAIRED, and CONNECTED is claimed only after an IP.
#include <stdbool.h>
#include <stdint.h>

typedef enum {
  WIFI_DISABLED,
  WIFI_UNPAIRED,
  WIFI_CONNECTING,
  WIFI_CONNECTED,
  WIFI_BACKOFF,
  WIFI_FAILED
} wifi_state;
typedef enum {
  WIFI_E_ENABLE,
  WIFI_E_DISABLE,
  WIFI_E_PAIRED,
  WIFI_E_FORGET,
  WIFI_E_GOT_IP,
  WIFI_E_LOST_IP,
  WIFI_E_DISCONNECTED,
  WIFI_E_TICK
} wifi_event;
typedef enum { WIFI_WHY_OTHER, WIFI_WHY_AUTH, WIFI_WHY_NO_AP } wifi_why;
typedef enum {
  WIFI_ACT_NONE,
  WIFI_ACT_CONNECT,    // start the radio if needed and join the network
  WIFI_ACT_STOP        // stop and power down the radio
} wifi_action;
// Coded labels for the UI. Never carry an SSID or password.
typedef enum { WIFI_ERR_NONE, WIFI_ERR_AUTH, WIFI_ERR_NO_AP } wifi_error;

#define WIFI_BACKOFF_FIRST_MS 1000u
#define WIFI_BACKOFF_MAX_MS 60000u

typedef struct {
  wifi_state state;
  wifi_error error;
  bool enabled, paired;
  uint32_t attempts, retry_at;
} wifi_sm;

static inline uint32_t wifi_backoff_ms(uint32_t attempts) {
  uint32_t ms = WIFI_BACKOFF_FIRST_MS;
  for (uint32_t i = 1; i < attempts && ms < WIFI_BACKOFF_MAX_MS; i++)
    ms *= 2;
  return ms > WIFI_BACKOFF_MAX_MS ? WIFI_BACKOFF_MAX_MS : ms;
}
static inline wifi_action wifi_enter_connecting(wifi_sm *s) {
  s->state = WIFI_CONNECTING;
  return WIFI_ACT_CONNECT;
}
static inline wifi_action wifi_settle(wifi_sm *s) {
  s->error = WIFI_ERR_NONE;
  s->attempts = 0;
  s->state = !s->enabled ? WIFI_DISABLED : !s->paired ? WIFI_UNPAIRED : WIFI_CONNECTING;
  return s->state == WIFI_CONNECTING ? WIFI_ACT_CONNECT : WIFI_ACT_STOP;
}
// now is a monotonic millisecond clock; wraparound-safe comparisons only.
static inline wifi_action wifi_step(wifi_sm *s, wifi_event e, wifi_why why,
                                    uint32_t now) {
  switch (e) {
  case WIFI_E_ENABLE:
    if (s->enabled)
      return WIFI_ACT_NONE;
    s->enabled = true;
    return wifi_settle(s);
  case WIFI_E_DISABLE:
    s->enabled = false;
    return wifi_settle(s);
  case WIFI_E_PAIRED:
    s->paired = true;
    return s->enabled ? wifi_settle(s) : WIFI_ACT_NONE;
  case WIFI_E_FORGET:
    s->paired = false;
    return s->enabled ? wifi_settle(s) : WIFI_ACT_NONE;
  case WIFI_E_GOT_IP:
    // Ignored unless a join is in flight; stale or reordered events cannot
    // resurrect a stopped radio or hide a failure.
    if (s->state != WIFI_CONNECTING)
      return WIFI_ACT_NONE;
    s->state = WIFI_CONNECTED;
    s->error = WIFI_ERR_NONE;
    s->attempts = 0;
    return WIFI_ACT_NONE;
  case WIFI_E_LOST_IP:
    if (s->state != WIFI_CONNECTED)
      return WIFI_ACT_NONE;
    s->attempts = 1;
    s->state = WIFI_BACKOFF;
    s->retry_at = now + wifi_backoff_ms(s->attempts);
    return WIFI_ACT_NONE;
  case WIFI_E_DISCONNECTED:
    if (s->state != WIFI_CONNECTING && s->state != WIFI_CONNECTED)
      return WIFI_ACT_NONE;
    if (why == WIFI_WHY_AUTH) {
      // Retrying a wrong password only hammers the access point. Wait for the
      // owner to pair again.
      s->state = WIFI_FAILED;
      s->error = WIFI_ERR_AUTH;
      return WIFI_ACT_STOP;
    }
    s->error = why == WIFI_WHY_NO_AP ? WIFI_ERR_NO_AP : WIFI_ERR_NONE;
    s->attempts++;
    s->state = WIFI_BACKOFF;
    s->retry_at = now + wifi_backoff_ms(s->attempts);
    return WIFI_ACT_NONE;
  case WIFI_E_TICK:
    if (s->state == WIFI_BACKOFF && (int32_t)(now - s->retry_at) >= 0)
      return wifi_enter_connecting(s);
    return WIFI_ACT_NONE;
  }
  return WIFI_ACT_NONE;
}
static inline bool wifi_connected(const wifi_sm *s) {
  return s->state == WIFI_CONNECTED;
}
