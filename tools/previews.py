"""Regenerate optional primitive thumbnails using the same dependencies as tests/check.py."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
bundle = subprocess.check_output([
    'node', '--input-type=module', '-e',
    "import {build} from 'esbuild'; const res=await build({entryPoints:['tools/thumbnails.js'],bundle:true,write:false}); process.stdout.write(res.outputFiles[0].text)"
], cwd=root).decode()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'])
    page=browser.new_page()
    page.add_script_tag(content=bundle)
    data=page.evaluate('renderThumbnails()')
    browser.close()
assert len(data)==11 and all(src.startswith('data:image/png;base64,') for src in data.values())
(root/'src'/'previews.json').write_text(json.dumps(data,separators=(',',':')))
