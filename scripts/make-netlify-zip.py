"""Zips the production build (dist/) for drag-and-drop to https://app.netlify.com/drop.
Files sit at the top level of the zip, with forward-slash paths, as Netlify expects.
Run `npm run build` first, then: python scripts/make-netlify-zip.py
"""
import os
import sys
import zipfile

root = os.path.join(os.path.dirname(__file__), '..')
dist = os.path.join(root, 'dist')
out = os.path.join(root, 'trajectory-netlify.zip')

if not os.path.isfile(os.path.join(dist, 'index.html')):
    sys.exit('dist/index.html not found: run `npm run build` first')

count = 0
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for folder, _dirs, files in os.walk(dist):
        for name in sorted(files):
            full = os.path.join(folder, name)
            z.write(full, os.path.relpath(full, dist).replace(os.sep, '/'))
            count += 1
print(f'{count} files -> {os.path.normpath(out)} ({os.path.getsize(out) / 1e6:.1f} MB)')
