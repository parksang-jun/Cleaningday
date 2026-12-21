import { describe, expect, it } from 'vitest';
import { LIFT_BELOW, SKIP_BELOW, SPRAY_MOVES, rubbedOut, shouldLift, touchPlan, worthRubbing } from '../scripts/ad-touch.mjs';
import { BASE_DETERGENTS, BASE_TOOLS } from './game/catalog';
import { CleanSession } from './game/engine';
import { LEVELS } from './game/levels';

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

// 백로그 ②·⑥(광고팀 11-26 · 12-17): 녹화가 느려 끝까지 닦이는 판이 적고, 76·81·82·90·57·60판은 28초에 0~1%.
// 원인(12-21 재현): 닦는 동안 오염이 계속 더해지는 판인데, 녹화는 세제를 뿌리는 데 자리마다 네 번씩 끊어 가며
// (그때마다 남은 양을 물어보고) 시간을 다 썼다 — 76판 타르 21곳에 28초, 그사이 더해진 흙이 닦은 만큼.
describe('홍보 영상 녹화: 세제는 짧게 한 번, 다 닦이면 다음 자리로', () => {
  it('세제를 뿌릴 때는 끊어 뿌리지 않는다 — 섞인 자리·조심 모드여도', () => {
    expect(touchPlan({ spray: true, mixed: true, careful: true, dwell: 4 })).toEqual({ tap: false, moves: SPRAY_MOVES });
    expect(touchPlan({ spray: true, mixed: false, careful: false, dwell: 4 })).toEqual({ tap: false, moves: SPRAY_MOVES });
    expect(SPRAY_MOVES).toBeLessThan(4); // 고치기 전: 자리마다 4번
  });

  it('도구로 문지를 때는 그대로 — 섞인 자리는 조심 모드에서만 끊어 문지른다', () => {
    expect(touchPlan({ mixed: true, careful: true, dwell: 9 })).toEqual({ tap: true, moves: 9 });
    expect(touchPlan({ mixed: true, careful: false, dwell: 9 })).toEqual({ tap: false, moves: 9 });
    expect(touchPlan({ mixed: false, careful: true, dwell: 5 })).toEqual({ tap: false, moves: 5 });
  });

  it('닦을 것이 다 없어지면 남은 바퀴를 채우지 않는다', () => {
    expect(rubbedOut({ own: 0, other: 0 })).toBe(true);
    expect(rubbedOut({ own: 0, other: 7 })).toBe(true);
    expect(rubbedOut({ own: 0.02, other: 0 })).toBe(false);
  });

  // 짧게 뿌려도 되는 근거 — 게임 규칙이 바뀌어 오래 뿌려야 하게 되면 여기서 먼저 알게 된다
  it('세제는 한 프레임만 닿아도 그 둘레가 불려진다 (세제 전부)', () => {
    for (const det of Object.values(BASE_DETERGENTS)) {
      const s = new CleanSession(LEVELS[0]);
      const cx = Math.floor(s.w / 2) + 0.5;
      const cy = Math.floor(s.h / 2) + 0.5;
      s.spray(det, cx, cy, 1 / 60);
      const at = (dx: number) => s.activeSoak(Math.floor(cy) * s.w + Math.floor(cx) + dx);
      expect(at(0)?.id, det.id).toBe(det.id);
      expect(at(Math.floor(det.radius) - 1)?.id, det.id).toBe(det.id);
      s.tick(5); // 문지르러 올 때까지 마르지 않는다
      expect(at(0)?.id, det.id).toBe(det.id);
    }
  });

  it('76판 타르: 타르 제거제를 한 프레임 뿌리고 걸레로 문지르면 닦인다 (안 뿌리면 안 닦인다)', () => {
    const lv = LEVELS.find((l) => l.id === 76)!;
    const spot = (s: CleanSession) => {
      let best = -1;
      for (let i = 0; i < s.amount.length; i++) if (s.dirtAt(i) === 'tar' && s.amount[i] > (best < 0 ? 0 : s.amount[best])) best = i;
      return best;
    };
    const dry = new CleanSession(lv);
    const i = spot(dry);
    expect(i).toBeGreaterThanOrEqual(0);
    const [cx, cy] = [(i % dry.w) + 0.5, Math.floor(i / dry.w) + 0.5];
    const before = dry.amount[i];
    dry.scrub(BASE_TOOLS.cloth, cx, cy, 0.5);
    expect(dry.amount[i]).toBe(before);
    const wet = new CleanSession(lv);
    wet.spray(BASE_DETERGENTS.tarremover, cx, cy, 1 / 60);
    wet.scrub(BASE_TOOLS.cloth, cx, cy, 0.5);
    expect(wet.amount[i]).toBeLessThan(before);
  });
});
