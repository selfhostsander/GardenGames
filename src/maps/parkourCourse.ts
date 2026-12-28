import type { Course, Kind, Obstacle } from './course';
import { sailLayout } from './sailLayout';

const box = (id: string, kind: Kind, x: number, z: number, w: number, d: number, h: number, turn?: number): Obstacle => ({ id, kind, x, z, w, d, h, ...(turn ? { turn } : {}) });
const disc = (id: string, kind: Kind, x: number, z: number, r: number, h: number): Obstacle => box(id, kind, x, z, r * 2, r * 2, h);
const QUARTER = Math.PI / 2;

/**
 * De baan voor de parkourtuin. Hij slingert in vijf banen van de vlonder naar het terras, en aan elke bocht zit een
 * controlepunt. Hij begint laag en gaat steeds hoger, tot 3 meter, met in elke baan een paar lage dingen ertussen. Een sprong
 * komt 68 centimeter hoog. Alles na de opstap is minstens 88 centimeter, dus wie valt, kan niet halverwege weer op de baan
 * klimmen.
 */
export const parkourCourse: Course = {
  start: { x: -1.6, z: -8.2, w: 2, d: 2, yaw: -QUARTER },
  // De hele vlonder.
  floor: sailLayout.deck,
  obstacles: [
    // Vlonder: laag beginnen.
    box('zak', 'zak potgrond', 0.3, -8.2, 0.75, 0.5, 0.3),
    box('krat', 'krat', 1.25, -8.2, 0.5, 0.5, 0.55),
    box('tuintafel', 'tuintafel', 2.75, -8.1, 1.4, 0.8, 0.76),
    disc('regenton', 'regenton', 4.5, -7.75, 0.3, 0.97),
    box('compostbak', 'compostbak', 4.5, -6.3, 1, 1, 1.1),
    // Naar links, rustig omhoog. Laag: de kweekbak.
    box('tegels', 'stapel tegels', 4, -4.95, 0.8, 0.6, 1.1),
    box('kweekbak', 'kweekbak', 2.1, -4.95, 1.3, 0.6, 0.88),
    disc('pot1', 'bloempot', 0.75, -4.85, 0.25, 1.15),
    disc('pot2', 'bloempot', -0.2, -5.05, 0.25, 1.35),
    box('plank1', 'plank', -2.1, -4.9, 2.3, 0.28, 1.45),
    box('pallets1', 'pallets', -4.45, -4.5, 1.1, 0.8, 1.5),
    // Naar rechts, met de eerste keuze. Laag: de kruiwagen en de kliko.
    disc('stam1', 'boomstam', -4.4, -3.3, 0.2, 1.6),
    disc('stam2', 'boomstam', -3.7, -2.55, 0.2, 1.7),
    box('kruiwagen', 'kruiwagen', -2.4, -2.6, 0.9, 0.6, 0.88, QUARTER),
    box('bak1', 'plantenbak', -1.6, -1.45, 0.5, 0.5, 1.2),
    disc('stam5', 'boomstam', -0.75, -1.5, 0.19, 1.5),
    disc('rondetafel', 'ronde tafel', -0.1, -2.6, 0.5, 1.05),
    box('muurtje', 'muurtje', 1.7, -2.6, 1.6, 0.26, 1.4),
    box('kliko', 'kliko', 3.65, -2.5, 0.58, 0.66, 1.07),
    box('kast1', 'tuinkast', 4.7, -1.2, 0.9, 0.8, 1.5),
    // Naar links over een smalle balk, met de tweede keuze. Laag: het konijnenhok.
    box('kratten1', 'krat', 4.35, 0.05, 0.5, 0.5, 1.75),
    box('balk1', 'balk', 2.5, 0.1, 2.3, 0.16, 1.8),
    box('houtstapel', 'houtstapel', 0.3, 0.05, 1.2, 0.5, 1.8),
    disc('pot3', 'bloempot', -0.75, 0.85, 0.22, 1.45),
    disc('pot4', 'bloempot', -1.5, 0.9, 0.22, 1.2),
    box('hok', 'konijnenhok', -2.3, 0.05, 1, 0.6, 1),
    disc('stam3', 'boomstam', -3.5, 0.15, 0.19, 1.5),
    box('pallets', 'pallets', -4.55, 1.05, 0.95, 0.95, 1.9),
    // Naar rechts over paaltjes, met een sprong over het pad waar je voor moet rennen. Laag: de barbecue.
    disc('paal1', 'paal', -4.45, 2.25, 0.16, 2),
    box('barbecue', 'barbecue', -3.1, 2.65, 1.1, 0.55, 1.1),
    disc('paal2', 'paal', -1.75, 2.95, 0.16, 1.55),
    disc('paal3', 'paal', -0.95, 2.35, 0.16, 1.85),
    disc('paal4', 'paal', -0.15, 2.9, 0.16, 2),
    box('balk2', 'balk', 1.35, 2.65, 1.8, 0.14, 2.1),
    box('kratten3', 'krat', 3.75, 2.65, 0.6, 0.6, 2.1),
    box('kast2', 'tuinkast', 4.55, 4.05, 0.9, 0.9, 2.2),
    // Naar links, langs het schaduwdoek. Laag: de regenton.
    box('plank2', 'plank', 2.75, 4.3, 1.9, 0.24, 2.3),
    disc('ton2', 'regenton', 0.95, 4.35, 0.28, 1.2),
    box('vogelhuisje', 'vogelhuisje', 0, 3.75, 0.4, 0.4, 1.65),
    box('tuinkast', 'tuinkast', -1.3, 4.6, 0.9, 0.7, 2),
    // Het laatste stuk omhoog, naar de speeltoren op het terras.
    box('kratten2', 'krat', -2.6, 5.3, 0.5, 0.5, 2.3),
    disc('stam4', 'boomstam', -3.75, 5.95, 0.2, 2.6),
    box('balk3', 'balk', -4.4, 7.5, 1.8, 0.14, 2.8, QUARTER),
    box('speeltoren', 'speeltoren', -3, 9, 1.3, 1.2, 3),
  ],
  route: [
    'zak', 'krat', 'tuintafel', 'regenton', 'compostbak',
    'tegels', 'kweekbak', 'pot1', 'pot2', 'plank1', 'pallets1',
    'stam1', 'stam2', 'kruiwagen', 'bak1', 'stam5', 'rondetafel', 'muurtje', 'kliko', 'kast1',
    'kratten1', 'balk1', 'houtstapel', 'pot3', 'pot4', 'hok', 'stam3', 'pallets',
    'paal1', 'barbecue', 'paal2', 'paal3', 'paal4', 'balk2', 'kratten3', 'kast2',
    'plank2', 'ton2', 'vogelhuisje', 'tuinkast',
    'kratten2', 'stam4', 'balk3', 'speeltoren',
  ],
  shortcuts: [
    { from: 'kruiwagen', to: 'rondetafel' },
    { from: 'houtstapel', to: 'hok' },
    { from: 'paal2', to: 'paal4' },
    { from: 'plank2', to: 'vogelhuisje' },
  ],
  checkpoints: ['compostbak', 'pallets1', 'kast1', 'pallets', 'kast2', 'tuinkast'],
  entry: ['zak', 'krat', 'tuintafel'],
};
