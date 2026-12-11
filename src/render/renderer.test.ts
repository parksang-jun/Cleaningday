import { describe, expect, it } from 'vitest';
import { fitCanvas, sameFit, MAX_WIDEN } from './renderer';

// 2026-12-10 발견: 도구를 고를 때마다 캔버스 크기를 같은 값으로 다시 넣어 청소 화면이 한 프레임 하얗게 비었다.
// 크기 계산을 따로 떼어, 같은 자리면 같은 결과(→ 다시 만들지 않음)가 나오는지 본다.
describe('청소 화면 캔버스 크기 맞춤', () => {
  const ratio = 48 / 64;

  it('같은 자리·같은 배율이면 결과가 같다 — 캔버스를 다시 만들 이유가 없다', () => {
    const a = fitCanvas(390, 560, ratio, 3);
    const b = fitCanvas(390, 560, ratio, 3);
    expect(sameFit(a, b)).toBe(true);
  });

  it('자리가 1px 이라도 달라지면 다르다고 본다 (배너가 뒤늦게 뜬 경우)', () => {
    const a = fitCanvas(390, 560, ratio, 2);
    expect(sameFit(a, fitCanvas(390, 510, ratio, 2))).toBe(false);
    expect(sameFit(a, fitCanvas(360, 560, ratio, 2))).toBe(false);
    expect(sameFit(a, fitCanvas(390, 560, ratio, 1))).toBe(false);
  });

  it('격자 비율을 지키고 자리를 넘지 않는다, 화면 배율은 2배까지', () => {
    for (const [w, h] of [[390, 560], [390, 300], [820, 1000], [320, 600]]) {
      const f = fitCanvas(w, h, ratio, 3);
      expect(f.cssW).toBeLessThanOrEqual(w);
      expect(f.cssH).toBeLessThanOrEqual(h);
      expect(Math.abs(f.cssW / f.cssH - ratio)).toBeLessThan(0.01);
      expect(f.dpr).toBe(2);
      expect(f.pxW).toBe(Math.floor(f.cssW * 2));
      expect(f.pxH).toBe(Math.floor(f.cssH * 2));
    }
  });

  it('세로가 모자라 양옆이 남으면 보이는 폭만 최대 20% 늘린다 (비트맵은 그대로)', () => {
    const f = fitCanvas(390, 300, ratio, 2); // 세로 300 → 폭 225
    expect(f.cssW).toBe(225);
    expect(f.shownW).toBe(Math.floor(225 * MAX_WIDEN));
    expect(f.pxW).toBe(450);
    const narrow = fitCanvas(390, 560, ratio, 2); // 가로가 꽉 차면 늘릴 자리가 없다
    expect(narrow.shownW).toBe(390);
  });
});
