import { describe, expect, it, vi } from 'vitest';
import { isCancel, shareWith } from './share';

const ok = () => vi.fn(async () => undefined);
const fail = (m: string, name?: string) =>
  vi.fn(async () => {
    const e = new Error(m);
    if (name) e.name = name;
    throw e;
  });

describe('공유 창 열기', () => {
  it('네이티브 공유가 되면 그것으로 끝난다', async () => {
    const native = ok();
    const web = ok();
    expect(await shareWith({ native, web, copy: ok() }, 'hi', 'https://x')).toEqual({ ok: true, via: 'native' });
    expect(native).toHaveBeenCalledWith('hi', 'https://x');
    expect(web).not.toHaveBeenCalled();
  });

  it('제보 재현: 네이티브 공유가 실패해도 아무 반응 없이 끝나지 않고 다음 방법으로 넘어간다', async () => {
    const native = fail('"Share" plugin is not implemented on android');
    const copy = ok();
    const r = await shareWith({ native, web: null, copy }, 'hi', 'https://x');
    expect(r).toEqual({ ok: true, via: 'copy' });
    expect(copy).toHaveBeenCalledWith('hi https://x');
  });

  it('브라우저 공유가 있으면 복사보다 먼저 쓴다', async () => {
    const web = ok();
    const copy = ok();
    expect(await shareWith({ native: fail('boom'), web, copy }, 'hi', 'https://x')).toEqual({ ok: true, via: 'web' });
    expect(copy).not.toHaveBeenCalled();
  });

  it('사용자가 공유 창을 닫으면 취소로 끝나고 다른 방법을 띄우지 않는다', async () => {
    const copy = ok();
    expect(await shareWith({ native: fail('Share canceled'), web: ok(), copy }, 'a', 'b')).toEqual({ ok: false, reason: 'canceled' });
    expect(await shareWith({ native: null, web: fail('x', 'AbortError'), copy }, 'a', 'b')).toEqual({ ok: false, reason: 'canceled' });
    expect(copy).not.toHaveBeenCalled();
  });

  it('모든 방법이 실패하면 이유를 모아 돌려준다', async () => {
    const r = await shareWith({ native: fail('n'), web: fail('w'), copy: fail('c') }, 'a', 'b');
    expect(r).toEqual({ ok: false, reason: 'failed', error: 'native: n / web: w / copy: c' });
    expect(await shareWith({ native: null, web: null, copy: null }, 'a', 'b')).toEqual({ ok: false, reason: 'failed', error: 'no share method' });
  });

  it('취소 판별', () => {
    expect(isCancel(new Error('Share canceled'))).toBe(true);
    expect(isCancel(new Error('not implemented'))).toBe(false);
  });
});
