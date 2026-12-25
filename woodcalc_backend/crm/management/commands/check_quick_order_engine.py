"""Checks the server can run the Quick Order engine (docs/quick-order-go-live.md):
Node is found, the bundle runs, and it reports the version it was stamped with.
Exits non-zero, with the reason, if any of that fails."""
import subprocess

from django.core.management.base import BaseCommand, CommandError

from crm.quick_order_engine import ENGINE_PATH, EngineError, engine_version, node_binary, run_engine


class Command(BaseCommand):
    help = 'Check that Node and the Quick Order pricing engine work on this server.'

    def handle(self, *args, **options):
        node = node_binary()
        if not node:
            raise CommandError('Node.js not found: install it on this server or set QUICK_ORDER_NODE.')
        version = subprocess.run([node, '--version'], capture_output=True, text=True).stdout.strip()
        self.stdout.write(f'node: {node} ({version})')
        self.stdout.write(f'bundle: {ENGINE_PATH}')
        expected = engine_version()
        if not expected:
            raise CommandError('The engine version file is missing: run npm run build:engine and commit it.')
        try:
            out = run_engine({'op': 'bom_cost', 'sets': [[]], 'inputs': {}, 'rates': {}})
        except EngineError as e:
            raise CommandError(f'The engine did not run: {e}')
        if out.get('engine_version') != expected:
            raise CommandError(f"The bundle reports {out.get('engine_version')}, its version file says {expected}: rebuild it.")
        self.stdout.write(self.style.SUCCESS(f'Quick Order engine {expected} OK'))
