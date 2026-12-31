PYTHON ?= python3
.PHONY: panel-lab test-lab test check preview stage-demo pull build-demo stage-panel build-panel
test:
	@set -e; out=$$(mktemp "$${TMPDIR:?}/meter.XXXXXXXX"); trap 'rm -f "$$out"' EXIT; $(CC) -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/meter_test.c firmware/main/meter.c -lm -o "$$out"; "$$out"
	@set -e; out=$$(mktemp "$${TMPDIR:?}/gate.XXXXXXXX"); trap 'rm -f "$$out"' EXIT; $(CC) -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/gate_test.c -o "$$out"; "$$out"
	@set -e; out=$$(mktemp "$${TMPDIR:?}/worker.XXXXXXXX"); trap 'rm -f "$$out"' EXIT; $(CC) -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/worker_test.c firmware/main/meter.c -lm -o "$$out"; "$$out"
	@set -e; out=$$(mktemp "$${TMPDIR:?}/speaker.XXXXXXXX"); trap 'rm -f "$$out"' EXIT; $(CC) -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/speaker_test.c -o "$$out"; "$$out"
	@set -e; out=$$(mktemp "$${TMPDIR:?}/wifi.XXXXXXXX"); trap 'rm -f "$$out"' EXIT; $(CC) -std=c11 -Wall -Wextra -Werror -Ifirmware/main firmware/host/wifi_test.c -o "$$out"; "$$out"
	node --test test.mjs observer.test.mjs profile-observer.test.mjs webhooks.test.mjs firmware/host/link.test.mjs firmware/host/tls_bridge.test.mjs firmware/host/pair.test.mjs
	$(PYTHON) -B scripts/test_secrets.py
	$(PYTHON) -B integrations/hermes/test_observer.py
	$(PYTHON) -B integrations/hermes/test_profile_integration.py
	$(PYTHON) -B scripts/test_sdk.py
	$(PYTHON) -B scripts/test_layout.py
	$(PYTHON) -B scripts/check_docs.py
panel-lab:
	$(PYTHON) -B firmware/host/webbuild.py
	PANEL_WASM="$$OUT/panel.wasm" node --test firmware/host/web.test.mjs
	$(PYTHON) -B firmware/host/package.py
	PANEL_WASM="$$OUT/panel.wasm" node --test firmware/host/compat.test.mjs
test-lab: panel-lab
	bash firmware/host/build.sh
	$(PYTHON) -B firmware/host/brief_test.py
check:
	$(PYTHON) -B scripts/sdk.py check
preview:
	node server.mjs
stage-demo:
	$(PYTHON) -B scripts/sdk.py stage
pull:
	$(PYTHON) -B scripts/sdk.py pull
stage-panel:
	$(PYTHON) -B scripts/sdk.py stage-panel
build-panel:
	$(PYTHON) -B scripts/sdk.py build-panel
build-demo:
	$(PYTHON) -B scripts/sdk.py build
