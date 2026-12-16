"""Rehearse install/update/remove with temporary profiles and no running Hermes."""

import contextlib
import io
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ruamel.yaml import YAML

import profile_setup as setup


class ProfileSetupTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(prefix="kb-setup-")
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name)
        self.config = self.home / "config.yaml"
        self.config.write_text("# preserve comment\nplugins:\n  enabled: [other]\nmodel: local\n")
        self.private = self.home / ".kitbox-observer"
        self.plugin = self.home / "plugins" / setup.NAME
        self.compatibility = patch.object(setup, "check_runtime")
        self.compatibility.start()
        self.addCleanup(self.compatibility.stop)

    def command(self, action, **kwargs):
        options = dict(action=action, profile=self.home, runtime=self.home, source=None, features=None)
        with contextlib.redirect_stdout(io.StringIO()) as output:
            setup.configure(SimpleNamespace(**(options | kwargs)), YAML())
        self.assertNotIn("KITBOX_OBSERVER_KEY", output.getvalue())
        return output.getvalue()

    def test_round_trip_preserves_unrelated_changes_and_key(self):
        self.assertIn("not installed", self.command("check"))
        self.assertFalse(self.private.exists())
        self.command("install", source="fixture")
        key = (self.private / "key").read_bytes()
        previous = self.config.read_bytes()
        self.assertEqual((self.private / "bridge.env").stat().st_mode & 0o777, 0o600)
        self.assertIn(b"KITBOX_OBSERVER_SOURCES=fixture", (self.private / "bridge.env").read_bytes())
        self.command("install")
        self.assertEqual(self.config.read_bytes(), previous)
        self.command("update", features="tools")
        self.assertEqual((self.private / "key").read_bytes(), key)
        self.config.write_bytes(previous + b"unrelated: later\n")
        self.command("remove")
        self.assertFalse(self.plugin.exists())
        self.assertFalse(self.private.exists())
        self.assertIn("# preserve comment", self.config.read_text())
        self.assertEqual(YAML().load(self.config), {
            "plugins": {"enabled": ["other"]}, "model": "local", "unrelated": "later"})

    def test_no_override_of_explicit_deny_or_existing_install(self):
        self.config.write_text("plugins:\n  disabled: [kitbox-observer]\n")
        with self.assertRaisesRegex(ValueError, "disabled"):
            self.command("install")
        self.assertFalse(self.private.exists())
        self.config.unlink()
        self.plugin.mkdir(parents=True, mode=0o700)
        with self.assertRaisesRegex(ValueError, "not owned"):
            self.command("install")

    def test_interrupted_setup_can_resume(self):
        original_write = setup.write

        def interrupt(path, data, *args):
            if path.name == "bridge.env":
                raise OSError("synthetic write failure")
            return original_write(path, data, *args)

        with patch.object(setup, "write", interrupt), self.assertRaises(OSError):
            self.command("install")
        self.assertIn("incomplete", self.command("status"))
        self.command("install")
        self.assertIn("ready", self.command("status"))
        self.command("remove")
        self.assertFalse(self.private.exists())

    def test_fresh_profile_and_local_launcher_edits(self):
        self.config.unlink()
        self.command("install")
        launcher = self.private / "publisher.env"
        original = launcher.read_bytes()
        launcher.write_bytes(original + b"# later local edit\n")
        with self.assertRaisesRegex(ValueError, "launcher file has local edits"):
            self.command("remove")
        launcher.write_bytes(original)
        self.command("remove")
        self.assertFalse(self.config.exists())


if __name__ == "__main__":
    unittest.main()
