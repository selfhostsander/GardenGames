import { GameHen } from './hen';
import type { CageDoor } from './world';

export class TagHen extends GameHen {
  constructor(door: CageDoor) {
    super('tag', 'orange', door);
  }
}
