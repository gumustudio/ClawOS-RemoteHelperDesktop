export type WidgetSlotId = 'dida' | 'weather' | 'system' | 'downloads' | 'music'

export interface WidgetGridSlot {
  /** 1-based column index in the desktop widget grid */
  gridColumn: number
  /** 1-based row index the card starts at */
  gridRowStart: number
  /** how many 160px grid rows the card spans */
  rowSpan: number
}

export type WidgetLayoutSlots = Partial<Record<WidgetSlotId, WidgetGridSlot>>

export type WidgetLayoutMode = 'single-column' | 'two-column'

export interface WidgetLayoutResult {
  mode: WidgetLayoutMode
  slots: WidgetLayoutSlots
}

export interface WidgetLayoutInput {
  dida: boolean
  weather: boolean
  system: boolean
  downloads: boolean
  music: boolean
}

export interface WidgetLayoutOptions {
  /** 视口内小组件可用的最大高度（px）；单列总高超出时自动回落两列 */
  availableHeight?: number
}

export const WIDGET_ROW_HEIGHT_PX = 160
export const WIDGET_ROW_GAP_PX = 16

/** 滴答之后单格小组件的固定显示顺序 */
const SINGLE_WIDGET_ORDER: Exclude<WidgetSlotId, 'dida'>[] = ['weather', 'system', 'downloads', 'music']

function buildSingleColumnLayout(didaEnabled: boolean, singles: Exclude<WidgetSlotId, 'dida'>[]): WidgetLayoutSlots {
  const slots: WidgetLayoutSlots = {}
  let rowCursor = 1
  const place = (id: WidgetSlotId, rowSpan: number) => {
    slots[id] = { gridColumn: 1, gridRowStart: rowCursor, rowSpan }
    rowCursor += rowSpan
  }

  if (didaEnabled) {
    place('dida', 2)
  }
  for (const id of singles) {
    place(id, 1)
  }
  return slots
}

function buildTwoColumnLayout(didaEnabled: boolean, singles: Exclude<WidgetSlotId, 'dida'>[]): WidgetLayoutSlots {
  const slots: WidgetLayoutSlots = {}

  if (didaEnabled) {
    // 滴答双高占左列前两行，单格先填右列与其齐平，再从第三行起行优先交替
    slots.dida = { gridColumn: 1, gridRowStart: 1, rowSpan: 2 }
    singles.forEach((id, index) => {
      if (index < 2) {
        slots[id] = { gridColumn: 2, gridRowStart: index + 1, rowSpan: 1 }
      } else {
        const rest = index - 2
        slots[id] = { gridColumn: (rest % 2) + 1, gridRowStart: 3 + Math.floor(rest / 2), rowSpan: 1 }
      }
    })
    return slots
  }

  singles.forEach((id, index) => {
    slots[id] = {
      gridColumn: (index % 2) + 1,
      gridRowStart: Math.floor(index / 2) + 1,
      rowSpan: 1,
    }
  })
  return slots
}

/**
 * 根据小组件开关状态（与可用高度）计算每张卡片的显式网格坐标。
 *
 * 规则：
 * - 单列模式：全部卡片靠桌面右缘从上往下依次堆叠，滴答作为双高主卡片（320px）在顶部；
 * - 两列模式（单列总高超出 availableHeight 时自动回落）：滴答双高占左列前两行，
 *   单格卡片先填右列与其齐平再行优先交替，或无滴答时全部行优先交替；
 * - 任意开关组合下都保证无洞、无重叠、紧凑。
 */
export function computeWidgetGridLayout(enabled: WidgetLayoutInput, options: WidgetLayoutOptions = {}): WidgetLayoutResult {
  const singles = SINGLE_WIDGET_ORDER.filter((id) => enabled[id])
  const totalRows = (enabled.dida ? 2 : 0) + singles.length
  const singleColumnHeight = totalRows > 0
    ? totalRows * WIDGET_ROW_HEIGHT_PX + (totalRows - 1) * WIDGET_ROW_GAP_PX
    : 0

  const { availableHeight } = options
  if (availableHeight === undefined || singleColumnHeight <= availableHeight) {
    return { mode: 'single-column', slots: buildSingleColumnLayout(enabled.dida, singles) }
  }
  return { mode: 'two-column', slots: buildTwoColumnLayout(enabled.dida, singles) }
}
