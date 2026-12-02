import fs from 'fs/promises';
import path from 'path';

import os from 'os';

import { isPathInsideRoot } from './pathGuard';

function getConfigFile() {
  return path.join(process.env.HOME || os.homedir(), '.clawos', 'config.json');
}

export interface PathConfig {
  downloadsDir: string;
  musicDownloadsDir: string;
  notesDir: string;
  stockAnalysisDir: string;
  // 历史使用过的笔记根目录。切换 notesDir 时旧目录会记录进来，
  // Notes API 只接受当前 notesDir 与这些历史目录，防止 dir 参数指向任意路径。
  notesRoots: string[];
}

export interface ServerConfig {
  paths: PathConfig;
  ui: ServerUiConfig;
  [key: string]: unknown;
}

export interface WidgetVisibilityConfig {
  dida: boolean;
  weather: boolean;
  system: boolean;
  downloads: boolean;
  music: boolean;
}

export interface ServerUiConfig {
  dockSize: number;
  autoHideDock: boolean;
  defaultFullscreen: boolean;
  wallpaper: string;
  showWidgets: boolean;
  widgetVisibility: WidgetVisibilityConfig;
  showMiniDock: boolean;
  uninstalledApps: string[];
  dockHideDelay: number;
  stickyNotifications: boolean;
  musicQuality: string;
  quickNote: string;
}

export const DEFAULT_WIDGET_VISIBILITY: WidgetVisibilityConfig = {
  dida: true,
  weather: true,
  system: true,
  downloads: true,
  music: true,
};

function buildDefaultPaths(): PathConfig {
  const home = os.homedir();
  return {
    downloadsDir: path.join(home, '下载'),
    musicDownloadsDir: path.join(home, '音乐'),
    notesDir: path.join(home, '文档', '随手小记'),
    stockAnalysisDir: path.join(home, '文档', 'AI炒股分析'),
    notesRoots: []
  };
}

const NOTES_ROOTS_HISTORY_LIMIT = 20;

// notesDir 会成为 Notes API 的读写删根目录，必须限制在主目录内，
// 防止把 `/` 或系统目录注册成笔记根。下载/音乐目录允许外接盘等任意绝对路径，不在此限制。
function assertNotesDirWithinHome(paths: Partial<PathConfig>): void {
  const notesDir = typeof paths.notesDir === 'string' ? paths.notesDir.trim() : '';
  if (!notesDir) {
    return;
  }
  const home = process.env.HOME?.trim() || os.homedir();
  if (!path.isAbsolute(notesDir) || path.resolve(notesDir) === path.resolve(home) || !isPathInsideRoot(home, notesDir)) {
    throw new Error('notesDir 必须是主目录内（不含主目录本身）的绝对路径');
  }
}

function buildNotesRootsHistory(currentRoots: string[], previousNotesDir: string | undefined, nextNotesDir: string | undefined): string[] {
  if (!previousNotesDir || !nextNotesDir || path.resolve(previousNotesDir) === path.resolve(nextNotesDir)) {
    return currentRoots;
  }
  return [...new Set([...currentRoots, previousNotesDir])].slice(-NOTES_ROOTS_HISTORY_LIMIT);
}

export const DEFAULT_SERVER_PATHS: PathConfig = buildDefaultPaths();

export const DEFAULT_SERVER_UI = {
  dockSize: 48,
  autoHideDock: false,
  defaultFullscreen: false,
  wallpaper: '',
  showWidgets: true,
  widgetVisibility: DEFAULT_WIDGET_VISIBILITY,
  showMiniDock: true,
  uninstalledApps: [],
  dockHideDelay: 2,
  stickyNotifications: false,
  musicQuality: 'lossless',
  quickNote: ''
};

function normalizeNumber(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeStringArray(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()))];
}

function normalizeWidgetVisibility(raw: unknown): WidgetVisibilityConfig {
  const parsed = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};

  return {
    dida: normalizeBoolean(parsed.dida, DEFAULT_WIDGET_VISIBILITY.dida),
    weather: normalizeBoolean(parsed.weather, DEFAULT_WIDGET_VISIBILITY.weather),
    system: normalizeBoolean(parsed.system, DEFAULT_WIDGET_VISIBILITY.system),
    downloads: normalizeBoolean(parsed.downloads, DEFAULT_WIDGET_VISIBILITY.downloads),
    music: normalizeBoolean(parsed.music, DEFAULT_WIDGET_VISIBILITY.music),
  };
}

function normalizeUiConfig(raw: unknown): ServerUiConfig {
  const parsed = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};

  return {
    dockSize: normalizeNumber(parsed.dockSize, DEFAULT_SERVER_UI.dockSize),
    autoHideDock: normalizeBoolean(parsed.autoHideDock, DEFAULT_SERVER_UI.autoHideDock),
    defaultFullscreen: normalizeBoolean(parsed.defaultFullscreen, DEFAULT_SERVER_UI.defaultFullscreen),
    wallpaper: normalizeString(parsed.wallpaper, DEFAULT_SERVER_UI.wallpaper),
    showWidgets: normalizeBoolean(parsed.showWidgets, DEFAULT_SERVER_UI.showWidgets),
    widgetVisibility: normalizeWidgetVisibility(parsed.widgetVisibility),
    showMiniDock: normalizeBoolean(parsed.showMiniDock, DEFAULT_SERVER_UI.showMiniDock),
    uninstalledApps: normalizeStringArray(parsed.uninstalledApps, DEFAULT_SERVER_UI.uninstalledApps),
    dockHideDelay: normalizeNumber(parsed.dockHideDelay, DEFAULT_SERVER_UI.dockHideDelay),
    stickyNotifications: normalizeBoolean(parsed.stickyNotifications, DEFAULT_SERVER_UI.stickyNotifications),
    musicQuality: normalizeString(parsed.musicQuality, DEFAULT_SERVER_UI.musicQuality),
    quickNote: normalizeString(parsed.quickNote, DEFAULT_SERVER_UI.quickNote)
  };
}

function normalizeString(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizeConfig(raw: unknown): ServerConfig {
  const parsed = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const rawPaths = parsed.paths && typeof parsed.paths === 'object' ? parsed.paths as Record<string, unknown> : {};
  const rawUi = parsed.ui && typeof parsed.ui === 'object' ? parsed.ui as Record<string, unknown> : {};

  return {
    ...parsed,
    paths: {
      downloadsDir: normalizeString(rawPaths.downloadsDir, DEFAULT_SERVER_PATHS.downloadsDir),
      musicDownloadsDir: normalizeString(rawPaths.musicDownloadsDir, DEFAULT_SERVER_PATHS.musicDownloadsDir),
      notesDir: normalizeString(rawPaths.notesDir, DEFAULT_SERVER_PATHS.notesDir),
      stockAnalysisDir: normalizeString(rawPaths.stockAnalysisDir, DEFAULT_SERVER_PATHS.stockAnalysisDir),
      notesRoots: normalizeStringArray(rawPaths.notesRoots, [])
    },
    ui: normalizeUiConfig(rawUi)
  };
}

export async function loadServerConfig(): Promise<ServerConfig> {
  try {
    const data = await fs.readFile(getConfigFile(), 'utf-8');
    return normalizeConfig(JSON.parse(data));
  } catch {
    return normalizeConfig({});
  }
}

export async function saveServerConfig(nextConfig: Partial<ServerConfig>) {
  const current = await loadServerConfig();
  const nextPaths: Partial<PathConfig> = nextConfig.paths || {};
  assertNotesDirWithinHome(nextPaths);
  const merged = normalizeConfig({
    ...current,
    ...nextConfig,
    paths: {
      ...current.paths,
      ...nextPaths,
      notesRoots: buildNotesRootsHistory(current.paths.notesRoots, current.paths.notesDir, nextPaths.notesDir || current.paths.notesDir)
    }
  });

  const configFile = getConfigFile();
  await fs.mkdir(path.dirname(configFile), { recursive: true });
  await fs.writeFile(configFile, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  return merged;
}

export async function getServerPaths() {
  const config = await loadServerConfig();
  return config.paths;
}

export async function updateServerPaths(paths: Partial<PathConfig>) {
  const updated = await saveServerConfig({ paths } as Partial<ServerConfig>);
  return updated.paths;
}

export async function getServerUiConfig(): Promise<ServerUiConfig> {
  const config = await loadServerConfig();
  return config.ui;
}

export async function updateServerUiConfig(ui: Partial<ServerUiConfig>): Promise<ServerUiConfig> {
  const current = await loadServerConfig();
  const updated = await saveServerConfig({
    ui: {
      ...current.ui,
      ...ui,
      widgetVisibility: ui.widgetVisibility
        ? { ...current.ui.widgetVisibility, ...ui.widgetVisibility }
        : current.ui.widgetVisibility,
    }
  });
  return updated.ui;
}
