import { describe, expect, it } from 'vitest'
import { BASE_DETERGENTS, BASE_TOOLS, DIRT_SURFACES, DIRT_TYPES, LEAVES_UNDER } from './catalog'
import { simulateBot } from './bot'
import { BLOT_FAST, CleanSession } from './engine'
import { grantsUpTo, LEVELS } from './levels'

const DT = 1 / 30
const levelWith = (d: string) => LEVELS.find((l) => l.patches.some((p) => p.type === d))!
function cellOf(s: CleanSession, d: string): number {
  let best = -1
  for (let i = 0; i < s.amount.length; i++) if (s.amount[i] > 0.3 && s.dirtAt(i) === d && (best < 0 || s.amount[i] > s.amount[best])) best = i
  return best
}
const xy = (s: CleanSession, i: number): [number, number] => [(i % s.w) + 0.5, Math.floor(i / s.w) + 0.5]
const totalOf = (s: CleanSession, d: string) => { let n = 0; for (let i = 0; i < s.amount.length; i++) if (s.amount[i] > 0 && s.dirtAt(i) === d) n += s.amount[i]; return n }

describe('닦는 방법이 다른 오염', () => {
  it('새 오염 5종이 실제 판에 나오고, 그 판은 지급된 기본 도구로 깰 수 있다', () => {
    for (const d of ['crumbs', 'spill', 'sticker', 'crayon']) {
      const lv = levelWith(d)
      expect(lv, d).toBeTruthy()
      const bot = simulateBot(lv)
      expect(bot.stuck, `${d} @${lv.id}`).toBeUndefined()
      expect(bot.passed, `${d} @${lv.id}`).toBe(true)
    }
    // 끈끈이는 스티커 밑에만 깔린다
    expect(LEVELS.some((l) => l.patches.some((p) => p.type === 'glue'))).toBe(false)
    expect(LEVELS.some((l) => l.patches.some((p) => p.type === 'sticker' && p.under === 'glue' && p.underChance === 1))).toBe(true)
    expect(LEAVES_UNDER.spill).toBe('stain')
    // 번호는 뒤에만 붙인다 (저장·격자가 순서를 쓴다)
    expect(DIRT_TYPES.slice(0, 12)).toEqual(['dust', 'hair', 'mud', 'grease', 'stain', 'scale', 'soap', 'mold', 'moss', 'iron', 'tar', 'film'])
  })

  it('부스러기: 걸레로 닦으면 지워지지 않고 밀려나기만 한다 — 청소기는 빨아들인다', () => {
    const lv = levelWith('crumbs')
    const s = new CleanSession(lv, undefined, lv.seed, { mess: false })
    const c = cellOf(s, 'crumbs')
    const [cx, cy] = xy(s, c)
    const before = totalOf(s, 'crumbs')
    const here = s.amount[c]
    const events = []
    for (let k = 0; k < 40; k++) { events.push(...s.scrub(BASE_TOOLS.cloth, cx + k * 0.05, cy, DT)); s.tick(DT) }
    expect(totalOf(s, 'crumbs')).toBeCloseTo(before, 3) // 총량은 그대로
    expect(s.amount[c]).toBeLessThan(here) // 그 자리에서는 밀려났다
    expect(events.some((e) => e.kind === 'noeffect' && e.reason === 'pushed')).toBe(true)
    const s2 = new CleanSession(lv, undefined, lv.seed, { mess: false })
    for (let k = 0; k < 40; k++) { s2.scrub(BASE_TOOLS.vacuum, cx, cy, DT); s2.tick(DT) }
    expect(totalOf(s2, 'crumbs')).toBeLessThan(before - 0.5)
  })

  it('쏟은 음료: 꾹 누르면 흡수되고, 빠르게 문지르면 거의 안 닦이고 번진다. 걷어내면 얼룩이 남는다', () => {
    const lv = levelWith('spill')
    const mk = () => new CleanSession(lv, undefined, lv.seed, { mess: false })
    const s = mk()
    const c = cellOf(s, 'spill')
    const [cx, cy] = xy(s, c)
    const before = totalOf(s, 'spill')
    // 누르기 (제자리)
    let revealed = false
    for (let k = 0; k < 90; k++) { revealed = s.scrub(BASE_TOOLS.cloth, cx, cy, DT).some((e) => e.kind === 'revealed') || revealed; s.tick(DT) }
    const held = before - totalOf(s, 'spill')
    expect(held).toBeGreaterThan(1)
    expect(revealed).toBe(true)
    expect(s.dirtAt(c)).toBe('stain')
    // 문지르기 (같은 자리에서 좌우로 빠르게) vs 누르기 — 첫 접촉(손이 아직 느림) 뒤 5틱 동안 진행률이 오른 양.
    // 예전 검사는 ±2.5칸을 휩쓴 뒤 판 위 '쏟은 음료'가 줄어든 양을 제자리 누르기와 비교했는데(닿는 넓이가 다르다),
    // 번진 양이 복제되던 버그(1.2~1.3)로 총량이 오히려 늘어 그 값이 음수가 되면서 통과했다
    // (실제 진행률은 문지르기 24.8% > 누르기 5.6% 로 뒤집혀 있었다). 같은 0.4배 기준을 같은 자리의 진행률로 잰다
    const gain = (move: (k: number) => number) => {
      const t = mk()
      t.scrub(BASE_TOOLS.cloth, move(0), cy, DT); t.tick(DT)
      const c1 = t.cleanliness
      for (let k = 1; k < 6; k++) { t.scrub(BASE_TOOLS.cloth, move(k), cy, DT); t.tick(DT) }
      return { gain: t.cleanliness - c1, speed: t.strokeSpeed }
    }
    const pressed = gain(() => cx)
    const rubbedHere = gain((k) => cx + (k % 2 ? 0.4 : -0.4))
    expect(pressed.gain).toBeGreaterThan(0)
    expect(rubbedHere.speed).toBeGreaterThan(BLOT_FAST)
    expect(rubbedHere.gain).toBeLessThan(pressed.gain * 0.4)
    // 넓게 휩쓸어도(±2.5칸, 90틱) 꾹 누른 것보다 덜 닦이고, 번졌다는 안내가 나온다
    const r = mk()
    const events = []
    for (let k = 0; k < 90; k++) { const x = cx + Math.sin(k * 0.9) * 2.5; events.push(...r.scrub(BASE_TOOLS.cloth, x, cy, DT)); r.tick(DT) }
    expect(r.strokeSpeed).toBeGreaterThan(BLOT_FAST)
    expect(before - totalOf(r, 'spill')).toBeGreaterThanOrEqual(0) // 문질러서 음료가 늘어나지는 않는다
    expect(r.cleanliness).toBeLessThan(s.cleanliness)
    expect(events.some((e) => e.kind === 'noeffect' && e.reason === 'smeared')).toBe(true)
  })

  // 자체 점검(2026-11-30 운영팀 재현): 빠르게 문질러 번진 양이 원래 칸에서 빠지지 않아 판 위 오염은 늘어나는데
  // 진행률은 닦인 것으로 올라갔다(8판 3초: 오염 150 → 185, 진행률 24.8%). 1.2~1.3
  it('쏟은 음료를 빠르게 문질러 번져도 오염 총량이 늘지 않고, 진행률은 판 위 실제 오염과 맞는다', () => {
    const spillLevels = LEVELS.filter((l) => l.patches.some((p) => p.type === 'spill'))
    expect(spillLevels.length).toBeGreaterThan(5)
    let smearedLevels = 0
    for (const lv of spillLevels) {
      const t = new CleanSession(lv, undefined, lv.seed, { mess: false })
      const board = () => { let n = 0; for (let i = 0; i < t.amount.length; i++) n += t.amount[i] + Math.max(0, t.under[i]); return n }
      const start = board()
      const total0 = t.initialTotal // 판 도중 새로 생기는 오염(떨어지는 물 등)은 initialTotal 에 더해진다 — 그만큼은 늘어도 된다
      const [x0, y0] = xy(t, cellOf(t, 'spill'))
      let smearedOnce = false
      for (let k = 0; k < 180; k++) {
        smearedOnce = t.scrub(BASE_TOOLS.cloth, x0 + Math.sin(k * 0.9) * 2.5, y0, DT).some((e) => e.kind === 'noeffect' && e.reason === 'smeared') || smearedOnce
        t.tick(DT)
        expect(board(), `${lv.id}판 ${k}번째 틱`).toBeLessThanOrEqual(start + (t.initialTotal - total0) + 1e-3)
      }
      if (smearedOnce) smearedLevels++
      expect(1 - board() / t.initialTotal, `${lv.id}판 진행률`).toBeCloseTo(t.cleanliness, 3)
    }
    expect(smearedLevels, '번짐이 실제로 일어난 판 수').toBeGreaterThan(5) // 번질 자리가 막힌 판(96판)은 빼고
  })

  it('스티커: 긁개로 떼면 끈끈이가 남고, 끈끈이는 식용유를 뿌려야 닦인다', () => {
    const lv = levelWith('sticker')
    expect(grantsUpTo(lv.id)).toEqual(expect.arrayContaining(['scraper', 'cookingoil']))
    const s = new CleanSession(lv, undefined, lv.seed, { mess: false })
    const c = cellOf(s, 'sticker')
    const [cx, cy] = xy(s, c)
    for (let k = 0; k < 300 && s.dirtAt(c) === 'sticker'; k++) { s.scrub(BASE_TOOLS.scraper, cx, cy, DT); s.tick(DT) }
    expect(s.dirtAt(c)).toBe('glue')
    const glue = s.amount[c]
    for (let k = 0; k < 60; k++) { s.scrub(BASE_TOOLS.cloth, cx, cy, DT); s.tick(DT) }
    expect(s.amount[c]).toBeCloseTo(glue, 3) // 마른 걸레로는 그대로
    s.spray(BASE_DETERGENTS.cookingoil, cx, cy, 0.3)
    for (let k = 0; k < 300 && s.amount[c] > 0; k++) { s.scrub(BASE_TOOLS.cloth, cx, cy, DT); s.tick(DT) }
    expect(s.amount[c]).toBe(0)
  })

  it('낙서: 베이킹소다를 묻혀야 지워진다', () => {
    const lv = levelWith('crayon')
    expect(grantsUpTo(lv.id)).toContain('bakingsoda')
    const s = new CleanSession(lv, undefined, lv.seed, { mess: false })
    const c = cellOf(s, 'crayon')
    const [cx, cy] = xy(s, c)
    const a = s.amount[c]
    for (let k = 0; k < 60; k++) { s.scrub(BASE_TOOLS.cloth, cx, cy, DT); s.tick(DT) }
    expect(s.amount[c]).toBeCloseTo(a, 3)
    s.spray(BASE_DETERGENTS.bakingsoda, cx, cy, 0.3)
    for (let k = 0; k < 400 && s.dirtAt(c) === 'crayon' && s.amount[c] > 0; k++) { s.scrub(BASE_TOOLS.cloth, cx, cy, DT); s.tick(DT) }
    expect(s.amount[c] === 0 || s.dirtAt(c) !== 'crayon').toBe(true)
  })

  it('새 오염은 놓일 수 있는 표면이 있고, 그 표면마다 기본 도구 레시피가 있다', () => {
    for (const d of ['crumbs', 'spill', 'sticker', 'glue', 'crayon'] as const) expect(DIRT_SURFACES[d].length).toBeGreaterThan(3)
  })
})

describe('겉에 드러난 오염', () => {
  it('surfaceKinds 는 밑에 깔린 층을 빼고 지금 보이는 오염만 돌려준다', async () => {
    const { CleanSession } = await import('./engine')
    const { LEVELS } = await import('./levels')
    const lv = LEVELS.find((l) => l.patches.some((p) => p.under))!
    const s = new CleanSession(lv)
    const top = new Set<string>()
    s.amount.forEach((a, i) => a > 0 && top.add(s.dirtAt(i)))
    expect(new Set(s.surfaceKinds)).toEqual(top)
    expect(s.surfaceKinds.length).toBeLessThanOrEqual(s.dirtKinds.length)
  })
})
