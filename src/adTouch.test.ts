import { describe, expect, it } from 'vitest';
import { LIFT_BELOW, SKIP_BELOW, shouldLift, worthRubbing } from '../scripts/ad-touch.mjs';

// 홍보 영상 녹화(scripts/ad-clip.mjs)가 헛손질을 하지 않는가.
// 백로그(광고팀 11-26 · 12-03 · 12-10): 녹화본에 빨간 X('효과 없음')가 찍힘 — 닦으려던 오염이 먼저 없어진 자리를 계속 문질러서.
describe('홍보 영상 녹화: 문지를 자리와 손 떼기', () => {
  it('이미 닦인 자리는 가지 않는다', () => {
    expect(worthRubbing({ own: 0, other: 0 })).toBe(false);
    expect(worthRubbing({ own: 0, other: 12 })).toBe(false);
    expect(worthRubbing({ own: 0, other: 12 }, false)).toBe(false);
  });

  it('다른 오염이 없으면 조금 남은 것도 닦는다 (X 가 뜰 일이 없다)', () => {
    expect(worthRubbing({ own: 0.05, other: 0 })).toBe(true);
    expect(shouldLift({ own: 0.01, other: 0 })).toBe(false);
  });

  it('다른 오염이 섞인 자리는 닦을 것이 넉넉할 때만 간다', () => {
    expect(worthRubbing({ own: SKIP_BELOW, other: 5 })).toBe(true);
    expect(worthRubbing({ own: SKIP_BELOW - 0.01, other: 5 })).toBe(false);
  });

  it('섞인 자리에서 거의 다 닦이면 손을 뗀다', () => {
    expect(shouldLift({ own: LIFT_BELOW, other: 5 })).toBe(false);
    expect(shouldLift({ own: LIFT_BELOW - 0.01, other: 5 })).toBe(true);
  });

  it('갈 때의 기준이 뗄 때의 기준보다 높다 — 가자마자 떼지 않는다', () => {
    expect(SKIP_BELOW).toBeGreaterThan(LIFT_BELOW);
  });

  it('조심 모드를 끄면(한 바퀴를 돌아도 안 줄 때) 남은 것을 끝까지 닦는다 — 판을 끝내는 쪽이 먼저', () => {
    expect(worthRubbing({ own: 0.05, other: 5 }, false)).toBe(true);
    expect(shouldLift({ own: 0.01, other: 5 }, false)).toBe(false);
  });
});
