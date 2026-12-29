import { GameHen } from './hen';
import type { CageDoor } from './world';

export class HideHen extends GameHen {
  constructor(door: CageDoor) {
    super('hide', 'white', door);
  }
}
