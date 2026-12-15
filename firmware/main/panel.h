#pragma once
#include <stdint.h>
// Call only from the LVGL owner. Output must be non-blocking on hardware.
void panel_init(void (*emit)(const char *));
int panel_view(void);
int panel_input(const char *line);
