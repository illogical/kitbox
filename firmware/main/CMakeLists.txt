idf_component_register(SRCS "main.c" "panel.c" "meter.c" "mic_esp.c" "speaker_esp.c" INCLUDE_DIRS "." PRIV_REQUIRES esp_driver_uart EMBED_FILES "speaker-demo.wav" "button-click.wav" "attention.wav")
