import path from 'path';

// 目录包含性判定必须带路径分隔符，否则 `/a/notes-private` 会以 `/a/notes` 前缀绕过检查。
export function isPathInsideRoot(rootDir: string, targetPath: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget === resolvedRoot) {
    return true;
  }
  return resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`);
}

export function resolvePathInsideRoots(rootDirs: string[], targetPath: string): string | null {
  const roots = rootDirs.filter((rootDir): rootDir is string => Boolean(rootDir && rootDir.trim()));
  if (roots.length === 0) {
    return null;
  }
  const resolvedTarget = path.resolve(targetPath);
  return roots.some((rootDir) => isPathInsideRoot(rootDir, resolvedTarget)) ? resolvedTarget : null;
}
