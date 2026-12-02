import si from 'systeminformation';
import childProcess from 'node:child_process';
import fs from 'fs/promises';
import os from 'node:os';
import path from 'path';
import { getAlistAdminPassword, getAria2Secret } from './localServices';

function execPromise(command: string, options?: { timeout?: number }): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const callback = (error: Error | null, stdout: Buffer | string, stderr: Buffer | string) => {
      if (error) {
        reject(error);
      } else {
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    };
    if (options) {
      childProcess.exec(command, options, callback);
    } else {
      childProcess.exec(command, callback);
    }
  });
}

function getProjectRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

const CLAWOS_WATCHDOG_STATE_FILE = path.join(getProjectRoot(), 'logs', 'clawos-watchdog-status.json');
const REMOTE_DESKTOP_WATCHDOG_STATE_FILE = path.join(getProjectRoot(), 'logs', 'remote-desktop-watchdog-status.json');

export const getHardwareStats = async () => {
  try {
    const [cpuLoad, mem, fsSize] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize()
    ]);

    const mainDisk = fsSize.find(disk => disk.mount === '/') || fsSize[0];

    return {
      uptime: process.uptime(), // ClawOS backend uptime in seconds
      cpu: {
        usage: cpuLoad.currentLoad.toFixed(1),
        cores: cpuLoad.cpus.length
      },
      memory: {
        total: (mem.total / (1024 ** 3)).toFixed(2),
        used: (mem.active / (1024 ** 3)).toFixed(2),
        free: (mem.available / (1024 ** 3)).toFixed(2),
        usagePercent: ((mem.active / mem.total) * 100).toFixed(1)
      },
      disk: {
        total: (mainDisk.size / (1024 ** 3)).toFixed(2),
        used: (mainDisk.used / (1024 ** 3)).toFixed(2),
        usagePercent: mainDisk.use.toFixed(1)
      }
    };
  } catch (error: any) {
    throw new Error(`Failed to get hardware stats: ${error.message}`);
  }
};

export const getServiceStatus = async (serviceName: string, isUser = true) => {
  try {
    const userFlag = isUser ? '--user ' : '';
    // Use is-active for a simple active/inactive string
    const { stdout } = await execPromise(`systemctl ${userFlag}is-active ${serviceName}`);
    const status = stdout.trim();
    return {
      name: serviceName,
      status: status === 'active' ? 'running' : status,
      isRunning: status === 'active'
    };
  } catch (error: any) {
    // systemctl is-active returns non-zero exit code if inactive
    return {
      name: serviceName,
      status: 'stopped',
      isRunning: false
    };
  }
};

export interface MonitoredServiceDefinition {
  id: string;
  unit?: string;
  description: string;
  kind: 'core' | 'watchdog' | 'timer';
  isUser?: boolean;
  healthCheck?: HealthCheckDefinition;
  dockerContainer?: string;
}

export type HealthCheckDefinition =
  | {
      type: 'http';
      url: string;
      successMessage: string;
      expectedText?: string;
      acceptedStatuses?: number[];
      timeoutMs?: number;
      authHeader?: string;
    }
  | {
      type: 'jsonrpc';
      url: string;
      method: string;
      params?: unknown[];
      successMessage: string;
      timeoutMs?: number;
    };

export interface ServiceHealthStatus {
  level: 'ok' | 'warning' | 'down' | 'unknown';
  summary: string;
  detail?: string;
}

interface WatchdogStatusSnapshot {
  timestamp: string;
  result: string;
  message: string;
}

export interface TimerStatusSnapshot {
  nextRun: string | null;
  lastRun: string | null;
  lastResult: 'success' | 'failed' | 'unknown';
  triggerUnit: string | null;
}

export interface ServiceControlResult {
  success: boolean;
  message: string;
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 2500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function runServiceHealthCheck(healthCheck: HealthCheckDefinition, authHeader?: string): Promise<ServiceHealthStatus> {
  if (healthCheck.type === 'http') {
    try {
      const fetchInit: RequestInit = {};
      const effectiveAuthHeader = healthCheck.authHeader || authHeader;
      if (effectiveAuthHeader) {
        fetchInit.headers = { 'Authorization': effectiveAuthHeader };
      }
      const response = await fetchWithTimeout(healthCheck.url, fetchInit, healthCheck.timeoutMs);
      const acceptedStatuses = healthCheck.acceptedStatuses ?? [200];

      if (!acceptedStatuses.includes(response.status)) {
        return {
          level: 'warning',
          summary: '接口请求已返回，但状态码异常',
          detail: `HTTP ${response.status}: ${healthCheck.url}`
        };
      }

      if (healthCheck.expectedText) {
        const body = await response.text();
        if (!body.includes(healthCheck.expectedText)) {
          return {
            level: 'warning',
            summary: '接口可访问，但返回内容不符合预期',
            detail: `缺少关键标记：${healthCheck.expectedText}`
          };
        }
      }

      return {
        level: 'ok',
        summary: healthCheck.successMessage,
        detail: `HTTP ${response.status}`
      };
    } catch (error: any) {
      return {
        level: 'warning',
        summary: '进程在运行，但接口探测失败',
        detail: error.name === 'AbortError' ? '请求超时' : error.message
      };
    }
  }

  try {
    const response = await fetchWithTimeout(
      healthCheck.url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'clawos-health-check',
          method: healthCheck.method,
          params: healthCheck.params ?? []
        })
      },
      healthCheck.timeoutMs,
    );

    if (!response.ok) {
      return {
        level: 'warning',
        summary: 'RPC 接口已返回，但状态码异常',
        detail: `HTTP ${response.status}: ${healthCheck.url}`
      };
    }

    const payload = await response.json() as { error?: { message?: string } };
    if (payload.error) {
      return {
        level: 'warning',
        summary: 'RPC 接口可连接，但返回了错误',
        detail: payload.error.message || '未知 RPC 错误'
      };
    }

    return {
      level: 'ok',
      summary: healthCheck.successMessage,
      detail: healthCheck.method
    };
  } catch (error: any) {
    return {
      level: 'warning',
      summary: '进程在运行，但 RPC 探测失败',
      detail: error.name === 'AbortError' ? '请求超时' : error.message
    };
  }
}

async function getCoreServiceHealth(definition: MonitoredServiceDefinition, isRunning: boolean, authHeader?: string): Promise<ServiceHealthStatus | null> {
  if (definition.kind !== 'core') {
    return null;
  }

  if (!definition.unit && !definition.dockerContainer) {
    if (definition.healthCheck) {
      return runServiceHealthCheck(definition.healthCheck, authHeader);
    }
    return { level: 'unknown', summary: '当前仅检测进程状态，未做接口探测' };
  }

  if (!isRunning) {
    return {
      level: 'down',
      summary: '服务未运行，当前不可用'
    };
  }

  if (!definition.healthCheck) {
    return {
      level: 'unknown',
      summary: '当前仅检测进程状态，未做接口探测'
    };
  }

  return runServiceHealthCheck(definition.healthCheck, authHeader);
}

const getWatchdogSnapshot = async (serviceId: string): Promise<WatchdogStatusSnapshot | null> => {
  const stateFileMap: Record<string, string> = {
    'clawos-watchdog': CLAWOS_WATCHDOG_STATE_FILE,
    'remote-desktop-watchdog': REMOTE_DESKTOP_WATCHDOG_STATE_FILE
  };

  const stateFile = stateFileMap[serviceId];
  if (!stateFile) {
    return null;
  }

  try {
    const raw = await fs.readFile(stateFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WatchdogStatusSnapshot>;
    if (!parsed.timestamp || !parsed.result || !parsed.message) {
      return null;
    }

    return {
      timestamp: parsed.timestamp,
      result: parsed.result,
      message: parsed.message
    };
  } catch {
    return null;
  }
};

function parseSystemctlDate(raw: string): string | null {
  if (!raw || raw === 'n/a') {
    return null;
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseSystemctlProperties(raw: string) {
  const props: Record<string, string> = {};
  for (const line of raw.trim().split('\n')) {
    const eqIndex = line.indexOf('=');
    if (eqIndex > 0) {
      props[line.slice(0, eqIndex)] = line.slice(eqIndex + 1);
    }
  }
  return props;
}

export async function getTimerStatus(unit: string, isUser = true): Promise<TimerStatusSnapshot | null> {
  try {
    const userFlag = isUser ? '--user ' : '';
    const { stdout: timerOutput } = await execPromise(
      `systemctl ${userFlag}show ${unit} -p Unit -p NextElapseUSecRealtime -p LastTriggerUSec`,
      { timeout: 5000 }
    );
    const timerProps = parseSystemctlProperties(timerOutput);
    const triggerUnit = timerProps['Unit'] || null;
    const lastRun = parseSystemctlDate(timerProps['LastTriggerUSec'] || '');
    let lastResult: TimerStatusSnapshot['lastResult'] = 'unknown';

    if (lastRun && triggerUnit) {
      try {
        const { stdout: serviceOutput } = await execPromise(
          `systemctl ${userFlag}show ${triggerUnit} -p Result -p ExecMainStatus`,
          { timeout: 5000 }
        );
        const serviceProps = parseSystemctlProperties(serviceOutput);
        const serviceResult = serviceProps['Result'] || '';
        const exitStatus = serviceProps['ExecMainStatus'] || '';

        if (serviceResult === 'success' && (!exitStatus || exitStatus === '0')) {
          lastResult = 'success';
        } else if ((serviceResult && serviceResult !== 'success') || (exitStatus && exitStatus !== '0')) {
          lastResult = 'failed';
        }
      } catch {
        lastResult = 'unknown';
      }
    }

    return {
      nextRun: parseSystemctlDate(timerProps['NextElapseUSecRealtime'] || ''),
      lastRun,
      lastResult,
      triggerUnit
    };
  } catch {
    return null;
  }
}

async function getDockerContainerStatus(containerName: string): Promise<{ isRunning: boolean; status: string }> {
  try {
    const { stdout } = await execPromise(
      `docker inspect ${containerName} --format '{{.State.Status}}'`,
      { timeout: 5000 }
    );
    const state = stdout.trim();
    return { isRunning: state === 'running', status: state };
  } catch {
    return { isRunning: false, status: 'not-found' };
  }
}

export async function controlService(
  unit: string,
  action: 'start' | 'stop' | 'restart',
  isUser = true
): Promise<ServiceControlResult> {
  const actionLabel = action === 'start' ? '启动' : action === 'stop' ? '停止' : '重启';
  try {
    const userFlag = isUser ? '--user ' : '';
    await execPromise(`systemctl ${userFlag}${action} ${unit}`, { timeout: 15000 });
    return { success: true, message: `服务已${actionLabel}` };
  } catch (error: any) {
    return { success: false, message: `${actionLabel}失败: ${error.message}` };
  }
}

export async function controlDockerContainer(
  containerName: string,
  action: 'start' | 'stop' | 'restart'
): Promise<ServiceControlResult> {
  const actionLabel = action === 'start' ? '启动' : action === 'stop' ? '停止' : '重启';
  try {
    await execPromise(`docker ${action} ${containerName}`, { timeout: 15000 });
    return { success: true, message: `容器已${actionLabel}` };
  } catch (error: any) {
    return { success: false, message: `${actionLabel}失败: ${error.message}` };
  }
}

export const getMonitoredServices = async (definitions: MonitoredServiceDefinition[], password?: string) => {
  const authHeader = password ? 'Basic ' + Buffer.from('clawos:' + password).toString('base64') : undefined;
  
  const results = await Promise.all(
    definitions.map(async (definition) => {
      let isRunning = false;
      let status = 'stopped';
      let displayName = definition.id;

      if (definition.unit) {
        const svcStatus = await getServiceStatus(definition.unit, definition.isUser ?? true);
        isRunning = svcStatus.isRunning;
        status = svcStatus.status;
        displayName = svcStatus.name;
      } else if (definition.dockerContainer) {
        const dockerStatus = await getDockerContainerStatus(definition.dockerContainer);
        isRunning = dockerStatus.isRunning;
        status = dockerStatus.status;
        displayName = definition.dockerContainer;
      }

      const watchdogStatus = definition.kind === 'watchdog'
        ? await getWatchdogSnapshot(definition.id)
        : null;

      const timerStatus = definition.kind === 'timer' && definition.unit
        ? await getTimerStatus(definition.unit, definition.isUser ?? true)
        : null;

      const health = await getCoreServiceHealth(definition, isRunning, authHeader);

      return {
        id: definition.id,
        name: displayName,
        status,
        isRunning,
        description: definition.description,
        kind: definition.kind,
        hasUnit: !!definition.unit,
        hasDocker: !!definition.dockerContainer,
        watchdogStatus,
        timerStatus,
        health
      };
    })
  );

  return results;
};

interface NetworkStatsSnapshot {
  speed: {
    rx_sec: number;
    tx_sec: number;
  };
  interfaces: Array<{
    name: string;
    ip4: string;
    type: string;
  }>;
  tailscale: { ip: string; active: true } | { active: false };
}

const NETWORK_STATS_CACHE_TTL_MS = 5_000;
let networkStatsCache: { value: NetworkStatsSnapshot; expiresAt: number } | null = null;
let networkStatsInFlight: Promise<NetworkStatsSnapshot> | null = null;

function getNetworkInterfaceType(iface: string, internal: boolean) {
  if (internal || /^(lo|tailscale|docker|veth|br-|virbr|tun|tap)/.test(iface)) {
    return 'virtual';
  }
  return iface.startsWith('wl') ? 'wireless' : 'wired';
}

async function collectNetworkStats(): Promise<NetworkStatsSnapshot> {
  try {
    // systeminformation.networkInterfaces() performs synchronous Linux probes.
    // Node's built-in snapshot provides the fields this endpoint needs without
    // blocking the event loop.
    const networkData = Object.entries(os.networkInterfaces()).flatMap(([iface, addresses]) => {
      const ipv4 = addresses?.find((address) => address.family === 'IPv4');
      if (!ipv4) {
        return [];
      }
      return [{
        iface,
        ip4: ipv4.address,
        type: getNetworkInterfaceType(iface, ipv4.internal),
      }];
    });

    // Find Tailscale interface specifically
    const tailscaleInfo = networkData.find((iface) => iface.iface === 'tailscale0');

    const interfaceNames = networkData.map((iface) => iface.iface).join(',');
    const stats = interfaceNames ? await si.networkStats(interfaceNames) : [];
    let totalRxSec = 0;
    let totalTxSec = 0;
    if (Array.isArray(stats)) {
      stats.forEach(s => {
        // Exclude loopback to avoid double counting internal traffic, only sum actual network interfaces
        if (s.iface !== 'lo') {
          totalRxSec += (s.rx_sec || 0);
          totalTxSec += (s.tx_sec || 0);
        }
      });
    }

    return {
      speed: {
        rx_sec: totalRxSec,
        tx_sec: totalTxSec
      },
      interfaces: networkData.map((iface) => ({
        name: iface.iface,
        ip4: iface.ip4,
        type: iface.type
      })).filter(iface => iface.ip4), // only return those with ipv4
      tailscale: tailscaleInfo ? {
        ip: tailscaleInfo.ip4,
        active: true
      } : { active: false }
    };
  } catch (error: any) {
    throw new Error(`Failed to get network stats: ${error.message}`);
  }
}

export const getNetworkStats = async (): Promise<NetworkStatsSnapshot> => {
  const now = Date.now();
  if (networkStatsCache && networkStatsCache.expiresAt > now) {
    return networkStatsCache.value;
  }

  if (!networkStatsInFlight) {
    networkStatsInFlight = collectNetworkStats()
      .then((value) => {
        networkStatsCache = {
          value,
          expiresAt: Date.now() + NETWORK_STATS_CACHE_TTL_MS,
        };
        return value;
      })
      .finally(() => {
        networkStatsInFlight = null;
      });
  }

  return networkStatsInFlight;
};

export const getTimeshiftStatus = async () => {
  try {
    // Attempt to read the timeshift snapshots directory
    const snapshotDir = '/timeshift/snapshots';
    const snapshotDirAlt = '/run/timeshift/backup/timeshift/snapshots';
    
    let targetDir = '';
    try {
      await fs.access(snapshotDir);
      targetDir = snapshotDir;
    } catch {
      try {
        await fs.access(snapshotDirAlt);
        targetDir = snapshotDirAlt;
      } catch {
        return { latest: null, error: 'Timeshift snapshot directory not found or permission denied' };
      }
    }

    const files = await fs.readdir(targetDir);
    // Filter folders that look like dates YYYY-MM-DD_HH-mm-ss
    const snapshots = files.filter(f => /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(f));
    
    if (snapshots.length === 0) {
      return { latest: null, message: 'No snapshots found' };
    }

    // Sort to get latest
    snapshots.sort().reverse();
    const latest = snapshots[0];
    
    // Parse date (e.g. 2026-03-26_03-00-01)
    const dateStr = latest.replace(/_/, ' ').replace(/-/g, (match, offset) => {
      // replace the first two dashes (date) with -, the rest (time) with :
      if (offset > 10) return ':';
      return match;
    });

    return { latest: latest, timestamp: new Date(dateStr).toISOString() };
  } catch (error: any) {
    return { latest: null, error: error.message };
  }
};

export interface DirectoryBackupStatus {
  directory: string;
  latest: string | null;
  latestName?: string;
  timestamp?: string;
  count: number;
  error?: string;
  message?: string;
}

export interface ResticBackupStatus {
  rootDirectory: string;
  localRepo: DirectoryBackupStatus;
  status: 'ok' | 'warning';
  message: string;
}

export interface SecuritySurfaceStatus {
  summary: {
    level: 'ok' | 'warning';
    message: string;
  };
  ports: Array<{
    name: string;
    port: number;
    expected: 'local-only' | 'direct-access';
    actual: 'local-only' | 'direct-access' | 'closed';
    ok: boolean;
  }>;
  credentials: {
    alistAdmin: {
      weak: boolean;
      source: 'env';
    };
    aria2Secret: {
      weak: boolean;
      source: 'env';
    };
  };
}

function isLoopbackAddress(address: string) {
  return address === '127.0.0.1' || address === '::1' || address === '[::1]';
}

function isWildcardAddress(address: string) {
  return address === '0.0.0.0' || address === '*' || address === '::' || address === '[::]';
}

async function getListeningPorts() {
  const { stdout } = await execPromise('ss -ltn');
  return stdout
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/))
    .map((parts) => parts[3] || '')
    .map((addressPort) => {
      if (addressPort.startsWith('[')) {
        const ipv6Match = addressPort.match(/^(\[[^\]]+\]):(\d+)$/);
        if (!ipv6Match) {
          return null;
        }

        return {
          address: ipv6Match[1],
          port: Number(ipv6Match[2])
        };
      }

      const match = addressPort.match(/^(.*):(\d+)$/);
      if (!match) {
        return null;
      }

      return {
        address: match[1],
        port: Number(match[2])
      };
    })
    .filter((entry): entry is { address: string; port: number } => entry !== null);
}

function getPortExposure(addresses: Array<{ address: string; port: number }>, port: number): 'local-only' | 'direct-access' | 'closed' {
  const matches = addresses.filter((entry) => entry.port === port);
  if (matches.length === 0) {
    return 'closed';
  }

  if (matches.some((entry) => isWildcardAddress(entry.address))) {
    return 'direct-access';
  }

  // A loopback-bound ClawOS service may share the same numeric port with an
  // unrelated Docker mapping on a specific LAN address. Prefer the loopback
  // listener here; wildcard bindings above are still treated as exposed.
  if (matches.some((entry) => isLoopbackAddress(entry.address))) {
    return 'local-only';
  }

  return 'direct-access';
}

export const getDirectoryBackupStatus = async (targetDir: string): Promise<DirectoryBackupStatus> => {
  try {
    await fs.access(targetDir);

    const entries = await fs.readdir(targetDir, { withFileTypes: true });
    const backupEntries = entries.filter((entry) => !entry.name.startsWith('.'));

    if (backupEntries.length === 0) {
      return {
        directory: targetDir,
        latest: null,
        count: 0,
        message: '暂无备份记录'
      };
    }

    const entryStats = await Promise.all(
      backupEntries.map(async (entry) => {
        const entryPath = path.join(targetDir, entry.name);
        const stats = await fs.stat(entryPath);
        return {
          name: entry.name,
          modifiedAtMs: stats.mtimeMs,
          timestamp: stats.mtime.toISOString()
        };
      })
    );

    entryStats.sort((left, right) => right.modifiedAtMs - left.modifiedAtMs);
    const latestEntry = entryStats[0];

    return {
      directory: targetDir,
      latest: latestEntry.name,
      latestName: latestEntry.name,
      timestamp: latestEntry.timestamp,
      count: backupEntries.length
    };
  } catch (error: any) {
    return {
      directory: targetDir,
      latest: null,
      count: 0,
      error: error.code === 'ENOENT' ? '备份目录不存在' : error.message
    };
  }
};

export const getResticBackupStatus = async (): Promise<ResticBackupStatus> => {
  const backupDir = process.env.CLAWOS_BACKUP_ROOT || path.join(process.env.HOME || '/root', '.clawos', 'backups');
  const localRepo = await getDirectoryBackupStatus(path.join(backupDir, 'restic', 'snapshots'));
  let status: ResticBackupStatus['status'] = 'ok';
  let message = '本地 restic 仓库可用，已发现备份快照';

  if (localRepo.error) {
    status = 'warning';
    message = '本地 restic 仓库不可用，请检查仓库目录';
  } else if (!localRepo.latest) {
    status = 'warning';
    message = '本地 restic 仓库存在，但尚未发现快照';
  }

  return {
    rootDirectory: backupDir,
    localRepo,
    status,
    message
  };
};

export const getSecuritySurfaceStatus = async (): Promise<SecuritySurfaceStatus> => {
  const listeningPorts = await getListeningPorts();
  const ports = [
    { name: 'ClawOS 主入口', port: 3001, expected: 'local-only', actual: getPortExposure(listeningPorts, 3001), ok: false },
    { name: 'AList 后台', port: 5244, expected: 'local-only', actual: getPortExposure(listeningPorts, 5244), ok: false },
    { name: 'aria2 RPC', port: 6800, expected: 'local-only', actual: getPortExposure(listeningPorts, 6800), ok: false },
    { name: 'FileBrowser', port: 18790, expected: 'local-only', actual: getPortExposure(listeningPorts, 18790), ok: false },
    { name: 'SearXNG', port: 38080, expected: 'local-only', actual: getPortExposure(listeningPorts, 38080), ok: false }
  ] as const satisfies Array<{
    name: string;
    port: number;
    expected: 'local-only' | 'direct-access';
    actual: 'local-only' | 'direct-access' | 'closed';
    ok: boolean;
  }>;

  const normalizedPorts: SecuritySurfaceStatus['ports'] = ports.map((entry) => ({
    ...entry,
    ok: entry.actual === entry.expected
  }));

  const credentials = {
    alistAdmin: {
      weak: getAlistAdminPassword() === 'clawos_admin',
      source: 'env' as const
    },
    aria2Secret: {
      weak: getAria2Secret() === 'clawos_aria2_secret',
      source: 'env' as const
    }
  };

  const hasRisk = normalizedPorts.some((port) => !port.ok) || credentials.alistAdmin.weak || credentials.aria2Secret.weak;

  return {
    summary: {
      level: hasRisk ? 'warning' : 'ok',
      message: hasRisk ? '仍有敏感服务暴露或弱凭据配置' : '敏感服务已按预期收口，弱凭据已替换'
    },
    ports: normalizedPorts,
    credentials
  };
};
