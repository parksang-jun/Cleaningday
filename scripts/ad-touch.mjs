// 홍보 영상 녹화 — 그 자리를 문지를지, 손을 뗄지 정한다 (scripts/ad-clip.mjs 가 쓴다, 단위 테스트 src/adTouch.test.ts)
// 다른 오염이 섞인 자리에서 닦으려던 오염이 먼저 없어지면, 남은 것을 엉뚱한 도구로 문지르는 꼴이 돼
// 게임이 '효과 없음'(빨간 X)을 띄우고 그것이 영상에 찍힌다. 녹화는 그런 헛손질을 하지 않게 한다.
//   near.own   도구 한가운데 가까이에 남은, 지금 닦으려는 오염의 양
//   near.other 도구가 닿을 만한 넓이에 남은 다른 오염의 양
//   careful    조심 모드. 한 바퀴를 돌아도 오염이 줄지 않으면 끈다 — X 가 찍히더라도 판을 끝내는 쪽이 먼저다

/** 섞인 자리는 닦을 것이 이만큼은 있어야 문지른다 */
export const SKIP_BELOW = 1;
/** 섞인 자리에서 닦을 것이 이 밑으로 줄면 손을 뗀다 */
export const LIFT_BELOW = 0.5;

/** 이 자리를 문지르러 갈까 */
export function worthRubbing(near, careful = true) {
  if (!(near.own > 0)) return false; // 이미 닦였다(옆자리를 닦다가 같이 닦임)
  if (!careful || near.other === 0) return true;
  return near.own >= SKIP_BELOW;
}

/** 문지르는 도중 — 이제 손을 뗄까 */
export function shouldLift(near, careful = true) {
  return careful && near.other > 0 && near.own < LIFT_BELOW;
}

/** 세제를 뿌릴 때 한 자리에서 움직이는 횟수 — 세제는 닿는 순간 그 둘레가 불려진다(엔진 spray). 오래 뿌리면 시간과 세제 용량만 쓴다 */
export const SPRAY_MOVES = 2;

/**
 * 한 자리에서 손을 어떻게 쓸까 — tap: 끊어 문지르기(섞인 자리의 헛손질을 피함), moves: 움직이는 횟수.
 * 세제 뿌리기는 끊지 않고 짧게 한 번. 뿌리는 것은 '효과 없음'(빨간 X)을 내지 않는다.
 */
export function touchPlan({ spray = false, mixed = false, careful = true, dwell = 10 } = {}) {
  if (spray) return { tap: false, moves: Math.min(dwell, SPRAY_MOVES) };
  return { tap: Boolean(mixed && careful), moves: dwell };
}

/** 누른 채 문지르는 도중 — 이 자리의 닦을 것이 다 없어졌나(그러면 남은 바퀴를 채우지 않고 다음 자리로) */
export function rubbedOut(near) {
  return !(near.own > 0);
}
