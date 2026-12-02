const LOCAL_DEVELOPMENT_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:3001',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3001',
]);

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(value: string | undefined): Set<string> {
  const origins = new Set<string>();
  for (const entry of value?.split(',') ?? []) {
    const normalized = normalizeOrigin(entry.trim());
    if (normalized) {
      origins.add(normalized);
    }
  }
  return origins;
}

export function isAllowedCorsOrigin(
  origin: string | undefined,
  requestOrigin: string,
  configuredOrigins: Set<string>,
  nodeEnv = process.env.NODE_ENV,
): boolean {
  if (!origin) {
    return true;
  }

  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }

  if (normalized === normalizeOrigin(requestOrigin) || configuredOrigins.has(normalized)) {
    return true;
  }

  return nodeEnv !== 'production' && LOCAL_DEVELOPMENT_ORIGINS.has(normalized);
}

export function assertServerPasswordConfigured(password: string, nodeEnv = process.env.NODE_ENV): void {
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && !password) {
    throw new Error('CLAWOS_PASSWORD is required outside explicit development or test mode');
  }
}
