import test from 'node:test'
import assert from 'node:assert/strict'

import {
  WIDGET_ROW_GAP_PX,
  WIDGET_ROW_HEIGHT_PX,
  computeWidgetGridLayout,
  type WidgetLayoutInput,
  type WidgetSlotId,
} from './widgetLayout'

const ALL_IDS: WidgetSlotId[] = ['dida', 'weather', 'system', 'downloads', 'music']

function buildInput(enabledIds: WidgetSlotId[]): WidgetLayoutInput {
  return {
    dida: enabledIds.includes('dida'),
    weather: enabledIds.includes('weather'),
    system: enabledIds.includes('system'),
    downloads: enabledIds.includes('downloads'),
    music: enabledIds.includes('music'),
  }
}

function singleColumnHeight(enabledIds: WidgetSlotId[]): number {
  const rows = (enabledIds.includes('dida') ? 2 : 0) + enabledIds.filter((id) => id !== 'dida').length
  return rows > 0 ? rows * WIDGET_ROW_HEIGHT_PX + (rows - 1) * WIDGET_ROW_GAP_PX : 0
}

function assertNoOverlapAndNoHole(mode: string, enabledIds: WidgetSlotId[], slots: ReturnType<typeof computeWidgetGridLayout>['slots']) {
  const presentIds = Object.keys(slots) as WidgetSlotId[]

  assert.deepEqual(
    [...presentIds].sort(),
    [...enabledIds].sort(),
    `[${mode}] 开启 ${enabledIds.join('/')} 时布局应只包含这些小组件`
  )

  // 无重叠
  const bareCells: string[] = []
  for (const id of presentIds) {
    const slot = slots[id]!
    for (let row = slot.gridRowStart; row < slot.gridRowStart + slot.rowSpan; row += 1) {
      bareCells.push(`${slot.gridColumn},${row}`)
    }
  }
  assert.equal(new Set(bareCells).size, bareCells.length, `[${mode}] 开启 ${enabledIds.join('/')} 时不应有格子重叠`)

  if (mode === 'single-column') {
    // 单列：全部在第 1 列，行号从 1 连续覆盖
    const rows = bareCells.map((cell) => Number(cell.split(',')[1])).sort((a, b) => a - b)
    rows.forEach((row, index) => {
      assert.equal(row, index + 1, `[${mode}] 开启 ${enabledIds.join('/')} 时行号应从 1 连续累加（实际 ${rows.join(',')}）`)
    })
    for (const id of presentIds) {
      assert.equal(slots[id]!.gridColumn, 1, `[${mode}] ${id} 应在第 1 列`)
    }
    return
  }

  // 两列：每列从第 1 行连续占据（无洞）；两列都有内容时高度差不超过 1
  const columnRows: Record<number, number[]> = { 1: [], 2: [] }
  for (const id of presentIds) {
    const slot = slots[id]!
    for (let row = slot.gridRowStart; row < slot.gridRowStart + slot.rowSpan; row += 1) {
      columnRows[slot.gridColumn].push(row)
    }
  }
  for (const column of [1, 2]) {
    const rows = columnRows[column].sort((a, b) => a - b)
    rows.forEach((row, index) => {
      assert.equal(row, index + 1, `[${mode}] 开启 ${enabledIds.join('/')} 时第 ${column} 列应从第 1 行连续占据（实际 ${rows.join(',')}）`)
    })
  }
  if (columnRows[1].length > 0 && columnRows[2].length > 0) {
    const heightDiff = Math.abs(columnRows[1].length - columnRows[2].length)
    assert.ok(heightDiff <= 1, `[${mode}] 开启 ${enabledIds.join('/')} 时两列高度差应不超过 1（实际 ${heightDiff}）`)
  }
}

test('空间充足时保持靠右单列：滴答双高在顶，其余依次下排', () => {
  const { mode, slots } = computeWidgetGridLayout(buildInput(ALL_IDS), { availableHeight: 2000 })
  assert.equal(mode, 'single-column')
  assertNoOverlapAndNoHole(mode, ALL_IDS, slots)
  assert.deepEqual(slots.dida, { gridColumn: 1, gridRowStart: 1, rowSpan: 2 })
  assert.deepEqual(slots.weather, { gridColumn: 1, gridRowStart: 3, rowSpan: 1 })
  assert.deepEqual(slots.system, { gridColumn: 1, gridRowStart: 4, rowSpan: 1 })
  assert.deepEqual(slots.downloads, { gridColumn: 1, gridRowStart: 5, rowSpan: 1 })
  assert.deepEqual(slots.music, { gridColumn: 1, gridRowStart: 6, rowSpan: 1 })
})

test('单列总高超出可用高度时自动回落两列：滴答双高左列 + 右列齐平 + 行优先补位', () => {
  // 全开单列需 1040px，1080p 视口可用约 936px → 两列
  const { mode, slots } = computeWidgetGridLayout(buildInput(ALL_IDS), { availableHeight: 936 })
  assert.equal(mode, 'two-column')
  assertNoOverlapAndNoHole(mode, ALL_IDS, slots)
  assert.deepEqual(slots.dida, { gridColumn: 1, gridRowStart: 1, rowSpan: 2 })
  assert.deepEqual(slots.weather, { gridColumn: 2, gridRowStart: 1, rowSpan: 1 })
  assert.deepEqual(slots.system, { gridColumn: 2, gridRowStart: 2, rowSpan: 1 })
  assert.deepEqual(slots.downloads, { gridColumn: 1, gridRowStart: 3, rowSpan: 1 })
  assert.deepEqual(slots.music, { gridColumn: 2, gridRowStart: 3, rowSpan: 1 })
})

test('溢出切两列且滴答关闭时全部单格行优先交替', () => {
  const { mode, slots } = computeWidgetGridLayout(buildInput(['weather', 'system', 'downloads', 'music']), { availableHeight: 500 })
  assert.equal(mode, 'two-column')
  assertNoOverlapAndNoHole(mode, ['weather', 'system', 'downloads', 'music'], slots)
  assert.deepEqual(slots.weather, { gridColumn: 1, gridRowStart: 1, rowSpan: 1 })
  assert.deepEqual(slots.system, { gridColumn: 2, gridRowStart: 1, rowSpan: 1 })
  assert.deepEqual(slots.downloads, { gridColumn: 1, gridRowStart: 2, rowSpan: 1 })
  assert.deepEqual(slots.music, { gridColumn: 2, gridRowStart: 2, rowSpan: 1 })
})

test('切换边界：恰好放得下保持单列，差 1px 即切两列', () => {
  const enabledIds: WidgetSlotId[] = ['weather', 'system', 'downloads', 'music']
  const exact = singleColumnHeight(enabledIds) // 4 卡 = 688px
  const fits = computeWidgetGridLayout(buildInput(enabledIds), { availableHeight: exact })
  assert.equal(fits.mode, 'single-column')
  const overflows = computeWidgetGridLayout(buildInput(enabledIds), { availableHeight: exact - 1 })
  assert.equal(overflows.mode, 'two-column')
  assertNoOverlapAndNoHole('two-column', enabledIds, overflows.slots)
})

test('未提供可用高度时默认单列（SSR/初始化安全）', () => {
  const { mode } = computeWidgetGridLayout(buildInput(ALL_IDS))
  assert.equal(mode, 'single-column')
})

test('全部关闭时返回空布局', () => {
  const { mode, slots } = computeWidgetGridLayout(buildInput([]), { availableHeight: 500 })
  assert.equal(mode, 'single-column')
  assert.deepEqual(Object.keys(slots), [])
})

test('任意开关组合在两种模式下都满足无洞、无重叠', () => {
  // 2^5 = 32 种组合 × (充足高度/受限高度) 全量断言不变量
  for (let mask = 0; mask < 32; mask += 1) {
    const enabledIds = ALL_IDS.filter((_, index) => (mask & (1 << index)) !== 0)
    if (enabledIds.length === 0) continue

    const single = computeWidgetGridLayout(buildInput(enabledIds), { availableHeight: 100000 })
    assert.equal(single.mode, 'single-column')
    assertNoOverlapAndNoHole('single-column', enabledIds, single.slots)

    const twoCol = computeWidgetGridLayout(buildInput(enabledIds), { availableHeight: 1 })
    assert.equal(twoCol.mode, 'two-column')
    assertNoOverlapAndNoHole('two-column', enabledIds, twoCol.slots)
  }
})
