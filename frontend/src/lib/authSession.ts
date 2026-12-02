import { withBasePath } from './basePath'

export interface AuthSessionState {
  success: boolean
  authenticated: boolean
  expiresAt: number | null
  error?: string
}

async function readAuthResponse(response: Response): Promise<AuthSessionState> {
  const payload = await response.json() as Partial<AuthSessionState>
  return {
    success: payload.success === true,
    authenticated: payload.authenticated === true,
    expiresAt: typeof payload.expiresAt === 'number' ? payload.expiresAt : null,
    error: typeof payload.error === 'string' ? payload.error : undefined,
  }
}

export async function fetchAuthSession(): Promise<AuthSessionState> {
  const response = await fetch(withBasePath('/api/system/auth/session'), { cache: 'no-store' })
  return readAuthResponse(response)
}

export async function loginWithPassword(password: string): Promise<AuthSessionState> {
  const response = await fetch(withBasePath('/api/system/auth/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  return readAuthResponse(response)
}

export async function logoutAuthSession(): Promise<void> {
  await fetch(withBasePath('/api/system/auth/logout'), { method: 'POST' })
}
