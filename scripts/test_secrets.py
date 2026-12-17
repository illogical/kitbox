"""Fail if tracked files look like they contain Wi-Fi or pairing secrets."""
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORBIDDEN_NAMES = re.compile(r'(^|/)(devices\.json|.*\.(pem|key|p12)|\.env.*)$')
PATTERNS = {
    'private key block': re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----'),
    'wifi password assignment': re.compile(
        r'''(?i)\b(wifi|wlan|ssid)?[_ -]?(psk|passphrase|password)\b\s*[:=]\s*(["'])[^"'\s]{8,}\3'''),
    'pairing frame with payload': re.compile(r'KB5 (PSK|KEY) [0-9a-f]{16,}'),
}
# Synthetic values are allowed only in tests, and only when marked.
TEST_FILES = re.compile(r'(^|/)(test_[^/]*|[^/]*[._]test\.[^/]*|[^/]*_test\.[^/]*)$')
SYNTHETIC = re.compile(r'(?i)synthetic|fake|not-a-real|fk-test|\bfake\b')


def tracked():
    out = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
                         cwd=ROOT, check=True, capture_output=True).stdout.decode()
    return sorted(set(p for p in out.split('\0') if p))


def scan(paths, read=lambda p: (ROOT / p).read_bytes()):
    findings = []
    for path in paths:
        if FORBIDDEN_NAMES.search(path):
            findings.append((path, 0, 'forbidden file name'))
            continue
        if path == 'scripts/test_secrets.py':
            continue
        try:
            text = read(path).decode('utf-8')
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            for label, pattern in PATTERNS.items():
                if pattern.search(line):
                    if TEST_FILES.search(path) and SYNTHETIC.search(line):
                        continue
                    findings.append((path, number, label))
    return findings


class SecretGuard(unittest.TestCase):
    def test_tracked_files_have_no_credentials(self):
        self.assertEqual(scan(tracked()), [])

    def test_detector_catches_samples(self):
        files = {
            'a.js': b"const wifiPassword = 'hunter2hunter2'",
            'b.md': b'KB5 KEY ' + b'ab' * 32,
            'c.txt': b'-----BEGIN EC PRIVATE KEY-----',
            'devices.json': b'{}',
            'firmware/host/x_test.c': b'"KB5 PSK 6e6f742d612d7265616c" // synthetic',
            'firmware/host/y_test.c': b'"KB5 PSK 6e6f742d612d7265616c"',
        }
        found = scan(files, read=lambda p: files[p])
        self.assertEqual(sorted(f[0] for f in found),
                         ['a.js', 'b.md', 'c.txt', 'devices.json', 'firmware/host/y_test.c'])

    def test_private_paths_are_ignored(self):
        ignore = (ROOT / '.gitignore').read_text().split()
        for entry in ('devices.json', '*.pem', '*.key', '.env*'):
            self.assertIn(entry, ignore)


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]])
