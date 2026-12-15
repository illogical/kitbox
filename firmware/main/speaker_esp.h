#pragma once
#include <stdbool.h>

// Called only by the audio worker after microphone RX has stopped.
bool speaker_play(void);
