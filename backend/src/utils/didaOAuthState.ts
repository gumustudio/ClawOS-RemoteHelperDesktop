import crypto from 'crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const pendingStates = new Map<string, number>();

function removeExpiredStates(now: number): void {
  for (const [state, expiresAt] of pendingStates) {
    if (expiresAt <= now) {
      pendingStates.delete(state);
    }
  }
}

export function createDidaOAuthState(now = Date.now(), randomBytes = crypto.randomBytes): string {
  removeExpiredStates(now);
  const state = randomBytes(32).toString('base64url');
  pendingStates.set(state, now + STATE_TTL_MS);
  return state;
}

export function consumeDidaOAuthState(state: string, now = Date.now()): boolean {
  removeExpiredStates(now);
  if (!state) {
    return false;
  }

  const expiresAt = pendingStates.get(state);
  pendingStates.delete(state);
  return typeof expiresAt === 'number' && expiresAt > now;
}

export function clearDidaOAuthStatesForTest(): void {
  pendingStates.clear();
}
