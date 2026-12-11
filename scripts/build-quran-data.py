"""Build app data from the official Tanzil text exports and XML metadata files.
Run: python scripts/build-quran-data.py UTHMANI.txt SIMPLE.txt METADATA.xml
Each Arabic text field preserves the original verse verbatim, apart from removing the
file-format delimiters. App formatting and search use separate fields.
For Tanzil attribution and terms see assets/quran/LICENSE.txt.
"""
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def verses(path):
    src = Path(path).read_text(encoding='utf-8-sig')
    result = {}
    for line in src.splitlines():
        if line and not line.startswith('#'):
            s, a, text = line.split('|', 2)
            key = (int(s), int(a))
            assert key not in result and text
            result[key] = text
    return result, '\n'.join(line for line in src.splitlines() if line.startswith('#'))


text, notice = verses(sys.argv[1])
search, search_notice = verses(sys.argv[2])
root = ET.parse(sys.argv[3]).getroot()
chapters = [dict(id=int(c.attrib['index']), name=c.attrib['name'], verses=int(c.attrib['ayas']),
                 place='مكية' if c.attrib['type'] == 'Meccan' else 'مدنية',
                 bismillahPre=int(c.attrib['index']) not in (1, 9)) for c in root.findall('./suras/sura')]
expected = [(c['id'], a) for c in chapters for a in range(1, c['verses'] + 1)]
assert len(chapters) == 114 and len(expected) == 6236 and list(text) == list(search) == expected
assert 'Tanzil Project' in notice and 'Tanzil Project' in search_notice


def boundaries(tag):
    rows = root.findall(f'./{tag}s/{tag}')
    assert [int(x.get('index')) for x in rows] == list(range(1, len(rows)+1))
    return [(int(x.get('sura')), int(x.get('aya'))) for x in rows]


p, j = boundaries('page'), boundaries('juz')
assert len(p) == 604 and len(j) == 30 and p == sorted(set(p)) and j == sorted(set(j))
from bisect import bisect_right
pages = [dict(p=i+1, j=bisect_right(j, key), lines=[]) for i, key in enumerate(p)]
items = []
for (s, a), raw in text.items():
    page = bisect_right(p, (s, a))
    juz = bisect_right(j, (s, a))
    key = f'{s}:{a}'
    items.append(dict(k=key, s=s, a=a, p=page, j=juz, t=raw, q=search[(s,a)]))
    pages[page-1]['lines'].append([dict(t=raw,k=key,c='w'),dict(t=str(a),k=key,c='e')])
assert all(x['lines'] for x in pages)
output = Path(__file__).resolve().parents[1] / 'assets/quran'
output.mkdir(parents=True, exist_ok=True)
for name, data in [('chapters', chapters), ('page-map', {'juzStartPages': [bisect_right(p, key) for key in j]}), ('ayah-index', items)]:
    (output / f'{name}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',',':')), encoding='utf-8')
(output / 'LICENSE.txt').write_text(f'Source: Tanzil Project, https://tanzil.net/\nMetadata: {root.get("copyright")}, {root.get("license")}; https://tanzil.net/docs/quran_metadata\n\nUthmani text:\n{notice}\n\nSearch text:\n{search_notice}\n', encoding='utf-8')
(output / 'manifest.json').write_text(json.dumps({'source':'https://tanzil.net/download/', 'metadata':'https://tanzil.net/docs/quran_metadata', 'licenseNotice':'See LICENSE.txt for verbatim Tanzil notice and metadata attribution', 'layout':'Medina page boundaries; responsive verse flow, not exact printed line breaks', 'counts':{'chapters':114,'verses':6236,'pages':604,'juz':30},'sourceSha256':{label:hashlib.sha256(Path(path).read_bytes()).hexdigest() for label,path in zip(('uthmani','simple','metadata'),sys.argv[1:])}},indent=2)+'\n')
