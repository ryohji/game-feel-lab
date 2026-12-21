// 叩きつけの止め（PBI-19b1。層 jumpSlamStop。既定 OFF）: 急降下の着地で敵に当たった時、叩き始めた高さ（着地面からの落差）に応じてヒットストップを足す。
// 当たらない着地では足さない。ヒットの層の止め（HIT_STOP・振りの上限）とは別に足すので、層 OFF でその分だけ前の挙動に戻る。当たり・ダメージ・着地点は変えない。
import { JUMP_SLAM_STOP as S } from '../tuning';
import { layers } from '../engine/layers';

/** 落差 drop (m) の着地で足す step 数（層の ON/OFF は見ない。高いほど減らない） */
export function slamStopSteps(drop: number): number {
  return Math.min(S.maxSteps, Math.round(Math.max(0, drop) * Math.max(0, S.stepsPerMeter)));
}

export class JumpSlamStop {
  /** 直前の急降下の着地（smoke 用）: 落差 (m)・当たった数・足した step */
  last = { drop: 0, hits: 0, steps: 0 };
  /** 足した回数（smoke 用） */
  count = 0;

  /** 急降下の着地 1 回。hits = 当たった数。add = ヒットストップへ足す */
  land(drop: number, hits: number, add: (steps: number) => void): void {
    const steps = hits > 0 && layers.isOn('jumpSlamStop') ? slamStopSteps(drop) : 0;
    this.last = { drop, hits, steps };
    if (steps <= 0) return;
    this.count++;
    add(steps);
  }
}
