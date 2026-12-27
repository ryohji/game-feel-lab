// 関節つきの骨組み（PBI-74a。層 swModel）: tuning.ts の RigSpec（関節と、プリミティブの部品）から 1 つの SkinnedMesh を作る。
// 部品は 1 つの関節にだけ付く（曲がるのは関節だけ）。色ごとに面をまとめるので、描画呼び出しは色の数 + 重ね描き 1 回で済む。
// three.js は物を作るたびに Math.random を使うので、層 OFF の間は作らないこと（BodyLook が守る）。
import * as THREE from 'three';
import { RIG, type PoseTable, type RigPart, type RigSpec } from '../tuning';

const SIDES = [['R', 1], ['L', -1]] as const;
const RAD = THREE.MathUtils.DEG2RAD;

/** 部品の形（部品の中心が原点） */
function partGeometry(p: RigPart): THREE.BufferGeometry {
  const [a, b, c] = p.size;
  if (p.shape === 'box') return new THREE.BoxGeometry(a, b, c);
  if (p.shape === 'ball') return new THREE.IcosahedronGeometry(1, RIG.ballDetail).scale(a, b, c);
  return new THREE.CylinderGeometry(c, a, b, RIG.prismSides).scale(p.flat?.[0] ?? 1, 1, p.flat?.[1] ?? 1);
}

export class Rig {
  /** 向き（rotation.y）を回す入れ物。原点 = 足元 */
  readonly group = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;
  readonly materials: THREE.MeshStandardMaterial[];
  /** 関節（mirror の関節は「名前R」「名前L」） */
  readonly bones = new Map<string, THREE.Bone>();
  /** 根元の関節の休みの高さ (m) */
  private readonly rootY: number;
  private readonly root: THREE.Bone;

  constructor(private readonly spec: RigSpec) {
    this.group.name = 'bodyModel'; // scripts/tick-compare.mjs が見る
    const rest = new Map<string, THREE.Vector3>(); // 足元から見た関節の休みの位置
    const list: THREE.Bone[] = [];
    for (const [name, j] of Object.entries(spec.joints)) {
      for (const [side, z] of j.mirror ? SIDES : ([['', 1]] as const)) {
        const parent = j.parent === null ? null : j.parent + (spec.joints[j.parent].mirror ? side : '');
        const bone = new THREE.Bone();
        bone.name = name + side;
        bone.position.set(j.at[0], j.at[1], j.at[2] * z);
        bone.rotation.order = 'YZX'; // ひねり → 前後 → 左右
        if (parent !== null) this.bones.get(parent)!.add(bone);
        rest.set(bone.name, bone.position.clone().add(parent === null ? new THREE.Vector3() : rest.get(parent)!));
        this.bones.set(bone.name, bone);
        list.push(bone);
      }
    }
    this.root = list[0];
    this.rootY = this.root.position.y;
    const colors = Object.keys(spec.colors);
    this.materials = colors.map((c) => new THREE.MeshStandardMaterial({ color: spec.colors[c], flatShading: true }));
    this.mesh = new THREE.SkinnedMesh(this.build(colors, list, rest), this.materials);
    this.mesh.add(this.root);
    this.mesh.updateMatrixWorld(true); // 骨の休みの位置を Skeleton に読ませる
    this.mesh.bind(new THREE.Skeleton(list), new THREE.Matrix4());
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, RIG.boundRadius / 2, 0), RIG.boundRadius);
    this.group.add(this.mesh);
  }

  /** 全部品を色の順に 1 つの形へまとめる。法線は flatShading が面から出すので持たない */
  private build(colors: string[], list: THREE.Bone[], rest: Map<string, THREE.Vector3>): THREE.BufferGeometry {
    const pos: number[] = []; const skin: number[] = []; const weight: number[] = []; const index: number[] = [];
    const out = new THREE.BufferGeometry();
    const v = new THREE.Vector3();
    colors.forEach((color, material) => {
      const start = index.length;
      for (const p of this.spec.parts) {
        if (p.color !== color) continue;
        const g = partGeometry(p);
        if (p.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.rot[2] * RAD, p.rot[1] * RAD, p.rot[0] * RAD, 'YZX')));
        const at = g.getAttribute('position');
        for (const [side, z] of this.spec.joints[p.joint].mirror ? SIDES : ([['', 1]] as const)) {
          const joint = rest.get(p.joint + side)!;
          const bone = list.findIndex((b) => b.name === p.joint + side);
          const base = pos.length / 3;
          for (let i = 0; i < at.count; i++) {
            v.fromBufferAttribute(at, i);
            pos.push(joint.x + p.at[0] + v.x, joint.y + p.at[1] + v.y, joint.z + (p.at[2] + v.z) * z);
            skin.push(bone, 0, 0, 0);
            weight.push(1, 0, 0, 0);
          }
          const n = g.index?.count ?? at.count;
          for (let i = 0; i < n; i += 3) {
            const t = [0, 1, 2].map((k) => base + (g.index ? g.index.getX(i + k) : i + k));
            index.push(t[0], ...(z > 0 ? [t[1], t[2]] : [t[2], t[1]])); // 鏡写しは面の向きも裏返す
          }
        }
        g.dispose();
      }
      out.addGroup(start, index.length - start, material);
    });
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skin, 4));
    out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    out.setIndex(index);
    return out;
  }

  /** 全関節を休みの姿勢へ戻す（姿勢は毎 tick ここから足していく） */
  reset(): void {
    this.bones.forEach((b) => b.rotation.set(0, 0, 0));
    this.root.position.y = this.rootY;
  }

  /** 姿勢の表 t を k 倍して足す。左の関節は左右対称に、alternate なら逆の足として逆向きに足す */
  add(t: PoseTable, k: number, alternate = false): void {
    for (const name in t) {
      const [pitch, yaw, roll] = t[name];
      const mirror = this.spec.joints[name]?.mirror;
      for (const [side, z] of mirror ? SIDES : ([['', 1]] as const)) {
        const s = k * RAD * (alternate ? z : 1);
        this.turn(name + side, pitch * s, yaw * s * z, roll * s * z);
      }
    }
  }

  /** 関節 1 つに角度 (rad) を足す（骨組みにない名前は無視 = 体格で関節が違ってもよい） */
  turn(name: string, pitch: number, yaw = 0, roll = 0): void {
    const r = this.bones.get(name)?.rotation;
    if (r) r.set(r.x + roll, r.y + yaw, r.z + pitch);
  }

  /** 低い方の足が地面に着く高さへ体を下ろし、lift (m) だけ浮かせる */
  ground(lift: number): void {
    const { shin, foot } = this.spec.joints;
    const reach = (side: string): number => {
      const a = this.bones.get(`thigh${side}`)!.rotation.z;
      return -shin.at[1] * Math.cos(a) - foot.at[1] * Math.cos(a + this.bones.get(`shin${side}`)!.rotation.z);
    };
    this.root.position.y = this.rootY + shin.at[1] + foot.at[1] + Math.max(reach('R'), reach('L')) + lift;
  }

  /** 今の姿勢の頂点を、anchor から見た位置で out に書く（残像用） */
  bake(out: THREE.BufferAttribute, anchor: THREE.Object3D): void {
    anchor.updateWorldMatrix(true, false);
    this.group.updateMatrixWorld(true); // SkinnedMesh は updateMatrixWorld の中で骨の基準も更新する
    const m = anchor.matrixWorld.clone().invert().multiply(this.mesh.matrixWorld);
    const v = new THREE.Vector3();
    for (let i = 0; i < out.count; i++) {
      this.mesh.getVertexPosition(i, v).applyMatrix4(m);
      out.setXYZ(i, v.x, v.y, v.z);
    }
    out.needsUpdate = true;
  }
}
