#!/usr/bin/env python3
"""Build a per-book page text index from a PDF with a text layer (pdftotext, poppler).
Usage: build-search-index.py book.pdf <book-uuid>   -> assets/search/<book-uuid>.json (JSON array, index = page-1)
Poppler returns Arabic in logical order; pdf.js reverses ligature parts, so search uses this index instead."""
import json, re, subprocess, sys, unicodedata
pdf, book_id = sys.argv[1], sys.argv[2]
raw = subprocess.run(['pdftotext', '-enc', 'UTF-8', pdf, '-'], capture_output=True).stdout.decode('utf-8', 'replace')
pages = raw.split('\f')
if pages and not pages[-1].strip(): pages = pages[:-1]
out = []
for p in pages:
    t = unicodedata.normalize('NFKC', p)
    t = re.sub('[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]', '', t)
    t = t.replace('االله', 'الله').replace('ااهلل', 'الله')
    t = re.sub(r'\s+', ' ', t).strip()
    out.append(t)
json.dump(out, open(f'assets/search/{book_id}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(book_id, len(out), 'pages', sum(len(x) for x in out), 'chars')
