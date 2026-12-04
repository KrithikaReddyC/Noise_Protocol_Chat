#!/usr/bin/env python3
"""Install the local Python environment and build Noise Chat's interface."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dev', action='store_true', help='Also install Python test/audit tools')
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.error('Use Python 3.11 or newer.')
    npm, node = shutil.which('npm'), shutil.which('node')
    if not npm or not node:
        parser.error('Install Node.js 24 LTS (or >=22.12) and npm before running setup.')
    node_version = subprocess.check_output([node, '-p', 'JSON.stringify(process.versions.node)'], text=True)
    major, minor = map(int, json.loads(node_version).split('.')[:2])
    if major < 22 or (major == 22 and minor < 12):
        parser.error('Node.js >=22.12 is required; this repository uses Node 24.')
    environment = ROOT / '.venv'
    if not environment.exists():
        subprocess.run([sys.executable, '-m', 'venv', str(environment)], check=True)
    python = environment / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')
    requirements = 'requirements-dev.txt' if args.dev else 'requirements.txt'
    subprocess.run([str(python), '-m', 'pip', 'install', '-r', requirements, '-e', './noiseprotocol'], cwd=ROOT, check=True)
    subprocess.run([npm, 'ci'], cwd=ROOT / 'frontend', check=True)
    subprocess.run([npm, 'run', 'build'], cwd=ROOT / 'frontend', check=True)
    print(f'\nReady. Run: {python.relative_to(ROOT)} run_local.py\nOpen http://localhost:5001')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
