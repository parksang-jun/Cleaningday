// 판 입장료와 별 보상 (운영자 결정 2026-12-06)
//  · 한 판을 시작할 때마다 ENTRY_COINS 코인. 조작을 익히는 앞쪽 판(FREE_UNTIL 까지)은 무료.
//  · 판을 깨면 별 하나에 STAR_COINS 코인 — 별 3개면 입장료와 같아 "다음 판이 공짜".
//    (예전: (20+별×10)×단계 + 고비 판 배수·연승·콤보·광택 보너스. 지금은 별 수만 본다.)
//  · 장비 대여(40)·별 3개 재도전(60)은 값에 입장료가 들어 있어 따로 받지 않는다.
import { LIMIT_FROM } from './game/levels';
import type { Store } from './storage';

export const ENTRY_COINS = 30;
export const STAR_COINS = 10;
/** 이 판까지는 입장료가 없다 (제한시간이 없는 연습 판) */
export const FREE_UNTIL = LIMIT_FROM - 1;

/** 자동 검사(e2e)에서 입장료를 끄는 표시 — 판을 수백 번 여는 검사가 코인 때문에 멈추지 않게 한다 */
export const FREE_ENTRY_KEY = 'sparkle.e2e.freeEntry';
function testFree(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FREE_ENTRY_KEY) === '1';
  } catch {
    return false;
  }
}

/** 이 판을 시작하는 데 드는 코인 */
export function entryFee(levelId: number): number {
  if (levelId <= FREE_UNTIL || testFree()) return 0;
  return ENTRY_COINS;
}

/** 입장료를 낸다. 모자라면 아무것도 바꾸지 않고 false */
export function payEntry(st: Pick<Store, 'coins'>, levelId: number): boolean {
  const fee = entryFee(levelId);
  if (st.coins < fee) return false;
  st.coins -= fee;
  return true;
}

/** 판을 깼을 때 받는 코인 */
export function stageReward(stars: number): number {
  return Math.max(0, Math.min(3, Math.floor(stars))) * STAR_COINS;
}
