/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AD_PROVIDER?: 'poki' | 'crazygames' | 'noop';
  readonly VITE_ADMOB_TESTING?: string;
  readonly VITE_ADMOB_BANNER?: string;
  readonly VITE_ADMOB_ANDROID_INTERSTITIAL?: string;
  readonly VITE_ADMOB_ANDROID_REWARDED?: string;
  readonly VITE_ADMOB_ANDROID_BANNER?: string;
  readonly VITE_ADMOB_IOS_INTERSTITIAL?: string;
  readonly VITE_ADMOB_IOS_REWARDED?: string;
  readonly VITE_ADMOB_IOS_BANNER?: string;
  readonly VITE_PRIVACY_URL?: string;
  /** 'true' 면 홈에 BETA 표시 + 피드백 버튼 */
  readonly VITE_BETA?: string;
  /** 베타 피드백 폼(구글 폼 등) URL */
  readonly VITE_FEEDBACK_URL?: string;
  /** 친구 추천 공유 글에 넣는 주소 (스토어 주소) */
  readonly VITE_SHARE_URL?: string;
  readonly VITE_ADMIN?: 'on' | 'off';
  readonly VITE_ADMIN_PIN?: string;
  /** 스폰서 아이템 노출 (기본: 포털 빌드에서만 꺼짐) */
  readonly VITE_SPONSORS_ENABLED?: 'true' | 'false';
  /** 실제 제품 판매몰 노출 (기본: 포털 빌드에서만 꺼짐) */
  readonly VITE_MALL_ENABLED?: 'true' | 'false';
  /** 실제 브랜드 제품 소개 (기본 꺼짐) */
  readonly VITE_REAL_PRODUCTS?: 'true' | 'false';
  /** 가상 샘플 광고주 = 쇼호스트 시범 (기본 꺼짐) */
  readonly VITE_SAMPLE_SPONSORS?: 'true' | 'false';
  /** 제휴 추적 코드 */
  readonly VITE_AMAZON_TAG_US?: string;
  readonly VITE_AMAZON_TAG_JP?: string;
  readonly VITE_COUPANG_LPTAG?: string;
  readonly VITE_COUPANG_SUBID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** package.json 의 버전 (vite define) */
declare const __APP_VERSION__: string;
