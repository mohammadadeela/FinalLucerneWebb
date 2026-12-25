import assert from "node:assert/strict";
import { COLOR_FAMILIES, setCustomColorNames } from "../client/src/lib/colorFamilies";
import { colorIndex, colorKey, colorKeys, productHref, productHrefById } from "../client/src/lib/colorLink";

/* Every colour of a product has its own link. Run with: node_modules/.bin/tsx script/test-color-links.ts */

const wanted = (href: string) => new URL(href, "https://lory.test").searchParams.get("color");
const colors = (...names: string[]) => names.map((name) => ({ name }));

// Each colour's link opens that colour, whatever the colours are.
const every = COLOR_FAMILIES.flatMap((f) => f.members.map((m) => m.nameAr));
for (const names of [["بيج", "بني", "بني فاتح", "أسود"], ["Black", "White"], ["أحمر فاقع مع لمعة", "كحلي", "نقشة فهد"], every]) {
  const product = { id: 33, colorVariants: colors(...names) };
  const seen = new Set<string>();
  names.forEach((name, i) => {
    const href = productHref(product, i);
    assert.ok(!seen.has(href), `${name}: ${href} is another colour's link too`);
    seen.add(href);
    assert.equal(colorIndex(product.colorVariants, wanted(href)), i, `${name}: ${href}`);
  });
}

// Short and readable when it is copied.
assert.equal(productHref({ id: 33, colorVariants: colors("بيج", "بني") }, 1), "/product/33?color=brown");
assert.equal(productHref({ id: 33, colorVariants: colors("بيج", "بني") }, "بني"), "/product/33?color=brown");
assert.equal(colorKey("رمادي فاتح"), "light-gray");
// Names that are not in the shop's list are put together, always in Latin letters.
assert.equal(colorKey("بني فاتح"), "light-brown");
assert.equal(colorKey("أسود وأبيض"), "black-white");
assert.equal(colorKey("نهدي"), "nhdy");
for (const odd of ["أحمر فاقع مع لمعة", "بني غامق / ذهبي", "لون 3", "Rose Gold", "بيج-وردي"]) assert.match(colorKey(odd), /^[a-z0-9]+(-[a-z0-9]+)*$/, `${odd}: ${colorKey(odd)}`);
for (const f of COLOR_FAMILIES) for (const m of f.members) assert.match(colorKey(m.nameAr), /^[a-z0-9-]+$/, m.nameAr);

// It goes by the name: moving the colours round, adding or removing others changes nothing.
const link = wanted(productHref({ id: 5, colorVariants: colors("أسود", "بني", "أبيض") }, 2));
assert.equal(colorIndex(colors("أبيض", "أسود", "بني"), link), 0);
assert.equal(colorIndex(colors("وردي", "ذهبي", "أبيض"), link), 2);

// Links from before (the colour's own name, in Arabic or English) still open it.
assert.equal(colorIndex(colors("بيج", "بني فاتح"), "بني فاتح"), 1);
assert.equal(colorIndex(colors("بيج", "بني فاتح"), "بنى فاتح "), 1);
assert.equal(colorIndex(colors("بيج", "أسود"), "Black"), 1);
assert.equal(colorIndex(colors("Beige", "Black"), "أسود"), 1);

// Two colours with one name keep apart; a name in no language still has a link.
assert.deepEqual(colorKeys(colors("أسود", "أسود", "Black")), ["black", "black-2", "black-3"]);
assert.equal(colorIndex(colors("أسود", "أسود"), "black-2"), 1);
assert.deepEqual(colorKeys(colors("★", "")), ["1", "2"]);

// Nothing asked for, or a colour it does not have.
for (const nothing of ["", "  ", null, undefined, "purple", "<script>"]) assert.equal(colorIndex(colors("بيج", "بني"), nothing), -1);

// A product in one colour (or none) has one link.
assert.equal(productHref({ id: 7, colorVariants: colors("بني") }, 0), "/product/7");
assert.equal(productHref({ id: 7 }, 0), "/product/7");
assert.equal(productHref({ id: 7, colorVariants: colors("بيج", "بني") }), "/product/7");
assert.equal(productHref({ id: 7, colorVariants: colors("بيج", "بني") }, 9), "/product/7");

// From an old order or a cart line, where only the name is known.
assert.equal(productHrefById(7, "بني"), "/product/7?color=brown");
assert.equal(productHrefById(7, "Default"), "/product/7");
assert.equal(productHrefById(7, null), "/product/7");

// The shop's own colour names.
setCustomColorNames({ "فستقي مطفي": { en: "Matte Pistachio" } });
assert.equal(productHref({ id: 9, colorVariants: colors("بيج", "فستقي مطفي") }, 1), "/product/9?color=matte-pistachio");
assert.equal(colorIndex(colors("بيج", "فستقي مطفي"), "matte-pistachio"), 1);
// (…and a link copied before it got its English name still opens it.)
assert.equal(colorIndex(colors("بيج", "فستقي مطفي"), "matte-fstqy"), 1);
setCustomColorNames({});

console.log("colour links: all checks passed");
