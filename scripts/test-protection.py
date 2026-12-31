import datetime as dt
import os
from pathlib import Path
import runpy
import sqlite3
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
backup = runpy.run_path(str(ROOT / 'scripts/backup-sqlite.py'))
policy = runpy.run_path(str(ROOT / 'scripts/check-artifacts.py'))


class ProtectionTests(unittest.TestCase):
    def test_paths(self):
        for path in ['.env.production', 'x.db.backup', 'x.sqlite-wal', 'backups/x', 'credentials/file.json', 'secret.p12']:
            self.assertTrue(policy['private'](path), path)
        for path in ['.env.example', 'prisma/migrations/example/migration.sql', 'scripts/backup-sqlite.py']:
            self.assertFalse(policy['private'](path), path)

    def test_index_rejects_renamed_database(self):
        with tempfile.TemporaryDirectory() as temp:
            env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
            subprocess.run(['git', 'init', '-q'], cwd=temp, env=env, check=True)
            check = ['python3', '-I', str(ROOT / 'scripts/check-artifacts.py')]
            subprocess.run(check, cwd=temp, env=env, check=True)
            db = sqlite3.connect(Path(temp) / 'notes.txt')
            db.execute('create table sample(id integer)')
            db.close()
            subprocess.run(['git', 'add', '-f', 'notes.txt'], cwd=temp, env=env, check=True)
            result = subprocess.run(check, cwd=temp, env=env, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('Blocked 1', result.stderr)

    def test_retention(self):
        now = dt.datetime(2026, 1, 10, 23, tzinfo=dt.timezone.utc)
        def file(hours):
            return Path((now - dt.timedelta(hours=hours)).strftime('ledger-%Y%m%dT%H%M%S%fZ.db.age'))
        files = [file(n) for n in [0, 1, 48, 49, 72, 73, 24 * 31]] + [Path('manual.db.age')]
        self.assertEqual(set(backup['expired'](files, now)), {file(49), file(73), file(24 * 31)})
        self.assertEqual(list(backup['expired']([file(900)], now)), [])


if __name__ == '__main__':
    unittest.main()
