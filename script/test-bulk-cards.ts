// The bulk upload's products follow the photos' groups: put together, taken apart, and what was typed on them stays.
import assert from "node:assert/strict";
import { cardsByGroups, colorsSaidAgain, photosWithCards, withGroups, without, withoutColor, type Card, type PhotoGroups } from "../client/src/lib/bulkCards";

type Product = Card & { price: string; variants: { name: string; colorCode: string; mainImage?: string; qty: number }[] };
const HEX: Record<string, string> = { أسود: "#111111", بيج: "#e8d8c0", بني: "#8b5a2b", أحمر: "#b22222" };
/** What the AI writes of one photo. */
const photo = (id: string, color: string): Product => ({
  imageUrl: id, name: `كعب ${color}`, nameAr: `كعب ${color}`, nameEn: `Heel ${id}`, description: `كعب جلد ${id}`, descriptionEn: `A heel ${id}`, price: "",
  variants: [{ name: color, colorCode: HEX[color], mainImage: id, qty: 1 }], extraImages: [],
});
const A = photo("a", "أسود"), B = photo("b", "بيج"), C = photo("c", "بني"), D = photo("d", "أحمر"), A2 = photo("a2", "أسود");
const answers = Object.fromEntries([A, B, C, D, A2].map((p) => [p.imageUrl, p]));
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const made = (fresh: Product[], groups: PhotoGroups) => cardsByGroups<Product>([], copy(fresh), groups, answers);
const photos = (cards: Product[]) => cards.map((p) => [p.imageUrl, ...p.variants.map((v) => v.mainImage), ...(p.extraImages ?? [])].filter((u, i, all) => all.indexOf(u) === i).join("+"));
const colors = (p: Product) => p.variants.map((v) => v.name).join(",");

// Made for the first time.
let cards = made([A, B, C, D], { a: 1, b: 1, c: 1 });
assert.deepEqual(photos(cards), ["a+b+c", "d"]);
assert.equal(colors(cards[0]), "أسود,بيج,بني");
assert.equal(cards[0].name, "كعب");
assert.equal(cards[0].description, "كعب جلد a متوفر باللون أسود وبيج وبني");
assert.equal(cards[1].name, "كعب أحمر");
// Nothing changed: the same list.
assert.equal(cardsByGroups(cards, [], { a: 1, b: 1, c: 1 }, answers), cards);
// (A group of one is no group, whatever is left in it.)
assert.equal(cardsByGroups(cards, [], { a: 1, b: 1, c: 1, d: 2 }, answers), cards);

// One is taken out of the group: a product by itself, right after, with its own words again; the rest say the colours they have.
cards[0] = { ...cards[0], price: "150", variants: cards[0].variants.map((v, i) => ({ ...v, qty: 5 + i })) };
let next = cardsByGroups(cards, [], { a: 1, b: 1 }, answers);
assert.deepEqual(photos(next), ["a+b", "c", "d"]);
assert.equal(next[0].description, "كعب جلد a متوفر باللون أسود وبيج");
assert.deepEqual([next[1].name, next[1].description, next[1].nameEn], ["كعب بني", "كعب جلد c", "Heel c"]);
// What was typed stays, on both of them; the one that didn't change is the very same.
assert.deepEqual(next.map((p) => p.price), ["150", "150", ""]);
assert.deepEqual(next.map((p) => p.variants.map((v) => v.qty)), [[5, 6], [7], [1]]);
assert.equal(next[2], cards[1]);
// Back into the group: as before.
assert.deepEqual(cardsByGroups(next, [], { a: 1, b: 1, c: 1 }, answers)[0], cards[0]);

// Moved to another product, which stays what it is, and two products made one.
const priced = [cards[0], { ...cards[1], price: "90", name: "كعب الصيف" }];
next = cardsByGroups(priced, [], { a: 1, b: 1, c: 2, d: 2 }, answers);
assert.deepEqual([photos(next), next.map((p) => p.price), next[1].name, colors(next[1])], [["a+b", "d+c"], ["150", "90"], "كعب الصيف", "أحمر,بني"]);
next = cardsByGroups([cards[0], ...made([D, A2], { d: 2, a2: 2 })], [], { a: 1, b: 1, c: 2, d: 2, a2: 2 }, answers);
assert.deepEqual([photos(next), colors(next[1])], [["a+b", "d+a2+c"], "أحمر,أسود,بني"]);
assert.deepEqual(photos(cardsByGroups(cards, [], { a: 1, b: 1, c: 1, d: 1 }, answers)), ["a+b+c+d"]);
// All taken apart.
assert.deepEqual(photos(cardsByGroups(cards, [], {}, answers)), ["a", "b", "c", "d"]);
// A new photo joins a product that is there already.
next = cardsByGroups(made([A, B], { a: 1, b: 1 }), [copy(C), copy(D)], { a: 1, b: 1, c: 1 }, answers);
assert.deepEqual(photos(next), ["a+b+c", "d"]);
assert.equal(next[0].description, "كعب جلد a متوفر باللون أسود وبيج وبني");

// Words changed by hand stay with the product's own photo, and its colours are said once.
const typed = made([A, B, C], { a: 1, b: 1, c: 1 }).map((p) => ({ ...p, name: "كعب لوري", nameAr: "كعب لوري", description: `${p.description} مريح` }));
next = cardsByGroups(typed, [], { a: 1, b: 1 }, answers);
assert.deepEqual([next[0].name, next[0].description, next[1].name], ["كعب لوري", "كعب جلد a مريح متوفر باللون أسود وبيج", "كعب بني"]);
// A colour renamed by hand, and one added with no photo of its own.
const colored = made([A, B], { a: 1, b: 1 }).map((p) => ({ ...p, variants: [{ ...p.variants[0], name: "أسود مطفي" }, p.variants[1], { name: "فضي", colorCode: "#c0c0c0", qty: 3 }] }));
next = cardsByGroups(colored, [], {}, answers);
assert.deepEqual(next.map(colors), ["أسود مطفي,فضي", "بيج"]);
// Two photos of one colour: the colour once, the photo beside it; apart, each has its colour, with the name it has now.
const twins = made([A, A2, B], { a: 1, a2: 1, b: 1 });
assert.deepEqual([colors(twins[0]), twins[0].extraImages], ["أسود,بيج", ["a2", "b"]]);
twins[0].variants[0] = { ...twins[0].variants[0], colorCode: "#000000", qty: 9 };
next = cardsByGroups(twins, [], { a: 1, b: 1 }, answers);
assert.deepEqual([photos(next), colors(next[1]), next[1].variants[0].qty], [["a+b", "a2"], "أسود", 9]);

// Photos and a video added by hand stay with the product; they are not a part of it that a group could take.
const dressed = made([A, B], { a: 1, b: 1 }).map((p) => ({ ...p, extraImages: [...p.extraImages!, "side"], videoUrl: "film" }));
assert.equal(cardsByGroups(dressed, [], { a: 1, b: 1 }, answers), dressed);
next = cardsByGroups(dressed, [], {}, answers);
assert.deepEqual(next.map((p) => [p.extraImages, p.videoUrl]), [[["side"], "film"], [[], undefined]]);

// (Also one that has a product of its own.)
const beside = [...made([A], {}).map((p) => ({ ...p, extraImages: ["b"] })), ...made([B], {})];
assert.equal(cardsByGroups(beside, [], {}, answers), beside);
// The main photo's colour, taken off for one from the list, doesn't come back.
const recolored = made([A], {}).map((p) => ({ ...p, variants: [{ name: "فضي", colorCode: "#c0c0c0", qty: 2 }] }));
next = cardsByGroups(recolored, [copy(B)], { a: 1, b: 1 }, answers);
assert.deepEqual([photos(next), next.map(colors)], [["a+b"], ["فضي,بيج"]]);
next = cardsByGroups(made([A], {}).map((p) => ({ ...p, variants: [] })), [copy(B)], { a: 1, b: 1 }, answers);
assert.deepEqual(next.map(colors), ["بيج"]);

// Products from before the answers were kept: in no group they stay; taken apart, they part with their colours.
const old = made([A, B, C], { a: 1, b: 1, c: 1 });
assert.equal(cardsByGroups(old, [], {}, {}), old);
next = cardsByGroups(old, [], { a: 1, b: 1 }, {});
assert.deepEqual([photos(next), next.map(colors)], [["a+b", "c"], ["أسود,بيج", "بني"]]);
assert.equal(next[0].description, "كعب جلد a متوفر باللون أسود وبيج");
assert.equal(next[1].description, "كعب جلد a");

// A colour goes with its photos: the next colour's photo takes the place of the main one; the last photo stays.
const three = made([A, A2, B, C], { a: 1, a2: 1, b: 1, c: 1 })[0];
let one = withoutColor(three, 1, answers);
assert.deepEqual([one.gone, one.card.imageUrl, colors(one.card), one.card.extraImages], [["b"], "a", "أسود,بني", ["a2", "c"]]);
assert.equal(one.card.description, "كعب جلد a متوفر باللون أسود وبني");
one = withoutColor(three, 0, answers);
assert.deepEqual([one.gone, one.card.imageUrl, colors(one.card), one.card.extraImages], [["a", "a2"], "b", "بيج,بني", ["c"]]);
one = withoutColor(made([A], {})[0], 0, answers);
assert.deepEqual([one.gone, one.card.imageUrl, one.card.variants], [[], "a", []]);
one = withoutColor(colored[0], 2, answers);
assert.deepEqual([one.gone, colors(one.card)], [[], "أسود مطفي,بيج"]);

// The colours written in the description are the ones it has now. (Where none was written, none is added.)
const said = made([A, B], { a: 1, b: 1 })[0];
const renamed = { ...said, description: `${said.description} ومريح جدًا`, variants: [said.variants[0], { ...said.variants[1], name: "أوف وايت" }, { name: "Champagne", colorCode: "#f7e7ce", qty: 1 }] };
assert.equal(colorsSaidAgain(renamed), "كعب جلد a متوفر باللون أسود وأوف وايت ومريح جدًا");
assert.equal(colorsSaidAgain({ ...renamed, variants: renamed.variants.slice(2) }), "كعب جلد a ومريح جدًا");
assert.equal(colorsSaidAgain(A), A.description);
next = cardsByGroups([{ ...renamed, description: colorsSaidAgain(renamed) }], [], {}, answers);
assert.deepEqual(next.map((p) => p.description), ["كعب جلد a ومريح جدًا", "كعب جلد b"]);

// The groups the AI saw by itself join the admin's.
assert.deepEqual(withGroups({ a: 1, b: 1, d: 2 }, [["b", "c"], ["x", "y"], ["z"]], 3), { groups: { a: 1, b: 1, d: 2, c: 1, x: 3, y: 3 }, nextId: 4 });
assert.deepEqual(withGroups({ a: 1, b: 2, c: 2 }, [["a", "b"]], 3), { groups: { a: 1, b: 1, c: 1 }, nextId: 3 });

assert.deepEqual([...photosWithCards(dressed)].sort(), ["a", "b", "side"]);
assert.deepEqual(without({ a: 1, b: 1, c: 2 }, new Set(["a", "c"])), { b: 1 });
console.log("the bulk upload's products and their groups: ok");
