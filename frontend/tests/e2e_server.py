"""Isolated browser-test server. Never opens the user's database or uploads.

The deterministic transport exercises frontend/API delivery contracts only.
Actual Noise handshakes and cryptography have separate Python regression tests.
"""
import os
import logging
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
os.environ['NOISE_SKIP_GLOBAL_APP'] = '1'
from web_ui.app import create_app


class BrowserTestTransport:
    def __init__(self):
        self.accounts = set()

    def status(self, account_id=None):
        return {'connected': account_id in self.accounts, 'available': True,
                'protocol': 'Noise_XX_25519_ChaChaPoly_SHA256', 'test_fixture': True}

    def connect(self, account_id, username):
        self.accounts.add(account_id)
        return self.status(account_id)

    def send(self, account_id, content):
        return {'verified': True, 'algorithm': 'test-fixture', 'key_id': 'synthetic-browser-test',
                'encrypted_size': len(content.encode()) + 16}

    def disconnect(self, account_id):
        self.accounts.discard(account_id)


def main():
    temporary_root = ROOT / '.local' / 'e2e'
    temporary_root.mkdir(parents=True, exist_ok=True)
    run = Path(tempfile.mkdtemp(prefix='run-', dir=temporary_root))
    assets = run / 'static'
    assets.mkdir()
    subprocess.run(['node', str(ROOT / 'frontend/node_modules/vite/bin/vite.js'), 'build',
                    '--outDir', str(assets / 'build'), '--emptyOutDir'],
                   cwd=ROOT / 'frontend', check=True)
    brand = ROOT / 'web_ui/static/brand.svg'
    if brand.exists():
        shutil.copy2(brand, assets / 'brand.svg')
    for public in ('service-worker.js','manifest.webmanifest','offline.html'):
        source = ROOT / 'web_ui/static' / public
        if source.exists():
            shutil.copy2(source, assets / public)
    icons = ROOT / 'web_ui/static/icons'
    if icons.exists():
        shutil.copytree(icons, assets / 'icons')
    application = create_app({
        'TESTING': True, 'SECRET_KEY': 'isolated-browser-tests-only-not-a-deployment-secret',
        'DATABASE': str(run / 'users.db'), 'LEGACY_CHAT_PATH': str(run / 'absent-legacy.json'),
        'UPLOAD_FOLDER': str(run / 'uploads'), 'DATA_DIR': str(run / 'runtime'),
        'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': BrowserTestTransport(),
        'SESSION_COOKIE_NAME': 'noise_e2e_session', 'SESSION_COOKIE_SECURE': False,
    })
    application.static_folder = str(assets)
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    print(f'Browser test data: {run}', flush=True)
    application.run(host='127.0.0.1', port=int(os.environ.get('NOISE_E2E_PORT', '5012')),
                    threaded=True, use_reloader=False, debug=False)


if __name__ == '__main__':
    main()
