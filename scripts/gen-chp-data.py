#!/usr/bin/env python3
"""从药典官网缓存生成 lib/data/chp-entries.js。

前置：先运行 `node scripts/fetch-chp.mjs` 抓取 .research/chp-raw（约 13MB）。
然后：`python3 scripts/gen-chp-data.py`（依赖 Python 3 + beautifulsoup4 可不用，纯标准库）。
"""
import os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
os.chdir(root)
env = dict(os.environ)
for script in ['scripts/chp/extract.py', 'scripts/chp/build.py', 'scripts/chp/finalize.py']:
    print('>>', script)
    subprocess.run([sys.executable, script], check=True, env=env)
print('done')
