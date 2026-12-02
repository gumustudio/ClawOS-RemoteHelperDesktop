import { Router } from 'express';
import { getHardwareStats, getMonitoredServices, getNetworkStats, getResticBackupStatus, getSecuritySurfaceStatus, getTimeshiftStatus, MonitoredServiceDefinition, controlService, controlDockerContainer } from '../utils/probe';
import { logger } from '../utils/logger';
import { getAria2Secret } from '../utils/localServices';

import fs from 'fs/promises';
import path from 'path';
import { createNoteInDir, deleteNoteFromDir, readNotesDir, getNotesTree, saveNoteAsset, updateNoteInDir, createFolder, deleteFolder, renameFolder, moveNote } from '../utils/notesStore';
import { DEFAULT_SERVER_PATHS, getServerPaths } from '../utils/serverConfig';
import { resolvePathInsideRoots } from '../utils/pathGuard';

// Resolve password for health checks
function resolveClawosPassword(): string {
  const envPassword = process.env.CLAWOS_PASSWORD?.trim();
  if (envPassword) {
    return envPassword;
  }

  const homeDir = process.env.HOME?.trim() || require('os').homedir();
  const clawosEnvPath = path.join(homeDir, '.clawos', '.env');
  try {
    const dotenv = require('dotenv');
    const parsedEnv = dotenv.parse(require('fs').readFileSync(clawosEnvPath, 'utf8'));
    return parsedEnv.CLAWOS_PASSWORD?.trim() ?? '';
  } catch {
    return '';
  }
}

const CLAWOS_PASSWORD = resolveClawosPassword();

import downloadRoutes from './downloads';
import netdiskRoutes from './netdisk';
import musicRoutes from './music';

import cronRoutes from './cron';
import configRoutes from './config';
import speedtestRoutes from './speedtest';
import stockAnalysisRoutes from './stock-analysis';
import didaRoutes from './dida';
import notificationsRoutes from './notifications';
import calendarRoutes from './calendar';

const router = Router();

// 笔记根目录只允许当前配置的 notesDir 与历史切换过的 notesRoots，
// 防止 dir 参数把读/写/递归删指向任意路径。返回 null 表示请求的目录不在白名单内。
const resolveNotesDir = async (req: any): Promise<string | null> => {
  const queryDir = typeof req.query?.dir === 'string' ? req.query.dir : '';
  const bodyDir = typeof req.body?.dir === 'string' ? req.body.dir : '';
  const customDir = (queryDir || bodyDir).trim();
  const paths = await getServerPaths();
  if (!customDir) {
    return paths.notesDir;
  }
  return resolvePathInsideRoots([paths.notesDir, ...(paths.notesRoots || [])], customDir);
};

const monitoredServices: MonitoredServiceDefinition[] = [
  {
    id: 'clawos',
    unit: 'clawos.service',
    description: 'ClawOS 主界面和系统入口。它挂了，你看到的整个网页桌面就打不开了。',
    kind: 'core',
    healthCheck: {
      type: 'http',
      url: 'http://127.0.0.1:3001/api/system/hardware',
      expectedText: '"success":true',
      successMessage: '主界面后端接口响应正常'
    }
  },
  {
    id: 'filebrowser',
    unit: 'clawos-filebrowser.service',
    description: 'ClawOS 的文件管理器后台。用来浏览文件、打开目录和管理本机文件。',
    kind: 'core',
    healthCheck: {
      type: 'http',
      // FileBrowser db 配置了 BaseURL=/proxy/filebrowser，探针应打生产链路实际使用的前缀路径，
      // 不依赖"任意路径兜底返回 SPA"这一行为。
      url: 'http://127.0.0.1:18790/proxy/filebrowser/',
      expectedText: 'File Browser',
      successMessage: '文件管理界面可正常打开'
    }
  },
  {
    id: 'dsh',
    unit: 'clawos-dsh.service',
    description: 'DeepSeek Harness 本机 Web 服务。ClawOS 的 DSH 应用通过回环代理访问它。',
    kind: 'core',
    healthCheck: {
      type: 'http',
      url: 'http://127.0.0.1:3080/',
      acceptedStatuses: [401],
      expectedText: 'dsh web authentication required',
      successMessage: 'DSH Web 服务响应正常（需要认证）'
    }
  },
  {
    id: 'aria2',
    unit: 'clawos-aria2.service',
    description: '下载引擎后台。音乐、网盘和普通下载任务都由它实际执行。',
    kind: 'core',
    healthCheck: {
      type: 'jsonrpc',
      url: 'http://127.0.0.1:6800/jsonrpc',
      method: 'aria2.getVersion',
      params: [`token:${getAria2Secret()}`],
      successMessage: '下载引擎 RPC 响应正常'
    }
  },
  {
    id: 'alist',
    unit: 'clawos-alist.service',
    description: '网盘挂载后台。夸克网盘能否正常浏览和下载，主要看它。',
    kind: 'core',
    healthCheck: {
      type: 'http',
      url: 'http://127.0.0.1:5244/api/public/settings',
      expectedText: 'code',
      successMessage: '网盘挂载后台接口响应正常'
    }
  },
  {
    id: 'display-inhibit',
    unit: 'clawos-display-inhibit.service',
    description: '防休眠保活进程。用于远程使用时尽量避免黑屏、锁屏或显示器进入休眠。',
    kind: 'core'
  },
  {
    id: 'hermes-gateway',
    unit: 'hermes-gateway.service',
    description: 'Hermes 消息平台集成网关。负责多渠道消息接入和平台对接。',
    kind: 'core'
  },
  {
    id: 'searxng',
    dockerContainer: 'searxng',
    description: 'SearXNG 搜索引擎。提供隐私搜索能力，运行在 Docker 容器中。',
    kind: 'core',
    healthCheck: {
      type: 'http',
      url: 'http://127.0.0.1:38080/',
      successMessage: '搜索引擎接口响应正常'
    }
  },
  {
    id: 'clawos-watchdog',
    unit: 'clawos-watchdog.timer',
    description: 'ClawOS 自动巡检定时器。会定时检查主界面服务是否还活着，并尝试自动修复。',
    kind: 'watchdog'
  },
  {
    id: 'remote-desktop-watchdog',
    unit: 'remote-desktop-watchdog.timer',
    description: '远程桌面巡检定时器。会定时检查 RDP、镜像主屏和显示保活状态，减少远程黑屏或扩展屏问题。',
    kind: 'watchdog'
  },
  {
    id: 'restic-backup',
    unit: 'restic-backup.timer',
    description: 'Restic 本地备份定时器。每周日 02:00 将主目录和系统配置备份到本地仓库。',
    kind: 'timer'
  },
  {
    id: 'restic-verify',
    unit: 'restic-verify.timer',
    description: 'Restic 本地备份验证定时器。每周一 09:00 检查仓库完整性、快照和磁盘空间。',
    kind: 'timer'
  },
];

// /api/system/network
router.get('/network', async (req, res) => {
  try {
    const stats = await getNetworkStats();
    res.json({ success: true, data: stats, error: null });
  } catch (error: any) {
    logger.error(`Network Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

// /api/system/hardware
router.get('/hardware', async (req, res) => {
  try {
    const stats = await getHardwareStats();
    res.json({ success: true, data: stats, error: null });
  } catch (error: any) {
    logger.error(`Hardware Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

// /api/system/services
router.get('/services', async (req, res) => {
  try {
    const services = await getMonitoredServices(monitoredServices, CLAWOS_PASSWORD);

    res.json({ success: true, data: services, error: null });
  } catch (error: any) {
    logger.error(`Services Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

// /api/system/services/:id/action
router.post('/services/:id/action', async (req, res) => {
  try {
    const { id } = req.params;
    const { action } = req.body as { action?: string };

    if (!action || !['start', 'stop', 'restart'].includes(action)) {
      return res.status(400).json({ success: false, error: 'action 必须是 start/stop/restart 之一' });
    }

    const definition = monitoredServices.find((svc) => svc.id === id);
    if (!definition) {
      return res.status(404).json({ success: false, error: `未找到服务: ${id}` });
    }

    const typedAction = action as 'start' | 'stop' | 'restart';
    let result;

    if (definition.dockerContainer) {
      result = await controlDockerContainer(definition.dockerContainer, typedAction);
    } else if (definition.unit) {
      result = await controlService(definition.unit, typedAction, definition.isUser ?? true);
    } else {
      return res.status(400).json({ success: false, error: '该服务不支持远程操作' });
    }

    res.json({ success: result.success, data: result, error: result.success ? null : result.message });
  } catch (error: any) {
    logger.error(`Service Control Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, error: error.message });
  }
});

// /api/system/timeshift
router.get('/timeshift', async (req, res) => {
  try {
    const status = await getTimeshiftStatus();
    res.json({ success: true, data: status, error: null });
  } catch (error: any) {
    logger.error(`Timeshift Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

router.get('/restic-backup', async (_req, res) => {
  try {
    const status = await getResticBackupStatus();
    res.json({ success: true, data: status, error: null });
  } catch (error: any) {
    logger.error(`Restic Backup Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

router.get('/security-surface', async (_req, res) => {
  try {
    const status = await getSecuritySurfaceStatus();
    res.json({ success: true, data: status, error: null });
  } catch (error: any) {
    logger.error(`Security Surface Probe Error: ${error.message}`, { module: 'SystemProbe' });
    res.status(500).json({ success: false, data: null, error: error.message });
  }
});

// --- Notes API ---
// /api/system/notes
router.get('/notes', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const notes = await readNotesDir(notesDir);
    res.json({ success: true, data: notes });
  } catch (error: any) {
    logger.error(`Notes Read Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/notes/tree', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const tree = await getNotesTree(notesDir);
    res.json({ success: true, data: tree });
  } catch (error: any) {
    logger.error(`Notes Tree Read Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/notes', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const newNote = {
      id: Date.now().toString(),
      title: req.body.title || '无标题笔记',
      date: new Date().toISOString().split('T')[0],
      content: req.body.content || '',
      updatedAt: new Date().toISOString(),
      folder: req.body.folder || ''
    };

    const createdNote = await createNoteInDir(notesDir, newNote);
    
    res.json({ success: true, data: createdNote });
  } catch (error: any) {
    logger.error(`Notes Create Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/notes/folders', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const folderPath = req.body.path;
    if (!folderPath) {
      return res.status(400).json({ success: false, error: 'Folder path is required' });
    }

    await createFolder(notesDir, folderPath);
    res.json({ success: true });
  } catch (error: any) {
    logger.error(`Notes Folder Create Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/notes/folders/rename', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const { oldPath, newPath } = req.body;
    if (!oldPath || !newPath) {
      return res.status(400).json({ success: false, error: 'Both oldPath and newPath are required' });
    }

    await renameFolder(notesDir, oldPath, newPath);
    res.json({ success: true });
  } catch (error: any) {
    logger.error(`Notes Folder Rename Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/notes/folders', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const folderPath = req.body.path || req.query.path;
    if (!folderPath) {
      return res.status(400).json({ success: false, error: 'Folder path is required' });
    }

    await deleteFolder(notesDir, folderPath as string);
    res.json({ success: true });
  } catch (error: any) {
    logger.error(`Notes Folder Delete Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/notes/:id/move', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const newFolder = req.body.folder || '';
    
    const movedNote = await moveNote(notesDir, req.params.id, newFolder);
    if (!movedNote) {
      return res.status(404).json({ success: false, error: 'Note not found' });
    }

    res.json({ success: true, data: movedNote });
  } catch (error: any) {
    logger.error(`Notes Move Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/notes/:id', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const notes = await readNotesDir(notesDir);

    const index = notes.findIndex((n: any) => n.id === req.params.id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Note not found' });
    }

    const updatedNote = {
      ...notes[index],
      title: req.body.title !== undefined ? req.body.title : notes[index].title,
      content: req.body.content !== undefined ? req.body.content : notes[index].content,
      folder: req.body.folder !== undefined ? req.body.folder : notes[index].folder,
      updatedAt: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0]
    };

    const savedNote = await updateNoteInDir(notesDir, updatedNote);
    res.json({ success: true, data: savedNote });
  } catch (error: any) {
    logger.error(`Notes Update Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/notes/:id', async (req, res) => {
  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    await deleteNoteFromDir(notesDir, req.params.id);
    
    res.json({ success: true });
  } catch (error: any) {
    logger.error(`Notes Delete Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/notes/migrate', async (req, res) => {
  const fromDir = req.body.fromDir || '';
  const toDir = req.body.toDir || '';

  if (!toDir) {
    return res.status(400).json({ success: false, error: 'Target notes directory is required' });
  }

  const serverPaths = await getServerPaths();
  const fromNotesDir = fromDir || serverPaths.notesDir || DEFAULT_SERVER_PATHS.notesDir;
  const toNotesDir = toDir;

  // 迁移只允许"历史目录 -> 当前配置目录"的方向；toDir 必须先通过配置中心登记，
  // 避免迁移接口变成向任意目录批量写 .md 的通道。
  const allowedFromRoots = [serverPaths.notesDir, ...(serverPaths.notesRoots || [])];
  const resolvedFrom = resolvePathInsideRoots(allowedFromRoots, fromNotesDir);
  if (!resolvedFrom) {
    return res.status(400).json({ success: false, error: '源目录不在允许的笔记目录范围内' });
  }
  if (path.resolve(toNotesDir) !== path.resolve(serverPaths.notesDir)) {
    return res.status(400).json({ success: false, error: '目标目录必须是当前配置的笔记目录' });
  }

  try {
    const [sourceNotes, targetNotes] = await Promise.all([
      readNotesDir(fromNotesDir),
      readNotesDir(toNotesDir)
    ]);

    const noteMap = new Map<string, any>();
    [...targetNotes, ...sourceNotes].forEach((note: any) => {
      noteMap.set(note.id, note);
    });

    const mergedNotes = [...noteMap.values()].sort((left, right) => {
      return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();
    });

    await Promise.all(mergedNotes.map((note) => updateNoteInDir(toNotesDir, note)));

    res.json({ success: true, data: { migrated: sourceNotes.length, total: mergedNotes.length } });
  } catch (error: any) {
    logger.error(`Notes Migrate Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/notes/assets', async (req, res) => {
  const fileName = req.body.fileName || '';
  const data = req.body.data || '';

  if (!fileName || !data) {
    return res.status(400).json({ success: false, error: 'fileName and data are required' });
  }

  try {
    const notesDir = await resolveNotesDir(req);
    if (!notesDir) {
      return res.status(400).json({ success: false, error: '不允许的笔记目录' });
    }
    const asset = await saveNoteAsset(notesDir, fileName, data);
    res.json({ success: true, data: asset });
  } catch (error: any) {
    logger.error(`Notes Asset Save Error: ${error.message}`, { module: 'Notes' });
    res.status(500).json({ success: false, error: error.message });
  }
});

// --- Downloads API ---
router.use('/downloads', downloadRoutes);

// --- Netdisk API ---
router.use('/netdisk', netdiskRoutes);

// --- Music API ---
router.use('/music', musicRoutes);

// --- Cron API ---
router.use('/cron', cronRoutes);

// --- Config API ---
router.use('/config', configRoutes);

// --- Speedtest API ---
router.use('/speedtest', speedtestRoutes);

// --- Stock Analysis API ---
router.use('/stock-analysis', stockAnalysisRoutes);

// --- Dida API ---
router.use('/dida', didaRoutes);

// --- Notifications API ---
router.use('/notifications', notificationsRoutes);

// --- Calendar API ---
router.use('/calendar', calendarRoutes);

export default router;
