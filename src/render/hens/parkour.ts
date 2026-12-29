import { GameHen } from './hen';
import type { CageDoor } from './world';

export class ParkourHen extends GameHen {
  constructor(door: CageDoor) {
    super('parkour', 'speckled', door);
  }
}
