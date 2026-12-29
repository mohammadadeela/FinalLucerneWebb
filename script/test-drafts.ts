// Work saved as it is done (the bulk upload): open on a phone and on a computer at once, nothing done on one is undone by the other.
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createDraftStore, type DraftStore } from "../client/src/lib/adminDraft";

// ── Stand-ins: browsers with pages, a server with its rule (server/adminDrafts.ts), and time that runs fast ──
const FAST = 40;
const realTimeout = setTimeout, realInterval = setInterval;
const wait = (ms: number) => new Promise<void>((done) => realTimeout(done, ms / FAST));

type Saved = { state: any; modifiedAt: number };
let server: Saved | null = null;
class Browser {
  offline = false;
  storage = new Map<string, string>();
  pages: Page[] = [];
}
class Page {
  visible = true;
  closed = false;
  heard: [string, (event: any) => void][] = [];
  draft!: DraftStore;
  constructor(readonly browser: Browser) {
    browser.pages.push(this);
    this.do(() => (this.draft = createDraftStore("work", { products: [], groups: {}, step: 1 }, ["step"])));
  }
  do<T>(work: () => T): T {
    return here.run(this, work);
  }
  hear(type: string, event: any = {}) {
    if (!this.closed) this.do(() => this.heard.filter(([t]) => t === type).forEach(([, listener]) => listener(event)));
  }
  /** Its page is entered, and stays open. */
  async enter() {
    await this.do(() => this.draft.sync());
    this.do(() => this.draft.watch());
    return this;
  }
  close() {
    this.hear("pagehide");
    this.closed = true;
  }
  set(key: string, value: any) {
    this.do(() => this.draft.set(key, value));
  }
  get products(): string[] {
    return this.draft.get<any[]>("products").map((p) => `${p.id}${p.price ? `:${p.price}` : ""}`);
  }
  remove(id: string) {
    this.set("products", (prev: any[]) => prev.filter((p) => p.id !== id));
  }
  price(id: string, price: number) {
    this.set("products", (prev: any[]) => prev.map((p) => (p.id === id ? { ...p, price } : p)));
  }
}
const here = new AsyncLocalStorage<Page>();
const page = () => here.getStore()!;
const listen = (type: string, listener: any) => void page().heard.push([type, listener]);
const deaf = (type: string, listener: any) => void (page().heard = page().heard.filter(([t, l]) => t !== type || l !== listener));
const unlessClosed = (work: () => void) => {
  const mine = here.getStore();
  return () => mine?.closed || work();
};
Object.assign(globalThis, {
  document: { get visibilityState() { return page().visible ? "visible" : "hidden"; }, addEventListener: listen, removeEventListener: deaf },
  window: { addEventListener: listen, removeEventListener: deaf },
  localStorage: {
    getItem: (key: string) => page().browser.storage.get(key) ?? null,
    removeItem: (key: string) => void page().browser.storage.delete(key),
    setItem(key: string, newValue: string) {
      const from = page();
      from.browser.storage.set(key, newValue);
      for (const other of from.browser.pages) if (other !== from) queueMicrotask(() => other.hear("storage", { key, newValue }));
    },
  },
  setTimeout: (work: () => void, ms = 0) => realTimeout(unlessClosed(work), ms / FAST),
  setInterval: (work: () => void, ms = 0) => realInterval(unlessClosed(work), ms / FAST).unref(),
  fetch: async (url: string, init?: { method?: string; body?: string }) => {
    const from = page(), { offline } = from.browser;
    await wait(60);
    if (offline) throw new TypeError("Failed to fetch");
    const answer = async (status: number, body: unknown) => {
      if (from.closed) await new Promise(() => {}); // (nobody is there to hear it)
      return { ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) };
    };
    if (init?.method === "PUT") {
      const { state, modifiedAt, base } = JSON.parse(init.body!);
      if (server && (base == null ? server.modifiedAt > modifiedAt : server.modifiedAt !== base)) return answer(409, { draft: server });
      server = { state, modifiedAt: server ? Math.max(modifiedAt, server.modifiedAt + 1) : modifiedAt };
      return answer(200, { ok: true, modifiedAt: server.modifiedAt });
    }
    return answer(200, { draft: server && server.modifiedAt !== Number(new URL(url, "http://shop").searchParams.get("since")) ? server : null });
  },
});
const onServer = () => (server!.state.products ?? []).map((p: any) => `${p.id}${p.price ? `:${p.price}` : ""}`);
const things = (...ids: string[]) => ids.map((id) => ({ id }));

async function start() {
  server = null;
  const computer = new Browser(), phone = new Browser();
  const a = await new Page(computer).enter();
  a.set("products", things("x", "y", "z"));
  a.set("step", 4);
  await wait(3000);
  return { computer, phone, a, b: await new Page(phone).enter() };
}

(async () => {
  // Deleted on the phone while the computer has them open: gone there too, and nothing typed there brings them back.
  let { computer, phone, a, b } = await start();
  assert.deepEqual([b.products, b.draft.get("step")], [["x", "y", "z"], 4]);
  b.remove("x");
  a.price("y", 50); // (at the same moment)
  await wait(9000);
  assert.deepEqual([a.products, b.products, onServer()], [["y:50", "z"], ["y:50", "z"], ["y:50", "z"]]);
  // Both at once, again and again.
  for (let i = 1; i <= 5; i++) {
    a.price("y", i);
    b.price("z", 10 * i);
    if (i === 3) b.set("groups", (prev: any) => ({ ...prev, y: 1 }));
    if (i === 4) a.set("groups", (prev: any) => ({ ...prev, z: 2 }));
    await wait(700);
  }
  await wait(9000);
  assert.deepEqual([a.products, b.products, onServer()], [["y:5", "z:50"], ["y:5", "z:50"], ["y:5", "z:50"]]);
  assert.deepEqual([a.draft.get("groups"), b.draft.get("groups")], [{ y: 1, z: 2 }, { y: 1, z: 2 }]);
  // Each open page stays at its own step; one that is entered goes to the last one.
  b.set("step", 2);
  await wait(9000);
  assert.deepEqual([a.draft.get("step"), b.draft.get("step")], [4, 2]);
  assert.equal((await new Page(new Browser()).enter()).draft.get("step"), 2);
  // Starting over is for every device.
  b.do(() => b.draft.clear());
  await wait(9000);
  assert.deepEqual([a.products, b.products, onServer(), a.draft.get("groups")], [[], [], [], {}]);

  // Offline: kept, and made on what the others did meanwhile once the connection is back.
  ({ computer, phone, a, b } = await start());
  phone.offline = true;
  b.remove("x");
  a.price("z", 9);
  await wait(6000);
  assert.deepEqual([b.products, onServer()], [["y", "z"], ["x", "y", "z:9"]]);
  phone.offline = false;
  b.hear("online");
  await wait(9000);
  assert.deepEqual([a.products, b.products, onServer()], [["y", "z:9"], ["y", "z:9"], ["y", "z:9"]]);

  // Closed at once after a change: sent as it closes.
  b.remove("y");
  b.close();
  await wait(9000);
  assert.deepEqual([a.products, onServer()], [["z:9"], ["z:9"]]);

  // Closed with no connection: sent when it is opened again, unless something newer was saved.
  ({ computer, phone, a, b } = await start());
  phone.offline = true;
  b.remove("x");
  await wait(500);
  b.close();
  phone.offline = false;
  b = await new Page(phone).enter();
  assert.deepEqual([b.products, onServer()], [["y", "z"], ["y", "z"]]);
  await wait(9000);
  phone.offline = true;
  b.remove("y");
  await wait(500);
  b.close();
  phone.offline = false;
  a.price("z", 3);
  await wait(3000);
  b = await new Page(phone).enter();
  assert.deepEqual([b.products, onServer()], [["y", "z:3"], ["y", "z:3"]]);

  // Two tabs of one browser.
  const tab = await new Page(computer).enter();
  tab.remove("y");
  await wait(100);
  assert.deepEqual([a.products, tab.products], [["z:3"], ["z:3"]]);
  a.price("z", 4);
  await wait(9000);
  assert.deepEqual([a.products, tab.products, b.products, onServer()], [["z:4"], ["z:4"], ["z:4"], ["z:4"]]);

  // What a browser saved before the copies said what they were made from: it is used, unless the server has something newer.
  for (const [at, products] of [[Date.now() + 60_000, ["mine"]], [1000, ["z:4"]]] as const) {
    const old = new Browser();
    old.storage.set([...computer.storage.keys()][0], JSON.stringify({ state: { products: things("mine"), step: 4 }, modifiedAt: at }));
    const was = server;
    assert.deepEqual([(await new Page(old).enter()).products, onServer()], [products, products]);
    server = was;
  }
  // A look with nothing new brings nothing and changes nothing.
  const { modifiedAt } = server!;
  await wait(12_000);
  assert.equal(server!.modifiedAt, modifiedAt);
  console.log("work saved as it is done, on several devices at once: ok");
  process.exit(0);
})();
