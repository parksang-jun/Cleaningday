// 홍보 영상 녹화가 문지를 자리(window.__sparkle.plan 의 점)는 그 오염이 실제로 묻은 자리여야 한다.
// 근거: 광고팀 11-26 · 12-03 · 12-10 — 녹화본에 빨간 X('효과 없음')가 찍힘. 굵은 칸 한가운데를 주던 탓에
// 그 자리에 다른 오염만 있으면 엉뚱한 도구로 문질렀다(19판 거울: 먼지 점이 지문 위에 찍힘).
import { describe, expect, it } from 'vitest'
import { CleanSession } from './engine'
import { LEVELS } from './levels'
import { planPoints } from './planPoints'

const cellAt = (s: CleanSession, [x, y]: [number, number]) => Math.min(s.h - 1, Math.floor(y * s.h)) * s.w + Math.min(s.w - 1, Math.floor(x * s.w))

describe('녹화가 문지를 자리', () => {
  it('96판 모두: 점마다 바로 그 오염이 묻어 있다', () => {
    for (const lv of LEVELS) {
      const s = new CleanSession(lv)
      const groups = planPoints(s)
      expect(groups.length, `${lv.id}판`).toBeGreaterThan(0)
      for (const g of groups) {
        for (const pt of g.points) {
          const i = cellAt(s, pt)
          expect(s.amount[i], `${lv.id}판 ${g.dirt} (${pt})`).toBeGreaterThan(0)
          expect(s.dirtAt(i), `${lv.id}판 ${g.dirt} (${pt})`).toBe(g.dirt)
          expect(s.surfaceAt(i)).toBe(g.surface)
        }
      }
    }
  })

  it('굵은 칸 한가운데였다면 19판(거울)에서는 다른 오염 위에 찍혔다 — 고치기 전 동작', () => {
    const s = new CleanSession(LEVELS[18])
    const cols = 9
    const rows = Math.round((cols * s.h) / s.w)
    let off = 0
    for (const g of planPoints(s)) {
      for (const [x, y] of g.points) {
        const center: [number, number] = [(Math.floor(x * cols) + 0.5) / cols, (Math.floor(y * rows) + 0.5) / rows]
        const i = cellAt(s, center)
        if (!(s.amount[i] > 0 && s.dirtAt(i) === g.dirt)) off++
      }
    }
    expect(off).toBeGreaterThan(0)
  })

  it('굵은 칸마다 점은 하나, 그 칸에서 가장 진한 자리', () => {
    const s = new CleanSession(LEVELS[0])
    const cols = 9
    const rows = Math.round((cols * s.h) / s.w)
    const coarse = (i: number) => Math.min(rows - 1, Math.floor((Math.floor(i / s.w) / s.h) * rows)) * cols + Math.min(cols - 1, Math.floor(((i % s.w) / s.w) * cols))
    for (const g of planPoints(s)) {
      const seen = new Set<number>()
      for (const pt of g.points) {
        const c = coarse(cellAt(s, pt))
        expect(seen.has(c)).toBe(false)
        seen.add(c)
        const best = s.amount[cellAt(s, pt)]
        for (let i = 0; i < s.amount.length; i++) {
          if (coarse(i) === c && s.amount[i] > 0 && s.dirtAt(i) === g.dirt && s.surfaceAt(i) === g.surface) expect(s.amount[i]).toBeLessThanOrEqual(best)
        }
      }
    }
  })

  it('다 닦인 오염은 점을 내지 않는다', () => {
    const s = new CleanSession(LEVELS[0])
    for (let i = 0; i < s.amount.length; i++) s.amount[i] = 0
    expect(planPoints(s)).toEqual([])
  })
})
