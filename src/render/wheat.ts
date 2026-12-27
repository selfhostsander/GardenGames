import * as THREE from 'three';
import { wheatLayout } from '../maps/wheatLayout';
import { bakeGarden } from './bake';
import { createDoll, type DollView } from './doll';
import { buildWheatField } from './wheatField';
import { buildWheatHall } from './wheatHall';

/** Zoveel seconden doet het starthek erover om in de grond te zakken. */
const GATE_TIME = 0.7;

export interface WheatView {
  root: THREE.Group;
  /** Laat het starthek zakken, of zet het weer neer. */
  setDoor(open: boolean): void;
  update(dt: number): void;
  girl: DollView;
  /** Wat er op de klok staat, zoals `1:30`, en of de cijfers rood zijn. */
  setClock(text: string, isRed?: boolean): void;
}

/** De Tarwetuin, met alles wat stilstaat samengevoegd. */
export function buildWheat(): WheatView {
  const { fence, ...view } = buildWheatParts();
  bakeGarden(view.root, [fence, view.girl.root]);
  return view;
}

/** Elk voorwerp nog los en met zijn naam, voor de tests. */
export function buildWheatParts(): WheatView & { fence: THREE.Group } {
  const root = new THREE.Group();
  root.name = 'Tarwetuin';
  const { fence, setClock } = buildWheatHall(root);
  buildWheatField(root);

  const girl = createDoll();
  const { x, z, yaw, size } = wheatLayout.girl;
  girl.root.position.set(x, 0, z);
  girl.root.rotation.y = yaw;
  girl.root.scale.setScalar(size);
  root.add(girl.root);

  let wanted = 0;
  let sunk = 0;
  return {
    root, fence, girl, setClock,
    setDoor: (open) => (wanted = Number(open)),
    update: (dt) => {
      if (sunk === wanted) return;
      sunk = wanted > sunk ? Math.min(1, sunk + dt / GATE_TIME) : Math.max(0, sunk - dt / GATE_TIME);
      fence.position.y = -sunk * sunk * (wheatLayout.gate.height + 0.1);
      fence.visible = sunk < 1;
    },
  };
}
