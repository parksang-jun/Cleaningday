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
