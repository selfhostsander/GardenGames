/** Het weer in de tuin. De host bewaart het, en tijdens een ronde blijft het zo. */
export const WEATHERS = ['sun', 'rain', 'mist', 'storm', 'night'] as const;
export type Weather = (typeof WEATHERS)[number];
export const isWeather = (value: unknown): value is Weather => WEATHERS.includes(value as Weather);
