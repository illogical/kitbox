// Compile candidate only. Never use the generated full deployment command.
#include "esp_err.h" // Waveshare display.h requires esp_err_t before inclusion.

#include "bsp/display.h"
#include "bsp/esp-bsp.h"
#include "driver/uart.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "esp_timer.h"
#include "kb_link.h"
#include "panel.h"
#include "wifi_esp.h"
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

typedef struct {
  char bytes[40];
} packet;
static QueueHandle_t outbox;
static kb_link kbl;
static uint32_t now_ms(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
static void enqueue_uart(const char *s) {
  packet out = {0};
  snprintf(out.bytes, sizeof out.bytes, "%s\n", s);
  (void)xQueueSend(outbox, &out, 0);
}
// READY announcements reach both transports so either host can claim the panel.
// Everything else goes only to the transport currently feeding it.
static void enqueue(const char *s) {
  bool ready = strstr(s, " READY") != NULL;
  kb_transport active = kb_link_active(&kbl, now_ms());
  if (ready || active != KB_NET)
    enqueue_uart(s);
  if (ready || active == KB_NET)
    wifi_esp_send(s);
}
static const char *wifi_label(void) {
  return wifi_esp_pairing() ? "Pairing" : wifi_esp_status();
}
void app_main(void) {
  outbox = xQueueCreate(4, sizeof(packet));
  if (!outbox)
    return;
  // Keep UART0 console defaults (115200 8N1); no USB reconfiguration.
  ESP_ERROR_CHECK(uart_driver_install(UART_NUM_0, 1024, 1024, 0, NULL, 0));
  if (!bsp_display_start())
    return;
  ESP_ERROR_CHECK(bsp_display_backlight_on());
  if (!bsp_display_lock(0))
    return;
  (void)wifi_esp_init();
  panel_init(enqueue);
  panel_wifi(wifi_label, wifi_esp_pair_open);
  bsp_display_unlock();
  char line[KITBOX_PANEL_LINE];
  size_t used = 0;
  bool discard = false;
  while (1) {
    packet msg;
    if (xQueueReceive(outbox, &msg, 0) == pdTRUE)
      uart_write_bytes(UART_NUM_0, msg.bytes, strlen(msg.bytes));
    char net[KITBOX_PANEL_LINE];
    if (wifi_esp_poll(net, sizeof net) && kb_link_accept(&kbl, KB_NET, now_ms()) &&
        bsp_display_lock(20)) {
      panel_input(net);
      bsp_display_unlock();
    }
    uint8_t buffer[64];
    int n =
        uart_read_bytes(UART_NUM_0, buffer, sizeof buffer, pdMS_TO_TICKS(20));
    for (int i = 0; i < n; i++) {
      unsigned c = buffer[i];
      if (c == '\n') {
        if (!discard && used) {
          line[used] = 0;
          char reply[16];
          if (wifi_esp_uart_line(line, reply, sizeof reply)) {
            if (reply[0])
              enqueue_uart(reply);
          } else if (kb_link_accept(&kbl, KB_USB, now_ms()) && bsp_display_lock(20)) {
            panel_input(line);
            bsp_display_unlock();
          }
        }
        used = 0;
        discard = false;
      } else if (c < 32 || c > 126 || used >= sizeof line - 1)
        discard = true;
      else if (!discard)
        line[used++] = (char)c;
    }
  }
}
