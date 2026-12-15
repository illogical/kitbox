PYTHON ?= python3
.PHONY: panel-lab test-lab test check preview stage-demo pull build-demo stage-panel build-panel
test:
	node --test test.mjs presence.test.mjs firmware/host/link.test.mjs
	$(PYTHON) -B scripts/test_sdk.py
	$(PYTHON) -B scripts/test_layout.py
	$(PYTHON) -B scripts/check_docs.py
panel-lab:
	$(PYTHON) -B firmware/host/webbuild.py
	PANEL_WASM="$$OUT/panel.wasm" node --test firmware/host/web.test.mjs
	$(PYTHON) -B firmware/host/package.py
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
