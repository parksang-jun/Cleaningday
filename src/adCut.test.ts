import { describe, expect, it } from 'vitest';
import { END_RETAKES, bestTake, fromError, sceneCut, shouldRetake } from '../scripts/ad-cut.mjs';

// 홍보 영상(scripts/ad-montage.mjs)이 녹화한 판에서 어느 구간을 잘라 쓰는가.
// 백로그(광고팀 11-26): 닦이는 양이 적은 앞부분을 건너뛰게 from 에 시작 초를 줄 수 있어야 한다.
describe('홍보 영상 장면 자르기', () => {
  it('from 을 안 주면 맨 앞부터, "end" 면 결과 화면까지 (기존 동작 그대로)', () => {
    expect(sceneCut({ recorded: 24, want: 5.5 })).toEqual({ ss: 0, src: 5.5, len: 5.5, sp: 1 });
    expect(sceneCut({ recorded: 24, want: 5.5, from: 'start' }).ss).toBe(0);
    expect(sceneCut({ recorded: 24, want: 6, from: 'end' })).toEqual({ ss: 18, src: 6, len: 6, sp: 1 });
  });

  it('from 에 숫자를 주면 녹화의 그 초째부터 자른다', () => {
    expect(sceneCut({ recorded: 24, want: 5.5, from: 8 })).toEqual({ ss: 8, src: 5.5, len: 5.5, sp: 1 });
    expect(sceneCut({ recorded: 24, want: 5.5, from: 0 }).ss).toBe(0);
  });

  it('빨리 감기와 같이 쓰면 녹화 기준 초로 센다 (x4 로 5.5초 = 녹화 22초 분량)', () => {
    const c = sceneCut({ recorded: 40, want: 5.5, speed: 4, from: 10 });
    expect(c).toEqual({ ss: 10, src: 22, len: 5.5, sp: 4 });
    expect(c.ss + c.src).toBeLessThanOrEqual(40);
  });

  it('숫자가 너무 커서 녹화가 모자라면 길이를 줄이지 않고 시작을 당긴다', () => {
    const c = sceneCut({ recorded: 24, want: 5.5, speed: 4, from: 20 });
    expect(c.len).toBe(5.5);
    expect(c.ss).toBe(2); // 24 - 22
    expect(c.ss + c.src).toBeLessThanOrEqual(24);
    // 녹화 전체보다 길게 원하면 있는 만큼만
    expect(sceneCut({ recorded: 4, want: 5.5, from: 3 })).toEqual({ ss: 0, src: 4, len: 4, sp: 1 });
  });

  it('배율은 1~4 로 묶는다', () => {
    expect(sceneCut({ recorded: 40, want: 5, speed: 9 }).sp).toBe(4);
    expect(sceneCut({ recorded: 40, want: 5, speed: 0 }).sp).toBe(1);
  });

  it('틀린 from 은 녹화 전에 걸러 낸다 (오타가 조용히 "맨 앞부터"가 되지 않게)', () => {
    expect(fromError(undefined)).toBeNull();
    expect(fromError('start')).toBeNull();
    expect(fromError('end')).toBeNull();
    expect(fromError(12.5)).toBeNull();
    for (const bad of ['ned', '8', -1, Number.NaN, Number.POSITIVE_INFINITY, true, {}]) expect(fromError(bad)).toMatch(/from/);
    expect(() => sceneCut({ recorded: 24, want: 5, from: -3 })).toThrow(/from/);
  });

  it('저장소에 있는 소재 spec 의 from 은 모두 맞는 값이다', async () => {
    const { readdirSync, readFileSync, existsSync } = await import('node:fs');
    const dir = 'ops/agent/ads';
    let seen = 0;
    for (const id of readdirSync(dir)) {
      const f = `${dir}/${id}/spec.json`;
      if (!existsSync(f)) continue;
      for (const sc of JSON.parse(readFileSync(f, 'utf8')).scenes ?? []) {
        seen++;
        expect(fromError(sc.from), `${f}`).toBeNull();
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

// 백로그(광고팀 12-24): 끝 장면 14판이 두 번 다 별 2개로 찍혔다(38초 / 목표 34초). 12-28 같은 코드로 다시 재니 22초 별 3개 —
// 판이나 게임이 아니라 녹화 기기 빠르기에 따라 달라진다. 끝 장면은 별 3개가 나올 때까지 몇 번 다시 찍는다.
describe('홍보 영상 끝 장면 다시 찍기', () => {
  it('끝 장면이 별 3개가 아니면 다시 찍는다', () => {
    expect(shouldRetake({ from: 'end', finished: true, stars: 2, tries: 1 })).toBe(true);
    expect(shouldRetake({ from: 'end', finished: true, stars: 1, tries: 2 })).toBe(true);
  });

  it('끝까지 못 닦아 결과 화면이 없어도 다시 찍는다', () => {
    expect(shouldRetake({ from: 'end', finished: false, stars: 0, tries: 1 })).toBe(true);
  });

  it('별 3개면 바로 쓴다', () => {
    expect(shouldRetake({ from: 'end', finished: true, stars: 3, tries: 1 })).toBe(false);
  });

  it('앞 장면(결과 화면을 쓰지 않는 장면)은 다시 찍지 않는다', () => {
    expect(shouldRetake({ from: 'start', finished: false, stars: 0, tries: 1 })).toBe(false);
    expect(shouldRetake({ from: 8, finished: true, stars: 2, tries: 1 })).toBe(false);
    expect(shouldRetake({ finished: true, stars: 2, tries: 1 })).toBe(false);
  });

  it('끝없이 찍지 않는다 — 처음 한 번 + 정해진 횟수까지', () => {
    expect(END_RETAKES).toBe(2);
    let tries = 0;
    do tries++;
    while (shouldRetake({ from: 'end', finished: true, stars: 2, tries }));
    expect(tries).toBe(1 + END_RETAKES);
    expect(shouldRetake({ from: 'end', finished: true, stars: 2, tries: 1, retakes: 0 })).toBe(false);
  });

  it('여러 번 찍었으면 끝까지 닦은 것, 그중 별이 많은 것을 쓴다(같으면 먼저 찍은 것)', () => {
    const a = { finished: true, stars: 2, file: 'a' };
    const b = { finished: false, stars: 0, file: 'b' };
    const c = { finished: true, stars: 3, file: 'c' };
    const d = { finished: true, stars: 2, file: 'd' };
    expect(bestTake([a, b, c]).file).toBe('c');
    expect(bestTake([b, a, d]).file).toBe('a');
    expect(bestTake([b]).file).toBe('b');
  });
});
