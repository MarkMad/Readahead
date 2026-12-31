"""Count each field of docs/store/listing.md, and of the Russian listing.ru.md, against its store's limit.

A field is the text after a `<!-- field: name, max N [each] [, at most M] -->` line, up to the next heading or rule.
"each" fields are numbered lists, counted item by item. Run: python scripts/store/check-listing.py
"""
import os
import re
import sys

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'store')
sys.stdout.reconfigure(encoding='utf-8')
text = '\n---\n'.join(open(os.path.join(STORE, name), encoding='utf-8').read().replace('\r\n', '\n') for name in ('listing.md', 'listing.ru.md'))

bad = 0
for m in re.finditer(r'<!-- field: ([\w.]+), max (\d+)( each)?(?:, at most (\d+))?(?:, at most (\d+) words in all)? -->\n(.*?)(?=\n#|\n---|\Z)', text, re.S):
    name, limit, each, most, words, body = m.group(1), int(m.group(2)), m.group(3), m.group(4), m.group(5), m.group(6).strip()
    items = [re.sub(r'^\d+\.\s*', '', line).strip() for line in body.splitlines() if line.strip()] if each or most else [body]
    for item in items:
        n = len(item)
        flag = '' if n <= limit else '  TOO LONG'
        bad += bool(flag)
        print(f'{name:16} {n:5} / {limit}{flag}  {item[:60]!r}')
    if most and len(items) > int(most):
        bad += 1
        print(f'{name:16} {len(items)} items, at most {most}  TOO MANY')
    if words:
        unique = {w.lower() for item in items for w in item.split()}
        flag = '' if len(unique) <= int(words) else '  TOO MANY'
        bad += bool(flag)
        print(f'{name:16} {len(unique)} different words, at most {words}{flag}')

print('all fields fit' if not bad else f'{bad} field(s) over the limit')
sys.exit(1 if bad else 0)
