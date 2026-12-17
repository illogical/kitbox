#pragma once
// USB pairing frames (KB5). A trusted cable delivers the Wi-Fi details and the
// device's TLS-PSK identity once. Frames are accepted only while the owner has
// opened a local pairing window, and nothing is usable until COMMIT.
//   KB5 SSID <hex 1-32 bytes>      KB5 PSK <hex 8-63 bytes>
//   KB5 ID <16 hex>                KB5 KEY <64 hex>
//   KB5 HOST <a.b.c.d> <port>      KB5 COMMIT   KB5 CANCEL
// Fields are hex so any SSID survives the printable-ASCII UART filter. Never
// log a frame or a field; the PSK and KEY are secrets.
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define WIFI_PAIR_WINDOW_MS 120000u

typedef struct {
  uint8_t ssid[32], ssid_len;
  uint8_t psk[63], psk_len;
  char id[17];
  uint8_t key[32];
  uint8_t host[4];
  uint16_t port;
} wifi_creds;
enum { P_SSID = 1, P_PSK = 2, P_ID = 4, P_KEY = 8, P_HOST = 16, P_ALL = 31 };
typedef struct {
  wifi_creds c;
  unsigned have;
  bool open;
  uint32_t deadline;
} wifi_pair;
typedef enum {
  WIFI_PAIR_IGNORED,   // not a KB5 line
  WIFI_PAIR_CLOSED,    // window closed or expired; nothing retained
  WIFI_PAIR_STAGED,
  WIFI_PAIR_COMMITTED, // *out holds a complete set; caller persists then wipes
  WIFI_PAIR_CANCELLED,
  WIFI_PAIR_REJECTED   // malformed; staging wiped
} wifi_pair_result;

static inline void wifi_wipe(void *p, size_t n) {
  volatile uint8_t *v = p;
  while (n--)
    *v++ = 0;
}
static inline void wifi_pair_reset(wifi_pair *p) {
  wifi_wipe(&p->c, sizeof p->c);
  p->have = 0;
  p->open = false;
}
static inline void wifi_pair_open(wifi_pair *p, uint32_t now) {
  wifi_pair_reset(p);
  p->open = true;
  p->deadline = now + WIFI_PAIR_WINDOW_MS;
}
static inline int wifi_hexval(char c) {
  return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
}
// Lowercase hex only, exact byte count within [min,max]. Returns length or -1.
static inline int wifi_unhex(const char *s, uint8_t *out, size_t min, size_t max) {
  size_t n = strlen(s);
  if (n % 2 || n / 2 < min || n / 2 > max)
    return -1;
  for (size_t i = 0; i < n; i += 2) {
    int hi = wifi_hexval(s[i]), lo = wifi_hexval(s[i + 1]);
    if (hi < 0 || lo < 0)
      return -1;
    out[i / 2] = (uint8_t)(hi << 4 | lo);
  }
  return (int)(n / 2);
}
static inline bool wifi_parse_host(const char *s, uint8_t ip[4], uint16_t *port) {
  static const char sep[5] = {'.', '.', '.', ' ', 0};
  unsigned v[5];
  for (int i = 0; i < 5; i++) {
    unsigned cur = 0, digits = 0;
    while (*s >= '0' && *s <= '9') {
      cur = cur * 10 + (unsigned)(*s++ - '0');
      if (++digits > 5)
        return false;
    }
    if (!digits || *s != sep[i])
      return false;
    if (*s)
      s++;
    v[i] = cur;
  }
  if (v[0] > 255 || v[1] > 255 || v[2] > 255 || v[3] > 255 || v[4] < 1024 ||
      v[4] > 65535 || !(v[0] | v[1] | v[2] | v[3]))
    return false;
  for (int i = 0; i < 4; i++)
    ip[i] = (uint8_t)v[i];
  *port = (uint16_t)v[4];
  return true;
}
static inline wifi_pair_result wifi_pair_line(wifi_pair *p, const char *line,
                                              uint32_t now, wifi_creds *out) {
  if (strncmp(line, "KB5 ", 4))
    return WIFI_PAIR_IGNORED;
  if (p->open && (int32_t)(now - p->deadline) >= 0)
    wifi_pair_reset(p);
  if (!p->open)
    return WIFI_PAIR_CLOSED;
  const char *f = line + 4;
  wifi_pair_result r = WIFI_PAIR_STAGED;
  int n;
  if (!strcmp(f, "CANCEL")) {
    wifi_pair_reset(p);
    return WIFI_PAIR_CANCELLED;
  } else if (!strcmp(f, "COMMIT")) {
    if (p->have != P_ALL)
      goto reject;
    *out = p->c;
    wifi_pair_reset(p);
    return WIFI_PAIR_COMMITTED;
  } else if (!strncmp(f, "SSID ", 5)) {
    if ((n = wifi_unhex(f + 5, p->c.ssid, 1, 32)) < 0)
      goto reject;
    p->c.ssid_len = (uint8_t)n;
    p->have |= P_SSID;
  } else if (!strncmp(f, "PSK ", 4)) {
    if ((n = wifi_unhex(f + 4, p->c.psk, 8, 63)) < 0)
      goto reject;
    p->c.psk_len = (uint8_t)n;
    p->have |= P_PSK;
  } else if (!strncmp(f, "ID ", 3)) {
    uint8_t tmp[8];
    if (strlen(f + 3) != 16 || wifi_unhex(f + 3, tmp, 8, 8) < 0)
      goto reject;
    memcpy(p->c.id, f + 3, 17);
    p->have |= P_ID;
  } else if (!strncmp(f, "KEY ", 4)) {
    if (wifi_unhex(f + 4, p->c.key, 32, 32) < 0)
      goto reject;
    p->have |= P_KEY;
  } else if (!strncmp(f, "HOST ", 5)) {
    if (!wifi_parse_host(f + 5, p->c.host, &p->c.port))
      goto reject;
    p->have |= P_HOST;
  } else
    goto reject;
  return r;
reject:
  wifi_pair_reset(p);
  return WIFI_PAIR_REJECTED;
}
