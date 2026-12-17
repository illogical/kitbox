#pragma once
#include "kb_link.h"
#include <stdbool.h>
#include <stddef.h>
// Wi-Fi transport. Credentials come only from a USB pairing window the owner
// opens on the panel, live in KitBox's own NVS namespace, and are never logged.
bool wifi_esp_init(void);
// Owner action from the panel (LVGL owner). Opens the 120 s pairing window.
void wifi_esp_pair_open(void);
// UART owner. Returns true if the line was a KB5 pairing frame; reply, if
// non-empty, must be sent back on the UART.
bool wifi_esp_uart_line(const char *line, char *reply, size_t reply_size);
// Remove only the KitBox Wi-Fi entry. Other NVS data is never touched.
void wifi_esp_forget(void);
// Non-blocking. Copies one complete line from the network, if any.
bool wifi_esp_poll(char *line, size_t size);
// Non-blocking best effort; dropped if the session is not connected.
void wifi_esp_send(const char *line);
// Short UI label such as "Online" or "Unpaired". Never carries SSID or PSK.
const char *wifi_esp_status(void);
bool wifi_esp_pairing(void);
