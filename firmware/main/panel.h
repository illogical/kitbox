#pragma once
#include <stdint.h>
#define KITBOX_PANEL_LINE 320
// Call only from the LVGL owner. Output must be non-blocking on hardware.
void panel_init(void (*emit)(const char *));
int panel_view(void);
int panel_input(const char *line);
// Local source only. No audio controls in KB1/KB2.
int panel_meter_mode(void);
int panel_level(void);
