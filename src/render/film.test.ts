import { describe, expect, it } from 'vitest';
import { FILM_SPOTLESS, FilmGrid, filmStyleFor } from './film';

describe('표면에 깔린 때 (닦은 자리가 바로 환해지는 층)', () => {
  it('처음에는 전부 덮여 있다', () => {
    const f = new FilmGrid(20, 20);
    expect(f.cleared).toBe(0);
  });

  it('한 번 훑으면 지나간 자리만 걷히고, 가운데가 가장 깨끗하다', () => {
    const f = new FilmGrid(40, 20);
    const removed = f.wipe(5, 10, 35, 10, 3);
    expect(removed).toBeGreaterThan(100);
    const at = (x: number, y: number) => f.a[y * 40 + x];
    expect(at(20, 10)).toBeLessThan(0.1); // 지나간 한가운데: 한 번에 거의 다 걷힌다
    expect(at(20, 12)).toBeGreaterThan(at(20, 10)); // 가장자리는 조금 남는다
    expect(at(20, 16)).toBe(1); // 닿지 않은 곳은 그대로
    expect(f.cleared).toBeGreaterThan(0.15);
    expect(f.cleared).toBeLessThan(0.3);
  });

  it('같은 자리를 다시 훑으면 덜 걷힌다 — 이미 깨끗하니까', () => {
    const f = new FilmGrid(40, 20);
    const first = f.wipe(5, 10, 35, 10, 3);
    const second = f.wipe(5, 10, 35, 10, 3);
    expect(second).toBeLessThan(first * 0.25);
  });

  it('구석구석 훑으면 "한 톨 없이" 기준을 넘는다', () => {
    const f = new FilmGrid(30, 40);
    for (let y = 1; y < 40; y += 3) f.wipe(0, y, 30, y, 3);
    for (let y = 2; y < 40; y += 3) f.wipe(0, y, 30, y, 3);
    expect(f.cleared).toBeGreaterThanOrEqual(FILM_SPOTLESS);
  });

  it('화면 밖을 훑어도 문제없고, 반경 0 은 아무것도 걷지 않는다', () => {
    const f = new FilmGrid(10, 10);
    expect(f.wipe(-50, -50, -40, -40, 3)).toBe(0);
    expect(f.wipe(5, 5, 5, 5, 0)).toBe(0);
    expect(f.wipe(5, 5, 5, 5, 2)).toBeGreaterThan(0); // 한 점을 눌러도 걷힌다
  });

  it('끝낼 때 한 번에 전부 걷을 수 있다', () => {
    const f = new FilmGrid(10, 10);
    f.clearAll();
    expect(f.cleared).toBe(1);
  });

  it('구역마다 때의 종류가 다르다', () => {
    expect(filmStyleFor('living')).toBe('dust');
    expect(filmStyleFor('kitchen')).toBe('grease');
    expect(filmStyleFor('bathroom')).toBe('scum');
    expect(filmStyleFor('garden')).toBe('mud');
    expect(filmStyleFor('exterior')).toBe('mud');
    expect(filmStyleFor('interior')).toBe('dust');
  });
});
