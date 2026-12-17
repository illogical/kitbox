#pragma once
// Exactly one transport feeds the panel at a time. The active one keeps the
// claim while its frames stay fresh; a frame from the other is dropped and
// refreshes nothing, so a stale or replayed stream cannot hold the link open
// for the other. The claim passes only after the active side has been silent
// for the link-expiry period.
#include <stdbool.h>
#include <stdint.h>

#define KB_LINK_EXPIRY_MS 4000u
typedef enum { KB_NONE, KB_USB, KB_NET } kb_transport;
typedef struct {
  kb_transport active;
  uint32_t last;
} kb_link;

static inline kb_transport kb_link_active(const kb_link *l, uint32_t now) {
  return l->active != KB_NONE && now - l->last < KB_LINK_EXPIRY_MS ? l->active : KB_NONE;
}
// Returns true if a frame from `from` may reach the panel.
static inline bool kb_link_accept(kb_link *l, kb_transport from, uint32_t now) {
  kb_transport cur = kb_link_active(l, now);
  if (cur != KB_NONE && cur != from)
    return false;
  l->active = from;
  l->last = now;
  return true;
}
