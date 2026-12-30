// 홍보 영상 장면 자르기 — 녹화한 판에서 어느 구간을 쓸지 정한다 (scripts/ad-montage.mjs 가 쓴다, 단위 테스트 src/adCut.test.ts)

/**
 * spec 의 from 값이 맞는지 본다. 틀리면 이유를 적은 글, 맞으면 null.
 * 녹화(장면당 수십 초)를 시작하기 전에 걸러 내려고 따로 둔다.
 */
export function fromError(from) {
  if (from === undefined || from === null || from === 'start' || from === 'end') return null;
  if (typeof from === 'number' && Number.isFinite(from) && from >= 0) return null;
  return `from 은 "start", "end" 또는 0 이상의 숫자(녹화 시작부터 몇 초째)여야 합니다: ${JSON.stringify(from)}`;
}

/**
 * 장면에서 잘라 쓸 구간.
 *   recorded: 녹화된 길이(초) · want: 영상에 넣고 싶은 길이(초) · speed: 빨리 감기 배율(1~4)
 *   from: "start"(기본, 더러운 화면부터) · "end"(반짝 결과까지) · 숫자(녹화 시작부터 그 초째부터 — 닦이는 양이 적은 앞부분을 건너뛴다)
 * 돌려주는 값: ss 자르기 시작(녹화 기준 초) · src 가져올 길이(녹화 기준 초) · len 영상에 들어가는 길이(초) · sp 실제 배율
 * 숫자가 너무 커서 남은 녹화가 모자라면 길이를 줄이지 않고 시작을 앞으로 당긴다(= "end" 와 같은 구간).
 */
export function sceneCut({ recorded, want, speed = 1, from = 'start' }) {
  const err = fromError(from);
  if (err) throw new Error(err);
  const sp = Math.min(4, Math.max(1, speed ?? 1));
  const len = Math.min(want, recorded / sp);
  const src = len * sp;
  const last = Math.max(0, recorded - src); // 이보다 늦게 시작하면 녹화가 모자란다
  const ss = from === 'end' ? last : typeof from === 'number' ? Math.min(from, last) : 0;
  return { ss, src, len, sp };
}

/** 끝 장면(from: "end")을 다시 찍는 횟수 — 처음 한 번 + 이만큼 */
export const END_RETAKES = 2;

/**
 * 끝 장면을 다시 찍을까. 영상의 마지막은 별 3개가 뜨는 결과 화면이어야 하는데,
 * 녹화 기기가 느린 날은 같은 판도 늦게 끝나 별이 2개로 찍힌다(14판: 12-17 32초 별 3개, 12-24 38초 별 2개, 12-28 22초 별 3개).
 *   from: 그 장면의 from · finished: 끝까지 닦았나 · stars: 결과 화면의 별 수 · tries: 지금까지 찍은 횟수
 * 끝 장면이 아니면 다시 찍지 않는다(앞 장면은 결과 화면을 쓰지 않는다).
 */
export function shouldRetake({ from, finished, stars, tries, retakes = END_RETAKES }) {
  if (from !== 'end') return false;
  if (finished && stars >= 3) return false;
  return tries <= retakes;
}

/** 여러 번 찍은 것 가운데 쓸 것 — 끝까지 닦은 것, 그중 별이 많은 것, 같으면 먼저 찍은 것 */
export function bestTake(takes) {
  const score = (t) => (t.finished ? 10 : 0) + (t.stars ?? 0);
  return takes.reduce((best, t) => (score(t) > score(best) ? t : best));
}
