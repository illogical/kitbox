// Compile candidate only. Never use the generated full deployment command.
#include "esp_err.h" // Waveshare display.h requires esp_err_t before inclusion.

#include "bsp/display.h"
#include "bsp/esp-bsp.h"
#include "driver/uart.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "panel.h"
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

typedef struct {
  char bytes[40];
} packet;
static QueueHandle_t outbox;
static void enqueue(const char *s) {
  packet out = {0};
  snprintf(out.bytes, sizeof out.bytes, "%s\n", s);
  (void)xQueueSend(outbox, &out, 0);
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
  panel_init(enqueue);
  bsp_display_unlock();
  char line[KITBOX_PANEL_LINE];
  size_t used = 0;
  bool discard = false;
  while (1) {
    packet msg;
    if (xQueueReceive(outbox, &msg, 0) == pdTRUE)
      uart_write_bytes(UART_NUM_0, msg.bytes, strlen(msg.bytes));
    uint8_t buffer[64];
    int n =
        uart_read_bytes(UART_NUM_0, buffer, sizeof buffer, pdMS_TO_TICKS(20));
    for (int i = 0; i < n; i++) {
      unsigned c = buffer[i];
      if (c == '\n') {
        if (!discard && used && bsp_display_lock(20)) {
          line[used] = 0;
          panel_input(line);
          bsp_display_unlock();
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
