import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import si from 'systeminformation';

test('getNetworkStats reuses cached interfaces and collapses concurrent probes', async () => {
  const mutableSi = si as any;
  const originalNetworkStats = mutableSi.networkStats;
  const originalNetworkInterfaces = os.networkInterfaces;
  let interfaceCalls = 0;
  let statsCalls = 0;
  let statsTarget = '';
  let releaseInterfaces!: () => void;
  const interfaceGate = new Promise<void>((resolve) => {
    releaseInterfaces = resolve;
  });

  os.networkInterfaces = (() => {
    interfaceCalls += 1;
    return {
      eth0: [{ family: 'IPv4', address: '192.168.1.10', internal: false }],
      tailscale0: [{ family: 'IPv4', address: '100.64.0.10', internal: false }],
      lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    } as any;
  }) as typeof os.networkInterfaces;
  mutableSi.networkStats = async (target: string) => {
    await interfaceGate;
    statsCalls += 1;
    statsTarget = target;
    return [
      { iface: 'eth0', rx_sec: 1024, tx_sec: 512 },
      { iface: 'tailscale0', rx_sec: 128, tx_sec: 64 },
      { iface: 'lo', rx_sec: 999, tx_sec: 999 },
    ];
  };

  try {
    const { getNetworkStats } = await import(`../src/utils/probe?network-cache=${Date.now()}`);
    const first = getNetworkStats();
    const concurrent = getNetworkStats();
    releaseInterfaces();

    const [firstResult, concurrentResult] = await Promise.all([first, concurrent]);
    const cachedResult = await getNetworkStats();

    assert.equal(interfaceCalls, 1);
    assert.equal(statsCalls, 1);
    assert.equal(statsTarget, 'eth0,tailscale0,lo');
    assert.deepEqual(concurrentResult, firstResult);
    assert.deepEqual(cachedResult, firstResult);
    assert.deepEqual(firstResult.speed, { rx_sec: 1152, tx_sec: 576 });
    assert.deepEqual(firstResult.tailscale, { ip: '100.64.0.10', active: true });
  } finally {
    os.networkInterfaces = originalNetworkInterfaces;
    mutableSi.networkStats = originalNetworkStats;
  }
});

test('getDirectoryBackupStatus returns latest backup by modified time', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-backup-probe-'));
  const olderFile = path.join(tempDir, 'backup-old.zip');
  const newerFile = path.join(tempDir, 'backup-new.zip');

  await fs.writeFile(olderFile, 'old');
  await fs.writeFile(newerFile, 'new');
  await fs.utimes(olderFile, new Date('2026-03-28T10:00:00.000Z'), new Date('2026-03-28T10:00:00.000Z'));
  await fs.utimes(newerFile, new Date('2026-03-29T10:00:00.000Z'), new Date('2026-03-29T10:00:00.000Z'));

  try {
    const { getDirectoryBackupStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getDirectoryBackupStatus(tempDir);

    assert.equal(status.latest, 'backup-new.zip');
    assert.equal(status.latestName, 'backup-new.zip');
    assert.equal(status.count, 2);
    assert.equal(status.timestamp, '2026-03-29T10:00:00.000Z');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('getDirectoryBackupStatus reports missing backup directory', async () => {
  const missingDir = path.join(os.tmpdir(), `clawos-missing-backup-${Date.now()}`);
  const { getDirectoryBackupStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
  const status = await getDirectoryBackupStatus(missingDir);

  assert.equal(status.latest, null);
  assert.equal(status.count, 0);
  assert.equal(status.error, '备份目录不存在');
});

test('getResticBackupStatus reports available local snapshots without cloud state', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-restic-home-'));
  const backupRoot = path.join(tempHome, '.clawos', 'backups');
  const snapshotsDir = path.join(backupRoot, 'restic', 'snapshots');
  const oldHome = process.env.HOME;

  await fs.mkdir(snapshotsDir, { recursive: true });
  await fs.writeFile(path.join(snapshotsDir, 'snap-old'), 'old');
  await fs.writeFile(path.join(snapshotsDir, 'snap-new'), 'new');
  await fs.utimes(path.join(snapshotsDir, 'snap-old'), new Date('2026-03-29T08:00:00.000Z'), new Date('2026-03-29T08:00:00.000Z'));
  await fs.utimes(path.join(snapshotsDir, 'snap-new'), new Date('2026-03-29T10:00:00.000Z'), new Date('2026-03-29T10:00:00.000Z'));

  process.env.HOME = tempHome;

  try {
    const { getResticBackupStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getResticBackupStatus();

    assert.equal(status.localRepo.latest, 'snap-new');
    assert.equal(status.localRepo.count, 2);
    assert.equal(status.status, 'ok');
    assert.match(status.message, /本地 restic 仓库可用/);
    assert.equal('cloud' in status, false);
    assert.equal('schedule' in status, false);
  } finally {
    process.env.HOME = oldHome;
    await fs.rm(tempHome, { recursive: true, force: true });
  }
});

test('getResticBackupStatus reports an empty local repository as warning state', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-restic-missing-'));
  const backupRoot = path.join(tempHome, 'custom-backups');
  const snapshotsDir = path.join(backupRoot, 'restic', 'snapshots');
  const previousRoot = process.env.CLAWOS_BACKUP_ROOT;

  await fs.mkdir(snapshotsDir, { recursive: true });
  process.env.CLAWOS_BACKUP_ROOT = backupRoot;

  try {
    const { getResticBackupStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getResticBackupStatus();

    assert.equal(status.rootDirectory, backupRoot);
    assert.equal(status.localRepo.latest, null);
    assert.equal(status.status, 'warning');
    assert.match(status.message, /尚未发现快照/);
  } finally {
    if (previousRoot === undefined) delete process.env.CLAWOS_BACKUP_ROOT;
    else process.env.CLAWOS_BACKUP_ROOT = previousRoot;
    await fs.rm(tempHome, { recursive: true, force: true });
  }
});

test('runServiceHealthCheck reports ok for reachable http endpoint', async () => {
  const http = await import('node:http');

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"success":true}');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('failed to bind test server');
  }

  try {
    const { runServiceHealthCheck } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const result = await runServiceHealthCheck({
      type: 'http',
      url: `http://127.0.0.1:${address.port}`,
      expectedText: '"success":true',
      successMessage: '接口正常'
    });

    assert.equal(result.level, 'ok');
    assert.equal(result.summary, '接口正常');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('runServiceHealthCheck reports warning for unexpected http body', async () => {
  const http = await import('node:http');

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('not-expected');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('failed to bind test server');
  }

  try {
    const { runServiceHealthCheck } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const result = await runServiceHealthCheck({
      type: 'http',
      url: `http://127.0.0.1:${address.port}`,
      expectedText: 'success-marker',
      successMessage: '接口正常'
    });

    assert.equal(result.level, 'warning');
    assert.match(result.summary, /返回内容不符合预期/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('getSecuritySurfaceStatus keeps a loopback service local when another service shares its port on LAN', async () => {
  const originalExec = childProcess.exec;
  const originalAlistPassword = process.env.CLAWOS_ALIST_ADMIN_PASSWORD;
  const originalAria2Secret = process.env.CLAWOS_ARIA2_SECRET;

  process.env.CLAWOS_ALIST_ADMIN_PASSWORD = 'secure-alist-password';
  process.env.CLAWOS_ARIA2_SECRET = 'secure-aria2-secret';

  childProcess.exec = ((command: string, callback: (...args: any[]) => void) => {
    if (command === 'ss -ltn') {
      callback(null, `State Recv-Q Send-Q Local Address:Port Peer Address:Port\nLISTEN 0 4096 127.0.0.1:5244 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:6800 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:18790 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:38080 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:3001 0.0.0.0:*\nLISTEN 0 4096 192.168.1.10:3001 0.0.0.0:*\n`, '');
      return { pid: 1 } as any;
    }

    return originalExec(command, callback as any);
  }) as typeof childProcess.exec;

  try {
    const { getSecuritySurfaceStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getSecuritySurfaceStatus();

    assert.equal(status.summary.level, 'ok');
    assert.equal(status.ports.find((port) => port.port === 3001)?.actual, 'local-only');
    assert.equal(status.ports.find((port) => port.port === 5244)?.actual, 'local-only');
    assert.equal(status.credentials.alistAdmin.weak, false);
    assert.equal(status.credentials.aria2Secret.weak, false);
  } finally {
    childProcess.exec = originalExec;
    process.env.CLAWOS_ALIST_ADMIN_PASSWORD = originalAlistPassword;
    process.env.CLAWOS_ARIA2_SECRET = originalAria2Secret;
  }
});

test('getTimerStatus parses systemctl show output into structured snapshot', async () => {
  const originalExec = childProcess.exec;

  childProcess.exec = ((command: string, optionsOrCallback: any, maybeCallback?: (...args: any[]) => void) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback && command.includes('restic-backup.timer')) {
      callback(null, 'Unit=restic-backup.service\nNextElapseUSecRealtime=Sun 2026-07-19 02:00:00 CST\nLastTriggerUSec=Sun 2026-07-12 13:50:11 CST\n', '');
      return { pid: 1 } as any;
    }
    if (callback && command.includes('restic-backup.service')) {
      callback(null, 'Result=success\nExecMainStatus=0\n', '');
      return { pid: 1 } as any;
    }
    return originalExec(command, optionsOrCallback, callback as any);
  }) as typeof childProcess.exec;

  try {
    const { getTimerStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getTimerStatus('restic-backup.timer', true);

    assert.notEqual(status, null);
    assert.equal(status!.lastResult, 'success');
    assert.equal(status!.triggerUnit, 'restic-backup.service');
    assert.notEqual(status!.nextRun, null);
    assert.notEqual(status!.lastRun, null);
  } finally {
    childProcess.exec = originalExec;
  }
});

test('getTimerStatus handles never-triggered timer gracefully', async () => {
  const originalExec = childProcess.exec;

  childProcess.exec = ((command: string, optionsOrCallback: any, maybeCallback?: (...args: any[]) => void) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback && command.includes('systemctl') && command.includes('show')) {
      callback(null, 'Unit=restic-backup.service\nNextElapseUSecRealtime=Sun 2026-07-19 02:00:00 CST\nLastTriggerUSec=\n', '');
      return { pid: 1 } as any;
    }
    return originalExec(command, optionsOrCallback, callback as any);
  }) as typeof childProcess.exec;

  try {
    const { getTimerStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getTimerStatus('restic-backup.timer', true);

    assert.notEqual(status, null);
    assert.equal(status!.lastRun, null);
    assert.equal(status!.lastResult, 'unknown');
    assert.notEqual(status!.nextRun, null);
  } finally {
    childProcess.exec = originalExec;
  }
});

test('getTimerStatus reports the triggered service failure instead of the timer result', async () => {
  const originalExec = childProcess.exec;

  childProcess.exec = ((command: string, optionsOrCallback: any, maybeCallback?: (...args: any[]) => void) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback && command.includes('restic-backup.timer')) {
      callback(null, 'Unit=restic-backup.service\nNextElapseUSecRealtime=Sun 2026-07-19 02:00:00 CST\nLastTriggerUSec=Sun 2026-07-12 13:50:11 CST\n', '');
      return { pid: 1 } as any;
    }
    if (callback && command.includes('restic-backup.service')) {
      callback(null, 'Result=exit-code\nExecMainStatus=1\n', '');
      return { pid: 1 } as any;
    }
    return originalExec(command, optionsOrCallback, callback as any);
  }) as typeof childProcess.exec;

  try {
    const { getTimerStatus } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const status = await getTimerStatus('restic-backup.timer', true);

    assert.notEqual(status, null);
    assert.equal(status!.lastResult, 'failed');
  } finally {
    childProcess.exec = originalExec;
  }
});

test('controlService returns success message for restart action', async () => {
  const originalExec = childProcess.exec;

  childProcess.exec = ((_command: string, optionsOrCallback: any, maybeCallback?: (...args: any[]) => void) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback) {
      callback(null, '', '');
    }
    return { pid: 1 } as any;
  }) as typeof childProcess.exec;

  try {
    const { controlService } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const result = await controlService('test.service', 'restart', true);

    assert.equal(result.success, true);
    assert.match(result.message, /重启/);
  } finally {
    childProcess.exec = originalExec;
  }
});

test('controlService reports failure when systemctl command fails', async () => {
  const originalExec = childProcess.exec;

  childProcess.exec = ((_command: string, optionsOrCallback: any, maybeCallback?: (...args: any[]) => void) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback) {
      callback(new Error('Unit not found'), '', '');
    }
    return { pid: 1 } as any;
  }) as typeof childProcess.exec;

  try {
    const { controlService } = await import(`../src/utils/probe?ts=${Date.now()}`);
    const result = await controlService('nonexistent.service', 'start', true);

    assert.equal(result.success, false);
    assert.match(result.message, /失败/);
  } finally {
    childProcess.exec = originalExec;
  }
});
