// 気持ちよく躱す（PBI-42。層 swDefense）。防御の回避（41b）に乗せる:
// - 回避を始めた step から無敵（DEFENSE.evadeTime + JUST_EVADE.invulnExtra を tick に切り上げ）。EnemyAI の canHit で当てさせない。
// - ジャスト回避: 回避開始時に EnemyAI.threats() を見て、届く距離の攻撃の判定が出る直前（window）/直後（lateGrace）ならジャスト。
//   短いスロー（ループの時間倍率）と残像を出す。
// - すり抜け: JUST_EVADE.passThrough（現状プレイヤーと敵の押し合いはないため、回避の移動を止めない約束として持つ）。
// 層 OFF では何もしない（回避そのものも出ない）。無敵は simulation step（updateSim）、スロー・残像は描画（updateFx）。
import * as THREE from 'three';
import { DEFENSE, JUST_EVADE as J, LOOP, PLAYER_SILHOUETTE } from '../tuning';
import { layers } from '../engine/layers';
import { paintOnce, type BodyLook } from './bodyLook';
import type { EnemyThreat } from './enemyAI';

interface Ghost {
  mesh: THREE.Mesh;
  life: number;
}

export class JustEvade {
  /** 無敵の残り tick */
  private invulnLeft = 0;
  /** スローの残り（シミュレーション step。slowTime 実時間 s を slowScale 倍の step 数に切り上げ。ヒットストップの step では減らない = 規則 pauseSlowOnHitStop。PBI-50） */
  private slowLeft = 0;
  /** 次の残像までの残り（実時間 s） */
  private ghostWait = 0;
  private ghosts: Ghost[] = [];
  /** 残像ごとの塗り分けの番号（1〜ghostMax を回す） */
  private ghostRef = 0;
  private readonly mat: THREE.MeshBasicMaterial;
  /** smoke 用: ジャスト回避の回数・最後のジャストの tick・その時の判定までの残り (s)・回避で無敵だった tick 数（最後の回避）・無敵で当てさせなかった tick 数（届く距離の攻撃の持続中、毎 tick 数える） */
  justs = 0;
  lastJustTick = -1;
  lastJustLead = -1;
  lastInvulnTicks = 0;
  dodged = 0;
  /** smoke 用: スローが掛かったシミュレーション step の数 */
  slowSteps = 0;

  constructor(private scene: THREE.Scene, private body: BodyLook, private pos: () => THREE.Vector3, private tickOf: () => number) {
    this.mat = new THREE.MeshBasicMaterial({ color: J.ghostColor, transparent: true, opacity: J.ghostOpacity, depthWrite: false });
    body.reserveGhosts(J.ghostMax);
  }

  get on(): boolean {
    return layers.isOn('swDefense');
  }

  /** 回避の無敵中か */
  get invulnerable(): boolean {
    return this.on && this.invulnLeft > 0;
  }

  /** 回避中は敵との押し合いを無視するか（すり抜け） */
  passThrough(evading: boolean): boolean {
    return this.on && evading && J.passThrough;
  }

  /** ループの時間倍率（ジャスト回避のスロー中だけ 1 未満）。hitStopping: ヒットストップ中（J.hitStopRealSpeed なら倍率 1。PBI-50） */
  timeScale(hitStopping = false): number {
    if (hitStopping && J.hitStopRealSpeed) return 1;
    return this.on && this.slowLeft > 0 ? Math.max(Number.EPSILON, J.slowScale) : 1;
  }

  /** スローの最中か（時計が止まっている間も含む） */
  get slowing(): boolean {
    return this.on && this.slowLeft > 0;
  }

  /** 無敵の長さ (tick)。見た目（evadeTime）より invulnExtra 長い */
  get invulnTicks(): number {
    return Math.max(0, Math.ceil((DEFENSE.evadeTime + J.invulnExtra) / LOOP.fixedDt - DEFENSE.tickEpsilon));
  }

  /** 回避を始めた step で呼ぶ。ジャストなら true */
  onEvadeStart(threats: EnemyThreat[]): boolean {
    if (!this.on) return false;
    this.invulnLeft = this.invulnTicks;
    this.lastInvulnTicks = 0;
    const p = this.pos();
    let lead = -1;
    for (const t of threats) {
      if (t.landed) continue;
      if (Math.hypot(p.x - t.x, p.z - t.z) > t.reach + J.reachMargin) continue;
      const early = t.phase === 'telegraph' && t.startsIn <= J.window;
      const late = t.phase === 'attack' && t.activeFor <= J.lateGrace;
      if (early || late) lead = Math.max(lead, t.startsIn);
    }
    if (lead < 0) return false;
    this.justs++;
    this.lastJustTick = this.tickOf();
    this.lastJustLead = lead;
    this.slowLeft = this.slowStepsTotal;
    this.ghostWait = 0;
    return true;
  }

  /** 無敵で攻撃を当てさせなかった（EnemyAI.canHit が false を返した）回数を数える */
  blocked(): void {
    this.dodged++;
  }

  /** スローの長さ (step)。実時間 slowTime の間に slowScale 倍で進む step 数（切り上げ。PBI-50 で実時間の時計から step へ。フレームの揺れで数がぶれない） */
  get slowStepsTotal(): number {
    return Math.max(0, Math.ceil((J.slowTime * J.slowScale) / LOOP.fixedDt - DEFENSE.tickEpsilon));
  }

  /** ヒットストップで止めた step ごとに呼ぶ。規則 pauseSlowOnHitStop が false（S018）ならスローの時計も進める */
  onHitStopStep(): void {
    if (this.on && this.slowLeft > 0 && !J.pauseSlowOnHitStop) this.slowLeft--;
  }

  /** シミュレーション step の最後（敵 AI の当たり判定の後）に呼ぶ */
  updateSim(): void {
    if (!this.on) { if (this.invulnLeft > 0 || this.slowLeft > 0) this.reset(); return; }
    if (this.slowLeft > 0) { this.slowSteps++; this.slowLeft--; }
    if (this.invulnLeft > 0) { this.invulnLeft--; this.lastInvulnTicks++; }
  }

  /** 描画: スロー中は残像を出してフェードさせる。hitStopping: ヒットストップ中（J.pauseSlowOnHitStop なら残像の生成も止める。PBI-50） */
  updateFx(realDt: number, freeze = false, hitStopping = false): void {
    if (!this.on) { if (this.ghosts.length) this.clearGhosts(); return; }
    if (freeze) return;
    if (this.slowLeft > 0 && !(hitStopping && J.pauseSlowOnHitStop)) {
      this.ghostWait -= realDt;
      if (this.ghostWait <= 0) { this.spawnGhost(); this.ghostWait = J.ghostInterval; }
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.life -= realDt;
      if (g.life <= 0) { this.scene.remove(g.mesh); (g.mesh.material as THREE.Material).dispose(); this.ghosts.splice(i, 1); continue; }
      (g.mesh.material as THREE.MeshBasicMaterial).opacity = J.ghostOpacity * (g.life / Math.max(J.ghostLife, Number.EPSILON));
    }
  }

  /** 表示中の残像の数（smoke 用） */
  get ghostCount(): number {
    return this.ghosts.length;
  }

  private spawnGhost(): void {
    if (this.ghosts.length >= J.ghostMax) {
      const old = this.ghosts.shift();
      if (old) { this.scene.remove(old.mesh); (old.mesh.material as THREE.Material).dispose(); }
    }
    const { geometry, matrix } = this.body.ghost();
    const mesh = new THREE.Mesh(geometry, this.mat.clone());
    this.ghostRef = (this.ghostRef % J.ghostMax) + 1;
    mesh.material.setValues(paintOnce(PLAYER_SILHOUETTE.stencilRef + this.ghostRef));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(matrix);
    this.scene.add(mesh);
    this.ghosts.push({ mesh, life: J.ghostLife });
  }

  private clearGhosts(): void {
    for (const g of this.ghosts) { this.scene.remove(g.mesh); (g.mesh.material as THREE.Material).dispose(); }
    this.ghosts = [];
  }

  /** 層 OFF / 敵 AI OFF: 無敵・スロー・残像を捨てる */
  reset(): void {
    this.invulnLeft = 0;
    this.slowLeft = 0;
    this.clearGhosts();
  }
}
