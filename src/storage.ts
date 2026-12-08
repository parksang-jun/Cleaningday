// 영구 저장: Capacitor Preferences(네이티브) + localStorage(웹) 공용 래퍼. 동기 캐시로 즉시 읽기.
import { Preferences } from '@capacitor/preferences';
import { Capacitor } from '@capacitor/core';
import type { SponsorProduct } from './game/sponsor';
import type { MissionState } from './retention';
import { restorePendingNewItems } from './game/newItems';

export interface Settings {
  sound: boolean;
  music: boolean;
  haptics: boolean;
  /** AI 쇼호스트 음성(TTS) */
  hostVoice: boolean;
  lang: 'auto' | 'ko' | 'en' | 'ja';
  /** 3D 보기 (항상 켜짐 — 호환용) */
  view3d: boolean;
  /** 3D 보기 실험 기능 (UI 에 없음 — 기본은 2D) */
  use3d?: boolean;
  /** 첫 판 조작 안내를 끝까지 봤거나 건너뜀 */
  tourDone?: boolean;
  /** 테스트용: 조작 안내 끔 (UI 에 없음) */
  tourOff?: boolean;
  /** 복귀 알림(앱 전용): 켬/끔, 권한을 이미 물어봤나 */
  notify?: boolean;
  notifyAsked?: boolean;
  /** 운영자·테스터 기기: 실제 광고 대신 구글 테스트 광고만 받는다 (설정 > 문제 진단에서 진단 글을 5번 눌러 켠다). 무효 클릭 방지 */
  adTestDevice?: boolean;
}

/** 쇼호스트 전역 설정 (운영자 모드에서 편집) */
export interface HostConfig {
  enabled: boolean;
  name: string;
  /** 판 시작 소개: 같은 제품 재노출 간격(분) */
  introCooldownMin: number;
  /** 판 시작 소개를 시작할 스테이지 */
  introFromStage: number;
  /** 막혔을 때(틀린 시도 N회) 등장 */
  struggleAfterTries: number;
  /** 결과 화면(매 판 끝)에서 이번 판에 쓴 제품을 소개 */
  result: boolean;
  /** 실제 판매 제품(제휴 추천) 소개 — 유료 광고주가 없는 자리에 쇼호스트가 실제 제품을 소개한다 */
  affiliate: boolean;
  /** 실사 쇼호스트 사진 (https URL 또는 작은 data URL) — 없으면 내장 초상 */
  photo?: string;
}

/** 운영 데이터 — 광고 제품 관리·쇼호스트·집계 (실서비스에선 원격 설정 JSON 으로 교체) */
export interface Ops {
  /** 운영자가 추가한 광고 제품 */
  sponsors: SponsorProduct[];
  /** 내장(샘플) 제품에 대한 덮어쓰기 (status·placements·hostLines 등) */
  overrides: Record<string, Partial<SponsorProduct>>;
  host: HostConfig;
  /** 이벤트 집계 "이벤트|제품|위치" → 횟수 */
  counters: Record<string, number>;
  /** 제품별 마지막 쇼호스트 노출 시각(ms) */
  /** 제품별 마지막 쇼호스트 노출(모든 위치) — 결과 화면 돌아가며 노출용 */
  lastHostAt: Record<string, number>;
  /** 제품별 마지막 '판 시작 소개' — 소개 재노출 간격용 (결과 화면 노출은 소개를 막지 않는다) */
  lastIntroAt: Record<string, number>;
  /** 관리자 테스트 플레이: 모든 판 열기 (진행 저장은 건드리지 않음, 관리자 모드가 켜진 빌드에서만 효력) */
  testUnlock: boolean;
}

export interface AdState {
  lastInterstitialAt: number;
  gamesSinceInterstitial: number;
  /** 코인으로 산 광고 제거 이용권 만료 시각(ms) */
  adFreeUntil: number;
}

export interface Stats {
  gamesPlayed: number; // 플레이한 스테이지 수 (광고 정책용)
  totalCleanedCells: number;
  /** 잔존 측정: 처음 실행한 날·마지막 접속일(YYYY-MM-DD)·접속한 날 수 */
  firstDay?: string;
  lastDay?: string;
  daysPlayed?: number;
}

export interface Progress {
  unlocked: number; // 열린 최고 스테이지
  stars: Record<string, number>; // levelId -> 최고 별
  bestTime: Record<string, number>;
  /** 연속으로 깬 판 수 — 실패하면 0 (연승 보너스) */
  winStreak?: number;
}

export interface Store {
  settings: Settings;
  stats: Stats;
  ads: AdState;
  progress: Progress;
  coins: number;
  /** 부스터 보유 개수 (economy.ts) */
  boosters: { time: number; bomb: number; scan: number; shield: number };
  /** 일일 카운터: 광고 코인·광고 부스터 횟수, 접속 보너스 */
  daily: { day: string; adCoins: number; adBoosters: number; bonusDay: string; streak: number; missions?: MissionState | null };
  owned: string[]; // 보유 아이템 id
  /** 받았지만 아직 '새 아이템' 알림을 못 띄운 아이템 — 도구 칸에 처음 나오는 판에서 알린다(game/newItems.ts) */
  pendingNewItems?: string[];
  /** 판별 연속 실패 횟수 — 여러 번 막히면 실패 화면에 요령을 보여 준다. 깨면 지운다 */
  failRuns?: Record<number, number>;
  /** 스토어 평가 요청 기록 (review.ts) */
  review?: { last: number; count: number };
  /** 친구 추천 (invite.ts): 내 초대 코드 · 입력한 친구 코드 · 공유 보너스를 받은 날 */
  invite?: { code: string; redeemed?: string; shareDay?: string; confirmed?: string[]; confirmedAt?: number };
  /** 아이템 강화 단계 (upgrades.ts) — 없으면 Lv1 */
  upgrades: Record<string, number>;
  journal: string[]; // 발견한 조합 키 "dirt|tool|cleaner" (recipeKey)
  ops: Ops;
}

const KEY = 'sparkle-clean-v1';

export const DEFAULT_HOST: HostConfig = { enabled: true, name: '뽀득이', introCooldownMin: 8, introFromStage: 2, struggleAfterTries: 2, result: true, affiliate: true };

const DEFAULTS: Store = {
  settings: { sound: true, music: true, haptics: true, hostVoice: false, lang: 'auto', view3d: true },
  stats: { gamesPlayed: 0, totalCleanedCells: 0 },
  ads: { lastInterstitialAt: 0, gamesSinceInterstitial: 0, adFreeUntil: 0 },
  progress: { unlocked: 1, stars: {}, bestTime: {} },
  coins: 0,
  boosters: { time: 0, bomb: 0, scan: 0, shield: 0 },
  daily: { day: '', adCoins: 0, adBoosters: 0, bonusDay: '', streak: 0 },
  owned: [],
  upgrades: {},
  journal: [],
  ops: { sponsors: [], overrides: {}, host: { ...DEFAULT_HOST }, counters: {}, lastHostAt: {}, lastIntroAt: {}, testUnlock: false },
};

let cache: Store = structuredClone(DEFAULTS);
let writeTimer: ReturnType<typeof setTimeout> | null = null;

async function readRaw(): Promise<string | null> {
  if (Capacitor.isNativePlatform()) return (await Preferences.get({ key: KEY })).value;
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

async function writeRaw(value: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Preferences.set({ key: KEY, value });
    return;
  }
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* 저장 실패 무시 */
  }
}

export async function loadStore(): Promise<Store> {
  const raw = await readRaw();
  if (raw) {
    try {
      const p = JSON.parse(raw) as Partial<Store>;
      cache = {
        settings: { ...DEFAULTS.settings, ...p.settings },
        stats: { ...DEFAULTS.stats, ...p.stats },
        ads: { ...DEFAULTS.ads, ...p.ads },
        progress: { ...DEFAULTS.progress, ...p.progress, stars: { ...(p.progress?.stars ?? {}) }, bestTime: { ...(p.progress?.bestTime ?? {}) } },
        coins: typeof p.coins === 'number' ? p.coins : 0,
        boosters: { ...DEFAULTS.boosters, ...(p.boosters ?? {}) },
        daily: { ...DEFAULTS.daily, ...(p.daily ?? {}) },
        owned: Array.isArray(p.owned) ? p.owned : [],
        pendingNewItems: restorePendingNewItems(p.pendingNewItems, Array.isArray(p.owned) ? p.owned : []),
        upgrades: p.upgrades && typeof p.upgrades === 'object' ? { ...p.upgrades } : {},
        failRuns: p.failRuns && typeof p.failRuns === 'object' ? { ...p.failRuns } : {},
        review: p.review && typeof p.review.last === 'number' ? { last: p.review.last, count: Number(p.review.count) || 1 } : undefined,
        invite: p.invite && typeof p.invite.code === 'string' ? { code: p.invite.code, ...(typeof p.invite.redeemed === 'string' ? { redeemed: p.invite.redeemed } : {}), ...(typeof p.invite.shareDay === 'string' ? { shareDay: p.invite.shareDay } : {}), ...(typeof p.invite.confirmedAt === 'number' ? { confirmedAt: p.invite.confirmedAt } : {}), ...(Array.isArray(p.invite.confirmed) ? { confirmed: p.invite.confirmed.filter((x: unknown) => typeof x === 'string').slice(-500) } : {}) } : undefined,
        journal: Array.isArray(p.journal) ? p.journal : [],
        ops: {
          sponsors: Array.isArray(p.ops?.sponsors) ? p.ops!.sponsors : [],
          overrides: { ...(p.ops?.overrides ?? {}) },
          host: { ...DEFAULT_HOST, ...(p.ops?.host ?? {}) },
          counters: { ...(p.ops?.counters ?? {}) },
          lastHostAt: { ...(p.ops?.lastHostAt ?? {}) },
          lastIntroAt: { ...(p.ops?.lastIntroAt ?? {}) },
          testUnlock: Boolean(p.ops?.testUnlock),
        },
      };
    } catch {
      cache = structuredClone(DEFAULTS);
    }
  }
  return cache;
}

export function getStore(): Store {
  return cache;
}

export function persist(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    void writeRaw(JSON.stringify(cache));
  }, 150);
}

export function resetStore(): void {
  // 진행을 지워도 '테스트 광고만' 표시는 남긴다 — 조용히 풀리면 운영자 기기가 다시 실제 광고를 받는다
  const adTestDevice = cache.settings.adTestDevice;
  cache = structuredClone(DEFAULTS);
  if (adTestDevice) cache.settings.adTestDevice = true;
  persist();
}
