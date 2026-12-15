"""Verify Kit's required local docs and repository-relative Markdown links."""
from pathlib import Path
import re
from urllib.parse import urlsplit, unquote

root = Path(__file__).resolve().parents[1]
required = ['README.md', 'docs/TASKS.md', 'docs/CHANGELOG.md', 'docs/SPECIFICATION.md',
            'docs/BRAINSTORM.md', 'docs/BUILD.md', 'docs/plans/handoffs/CURRENT.md']
files = [root / 'README.md', *sorted((root / 'docs').rglob('*.md'))]
if (root / 'AGENTS.md').is_file():
    files.append(root / 'AGENTS.md')
else:
    print('Pending protected-file approval: AGENTS.md')
errors = [p for p in required if not (root / p).is_file()]
links = 0
for file in files:
    for target in re.findall(r'\]\(([^)]+)\)', file.read_text()):
        uri = urlsplit(target)
        if uri.scheme or not uri.path:
            continue
        links += 1
        path = (file.parent / unquote(uri.path)).resolve()
        if not path.is_relative_to(root) or not path.exists():
            errors.append(f'{file.name} -> {target}')
if errors:
    raise SystemExit('Missing or invalid links/files: ' + ', '.join(errors))
print(f'{len(files)} documents, {links} local links checked')
