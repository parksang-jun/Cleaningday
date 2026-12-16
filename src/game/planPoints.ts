// 홍보 영상 녹화(scripts/ad-clip.mjs)가 "어디를 문지를지" 고르는 점 — window.__sparkle.plan() 이 쓴다. 게임 규칙과는 무관
import type { DirtType, SurfaceType } from './catalog'

export interface PlanGroup {
  dirt: DirtType
  surface: SurfaceType
  /** 문지를 자리(0~1, 화면 비율). 굵은 칸마다 하나 — 그 칸에서 이 오염이 가장 진한 자리 */
  points: [number, number][]
}

interface Grid {
  readonly w: number
  readonly h: number
  readonly amount: ArrayLike<number>
  dirtAt(i: number): DirtType
  surfaceAt(i: number): SurfaceType
}

/**
 * 남은 오염을 (오염 × 표면)으로 묶고, 화면을 굵은 칸(가로 cols 칸)으로 나눠 칸마다 문지를 점 하나를 낸다.
 * 점은 굵은 칸의 한가운데가 아니라 **그 오염이 실제로 가장 진하게 묻은 자리**다.
 * 한가운데를 주면 그 자리에 다른 오염만 있을 때 녹화가 엉뚱한 도구로 문질러 '효과 없음'(빨간 X)이 영상에 찍혔다.
 */
export function planPoints(s: Grid, cols = 9, minAmount = 0.4): PlanGroup[] {
  const rows = Math.max(1, Math.round((cols * s.h) / s.w))
  const groups = new Map<string, { dirt: DirtType; surface: SurfaceType; cells: Map<number, { sum: number; best: number }> }>()
  for (let i = 0; i < s.amount.length; i++) {
    const a = s.amount[i]
    if (a <= 0) continue
    const dirt = s.dirtAt(i)
    const surface = s.surfaceAt(i)
    const k = `${dirt}|${surface}`
    const gr = groups.get(k) ?? { dirt, surface, cells: new Map() }
    groups.set(k, gr)
    const c = Math.min(rows - 1, Math.floor((Math.floor(i / s.w) / s.h) * rows)) * cols + Math.min(cols - 1, Math.floor(((i % s.w) / s.w) * cols))
    const cell = gr.cells.get(c)
    if (!cell) gr.cells.set(c, { sum: a, best: i })
    else {
      cell.sum += a
      if (a > s.amount[cell.best]) cell.best = i
    }
  }
  const out: PlanGroup[] = []
  for (const gr of groups.values()) {
    const points = [...gr.cells.values()].filter((c) => c.sum > minAmount).map((c) => [((c.best % s.w) + 0.5) / s.w, (Math.floor(c.best / s.w) + 0.5) / s.h] as [number, number])
    if (points.length) out.push({ dirt: gr.dirt, surface: gr.surface, points })
  }
  return out
}
