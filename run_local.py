#!/usr/bin/env python3
"""Run Noise Chat and its authenticated Noise relay on localhost."""
import argparse
import os
from pathlib import Path
import signal

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web-port', type=int, default=5001)
    parser.add_argument('--chat-port', type=int, default=8765)
    args = parser.parse_args()
    if args.web_port == args.chat_port or not all(1 <= value <= 65535 for value in (args.web_port, args.chat_port)):
        parser.error('Choose two different ports between 1 and 65535')
    if not (ROOT / 'web_ui/static/build/app.js').is_file():
        parser.error('Build the interface first: cd frontend && npm ci && npm run build')
    os.environ.setdefault('NOISE_CHAT_PORT', str(args.chat_port))
    # Prefer the application-specific secret; ignore unrelated inherited SECRET_KEY.
    if not os.environ.get('NOISE_SECRET_KEY'):
        os.environ.pop('SECRET_KEY', None)
    from web_ui.app import app

    def terminate(*_):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGINT, terminate)
    print(f'\nNoise Chat: http://localhost:{args.web_port}\nNoise relay: 127.0.0.1:{args.chat_port}\nCtrl-C stops both services.\n', flush=True)
    try:
        app.run(host='127.0.0.1', port=args.web_port, debug=False, use_reloader=False, threaded=True)
    finally:
        manager = app.extensions.get('noise_transport')
        if manager:
            manager.close()


if __name__ == '__main__':
    main()
