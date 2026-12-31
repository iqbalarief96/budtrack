"""Block private artifact paths and SQLite files even if force-added or renamed."""
import os
from pathlib import PurePosixPath
import re
import subprocess
import sys


DENIED = re.compile(r'\.(?:db|sqlite3?|backup|bak|dump|pem|key|p12|pfx|age|log|zip|tgz|rar|7z|tar|sql\.gz)(?:$|[._-])', re.I)


def private(path):
    file = PurePosixPath(path.lower())
    name = file.name
    if name.startswith('.env') and path not in {'.env.example', '.env.example.google-vision'}:
        return True
    if set(file.parts[:-1]) & {'backups', 'build-output', 'oldvps'}:
        return True
    if 'credentials' in file.parts and name not in {'readme.md', '.gitignore'}:
        return True
    if name.startswith(('client_secret', 'service-account', 'service_account')) and name.endswith('.json'):
        return True
    if name.endswith('.sql') and not (path.startswith('prisma/migrations/') and name == 'migration.sql'):
        return True
    return bool(DENIED.search(name))


def main():
    entries = subprocess.check_output(['git', 'ls-files', '-s', '-z']).split(b'\0')
    blocked = 0
    with subprocess.Popen(['git', 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as git:
        for entry in entries:
            if not entry:
                continue
            metadata, path = entry.split(b'\t', 1)
            mode, oid, stage = metadata.split()
            if stage != b'0' or private(os.fsdecode(path)):
                blocked += 1
                continue
            if mode == b'160000':
                continue
            git.stdin.write(oid + b'\n')
            git.stdin.flush()
            header = git.stdout.readline().split()
            if len(header) != 3 or header[1] != b'blob':
                raise RuntimeError('Cannot verify indexed object')
            left = int(header[2])
            prefix = git.stdout.read(min(16, left))
            if prefix == b'SQLite format 3\0':
                blocked += 1
            left -= len(prefix)
            while left:
                chunk = git.stdout.read(min(left, 65536))
                if not chunk:
                    raise RuntimeError('Incomplete object')
                left -= len(chunk)
            if git.stdout.read(1) != b'\n':
                raise RuntimeError('Invalid object framing')
        git.stdin.close()
        if git.wait():
            raise RuntimeError('Index verification failed')
    if blocked:
        sys.exit(f'Blocked {blocked} private or unresolved artifact(s). Review staged paths locally.')
    print('Index artifact policy passed')


if __name__ == '__main__':
    main()
