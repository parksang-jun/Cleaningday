import { describe, expect, it } from 'vitest';
import { ENTRY_COINS, entryFee, FREE_UNTIL, payEntry, stageReward } from './stageFee';

describe('판 입장료 · 별 보상 (운영자 결정 2026-12-06)', () => {
  it('별 하나에 10코인 — 1개 10, 2개 20, 3개 30', () => {
    expect([1, 2, 3].map(stageReward)).toEqual([10, 20, 30]);
    expect(stageReward(0)).toBe(0);
    expect(stageReward(5)).toBe(30);
  });

  it('별 3개를 받으면 다음 판 입장료와 같다', () => {
    expect(stageReward(3)).toBe(ENTRY_COINS);
    expect(ENTRY_COINS).toBe(30);
  });

  it('연습 판은 무료이고 그 뒤로는 판마다 30코인', () => {
    for (let id = 1; id <= FREE_UNTIL; id++) expect(entryFee(id)).toBe(0);
    expect(entryFee(FREE_UNTIL + 1)).toBe(30);
    expect(entryFee(96)).toBe(30);
  });

  it('코인이 모자라면 시작하지 못하고 코인도 줄지 않는다', () => {
    const poor = { coins: 29 };
    expect(payEntry(poor, 10)).toBe(false);
    expect(poor.coins).toBe(29);
    const ok = { coins: 30 };
    expect(payEntry(ok, 10)).toBe(true);
    expect(ok.coins).toBe(0);
    const tutorial = { coins: 0 };
    expect(payEntry(tutorial, 1)).toBe(true);
  });
});
