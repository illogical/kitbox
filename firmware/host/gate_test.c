#include "mic_gate.h"
#include <assert.h>
int main(void) {
  mic_gate g = {0};
  assert(g.state == OFF);
  mic_tap(&g, false, 0);
  assert(g.state == OFF);
  mic_tap(&g, true, 1);
  assert(g.state == STARTING);
  unsigned first = g.id;
  mic_tap(&g, true, 2);
  assert(g.state == STOPPING);
  mic_update(&g, first, LOCAL, 3);
  assert(g.state == STOPPING);
  mic_update(&g, g.id, OFF, 4);
  assert(g.state == OFF);
  mic_tap(&g, true, 5);
  mic_update(&g, first, LOCAL, 6);
  assert(g.state == STARTING);
  mic_update(&g, g.id, LOCAL, 7);
  assert(g.state == LOCAL);
  mic_watch(&g, true, 258);
  assert(g.state == STOPPING);
  mic_watch(&g, true, 1900);
  assert(g.state == FAULT);
  mic_tap(&g, true, 1901);
  assert(g.state == FAULT);
  g = (mic_gate){0};
  mic_tap(&g, true, 1);
  mic_watch(&g, false, 2);
  assert(g.state == STOPPING);
  return 0;
}