import { heardFrom, type Ear } from './audio/hearing';
import type { Sounds } from './audio/sounds';
import { goals } from './maps/football';
import type { BallView } from './net/ball';
import type { SceneView } from './render/scene';
import { BALL_RADIUS } from './sim/football';

/** Zoveel verandering van snelheid, in meters per seconde, hoor je als een tik. */
const TAP = 0.7;
/** Binnen deze afstand van een pot klinkt een stuiter naar aardewerk. */
const CLAY = 0.62;

/** Laat de bal zien en horen. Alles volgt uit waar hij is, hoe vaak er geschoten is en wat de stand is. */
export class FootballShow {
  private last: BallView | null = null;
  private speed: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
  /** Seconden tot er weer een tik te horen mag zijn. */
  private hush = 0;
  private kicks = 0;

  constructor(private readonly view: SceneView, private readonly sounds: Sounds) {}

  /** Elk beeld. Zonder bal is er een ronde bezig. */
  update(ball: BallView | null, ear: Ear, dt: number): void {
    const { last } = this;
    this.last = ball;
    this.view.showBall(ball);
    if (!ball) return;
    if (!last) {
      this.kicks = ball.kicks;
      this.speed = { x: 0, y: 0, z: 0 };
      return;
    }
    if (dt <= 0) return;
    const heard = heardFrom(ear, { x: ball.x, y: ball.y + BALL_RADIUS, z: ball.z });
    const speed = { x: (ball.x - last.x) / dt, y: (ball.y - last.y) / dt, z: (ball.z - last.z) / dt };
    const change = Math.hypot(speed.x - this.speed.x, speed.y - this.speed.y, speed.z - this.speed.z);
    this.speed = speed;
    this.hush = Math.max(0, this.hush - dt);
    if (ball.kicks > this.kicks) {
      this.kicks = ball.kicks;
      this.sounds.ballKick(heard);
      this.hush = 0.15;
    } else if (change > TAP && this.hush === 0) {
      const isClay = goals.some((goal) => Math.hypot(goal.x - ball.x, goal.z - ball.z) < CLAY);
      this.sounds.ballTap(heard, Math.min(1, change / 5), isClay);
      this.hush = 0.09;
    }
    const scored = ball.left > last.left ? 0 : ball.right > last.right ? 1 : null;
    if (scored === null) return;
    this.sounds.ballGoal(heard);
    this.view.celebrateGoal(goals[scored]!);
  }
}
