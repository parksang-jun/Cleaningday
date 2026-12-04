// 운영자·테스터 기기 표시(설정 > 문제 진단 → '이 기기는 테스트 광고만')가 켜져 있으면
// 스토어 빌드에서도 실제 광고 단위를 요청하지 않아야 한다 — 본인 광고 클릭으로 계정이 정지됐던 일(2026-11-28)의 재발 방지.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const settings: { adTestDevice?: boolean } = {};
const requested: { adId?: string; isTesting?: boolean }[] = [];
let initOpts: { initializeForTesting?: boolean } = {};

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'ios' } }));
vi.mock('../analytics', () => ({ track: () => {} }));
vi.mock('../storage', () => ({ getStore: () => ({ settings }) }));
vi.mock('@capacitor-community/admob', () => ({
  AdmobConsentStatus: { REQUIRED: 'REQUIRED', OBTAINED: 'OBTAINED', NOT_REQUIRED: 'NOT_REQUIRED', UNKNOWN: 'UNKNOWN' },
  BannerAdPluginEvents: {},
  BannerAdPosition: {},
  BannerAdSize: {},
  InterstitialAdPluginEvents: {},
  RewardAdPluginEvents: {},
  AdMob: {
    initialize: async (o: { initializeForTesting?: boolean }) => void (initOpts = o),
    requestConsentInfo: async () => ({ status: 'NOT_REQUIRED', isConsentFormAvailable: false }),
    trackingAuthorizationStatus: async () => ({ status: 'authorized' }),
    requestTrackingAuthorization: async () => {},
    prepareInterstitial: async (o: { adId: string; isTesting: boolean }) => void requested.push(o),
    prepareRewardVideoAd: async (o: { adId: string; isTesting: boolean }) => void requested.push(o),
    addListener: async () => ({ remove: async () => {} }),
  },
}));

const GOOGLE_TEST_PUBLISHER = 'ca-app-pub-3940256099942544/';

async function boot() {
  vi.resetModules();
  const { AdMobAds } = await import('./admob');
  const ads = new AdMobAds();
  await ads.init();
  await new Promise((r) => setTimeout(r, 0));
  return ads;
}

describe('이 기기는 테스트 광고만', () => {
  beforeEach(() => {
    requested.length = 0;
    initOpts = {};
    delete settings.adTestDevice;
  });

  it('표시가 없으면 실제 광고 단위로 요청한다 (일반 사용자 — 지금과 같음)', async () => {
    const ads = await boot();
    expect(requested.length).toBe(2);
    for (const r of requested) {
      expect(r.adId!.startsWith(GOOGLE_TEST_PUBLISHER)).toBe(false);
      expect(r.isTesting).toBe(false);
    }
    expect(initOpts.initializeForTesting).toBe(false);
    expect(ads.debug().테스트광고).toBe('끔');
  });

  it('표시가 있으면 구글 테스트 단위로만 요청한다 — 실제 단위 ID 는 한 번도 나가지 않는다', async () => {
    settings.adTestDevice = true;
    const ads = await boot();
    expect(requested.length).toBe(2);
    for (const r of requested) {
      expect(r.adId!.startsWith(GOOGLE_TEST_PUBLISHER)).toBe(true);
      expect(r.isTesting).toBe(true);
    }
    expect(initOpts.initializeForTesting).toBe(true);
    const d = ads.debug();
    expect(d.테스트광고).toBe('켬(이 기기 전용)');
    expect(`${d.단위_배너}${d.단위_전면}${d.단위_보상형}`).not.toContain('5724346706486152');
  });
});
