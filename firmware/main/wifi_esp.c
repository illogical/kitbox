#include "wifi_esp.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "esp_tls.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "panel.h"
#include "wifi_pair.h"
#include "wifi_sm.h"
#include <stdio.h>
#include <string.h>

// Logs carry state names and esp_err codes only. Never log credentials, the
// SSID, the host address or any KB5 frame.
static const char *TAG = "kb_wifi";
#define NS "kitbox"
#define KEY "wifi1"
#define MAGIC 0x4b425731u
#define CONNECT_MS 5000
#define IDLE_MS 10000u

typedef struct {
  uint32_t magic;
  wifi_creds c;
  uint32_t crc;
} stored;
typedef struct {
  uint8_t event, why;
} evt;

static SemaphoreHandle_t lock;
static QueueHandle_t evq, rxq, txq;
static wifi_pair pair;
static wifi_creds creds;
static bool nvs_ok, radio_ready, started;
static volatile int shown = WIFI_DISABLED, shown_pairing;
static esp_tls_t *tls;
static char rx_line[KITBOX_PANEL_LINE];
static size_t rx_used;
static bool rx_discard;
static uint32_t last_rx, next_dial;
static unsigned dial_fails;

static uint32_t now_ms(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
static void post(wifi_event e, wifi_why why) {
  evt v = {(uint8_t)e, (uint8_t)why};
  (void)xQueueSend(evq, &v, 0);
}
static uint32_t stored_crc(const stored *s) {
  return esp_rom_crc32_le(0, (const uint8_t *)s, offsetof(stored, crc));
}
static bool save(const wifi_creds *c) {
  stored s = {.magic = MAGIC, .c = *c};
  s.crc = stored_crc(&s);
  nvs_handle_t h;
  bool ok = nvs_ok && nvs_open(NS, NVS_READWRITE, &h) == ESP_OK;
  if (ok) {
    ok = nvs_set_blob(h, KEY, &s, sizeof s) == ESP_OK && nvs_commit(h) == ESP_OK;
    nvs_close(h);
  }
  wifi_wipe(&s, sizeof s);
  return ok;
}
static bool load(wifi_creds *c) {
  stored s;
  size_t n = sizeof s;
  nvs_handle_t h;
  bool ok = nvs_ok && nvs_open(NS, NVS_READONLY, &h) == ESP_OK;
  if (ok) {
    ok = nvs_get_blob(h, KEY, &s, &n) == ESP_OK && n == sizeof s &&
         s.magic == MAGIC && s.crc == stored_crc(&s);
    nvs_close(h);
  }
  if (ok)
    *c = s.c;
  wifi_wipe(&s, sizeof s);
  return ok;
}
void wifi_esp_forget(void) {
  nvs_handle_t h;
  if (nvs_ok && nvs_open(NS, NVS_READWRITE, &h) == ESP_OK) {
    (void)nvs_erase_key(h, KEY);
    (void)nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreTake(lock, portMAX_DELAY);
  wifi_wipe(&creds, sizeof creds);
  xSemaphoreGive(lock);
  post(WIFI_E_FORGET, WIFI_WHY_OTHER);
}

static void on_wifi(void *arg, esp_event_base_t base, int32_t id, void *data) {
  (void)arg;
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
    const wifi_event_sta_disconnected_t *d = data;
    // A wrong passphrase usually ends as a handshake timeout or an auth failure.
    wifi_why why = d->reason == WIFI_REASON_AUTH_FAIL ||
                           d->reason == WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT
                       ? WIFI_WHY_AUTH
                   : d->reason == WIFI_REASON_NO_AP_FOUND ? WIFI_WHY_NO_AP
                                                           : WIFI_WHY_OTHER;
    post(WIFI_E_DISCONNECTED, why);
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP)
    post(WIFI_E_GOT_IP, WIFI_WHY_OTHER);
  else if (base == IP_EVENT && id == IP_EVENT_STA_LOST_IP)
    post(WIFI_E_LOST_IP, WIFI_WHY_OTHER);
}
static bool radio_up(void) {
  if (radio_ready)
    return true;
  // Storage stays in RAM so the driver never writes its own NVS entries.
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  esp_err_t loop = esp_event_loop_create_default();
  if (esp_netif_init() != ESP_OK ||
      (loop != ESP_OK && loop != ESP_ERR_INVALID_STATE) ||
      !esp_netif_create_default_wifi_sta() || esp_wifi_init(&cfg) != ESP_OK ||
      esp_wifi_set_storage(WIFI_STORAGE_RAM) != ESP_OK ||
      esp_wifi_set_mode(WIFI_MODE_STA) != ESP_OK ||
      esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_wifi, NULL) != ESP_OK ||
      esp_event_handler_register(IP_EVENT, ESP_EVENT_ANY_ID, on_wifi, NULL) != ESP_OK)
    return false;
  radio_ready = true;
  return true;
}
static void tls_close(void) {
  if (tls)
    esp_tls_conn_destroy(tls);
  tls = NULL;
  rx_used = 0;
  rx_discard = false;
}
static void radio_stop(void) {
  tls_close();
  if (started) {
    // Late disconnect events are ignored by the state machine unless a join is
    // in flight, where they only cost one backoff step.
    (void)esp_wifi_stop();
    started = false;
  }
}
static void radio_join(bool restart) {
  if (restart)
    radio_stop();
  wifi_config_t cfg = {0};
  xSemaphoreTake(lock, portMAX_DELAY);
  memcpy(cfg.sta.ssid, creds.ssid, creds.ssid_len);
  memcpy(cfg.sta.password, creds.psk, creds.psk_len);
  xSemaphoreGive(lock);
  cfg.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
  cfg.sta.pmf_cfg.capable = true;
  bool ok = radio_up() && esp_wifi_set_config(WIFI_IF_STA, &cfg) == ESP_OK;
  wifi_wipe(&cfg, sizeof cfg);
  if (ok && !started)
    started = esp_wifi_start() == ESP_OK;
  if (!ok || !started || esp_wifi_connect() != ESP_OK)
    post(WIFI_E_DISCONNECTED, WIFI_WHY_OTHER);
}
static void act(wifi_action a, bool restart) {
  if (a == WIFI_ACT_CONNECT)
    radio_join(restart);
  else if (a == WIFI_ACT_STOP)
    radio_stop();
}

static bool dial(void) {
  wifi_creds c;
  xSemaphoreTake(lock, portMAX_DELAY);
  c = creds;
  xSemaphoreGive(lock);
  char host[16];
  snprintf(host, sizeof host, "%u.%u.%u.%u", c.host[0], c.host[1], c.host[2], c.host[3]);
  psk_hint_key_t psk = {.key = c.key, .key_size = sizeof c.key, .hint = c.id};
  esp_tls_cfg_t cfg = {.psk_hint_key = &psk, .timeout_ms = CONNECT_MS, .non_block = true};
  tls = esp_tls_init();
  bool ok = tls && esp_tls_conn_new_sync(host, (int)strlen(host), c.port, &cfg, tls) == 1;
  wifi_wipe(&c, sizeof c);
  wifi_wipe(&psk, sizeof psk);
  if (!ok)
    tls_close();
  else {
    last_rx = now_ms();
    // Lines queued while offline are stale.
    xQueueReset(txq);
  }
  return ok;
}
static void take_byte(unsigned c) {
  if (c == '\n') {
    if (!rx_discard && rx_used) {
      rx_line[rx_used] = 0;
      (void)xQueueSend(rxq, rx_line, 0);
    }
    rx_used = 0;
    rx_discard = false;
  } else if (c == '\r')
    return;
  else if (c < 32 || c > 126 || rx_used >= sizeof rx_line - 1)
    rx_discard = true;
  else if (!rx_discard)
    rx_line[rx_used++] = (char)c;
}
static void serve(void) {
  char out[48];
  while (xQueueReceive(txq, out, 0) == pdTRUE) {
    size_t n = strlen(out), at = 0;
    for (int tries = 0; at < n && tries < 20; tries++) {
      int w = esp_tls_conn_write(tls, out + at, n - at);
      if (w > 0)
        at += (size_t)w;
      else if (w != ESP_TLS_ERR_SSL_WANT_WRITE && w != ESP_TLS_ERR_SSL_WANT_READ)
        return tls_close();
      else
        vTaskDelay(1);
    }
  }
  int fd = -1;
  if (esp_tls_get_conn_sockfd(tls, &fd) != ESP_OK)
    return tls_close();
  fd_set rd;
  FD_ZERO(&rd);
  FD_SET(fd, &rd);
  struct timeval tv = {0, 40000};
  bool pending = esp_tls_get_bytes_avail(tls) > 0;
  if (pending || select(fd + 1, &rd, NULL, NULL, &tv) > 0) {
    uint8_t buf[64];
    int n = esp_tls_conn_read(tls, buf, sizeof buf);
    if (n > 0) {
      last_rx = now_ms();
      for (int i = 0; i < n; i++)
        take_byte(buf[i]);
    } else if (n != ESP_TLS_ERR_SSL_WANT_READ && n != ESP_TLS_ERR_SSL_WANT_WRITE)
      return tls_close();
  }
  if (now_ms() - last_rx > IDLE_MS)
    tls_close();
}
static void task(void *arg) {
  (void)arg;
  wifi_sm sm = {0};
  bool repair = false;
  while (1) {
    evt v;
    while (xQueueReceive(evq, &v, 0) == pdTRUE) {
      bool was_paired = sm.paired;
      wifi_action a = wifi_step(&sm, v.event, v.why, now_ms());
      repair = v.event == WIFI_E_PAIRED && was_paired;
      act(a, repair);
    }
    act(wifi_step(&sm, WIFI_E_TICK, WIFI_WHY_OTHER, now_ms()), false);
    shown = sm.state == WIFI_FAILED && sm.error == WIFI_ERR_AUTH     ? 100
            : sm.state == WIFI_FAILED                                 ? 101
            : sm.state == WIFI_BACKOFF && sm.error == WIFI_ERR_NO_AP ? 102
                                                                      : (int)sm.state;
    if (!wifi_connected(&sm)) {
      tls_close();
      dial_fails = 0;
      next_dial = 0;
      vTaskDelay(pdMS_TO_TICKS(50));
    } else if (tls)
      serve();
    else if (next_dial && (int32_t)(now_ms() - next_dial) < 0)
      vTaskDelay(pdMS_TO_TICKS(50));
    else if (dial())
      dial_fails = 0;
    else {
      dial_fails++;
      next_dial = now_ms() + wifi_backoff_ms(dial_fails);
      if (!next_dial)
        next_dial = 1;
    }
    xSemaphoreTake(lock, portMAX_DELAY);
    shown_pairing = pair.open && (int32_t)(now_ms() - pair.deadline) < 0;
    xSemaphoreGive(lock);
  }
}

bool wifi_esp_init(void) {
  lock = xSemaphoreCreateMutex();
  evq = xQueueCreate(8, sizeof(evt));
  rxq = xQueueCreate(4, KITBOX_PANEL_LINE);
  txq = xQueueCreate(8, 48);
  if (!lock || !evq || !rxq || !txq)
    return false;
  // Never erase: an unreadable store only disables Wi-Fi persistence.
  esp_err_t err = nvs_flash_init();
  nvs_ok = err == ESP_OK;
  if (!nvs_ok)
    ESP_LOGW(TAG, "storage unavailable: %s", esp_err_to_name(err));
  if (load(&creds))
    post(WIFI_E_PAIRED, WIFI_WHY_OTHER);
  post(WIFI_E_ENABLE, WIFI_WHY_OTHER);
  return xTaskCreate(task, "kb_wifi", 8192, NULL, 3, NULL) == pdPASS;
}
void wifi_esp_pair_open(void) {
  xSemaphoreTake(lock, portMAX_DELAY);
  wifi_pair_open(&pair, now_ms());
  xSemaphoreGive(lock);
}
bool wifi_esp_uart_line(const char *line, char *reply, size_t size) {
  reply[0] = 0;
  if (strncmp(line, "KB5 ", 4))
    return false;
  wifi_creds fresh;
  xSemaphoreTake(lock, portMAX_DELAY);
  wifi_pair_result r = wifi_pair_line(&pair, line, now_ms(), &fresh);
  if (r == WIFI_PAIR_COMMITTED && save(&fresh)) {
    creds = fresh;
    snprintf(reply, size, "KB5 OK");
    post(WIFI_E_PAIRED, WIFI_WHY_OTHER);
  } else if (r == WIFI_PAIR_COMMITTED || r == WIFI_PAIR_CLOSED || r == WIFI_PAIR_REJECTED)
    snprintf(reply, size, "KB5 FAIL");
  xSemaphoreGive(lock);
  wifi_wipe(&fresh, sizeof fresh);
  return true;
}
bool wifi_esp_poll(char *line, size_t size) {
  char tmp[KITBOX_PANEL_LINE];
  if (!rxq || xQueueReceive(rxq, tmp, 0) != pdTRUE)
    return false;
  snprintf(line, size, "%s", tmp);
  return true;
}
void wifi_esp_send(const char *line) {
  char out[48] = {0};
  if (txq && shown == WIFI_CONNECTED && snprintf(out, sizeof out, "%s\n", line) < (int)sizeof out)
    (void)xQueueSend(txq, out, 0);
}
bool wifi_esp_pairing(void) { return shown_pairing; }
const char *wifi_esp_status(void) {
  switch (shown) {
  case WIFI_UNPAIRED: return "Unpaired";
  case WIFI_CONNECTING: return "Joining";
  case WIFI_CONNECTED: return "Online";
  case WIFI_BACKOFF: return "Retrying";
  case 100: return "Bad password";
  case 101: return "Failed";
  case 102: return "No network";
  default: return "Off";
  }
}
