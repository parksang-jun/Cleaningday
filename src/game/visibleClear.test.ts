// 회귀 방지 — '보이는 오염(농도 CLEAR_BELOW 이상)을 다 닦았는데 통과가 안 되는' 순간이 없어야 한다.
// 사용자 제보 '닦아야 할 곳이 안 닦인다'(4회)의 원인 계열: 화면에 안 그려지는 옅은 찌꺼기가 통과를 막는 것.
// 11-27 측정 96판 중 0판 — 이 상태를 테스트로 고정한다.
import { describe, expect, it } from 'vitest'
import { simulateBot } from './bot'
import { CLEAR_BELOW, CleanSession } from './engine'
import { LEVELS } from './levels'

/** 보이는 오염이 하나도 없는데(러시는 더 생길 것도 없는데) 통과가 아니면 그 상태 설명, 아니면 null */
function blockedByInvisible(s: CleanSession): string | null {
  if (s.passed || s.pendingSpawns > 0) return null
  let faint = 0
  let hidden = 0
  for (let i = 0; i < s.amount.length; i++) {
    if (s.amount[i] >= CLEAR_BELOW) return null
    faint += s.amount[i]
    hidden += s.under[i]
  }
  return `t=${s.time.toFixed(1)}s cleanliness ${(s.cleanliness * 100).toFixed(1)}% faint ${faint.toFixed(3)} under ${hidden.toFixed(3)}`
}

describe('visible dirt clears the stage', () => {
  it('the check catches faint residue that blocks a pass', () => {
    const s = new CleanSession(LEVELS[0], undefined, LEVELS[0].seed, { mess: false })
    for (let i = 0; i < s.amount.length; i++) if (s.amount[i] > 0) s.amount[i] = CLEAR_BELOW * 0.9
    s.under.fill(0)
    // 내부 합계는 그대로라 통과가 아님 → 걸려야 한다
    expect(s.passed).toBe(false)
    expect(blockedByInvisible(s)).not.toBeNull()
  })

  it('all 96 stages: whenever no visible dirt is left, the stage is already passed (basic gear, with re-soiling)', () => {
    const bad: string[] = []
    let seen = 0
    for (const lv of LEVELS) {
      let first: string | null = null
      const r = simulateBot(lv, 900, undefined, {
        observe: (s) => {
          seen++
          if (!first) first = blockedByInvisible(s)
        },
      })
      if (first) bad.push(`level ${lv.id}: ${first}`)
      expect(r.passed, `level ${lv.id} clearable`).toBe(true)
    }
    expect(seen, 'observer actually ran').toBeGreaterThan(LEVELS.length * 10)
    expect(bad, bad.join('\n')).toEqual([])
  }, 180_000)
})
