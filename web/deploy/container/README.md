# Optional KitBox Web container

A rootless Podman image of KitBox Web with fictional data. It does not replace the live Talk service and is not started at boot. Live mode in a container is deferred; see the [container hosting plan](../../../docs/plans/2026-12-29-container-hosting.md).

From `web/`:

```sh
podman build -f deploy/container/Containerfile -t localhost/kitbox-web:trial .
podman run -d --rm --name kitbox-web-trial --network=host localhost/kitbox-web:trial
```

Open `http://127.0.0.1:17122` on the host. Stop it with `podman stop kitbox-web-trial`.

- Host networking is required because the server binds `127.0.0.1` only. A published port cannot reach it.
- The image is a snapshot of the working tree at build time. Rebuild to see changes.
- The run command passes no secrets and mounts nothing from the host.
