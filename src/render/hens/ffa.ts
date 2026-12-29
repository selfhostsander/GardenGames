import { GameHen } from './hen';
import type { CageDoor } from './world';

export class BoxerHen extends GameHen {
  constructor(door: CageDoor) {
    super('ffa', 'black', door);
  }
}
