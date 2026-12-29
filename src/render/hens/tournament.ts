import { GameHen } from './hen';
import type { CageDoor } from './world';

export class TournamentHen extends GameHen {
  constructor(door: CageDoor) {
    super('tournament', 'gold', door);
  }
}
