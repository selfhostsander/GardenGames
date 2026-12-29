import { GameHen } from './hen';
import type { CageDoor } from './world';

export class ImpostorHen extends GameHen {
  constructor(door: CageDoor) {
    super('impostor', 'grey', door);
  }
}
