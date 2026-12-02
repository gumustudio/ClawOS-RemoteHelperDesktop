export type MusicAppId = 'music'

export type MusicPlaybackStatus = 'idle' | 'preparing' | 'playing' | 'paused' | 'error'

export type MusicCommand = 'toggle' | 'pause' | 'next' | 'prev'

export interface MusicBridgeSnapshot {
  appId: MusicAppId
  status: MusicPlaybackStatus
  playing: boolean
  title: string
  artist: string
  cover: string
  lyric: string
  updatedAt: number
}

type BridgeListener = () => void
type CommandHandler = (command: MusicCommand) => void

interface MusicBridgeState {
  snapshot: MusicBridgeSnapshot | null
}

const bridgeState: MusicBridgeState = {
  snapshot: null
}

const bridgeListeners = new Set<BridgeListener>()
const commandHandlers = new Map<MusicAppId, CommandHandler>()
let lastReportedAt = 0

const notifyBridgeListeners = () => {
  bridgeListeners.forEach((listener) => listener())
}

export const reportMusicState = (snapshot: Omit<MusicBridgeSnapshot, 'updatedAt'> & { updatedAt?: number }) => {
  const nextUpdatedAt = snapshot.updatedAt || Math.max(Date.now(), lastReportedAt + 1)
  lastReportedAt = nextUpdatedAt

  const normalizedSnapshot: MusicBridgeSnapshot = {
    ...snapshot,
    title: snapshot.title || '未知歌名',
    artist: snapshot.artist || '未知歌手',
    cover: snapshot.cover || '',
    lyric: snapshot.lyric || '',
    playing: snapshot.status === 'playing',
    updatedAt: nextUpdatedAt
  }

  bridgeState.snapshot = normalizedSnapshot
  notifyBridgeListeners()
}

export const clearMusicState = (appId: MusicAppId) => {
  if (bridgeState.snapshot?.appId === appId) {
    bridgeState.snapshot = null
  }
  notifyBridgeListeners()
}

export const getMusicDisplayState = (): MusicBridgeSnapshot | null => bridgeState.snapshot

export const subscribeMusicDisplayState = (listener: BridgeListener) => {
  bridgeListeners.add(listener)
  return () => {
    bridgeListeners.delete(listener)
  }
}

export const registerMusicCommandHandler = (appId: MusicAppId, handler: CommandHandler) => {
  commandHandlers.set(appId, handler)
  return () => {
    const currentHandler = commandHandlers.get(appId)
    if (currentHandler === handler) {
      commandHandlers.delete(appId)
    }
  }
}

export const sendMusicCommand = (appId: MusicAppId, command: MusicCommand) => {
  const handler = commandHandlers.get(appId)
  if (handler) {
    handler(command)
  }
}

export const sendMusicCommandToActive = (command: MusicCommand) => {
  const activeSnapshot = getMusicDisplayState()
  if (activeSnapshot) {
    sendMusicCommand(activeSnapshot.appId, command)
  }
}

export const resetMusicBridgeForTests = () => {
  bridgeState.snapshot = null
  bridgeListeners.clear()
  commandHandlers.clear()
  lastReportedAt = 0
}
