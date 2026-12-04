"""One process owns the relay, SQLite writes and process-local job/rate state."""
bind = '127.0.0.1:5001'
workers = 1
threads = 8
worker_class = 'gthread'
preload_app = False
timeout = 60
graceful_timeout = 30
keepalive = 5
accesslog = None  # Request query strings may contain invitations or search terms.
errorlog = '-'
loglevel = 'warning'
umask = 0o077


def worker_exit(server, worker):
    application = getattr(worker, 'wsgi', None)
    manager = getattr(application, 'extensions', {}).get('noise_transport')
    if manager:
        manager.close()
