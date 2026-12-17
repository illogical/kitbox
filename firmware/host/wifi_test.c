#include "kb_link.h"
#include "wifi_pair.h"
#include "wifi_sm.h"
#include <assert.h>
#include <stdio.h>

static void sm_cases(void) {
  wifi_sm s = {0};
  assert(s.state == WIFI_DISABLED);
  // Radio stays off until enabled; unpaired means nothing to join.
  assert(wifi_step(&s, WIFI_E_PAIRED, 0, 0) == WIFI_ACT_NONE);
  assert(s.state == WIFI_DISABLED);
  assert(wifi_step(&s, WIFI_E_ENABLE, 0, 1) == WIFI_ACT_CONNECT);
  assert(s.state == WIFI_CONNECTING && !wifi_connected(&s));
  assert(wifi_step(&s, WIFI_E_ENABLE, 0, 2) == WIFI_ACT_NONE);
  // Connected only after an IP; duplicates are harmless.
  assert(wifi_step(&s, WIFI_E_GOT_IP, 0, 3) == WIFI_ACT_NONE);
  assert(wifi_connected(&s));
  assert(wifi_step(&s, WIFI_E_GOT_IP, 0, 4) == WIFI_ACT_NONE && wifi_connected(&s));
  // DHCP loss backs off, then rejoins on the tick.
  wifi_step(&s, WIFI_E_LOST_IP, 0, 1000);
  assert(s.state == WIFI_BACKOFF && !wifi_connected(&s));
  assert(wifi_step(&s, WIFI_E_TICK, 0, 1999) == WIFI_ACT_NONE);
  assert(wifi_step(&s, WIFI_E_TICK, 0, 2000) == WIFI_ACT_CONNECT);
  assert(s.state == WIFI_CONNECTING);
  // Out-of-order GOT_IP in backoff cannot claim a connection.
  wifi_step(&s, WIFI_E_DISCONNECTED, WIFI_WHY_NO_AP, 3000);
  assert(s.state == WIFI_BACKOFF && s.error == WIFI_ERR_NO_AP);
  assert(wifi_step(&s, WIFI_E_GOT_IP, 0, 3001) == WIFI_ACT_NONE);
  assert(s.state == WIFI_BACKOFF);
  // Backoff doubles and is capped.
  assert(wifi_backoff_ms(1) == 1000 && wifi_backoff_ms(2) == 2000);
  assert(wifi_backoff_ms(7) == 60000 && wifi_backoff_ms(4000000000u) == 60000);
  // Repeated failure keeps retrying at the cap, without arithmetic wrap trouble.
  for (int i = 0; i < 40; i++) {
    wifi_step(&s, WIFI_E_TICK, 0, s.retry_at);
    wifi_step(&s, WIFI_E_DISCONNECTED, WIFI_WHY_NO_AP, s.retry_at);
    assert(s.state == WIFI_BACKOFF);
  }
  // Wrong password stops, shows a coded error, and needs new pairing.
  wifi_step(&s, WIFI_E_TICK, 0, s.retry_at);
  assert(wifi_step(&s, WIFI_E_DISCONNECTED, WIFI_WHY_AUTH, 9) == WIFI_ACT_STOP);
  assert(s.state == WIFI_FAILED && s.error == WIFI_ERR_AUTH);
  assert(wifi_step(&s, WIFI_E_TICK, 0, 100000000u) == WIFI_ACT_NONE);
  assert(wifi_step(&s, WIFI_E_GOT_IP, 0, 10) == WIFI_ACT_NONE && s.state == WIFI_FAILED);
  assert(wifi_step(&s, WIFI_E_PAIRED, 0, 11) == WIFI_ACT_CONNECT);
  assert(s.state == WIFI_CONNECTING && s.error == WIFI_ERR_NONE);
  // Cancellation shuts the radio down from any state; late events are ignored.
  assert(wifi_step(&s, WIFI_E_DISABLE, 0, 12) == WIFI_ACT_STOP);
  assert(s.state == WIFI_DISABLED);
  assert(wifi_step(&s, WIFI_E_GOT_IP, 0, 13) == WIFI_ACT_NONE && s.state == WIFI_DISABLED);
  assert(wifi_step(&s, WIFI_E_DISCONNECTED, WIFI_WHY_OTHER, 14) == WIFI_ACT_NONE);
  // Forgetting credentials while enabled turns the radio off.
  wifi_step(&s, WIFI_E_ENABLE, 0, 15);
  assert(wifi_step(&s, WIFI_E_FORGET, 0, 16) == WIFI_ACT_STOP && s.state == WIFI_UNPAIRED);
  // Enabling with nothing paired never starts the radio.
  wifi_sm fresh = {0};
  assert(wifi_step(&fresh, WIFI_E_ENABLE, 0, 0) == WIFI_ACT_STOP && fresh.state == WIFI_UNPAIRED);
  // Monotonic clock wraparound.
  wifi_sm w = {.state = WIFI_CONNECTED, .enabled = true, .paired = true};
  wifi_step(&w, WIFI_E_LOST_IP, 0, 0xfffffe00u);
  assert(wifi_step(&w, WIFI_E_TICK, 0, 0xffffff00u) == WIFI_ACT_NONE);
  assert(wifi_step(&w, WIFI_E_TICK, 0, 0x00000400u) == WIFI_ACT_CONNECT);
}

static const char *SSID = "KB5 SSID 666b2d74657374";               // "fk-test"
static const char *PSK = "KB5 PSK 6e6f742d612d7265616c2d70617373"; // synthetic
static const char *ID = "KB5 ID 0123456789abcdef";
static const char *KEY =
    "KB5 KEY 00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"; // synthetic
static const char *HOST = "KB5 HOST 192.168.7.40 18406";

static void pair_cases(void) {
  wifi_pair p = {0};
  wifi_creds out;
  // Closed window: nothing is retained.
  assert(wifi_pair_line(&p, "KB4 READY", 0, &out) == WIFI_PAIR_IGNORED);
  assert(wifi_pair_line(&p, SSID, 0, &out) == WIFI_PAIR_CLOSED && !p.have);
  wifi_pair_open(&p, 1000);
  assert(wifi_pair_line(&p, SSID, 1001, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, PSK, 1002, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, "KB5 COMMIT", 1003, &out) == WIFI_PAIR_REJECTED);
  assert(!p.open && !p.have); // rejection wipes staging and closes the window
  wifi_pair_open(&p, 2000);
  assert(wifi_pair_line(&p, ID, 2001, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, KEY, 2002, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, HOST, 2003, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, SSID, 2004, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, PSK, 2005, &out) == WIFI_PAIR_STAGED);
  assert(wifi_pair_line(&p, "KB5 COMMIT", 2006, &out) == WIFI_PAIR_COMMITTED);
  assert(out.ssid_len == 7 && !memcmp(out.ssid, "fk-test", 7));
  assert(out.psk_len == 15 && !strcmp(out.id, "0123456789abcdef"));
  assert(out.key[0] == 0 && out.key[31] == 0xff);
  assert(out.host[0] == 192 && out.host[3] == 40 && out.port == 18406);
  // Staging is wiped after commit; the window closes.
  assert(!p.have && !p.open && p.c.key[31] == 0 && p.c.psk_len == 0);
  assert(wifi_pair_line(&p, "KB5 COMMIT", 2007, &out) == WIFI_PAIR_CLOSED);
  // Window expiry wipes partial staging.
  wifi_pair_open(&p, 5000);
  wifi_pair_line(&p, KEY, 5001, &out);
  assert(wifi_pair_line(&p, SSID, 5000 + WIFI_PAIR_WINDOW_MS, &out) == WIFI_PAIR_CLOSED);
  assert(!p.have && p.c.key[0] == 0 && p.c.key[31] == 0);
  // Cancel wipes.
  wifi_pair_open(&p, 9000);
  wifi_pair_line(&p, KEY, 9001, &out);
  assert(wifi_pair_line(&p, "KB5 CANCEL", 9002, &out) == WIFI_PAIR_CANCELLED);
  assert(!p.have && p.c.key[31] == 0);
  // Malformed fields are rejected: bounds, case, odd length, bad host, junk.
  const char *bad[] = {
      "KB5 SSID ", "KB5 SSID 0", "KB5 SSID 66B2D",
      "KB5 SSID 000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20",
      "KB5 PSK 6162636465666", "KB5 PSK 61626364656667",
      "KB5 ID 0123456789ABCDEF", "KB5 ID 0123456789abcde",
      "KB5 KEY 00", "KB5 HOST 192.168.7.40", "KB5 HOST 192.168.7.40 80",
      "KB5 HOST 256.1.1.1 2000", "KB5 HOST 0.0.0.0 2000", "KB5 HOST 1.2.3 2000",
      "KB5 HOST 1.2.3.4 70000", "KB5 HOST 1.2.3.4 2000 ", "KB5 FOO", "KB5 ",
  };
  for (unsigned i = 0; i < sizeof bad / sizeof *bad; i++) {
    wifi_pair_open(&p, 100);
    assert(wifi_pair_line(&p, bad[i], 101, &out) == WIFI_PAIR_REJECTED);
    assert(!p.have && !p.open);
  }
}

static void link_cases(void) {
  kb_link l = {0};
  assert(kb_link_active(&l, 0) == KB_NONE);
  assert(kb_link_accept(&l, KB_NET, 100) && kb_link_active(&l, 100) == KB_NET);
  // The other transport cannot refresh or take over while the claim is fresh.
  assert(!kb_link_accept(&l, KB_USB, 200));
  assert(!kb_link_accept(&l, KB_USB, 3000));
  assert(kb_link_active(&l, 3999) == KB_NET);
  // The active stream cannot be kept alive by the other one.
  assert(kb_link_active(&l, 4100) == KB_NONE);
  assert(kb_link_accept(&l, KB_USB, 4100) && kb_link_active(&l, 4100) == KB_USB);
  assert(!kb_link_accept(&l, KB_NET, 4200));
  // Wraparound.
  kb_link w = {KB_USB, 0xfffffff0u};
  assert(kb_link_active(&w, 0x10) == KB_USB);
  assert(kb_link_active(&w, 0x2000) == KB_NONE);
}

int main(void) {
  sm_cases();
  pair_cases();
  link_cases();
  puts("wifi ok");
  return 0;
}
