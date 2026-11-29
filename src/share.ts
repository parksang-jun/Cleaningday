// 공유 창 열기 — 한 가지 방법이 안 되면 다음 방법으로 넘어가고, 끝까지 안 되면 이유를 돌려준다.
//  (2026-11-29 제보: 버튼을 눌러도 아무 반응이 없었다 — 실패를 삼키고 있었다.)
//  순서: ① 네이티브 공유 플러그인 ② 브라우저 공유(navigator.share) ③ 글 복사
//  사용자가 공유 창을 직접 닫은 것(취소)은 실패가 아니므로 다음 방법으로 넘어가지 않는다.

export interface ShareWays {
  /** 네이티브 공유 플러그인. 앱이 아니면 null */
  native: ((text: string, url: string) => Promise<unknown>) | null;
  /** navigator.share. 지원하지 않으면 null */
  web: ((data: { text: string; url: string }) => Promise<unknown>) | null;
  /** 클립보드 복사. 지원하지 않으면 null */
  copy: ((text: string) => Promise<unknown>) | null;
}

export type ShareOutcome =
  | { ok: true; via: 'native' | 'web' | 'copy' }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'failed'; error: string };

function message(e: unknown): string {
  return String((e as { message?: string })?.message ?? e);
}

/** 사용자가 공유 창을 닫은 것인가 (플러그인: "Share canceled", 브라우저: AbortError) */
export function isCancel(e: unknown): boolean {
  const name = String((e as { name?: string })?.name ?? '');
  return name === 'AbortError' || /cancel/i.test(message(e));
}

export async function shareWith(ways: ShareWays, text: string, url: string): Promise<ShareOutcome> {
  const errors: string[] = [];
  if (ways.native) {
    try {
      await ways.native(text, url);
      return { ok: true, via: 'native' };
    } catch (e) {
      if (isCancel(e)) return { ok: false, reason: 'canceled' };
      errors.push(`native: ${message(e)}`);
    }
  }
  if (ways.web) {
    try {
      await ways.web({ text, url });
      return { ok: true, via: 'web' };
    } catch (e) {
      if (isCancel(e)) return { ok: false, reason: 'canceled' };
      errors.push(`web: ${message(e)}`);
    }
  }
  if (ways.copy) {
    try {
      await ways.copy(`${text} ${url}`);
      return { ok: true, via: 'copy' };
    } catch (e) {
      errors.push(`copy: ${message(e)}`);
    }
  }
  return { ok: false, reason: 'failed', error: errors.join(' / ') || 'no share method' };
}
