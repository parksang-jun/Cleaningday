// '이 기기는 테스트 광고만' 표시는 진행 초기화로 풀리면 안 된다 — 조용히 풀리면 운영자 기기가 다시 실제 광고를 받는다.
import { describe, expect, it } from 'vitest';
import { getStore, resetStore } from './storage';

describe('진행 초기화와 테스트 광고 표시', () => {
  it('표시가 없던 기기는 초기화 뒤에도 없다', () => {
    getStore().coins = 99;
    resetStore();
    expect(getStore().coins).toBe(0);
    expect(getStore().settings.adTestDevice).toBeUndefined();
  });

  it('표시를 켠 기기는 초기화해도 켜진 채로 남는다 (다른 진행은 지워진다)', () => {
    getStore().settings.adTestDevice = true;
    getStore().coins = 99;
    getStore().progress.unlocked = 30;
    resetStore();
    expect(getStore().coins).toBe(0);
    expect(getStore().progress.unlocked).toBe(1);
    expect(getStore().settings.adTestDevice).toBe(true);
  });
});
