// 코인 경제 — 코인을 "쓸 곳"과 광고로 "채울 곳"을 한 군데서 정의한다.
//  (2026-12-06 운영자 결정) 판 시작 30코인 · 클리어 보상 별×10 · 친구 추천 한 번에 20코인(제한 없음) — stageFee.ts · invite.ts
//  가격도 새 수입에 맞춰 내렸다(운영자 승인 2026-12-06, 대략 예전의 1/3~1/4): 부스터 20~40 · 이어하기 30 · 힌트 10 · 건너뛰기 90 · 프로 장비 100~300 · 강화 30~250 · 광고 제거 100/400/1200 · 광고 보상 30
//  벌기: 판 클리어(별×10) · 결과 화면 광고로 2배 · 상점 "광고 보고 +80"(하루 5회) · 매일 첫 접속 보너스(연속 접속 가산)
//  쓰기: 부스터(판 안에서 바로 체감되는 소모품) · 실패 화면 코인 이어하기 · 수첩 힌트(30) · 프로 장비(400~1200, 영구)
//  광고 접점: 부스터는 코인이 모자라면 "광고 보고 1개"(하루 3회) — 코인이 부족한 순간이 곧 광고를 보는 순간이다.
import { attendanceReward, COMEBACK_AFTER_DAYS, COMEBACK_COINS, daysBetween } from './retention';
import type { Store } from './storage';

export type BoosterId = 'time' | 'bomb' | 'scan' | 'shield';

export interface BoosterDef {
  id: BoosterId;
  icon: string;
  /** 코인 가격 */
  cost: number;
  /** 효과 수치 — time: 초, bomb: 남은 오염 비율, scan: 초, shield: 재오염 차단 초 */
  amount: number;
}

export const BOOSTERS: Record<BoosterId, BoosterDef> = {
  time: { id: 'time', icon: '⏱', cost: 20, amount: 20 },
  bomb: { id: 'bomb', icon: '🫧', cost: 40, amount: 0.2 },
  scan: { id: 'scan', icon: '🔎', cost: 20, amount: 12 },
  shield: { id: 'shield', icon: '🛡', cost: 30, amount: 25 },
};
export const BOOSTER_IDS: BoosterId[] = ['time', 'bomb', 'scan', 'shield'];

/** 상점 "광고 보고 코인 받기" */
export const AD_COINS = 30;
export const AD_COINS_PER_DAY = 5;
/** 부스터 "광고 보고 1개 받기" 하루 한도 */
export const AD_BOOSTERS_PER_DAY = 3;
/** 판 사이 전면 광고 한 번을 코인으로 건너뛰기 */
export const AD_SKIP_COINS = 40;
/** 실패 화면: 코인으로 이어하기 (+time 부스터만큼) */
export const CONTINUE_COINS = 30;

export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 오늘 날짜의 일일 카운터 — 날짜가 바뀌면 0 부터 */
export function daily(st: Store, today = todayKey()) {
  if (st.daily.day !== today) {
    st.daily.day = today;
    st.daily.adCoins = 0;
    st.daily.adBoosters = 0;
  }
  return st.daily;
}

/**
 * 매일 첫 접속 보너스 = 출석 달력(retention.ATTENDANCE): 7일 주기로 30→200코인, 3·5·7일째는 부스터도.
 * 하루 빠지면 1일째부터. 3일 이상 쉬었다 돌아오면 복귀 보너스가 한 번 더 붙는다. 이미 받았으면 null
 */
export function claimDailyBonus(st: Store, now = new Date()): { coins: number; streak: number; booster?: BoosterId; comeback?: boolean } | null {
  const today = todayKey(now);
  if (st.daily.bonusDay === today) return null;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const streak = st.daily.bonusDay === todayKey(y) ? Math.min(st.daily.streak + 1, 9999) : 1;
  const reward = attendanceReward(streak);
  const comeback = Boolean(st.daily.bonusDay) && daysBetween(st.daily.bonusDay, today) >= COMEBACK_AFTER_DAYS;
  const coins = reward.coins + (comeback ? COMEBACK_COINS : 0);
  st.daily.bonusDay = today;
  st.daily.streak = streak;
  st.coins += coins;
  if (reward.booster) st.boosters[reward.booster]++;
  return { coins, streak, ...(reward.booster ? { booster: reward.booster } : {}), ...(comeback ? { comeback } : {}) };
}

export function adCoinsLeft(st: Store): number {
  return Math.max(0, AD_COINS_PER_DAY - daily(st).adCoins);
}
export function adBoostersLeft(st: Store): number {
  return Math.max(0, AD_BOOSTERS_PER_DAY - daily(st).adBoosters);
}

/** 코인으로 사는 광고 제거 이용권 — 전면 광고와 저절로 뜨는 쇼호스트 광고를 끈다 (보상형 광고는 원할 때만 보는 것이라 그대로) */
export interface AdFreePass {
  id: 'day' | 'week' | 'month';
  hours: number;
  cost: number;
}
export const AD_FREE_PASSES: AdFreePass[] = [
  { id: 'day', hours: 24, cost: 100 },
  { id: 'week', hours: 24 * 7, cost: 400 },
  { id: 'month', hours: 24 * 30, cost: 1200 },
];
export function adFree(st: Store, now = Date.now()): boolean {
  return (st.ads.adFreeUntil ?? 0) > now;
}
/** 이용권 구매: 남은 기간 위에 더해진다. 코인이 모자라면 false */
export function buyAdFree(st: Store, id: AdFreePass['id'], now = Date.now()): boolean {
  const pass = AD_FREE_PASSES.find((p) => p.id === id);
  if (!pass || st.coins < pass.cost) return false;
  st.coins -= pass.cost;
  st.ads.adFreeUntil = Math.max(st.ads.adFreeUntil ?? 0, now) + pass.hours * 3_600_000;
  return true;
}
