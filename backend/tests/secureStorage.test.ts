import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { enforcePrivateFilePermissions, writePrivateFile } from '../src/utils/secureStorage';

test('writePrivateFile enforces owner-only directory and file permissions', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-private-file-'));
  const filePath = path.join(tempRoot, 'credentials', 'token.json');

  try {
    await writePrivateFile(filePath, '{"token":"secret"}\n');
    const directoryStat = await fs.stat(path.dirname(filePath));
    const fileStat = await fs.stat(filePath);

    assert.equal(directoryStat.mode & 0o777, 0o700);
    assert.equal(fileStat.mode & 0o777, 0o600);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('enforcePrivateFilePermissions migrates an existing credential file', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-private-migrate-'));
  const directory = path.join(tempRoot, 'credentials');
  const filePath = path.join(directory, 'token.json');

  try {
    await fs.mkdir(directory, { mode: 0o755 });
    await fs.writeFile(filePath, '{}', { mode: 0o644 });
    await enforcePrivateFilePermissions(filePath);

    assert.equal((await fs.stat(directory)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
