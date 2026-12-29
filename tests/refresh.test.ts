import { describe, expect, it } from 'vitest';
import html from '../index.html?raw';

/** Het echte script uit de pagina, want dat staat los van de rest van het spel. */
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => code!).find((code) => code.includes('garden-games-refreshed'))!;
const pageOf = (version: string) => `<head><meta name="version" content="${version}"><meta name="commit" content="abc1234">`;
const MINUTE = 60_000;

interface Setup {
  own?: string;
  /** Wat de website antwoordt, of null zonder internet. */
  online?: string | null;
  /** Wat dit tabblad onthoudt, of null als dat niet mag. */
  tab?: Map<string, string> | null;
  busy?: boolean;
}

/** Een pagina die net geopend is. */
async function open({ own = 'versie 7', online = 'versie 7', tab = new Map(), busy = false }: Setup = {}) {
  const page = { online, busy, now: 0, asked: [] as [string, RequestInit][], reloads: 0 };
  const listeners = new Map<string, (event: unknown) => void>();
  const listen = (type: string, listener: (event: unknown) => void) => void listeners.set(type, listener);
  const document = { hidden: false, querySelector: () => ({ content: own }), addEventListener: listen };
  const storage = {
    getItem: (key: string) => {
      if (!tab) throw new Error('mag niet');
      return tab.get(key) ?? null;
    },
    setItem: (key: string, value: unknown) => void tab?.set(key, String(value)),
  };
  const fetch = async (url: string, options: RequestInit) => {
    page.asked.push([url, options]);
    if (page.online === null) throw new TypeError('geen internet');
    return { text: async () => pageOf(page.online!) };
  };
  const location = { href: 'https://tuin.test/spel/?beeld=laag#tuin=ABCDE', reload: () => page.reloads++ };
  new Function('document', 'fetch', 'sessionStorage', 'location', 'dispatchEvent', 'addEventListener', 'Date', script)(
    document, fetch, storage, location, () => !page.busy, listen, { now: () => page.now },
  );
  const settle = () => new Promise((done) => setTimeout(done));
  await settle();
  return Object.assign(page, {
    async away(ms: number) {
      document.hidden = true;
      listeners.get('visibilitychange')!({});
      page.now += ms;
      document.hidden = false;
      listeners.get('visibilitychange')!({});
      await settle();
    },
    async missing(selector: string | null) {
      listeners.get('error')!({ target: selector ? { matches: (wanted: string) => wanted.includes(selector) } : {} });
      await settle();
    },
  });
}

describe('een nieuwere versie ophalen', () => {
  it('ververst één keer als de website een nieuwere heeft, en vraagt dat buiten de bewaarde pagina om', async () => {
    const tab = new Map<string, string>();
    const page = await open({ online: 'versie 8', tab });
    expect(page.reloads).toBe(1);
    expect(page.asked).toEqual([['https://tuin.test/spel/?beeld=laag#tuin=ABCDE', { cache: 'reload' }]]);
    // Komt de oude toch weer terug, dan speel je die gewoon.
    expect((await open({ online: 'versie 8', tab })).reloads).toBe(0);
    // Bij de volgende versie mag het weer.
    expect((await open({ online: 'versie 9', tab })).reloads).toBe(1);
  });

  it('blijft bij dezelfde versie, een lagere, een onleesbare en zonder internet', async () => {
    for (const online of ['versie 7', 'versie 6', 'versie onbekend', null]) expect((await open({ online })).reloads).toBe(0);
  });

  it('ververst niet als het tabblad niets mag onthouden, want dan kan het blijven rondgaan', async () => {
    expect((await open({ online: 'versie 8', tab: null })).reloads).toBe(0);
  });

  it('vraagt niets op je eigen computer', async () => {
    expect((await open({ own: 'versie 7 (lokaal)', online: 'versie 8' })).asked).toEqual([]);
  });

  it('laat je met rust als het spel dat zegt, en probeert het later weer', async () => {
    const page = await open({ online: 'versie 8', busy: true });
    expect(page.reloads).toBe(0);
    page.busy = false;
    await page.away(6 * MINUTE);
    expect(page.reloads).toBe(1);
  });

  it('kijkt opnieuw als je lang weg was, maar niet na even wisselen', async () => {
    const page = await open();
    page.online = 'versie 8';
    await page.away(4 * MINUTE);
    expect(page.asked).toHaveLength(1);
    await page.away(6 * MINUTE);
    expect(page.reloads).toBe(1);
  });

  it('ververst één keer als het script of de stijl ontbreekt, ook bij dezelfde versie', async () => {
    const page = await open();
    await page.missing('img');
    await page.missing(null);
    expect(page.reloads).toBe(0);
    await page.missing('script');
    await page.missing('stylesheet');
    expect(page.reloads).toBe(1);
  });
});
