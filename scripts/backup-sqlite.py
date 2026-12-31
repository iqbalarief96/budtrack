"""Online SQLite backup to a private directory. Requires age and a public recipient file."""
import datetime as dt
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def inspect(db):
    require(db.execute('PRAGMA integrity_check').fetchall() == [('ok',)], 'SQLite integrity failure')
    errors = sorted(db.execute('PRAGMA foreign_key_check'))
    digest = hashlib.sha256()
    for line in db.iterdump():
        digest.update(line.encode('utf-8') + b'\n')
    balances = db.execute("""SELECT walletId, SUM(CASE upper(type) WHEN 'INCOME' THEN amount
        WHEN 'EXPENSE' THEN -amount ELSE 0 END) FROM [Transaction] GROUP BY walletId ORDER BY walletId""").fetchall()
    count = db.execute('SELECT count(*) FROM [Transaction]').fetchone()[0]
    return digest.digest(), balances, count, errors


def expired(files, now):
    # Keep every hourly copy for 48h and the latest per UTC day for 30 days.
    days = set()
    for index, file in enumerate(sorted(files, reverse=True)):
        if not re.fullmatch(r'ledger-\d{8}T\d{12}Z\.db\.age', file.name):
            continue
        stamp = dt.datetime.strptime(file.name, 'ledger-%Y%m%dT%H%M%S%fZ.db.age').replace(tzinfo=dt.timezone.utc)
        age = now - stamp
        if index >= 2 and age > dt.timedelta(hours=48) and (stamp.date() in days or age > dt.timedelta(days=30)):
            yield file
        days.add(stamp.date())


def backup():
    os.umask(0o077)
    source = Path(os.environ['BACKUP_DB']).resolve(strict=True)
    folder = Path(os.environ['BACKUP_DIR']).resolve()
    recipient = Path(os.environ['AGE_RECIPIENTS']).resolve(strict=True)
    require(not folder.is_relative_to(Path(__file__).resolve().parents[1]), 'Choose a backup directory outside the checkout')
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(folder.stat().st_uid == os.getuid() and folder.stat().st_mode & 0o077 == 0, 'Private directory required')
    require(shutil.disk_usage(folder).free > max(512 * 1024**2, source.stat().st_size * 4), 'Insufficient disk reserve')
    with (folder / '.lock').open('a') as lock, tempfile.TemporaryDirectory(dir=folder) as work:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        now = dt.datetime.now(dt.timezone.utc)
        dest = folder / now.strftime('ledger-%Y%m%dT%H%M%S%fZ.db.age')
        snapshot = Path(work) / 'copy.db'
        encrypted = Path(work) / 'copy.age'
        with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True, timeout=10)) as live:
            live.execute('BEGIN')
            live.execute('SELECT count(*) FROM sqlite_master').fetchone()
            with closing(sqlite3.connect(snapshot)) as copy:
                live.backup(copy)
            expected = inspect(live)
        with closing(sqlite3.connect(snapshot.as_uri() + '?mode=ro', uri=True)) as check:
            require(inspect(check) == expected, 'Snapshot mismatch')
        subprocess.run(['age', '-R', recipient, '-o', encrypted, snapshot], check=True, timeout=120)
        with encrypted.open('rb') as stream:
            require(stream.readline() == b'age-encryption.org/v1\n', 'Missing age header')
            os.fsync(stream.fileno())
        os.link(encrypted, dest)
        directory = os.open(folder, os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
        print('Verified snapshot:', dest.name, 'transactions:', expected[2], 'wallet groups:', len(expected[1]),
              'foreign key warnings:', len(expected[3]))
        if expected[3]:
            print('WARNING: source contains unresolved foreign keys', file=sys.stderr)
        if os.getenv('BACKUP_PRUNE') == '1' and len(expected[3]) <= int(os.getenv('BACKUP_FK_BASELINE', '0')):
            for file in expired(folder.glob('ledger-*.db.age'), now):
                file.unlink()


if __name__ == '__main__':
    backup()
