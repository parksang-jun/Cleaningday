import { describe, expect, it } from 'vitest';
import { fromError, sceneCut } from '../scripts/ad-cut.mjs';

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
