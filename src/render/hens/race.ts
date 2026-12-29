import { GameHen } from './hen';
import type { CageDoor } from './world';

export class RaceHen extends GameHen {
  constructor(door: CageDoor) {
    super('race', 'copper', door);
  }
}
