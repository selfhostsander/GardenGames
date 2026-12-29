import { GameHen } from './hen';
import type { CageDoor } from './world';

export class PetrykHen extends GameHen {
  constructor(door: CageDoor) {
    super('petryk', 'white', door);
  }
}
