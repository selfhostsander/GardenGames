import { GameHen } from './hen';
import type { CageDoor } from './world';

export class LightHen extends GameHen {
  constructor(door: CageDoor) {
    super('light', 'white', door);
  }
}
