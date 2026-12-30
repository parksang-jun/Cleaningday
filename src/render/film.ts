// 표면 전체에 깔린 얇은 때(먼지·기름막·물때·흙먼지) — "닦은 자리가 바로 환해지는" 손맛을 위한 층.
//
// 왜 만들었나 (2026-12-26 운영자 의견: "시원한 맛이 없다"):
//  전에는 깨끗한 사진 위에 작은 얼룩 몇 개만 있어서, 닦아도 화면이 거의 달라지지 않았다.
//  청소가 시원한 것은 더러운 면을 한 번 훑으면 그 자리만 또렷하게 깨끗해지기 때문이다
//  (고압 세척 게임들이 공통으로 꼽는 것: 즉각적이고 뚜렷한 전후 차이).
//  그래서 판을 시작할 때 화면 전체에 때를 한 겹 깔고, 도구가 지나간 자리를 바로 걷어 낸다.
//
// 규칙에는 영향이 없다 — 판을 깨는 조건·시간·별은 그대로 얼룩(engine)만 본다.
// 이 층은 보이는 것과 "반짝 지수"(얼마나 구석구석 닦았나)만 담당한다.
import type { AreaId } from '../game/levels';

export type FilmStyle = 'dust' | 'grease' | 'scum' | 'mud';

/** 구역별 때의 종류 */
export function filmStyleFor(area: AreaId): FilmStyle {
  switch (area) {
    case 'kitchen':
      return 'grease';
    case 'bathroom':
      return 'scum';
    case 'garden':
    case 'exterior':
      return 'mud';
    default:
      return 'dust';
  }
}

/** 한 번 지나갈 때 가운데에서 걷히는 비율, 그리고 그 세기가 유지되는 반경 비율(바깥은 0 까지 줄어든다) */
export const FILM_WIPE = 0.92;
export const FILM_CORE = 0.7;
/** 이만큼 걷히면 "구석구석 닦았다"로 본다 */
export const FILM_SPOTLESS = 0.97;

function segDist(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = x0 + dx * t;
  const cy = y0 + dy * t;
  return Math.hypot(px - cx, py - cy);
}

/** 때가 얼마나 남았는지(칸마다 1 → 0). 그리기와 따로, 숫자만 다룬다 */
export class FilmGrid {
  readonly a: Float32Array;
  private left: number;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.a = new Float32Array(w * h).fill(1);
    this.left = w * h;
  }

  /** (x0,y0)→(x1,y1) 을 반경 r 로 훑는다(칸 단위). 걷힌 양(칸 수)을 돌려준다 */
  wipe(x0: number, y0: number, x1: number, y1: number, r: number): number {
    if (!(r > 0)) return 0;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - r));
    const maxX = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + r));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + r));
    let removed = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = y * this.w + x;
        const cur = this.a[i];
        if (cur <= 0.001) continue;
        const d = segDist(x + 0.5, y + 0.5, x0, y0, x1, y1);
        if (d >= r) continue;
        const k = d <= r * FILM_CORE ? FILM_WIPE : FILM_WIPE * (1 - (d - r * FILM_CORE) / (r * (1 - FILM_CORE)));
        const next = cur * (1 - k);
        this.a[i] = next < 0.02 ? 0 : next;
        removed += cur - this.a[i];
      }
    }
    this.left -= removed;
    return removed;
  }

  /** 걷힌 비율 0~1 */
  get cleared(): number {
    return Math.max(0, Math.min(1, 1 - this.left / (this.w * this.h)));
  }

  clearAll(): void {
    this.a.fill(0);
    this.left = 0;
  }
}

/** 때 그림의 해상도 — 격자 한 칸을 이만큼 쪼갠다 */
export const FILM_SCALE = 6;

interface Look {
  /** 때의 색 */
  rgb: [number, number, number];
  /** 기본 진하기 */
  alpha: number;
  /** 얼룩덜룩한 정도 */
  blotch: number;
}

const LOOK: Record<FilmStyle, Look> = {
  dust: { rgb: [156, 146, 130], alpha: 0.44, blotch: 0.16 },
  grease: { rgb: [158, 132, 84], alpha: 0.36, blotch: 0.18 },
  // 물때·비누때: 흰 욕조 위에서도 티가 나게 누르스름한 회색 (흰 막은 흰 도기 위에서 안 보인다)
  scum: { rgb: [150, 146, 128], alpha: 0.46, blotch: 0.2 },
  mud: { rgb: [124, 100, 72], alpha: 0.48, blotch: 0.22 },
};

/** 때 한 겹을 그린다 (판마다 seed 로 모양이 정해진다) */
export function paintFilm(canvas: HTMLCanvasElement, w: number, h: number, style: FilmStyle, seed: number): void {
  const W = w * FILM_SCALE;
  const H = h * FILM_SCALE;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  let s = (seed * 2246822519 + 374761393) >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const look = LOOK[style];
  const [r, gg, b] = look.rgb;
  g.clearRect(0, 0, W, H);
  g.fillStyle = `rgba(${r},${gg},${b},${look.alpha})`;
  g.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, rad: number, color: string) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, color);
    gr.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  };
  // 얼룩덜룩함: 진한 곳과 옅은 곳
  for (let i = 0; i < 46; i++) blob(rnd() * W, rnd() * H, (0.06 + rnd() * 0.16) * W, `rgba(${Math.round(r * 0.7)},${Math.round(gg * 0.7)},${Math.round(b * 0.66)},${(look.blotch * (0.5 + rnd())).toFixed(3)})`);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) blob(rnd() * W, rnd() * H, (0.05 + rnd() * 0.12) * W, `rgba(0,0,0,${(0.1 + rnd() * 0.16).toFixed(3)})`);
  g.globalCompositeOperation = 'source-over';
  if (style === 'dust') {
    // 먼지 알갱이와 보풀
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(235,230,220,${(0.1 + rnd() * 0.22).toFixed(3)})` : `rgba(90,82,70,${(0.08 + rnd() * 0.16).toFixed(3)})`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 1.4, 1 + rnd() * 1.4);
    }
    g.lineWidth = 1;
    for (let i = 0; i < 60; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      g.strokeStyle = `rgba(225,220,210,${(0.14 + rnd() * 0.2).toFixed(3)})`;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (rnd() - 0.5) * 22, y + (rnd() - 0.5) * 22, x + (rnd() - 0.5) * 30, y + (rnd() - 0.5) * 30);
      g.stroke();
    }
  } else if (style === 'grease') {
    // 튄 기름 방울과 흘러내린 자국
    for (let i = 0; i < 240; i++) blob(rnd() * W, rnd() * H, 1.5 + rnd() * 5, `rgba(120,84,26,${(0.16 + rnd() * 0.26).toFixed(3)})`);
    for (let i = 0; i < 22; i++) {
      const x = rnd() * W;
      const y = rnd() * H * 0.8;
      const len = (0.05 + rnd() * 0.16) * H;
      const gr = g.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, `rgba(128,92,30,${(0.16 + rnd() * 0.16).toFixed(3)})`);
      gr.addColorStop(1, 'rgba(128,92,30,0)');
      g.fillStyle = gr;
      g.fillRect(x, y, 2 + rnd() * 5, len);
    }
  } else if (style === 'scum') {
    // 마른 물방울 테두리와 물 흐른 자국
    for (let i = 0; i < 260; i++) {
      g.strokeStyle = `rgba(240,240,232,${(0.1 + rnd() * 0.2).toFixed(3)})`;
      g.lineWidth = 0.6 + rnd() * 0.8;
      g.beginPath();
      g.arc(rnd() * W, rnd() * H, 1 + rnd() * 4.5, 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = 0; i < 28; i++) {
      const x = rnd() * W;
      const y = rnd() * H * 0.7;
      const len = (0.08 + rnd() * 0.24) * H;
      const gr = g.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, `rgba(245,246,240,${(0.14 + rnd() * 0.16).toFixed(3)})`);
      gr.addColorStop(1, 'rgba(245,246,240,0)');
      g.fillStyle = gr;
      g.fillRect(x, y, 1.5 + rnd() * 4, len);
    }
  } else {
    // 튄 흙과 마른 흙먼지
    for (let i = 0; i < 180; i++) blob(rnd() * W, rnd() * H, 2 + rnd() * 9, `rgba(92,70,44,${(0.16 + rnd() * 0.28).toFixed(3)})`);
    for (let i = 0; i < 600; i++) {
      g.fillStyle = `rgba(78,60,40,${(0.1 + rnd() * 0.2).toFixed(3)})`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }
}

/** 때 그림에서 (x0,y0)→(x1,y1) 을 반경 r(칸)로 걷어 낸다 — 가운데는 또렷하게, 가장자리는 살짝 남는다 */
export function eraseFilm(canvas: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number, r: number): void {
  const g = canvas.getContext('2d')!;
  const k = FILM_SCALE;
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const pass = (width: number, alpha: number) => {
    g.strokeStyle = `rgba(0,0,0,${alpha})`;
    g.lineWidth = width * 2 * k;
    g.beginPath();
    g.moveTo(x0 * k, y0 * k);
    // 같은 점이면 선이 안 그려지는 브라우저가 있어 아주 조금 옮긴다
    g.lineTo(x1 * k + (x0 === x1 && y0 === y1 ? 0.01 : 0), y1 * k);
    g.stroke();
  };
  pass(r, 0.45);
  pass(r * 0.86, 0.6);
  pass(r * FILM_CORE, FILM_WIPE);
  g.restore();
}
