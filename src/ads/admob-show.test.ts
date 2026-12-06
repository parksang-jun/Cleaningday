import { beforeEach, describe, expect, it, vi } from 'vitest';

// iOS 플러그인을 흉내 낸다: 보상형 show 호출은 "보상을 받았을 때만" 끝나고, 중간에 닫으면 영영 돌아오지 않는다.
const listeners = new Map<string, Set<() => void>>();
const emit = (name: string) => listeners.get(name)?.forEach((fn) => fn());
let loadOk = true;
let loads = 0;
/** 광고가 뜬 뒤 사용자가 하는 일 */
let viewer: 'finish' | 'close-early' | 'never-shows' = 'finish';

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'ios' } }));
vi.mock('../analytics', () => ({ track: () => {} }));
vi.mock('@capacitor-community/admob', () => ({
  AdmobConsentStatus: { REQUIRED: 'REQUIRED', OBTAINED: 'OBTAINED', NOT_REQUIRED: 'NOT_REQUIRED', UNKNOWN: 'UNKNOWN' },
  BannerAdPluginEvents: {},
  BannerAdPosition: {},
  BannerAdSize: {},
  InterstitialAdPluginEvents: { Showed: 'iShowed', Dismissed: 'iDismissed', FailedToShow: 'iFailed' },
  RewardAdPluginEvents: { Showed: 'rShowed', Dismissed: 'rDismissed', FailedToShow: 'rFailed', Rewarded: 'rRewarded' },
  AdMob: {
    initialize: async () => {},
    requestConsentInfo: async () => ({ status: 'NOT_REQUIRED', isConsentFormAvailable: false }),
    trackingAuthorizationStatus: async () => ({ status: 'authorized' }),
    requestTrackingAuthorization: async () => {},
    prepareInterstitial: async () => {},
    prepareRewardVideoAd: async () => {
      loads++;
      if (!loadOk) throw new Error('No fill');
    },
    showRewardVideoAd: () =>
      new Promise<void>((resolve) => {
        if (viewer === 'never-shows') return;
        setTimeout(() => {
          emit('rShowed');
          if (viewer === 'finish') {
            emit('rRewarded');
            resolve();
          }
          emit('rDismissed');
        }, 5);
      }),
    showInterstitial: async () => {
      setTimeout(() => {
        emit('iShowed');
        emit('iDismissed');
      }, 5);
    },
    addListener: async (name: string, fn: () => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return { remove: async () => void listeners.get(name)!.delete(fn) };
    },
  },
}));

async function boot() {
  const { AdMobAds } = await import('./admob');
  const ads = new AdMobAds();
  await ads.init();
  await new Promise((r) => setTimeout(r, 0));
  return ads;
}
const listening = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);

describe('AdMob 보상형 광고', () => {
  beforeEach(() => {
    listeners.clear();
    loadOk = true;
    loads = 0;
    viewer = 'finish';
    vi.useRealTimers();
  });

  it('끝까지 보면 보상을 준다', async () => {
    const ads = await boot();
    expect(await ads.showRewarded()).toBe(true);
    expect(ads.rewardedMiss).toBeNull();
    expect(listening()).toBe(0);
  });

  it('중간에 닫아도 멈추지 않고 "끝까지 안 봄"으로 끝난다 (iOS: show 호출이 돌아오지 않는 경우)', async () => {
    viewer = 'close-early';
    const ads = await boot();
    expect(await ads.showRewarded()).toBe(false);
    expect(ads.rewardedMiss).toBe('closed');
    expect(listening()).toBe(0);
    // 다음 광고도 정상적으로 볼 수 있다
    viewer = 'finish';
    expect(await ads.showRewarded()).toBe(true);
  });

  it('광고가 끝내 뜨지 않으면 기다리다 포기한다', async () => {
    viewer = 'never-shows';
    const ads = await boot();
    vi.useFakeTimers();
    const p = ads.showRewarded();
    await vi.advanceTimersByTimeAsync(9000);
    expect(await p).toBe(false);
    expect(ads.rewardedMiss).toBe('unavailable');
  });

  it('받아 둔 광고가 없으면 그 자리에서 불러와 보여 준다', async () => {
    loadOk = false;
    const ads = await boot();
    expect(ads.rewardedReadyNow()).toBe(false);
    expect(await ads.showRewarded()).toBe(false);
    expect(ads.rewardedMiss).toBe('unavailable');
    loadOk = true;
    const before = loads;
    expect(await ads.showRewarded()).toBe(true);
    expect(loads).toBeGreaterThan(before);
  });

  it('전면 광고도 닫히면 돌아오고 리스너를 남기지 않는다', async () => {
    const ads = await boot();
    expect(await ads.showInterstitial()).toBe(true);
    expect(listening()).toBe(0);
  });
});

describe('광고를 받지 못했을 때 뒤에서 다시 받기 (2026-11-29 제보: 계속 "광고 없음")', () => {
  it('간격은 30초에서 시작해 두 배씩 늘고 5분을 넘지 않는다', async () => {
    const { retryDelayMs } = await import('./admob');
    expect([0, 1, 2, 3, 4, 9].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
  });

  it('처음 요청이 비어 돌아와도, 사용자가 누르기 전에 스스로 다시 받아 준비해 둔다', async () => {
    vi.useFakeTimers();
    try {
      loadOk = false;
      loads = 0;
      const { AdMobAds } = await import('./admob');
      const ads = new AdMobAds();
      const init = ads.init();
      await vi.advanceTimersByTimeAsync(2000); // ATT 대기 등
      await init;
      await vi.advanceTimersByTimeAsync(0);
      expect(ads.rewardedReadyNow()).toBe(false);
      const first = loads;
      expect(first).toBeGreaterThan(0);
      loadOk = true; // 이제 광고가 채워진다
      await vi.advanceTimersByTimeAsync(30_000);
      expect(loads).toBe(first + 1);
      expect(ads.rewardedReadyNow()).toBe(true);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(loads).toBe(first + 1); // 준비됐으면 더 요청하지 않는다
    } finally {
      vi.useRealTimers();
      loadOk = true;
    }
  });

  it('같은 광고를 동시에 두 번 요청하지 않는다', async () => {
    loadOk = true;
    const ads = await boot();
    loads = 0;
    const a = (ads as unknown as { loadRewarded(): Promise<void> }).loadRewarded();
    const b = (ads as unknown as { loadRewarded(): Promise<void> }).loadRewarded();
    await Promise.all([a, b]);
    expect(loads).toBe(1);
  });
});

describe('광고가 없을 때는 광고 버튼을 숨긴다 (운영자 결정 2026-12-06)', () => {
  it('받는 중에는 숨기지 않고, 받지 못했을 때만 "없음"으로 알린다 — 다시 받으면 되돌린다', async () => {
    vi.useFakeTimers();
    try {
      loadOk = false;
      const { AdMobAds } = await import('./admob');
      const ads = new AdMobAds();
      const changes: boolean[] = [];
      ads.onRewardedChange = () => changes.push(ads.rewardedUnavailable());
      expect(ads.rewardedUnavailable()).toBe(false); // 아직 받아 보지 않았다
      const init = ads.init();
      await vi.advanceTimersByTimeAsync(2000);
      await init;
      await vi.advanceTimersByTimeAsync(0);
      expect(ads.rewardedUnavailable()).toBe(true);
      loadOk = true;
      await vi.advanceTimersByTimeAsync(30_000); // 뒤에서 다시 받아 성공
      expect(ads.rewardedUnavailable()).toBe(false);
      expect(changes).toEqual([true, false]);
    } finally {
      vi.useRealTimers();
      loadOk = true;
    }
  });
});
