import type { Course, Kind, Obstacle } from './course';

const box = (id: string, kind: Kind, x: number, z: number, w: number, d: number, h: number, turn?: number): Obstacle => ({ id, kind, x, z, w, d, h, ...(turn ? { turn } : {}) });
const disc = (id: string, kind: Kind, x: number, z: number, r: number, h: number): Obstacle => box(id, kind, x, z, r * 2, r * 2, h);
const QUARTER = Math.PI / 2;

/**
 * De baan voor de parkourtuin. Hij slingert in vijf banen van de vlonder naar het terras, en aan elke bocht zit een
 * controlepunt. Een sprong komt 68 centimeter hoog. Alles na de opstap is minstens 76 centimeter, dus wie valt, kan niet
 * halverwege weer op de baan klimmen.
 */
export const parkourCourse: Course = {
  start: { x: -1.6, z: -8.2, w: 2, d: 2, yaw: -QUARTER },
  obstacles: [
    // Vlonder: de opstap.
    box('zak', 'zak potgrond', 0.3, -8.2, 0.75, 0.5, 0.3),
    box('krat', 'krat', 1.25, -8.2, 0.5, 0.5, 0.55),
    box('tuintafel', 'tuintafel', 2.75, -8.1, 1.4, 0.8, 0.76),
    disc('regenton', 'regenton', 4.5, -7.75, 0.3, 0.97),
    box('compostbak', 'compostbak', 4.5, -6.3, 1, 1, 0.95),
    // Naar links: rustig, met grote dingen.
    box('tegels', 'stapel tegels', 4, -4.95, 0.8, 0.6, 0.9),
    box('kweekbak', 'kweekbak', 2.1, -4.95, 1.3, 0.6, 0.9),
    disc('pot1', 'bloempot', 0.75, -4.85, 0.25, 0.9),
    disc('pot2', 'bloempot', -0.2, -5.05, 0.25, 1),
    box('plank1', 'plank', -2.1, -4.9, 2.3, 0.28, 1),
    box('oppottafel', 'oppottafel', -4.45, -4.5, 1.1, 0.8, 0.95),
    // Naar rechts: de eerste keuze.
    disc('stam1', 'boomstam', -4.4, -3.3, 0.2, 1),
    disc('stam2', 'boomstam', -3.7, -2.55, 0.2, 1.05),
    box('kruiwagen', 'kruiwagen', -2.4, -2.6, 0.9, 0.6, 0.85, QUARTER),
    box('bak1', 'plantenbak', -1.6, -1.45, 0.5, 0.5, 0.95),
    disc('kruk', 'kruk', -0.75, -1.5, 0.19, 0.95),
    disc('rondetafel', 'ronde tafel', -0.1, -2.6, 0.5, 0.9),
    box('muurtje', 'muurtje', 1.7, -2.6, 1.6, 0.26, 1),
    box('kliko', 'kliko', 3.65, -2.5, 0.58, 0.66, 1.07),
    box('kussenbox1', 'kussenbox', 4.7, -1.2, 0.9, 0.8, 1.05),
    // Naar links: een smalle balk en de tweede keuze.
    box('kratten1', 'krat', 4.35, 0.05, 0.5, 0.5, 1.1),
    box('balk1', 'balk', 2.5, 0.1, 2.3, 0.16, 1.1),
    box('houtstapel', 'houtstapel', 0.3, 0.05, 1.2, 0.5, 1.15),
    disc('pot3', 'bloempot', -0.75, 0.85, 0.22, 1.1),
    disc('pot4', 'bloempot', -1.5, 0.9, 0.22, 1.15),
    box('hok', 'konijnenhok', -2.3, 0.05, 1, 0.6, 1.15),
    disc('stam3', 'boomstam', -3.5, 0.15, 0.19, 1.2),
    box('pallets', 'pallets', -4.55, 1.05, 0.95, 0.95, 1.15),
    // Naar rechts: kleine paaltjes, en een sprong over het pad waar je voor moet rennen.
    disc('paal1', 'paal', -4.45, 2.25, 0.16, 1.2),
    box('barbecue', 'barbecue', -3.1, 2.65, 1.1, 0.55, 1.15),
    disc('paal2', 'paal', -1.75, 2.95, 0.16, 1.2),
    disc('paal3', 'paal', -0.95, 2.35, 0.16, 1.25),
    disc('paal4', 'paal', -0.15, 2.9, 0.16, 1.3),
    box('balk2', 'balk', 1.35, 2.65, 1.8, 0.14, 1.3),
    box('bak2', 'plantenbak', 3.75, 2.65, 0.6, 0.6, 1.3),
    box('kussenbox2', 'kussenbox', 4.55, 4.05, 0.9, 0.9, 1.3),
    // Naar links, langs het schaduwdoek.
    box('plank2', 'plank', 2.75, 4.3, 1.9, 0.24, 1.4),
    disc('ton2', 'regenton', 0.95, 4.35, 0.28, 1.45),
    box('vogelhuisje', 'vogelhuisje', 0, 3.75, 0.4, 0.4, 1.55),
    box('tuinkast', 'tuinkast', -1.35, 4.6, 0.9, 0.7, 1.6),
    // Omhoog, naar de speeltoren op het terras.
    box('kratten2', 'krat', -2.6, 5.3, 0.5, 0.5, 1.8),
    disc('stam4', 'boomstam', -3.75, 5.95, 0.2, 2),
    box('balk3', 'balk', -4.4, 7.5, 1.8, 0.14, 2.1, QUARTER),
    box('speeltoren', 'speeltoren', -3, 9, 1.3, 1.2, 2.3),
  ],
  route: [
    'zak', 'krat', 'tuintafel', 'regenton', 'compostbak',
    'tegels', 'kweekbak', 'pot1', 'pot2', 'plank1', 'oppottafel',
    'stam1', 'stam2', 'kruiwagen', 'bak1', 'kruk', 'rondetafel', 'muurtje', 'kliko', 'kussenbox1',
    'kratten1', 'balk1', 'houtstapel', 'pot3', 'pot4', 'hok', 'stam3', 'pallets',
    'paal1', 'barbecue', 'paal2', 'paal3', 'paal4', 'balk2', 'bak2', 'kussenbox2',
    'plank2', 'ton2', 'vogelhuisje', 'tuinkast',
    'kratten2', 'stam4', 'balk3', 'speeltoren',
  ],
  shortcuts: [
    { from: 'kruiwagen', to: 'rondetafel' },
    { from: 'houtstapel', to: 'hok' },
    { from: 'barbecue', to: 'paal3' },
    { from: 'ton2', to: 'tuinkast' },
  ],
  checkpoints: ['compostbak', 'oppottafel', 'kussenbox1', 'pallets', 'kussenbox2', 'tuinkast'],
  entry: ['zak', 'krat', 'tuintafel'],
};
