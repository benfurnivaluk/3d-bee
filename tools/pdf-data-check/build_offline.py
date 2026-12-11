"""Build pdf-data-check-offline.html: index.html with SheetJS and pdf.js inlined, so it runs with no internet.
Usage: python3 build_offline.py   (reads vendor/, writes pdf-data-check-offline.html)"""
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
html = (here / 'index.html').read_text()
lib = lambda n: (here / 'vendor' / n).read_text()
for n in ('xlsx.full.min.js', 'pdf.min.js', 'pdf.worker.min.js'):
    assert '</script' not in lib(n).lower(), n
cdn = 'https://cdnjs.cloudflare.com/ajax/libs/'
parts = {
    f'<script src="{cdn}xlsx/0.18.5/xlsx.full.min.js"></script>': '<script>' + lib('xlsx.full.min.js') + '</script>',
    f'<script src="{cdn}pdf.js/3.11.174/pdf.min.js"></script>': '<script>' + lib('pdf.min.js') + '</script>',
    f'<script src="{cdn}pdf.js/3.11.174/pdf.worker.min.js"></script>': '<script type="text/plain" id="pdfw">' + lib('pdf.worker.min.js') + '</script>',
}
for old, new in parts.items():
    assert old in html, old
    before, after = html.split(old)
    html = before + new + after
html = re.sub(r'<link rel="preconnect"[^>]*>\n?', '', html)
html = re.sub(r'<link href="https://fonts\.googleapis\.com[^>]*>\n?', '', html)
html = html.replace('<title>PDF data check</title>', '<title>PDF data check (offline)</title>')
out = here / 'pdf-data-check-offline.html'
out.write_text(html)
print(out, f'{out.stat().st_size/1e6:.1f} MB')
