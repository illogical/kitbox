#pragma once
#include <stdbool.h>
#include <stdint.h>
typedef enum { OFF, STARTING, LOCAL, STOPPING, FAULT } mic_state;
typedef struct {
  mic_state state;
  uint32_t id, since;
} mic_gate;
static inline void mic_tap(mic_gate *g, bool link, uint32_t now) {
  if (g->state == OFF && link)
    g->state = STARTING;
  else if (g->state == STARTING || g->state == LOCAL)
    g->state = STOPPING;
  else
    return;
  g->id++;
  g->since = now;
}
static inline void mic_update(mic_gate *g, uint32_t id, mic_state next,
                              uint32_t now) {
  if (next == FAULT) {
    g->state = FAULT;
    return;
  }
  if (g->id != id)
    return;
  if ((next == LOCAL && (g->state == STARTING || g->state == LOCAL)) ||
      (next == OFF && g->state == STOPPING)) {
    g->state = next;
    g->since = now;
  }
}
static inline void mic_watch(mic_gate *g, bool link, uint32_t now) {
  uint32_t age = now - g->since;
  if ((g->state == STARTING || g->state == LOCAL) &&
      (!link || age >= (g->state == STARTING ? 1500u : 250u)))
    mic_tap(g, false, now);
  else if (g->state == STOPPING && age > 1000)
    g->state = FAULT;
}
