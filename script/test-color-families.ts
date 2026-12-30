import assert from "node:assert/strict";
import {
  COLOR_FAMILIES, colorFamiliesOf, colorGroupsOf, familiesInName, familyKeyFromHex, getColorFamily, isColorNamed, nameOfColorCode, namesApart, productInColors, swatchesOf, translateColorName,
} from "../client/src/lib/colorFamilies";

/* The shop's colour filter: which circles a product is found under.
   Run with: node_modules/.bin/tsx script/test-color-families.ts */

const of = (name: string, colorCode = "#000000", ...colorTags: string[]) => colorFamiliesOf({ name, colorCode, colorTags });

/* ── The name decides, whatever tag was once guessed from the code (real ones from the shop) ── */
for (const [name, code, tag, family] of [
  ["جملي", "#B6733C", "gold", "brown"], ["جملي", "#A56A44", "gold", "brown"], ["جملي", "#C19A6B", "", "brown"], ["Camel", "#b87333", "gold", "brown"],
  ["بني", "#3b261b", "black", "brown"], ["بني غامق", "#3d2314", "black", "brown"], ["بني بلمعة", "#3d2516", "black", "brown"],
  ["بيج", "#EFEBD9", "white", "neutral"], ["بيج", "#dfcbb5", "pink", "neutral"], ["بيج", "#B8A99A", "gray", "neutral"], ["بيج", "#c2b29f", "brown", "neutral"], ["بيج مونس", "#C5B49F", "", "neutral"],
  ["أصفر", "#F9E79F", "brown", "yellow"], ["أصفر فاتح", "#FFF1A8", "orange", "yellow"],
  ["خمري", "#4a121a", "black", "red"], ["خمري", "#800020", "brown", "red"], ["عنابي", "#581c26", "black", "red"],
  ["وردي غامق", "#b78286", "brown", "pink"], ["زهري", "#b7848f", "", "pink"],
  ["أخضر غامق", "#1b4d3e", "black", "green"], ["أخضر فاتح", "#9fc5b0", "gray", "green"], ["زيتي", "#9ca991", "gray", "green"], ["أخضر مينت", "#cde8b5", "", "green"],
  ["كحلي غامق", "#121520", "black", "blue"], ["كحلي", "#1d2c4e", "black", "blue"], ["أزرق فاتح", "#a2b8d4", "gray", "blue"], ["ازرق بارد", "#cbf0ff", "", "blue"],
  ["فضي", "#c0c0c0", "blue", "silver"], ["سلفر", "#f0f0f0", "", "silver"], ["فضي ميتاليك", "#8a9597", "", "silver"],
  ["أسود", "#000000", "neutral", "black"], ["أسود لامع", "#000000", "", "black"], ["اسود", "#000000", "", "black"],
  ["ذهبي", "#E5D3B3", "", "gold"], ["ذهبي لامع", "#ebd2a3", "", "gold"], ["دهبي", "#D4AF37", "", "gold"],
  ["عسلي", "#b59982", "", "brown"], ["نمري", "#d2b48c", "", "brown"], ["نقشة فهد", "#b17a50", "", "brown"],
  ["سكني غامق", "#555555", "", "gray"], ["رمادي مخضر", "#A7B1A5", "", "gray"], ["موف غامق", "#836769", "", "purple"], ["بنفسجي غامق", "#4d223b", "black", "purple"],
  ["محايد", "#F5F5DC", "neutral", "neutral"], ["أوف وايت", "#EFECE4", "white", "neutral"], ["Off-White", "#EFECE4", "white", "neutral"],
] as const) assert.deepEqual(of(name, code, ...(tag ? [tag] : [])), [family], `${name} ${code} (tag ${tag || "none"})`);

/* ── Whole words, in both languages ── */
for (const [name, families] of [
  ["أسود وأبيض", "black white"], ["بيج وسلفر", "neutral silver"], ["Black & White", "black white"], ["أحمر/ذهبي", "red gold"], ["أبيض كريمي", "white"],
  ["ذهبي وردي", "gold"], ["Rose Gold", "gold"], ["الأسود", "black"], ["وردية", "pink"], ["ذهبية لامعة", "gold"], ["سوداء", "black"], ["بنية", "brown"],
  // Not a colour inside another word.
  ["لبني", "blue"], ["Multicolored", ""], ["Titanium", ""], ["مشكل", ""], ["داكن", ""], ["نقشة", ""], ["", ""],
] as const) assert.equal(familiesInName(name).join(" "), families, name || "no name");
assert.equal(getColorFamily("light brown")?.key, "brown");
assert.equal(getColorFamily("neutral")?.key, "neutral", "a family's own key");
for (const family of COLOR_FAMILIES) {
  assert.equal(getColorFamily(family.key)?.key, family.key, `?color=${family.key}`);
  for (const m of family.members) for (const name of [m.nameEn, m.nameAr]) assert.equal(getColorFamily(name)?.key, family.key, name);
}
assert.equal(translateColorName("رمادي", "en"), "Gray", "another spelling never takes a colour's name");
assert.equal(translateColorName("أسود", "en"), "Black");
assert.equal(translateColorName("عسلي", "en"), "Honey");

/* ── A piece in several colours keeps what was picked for it ── */
assert.deepEqual(of("أبيض", "#f7f7f8", "black", "white"), ["white", "black"]);
assert.deepEqual(of("وردي", "#ee719e", "black", "pink"), ["pink", "black"]);
/* ── A name that says no colour: what was picked, then the code ── */
assert.deepEqual(of("مشكل", "#ffffff", "red", "blue"), ["red", "blue"]);
assert.deepEqual(of("داكن", "#3c071b"), ["red"], "a dark wine");
assert.deepEqual(of("داكن", "#11053b"), ["blue"]);
assert.deepEqual(of("مشكل"), [], "the form's black is not a colour somebody picked");
assert.deepEqual(of("Default"), [], "a product with no colour of its own");
assert.deepEqual(of("", "#D22B2B"), []);
assert.deepEqual(colorFamiliesOf(null), []);
assert.deepEqual(colorFamiliesOf({ name: "مشكل", colorTags: ["nothing", "red", "red"] }), ["red"]);

/* ── The colour code alone ── */
for (const [code, family] of [["#3a261d", "brown"], ["#C19A6B", "brown"], ["#efece1", "neutral"], ["#d8b295", "neutral"], ["#551029", "red"], ["#5c2859", "purple"], ["#ffffff", "white"], ["#111111", "black"], ["#808080", "gray"], ["#c18a89", "pink"], ["#1b4d3e", "green"]] as const) assert.equal(familyKeyFromHex(code), family, code);
assert.equal(nameOfColorCode("#3a261d", "ar"), "بني غامق");
assert.equal(nameOfColorCode("#C09868", "ar"), "جملي", "camel is not orange, and not a print");
assert.equal(nameOfColorCode("#ffffff", "en"), "White");
assert.notEqual(nameOfColorCode("#1d1d1d", "ar"), "");

/* ── The circle on the card ── */
assert.deepEqual(swatchesOf({ name: "جملي", colorCode: "#B6733C", colorTags: ["gold"] }), ["#B6733C"], "the colour itself, not gold");
assert.deepEqual(swatchesOf({ name: "ازرق", colorCode: "#000000", colorTags: ["blue"] }), ["#4169E1"], "a code nobody picked");
assert.deepEqual(swatchesOf({ name: "أسود", colorCode: "#000000" }), ["#000000"]);
assert.equal(swatchesOf({ name: "أبيض", colorCode: "#f7f7f8", colorTags: ["black", "white"] }).length, 2);

/* ── The filter ── */
{
  const camel = { colorVariants: [{ name: "جملي", colorCode: "#B6733C", colorTags: ["gold"] }] };
  const gold = { colorVariants: [{ name: "ذهبي", colorCode: "#D4AF37", colorTags: [] }, { name: "أسود", colorCode: "#000", colorTags: ["black"] }] };
  const plain = { colors: ["بيج"] }, none = { colorVariants: [{ name: "Default", colorCode: "#000000", colorTags: [] }] };
  const all = [camel, gold, plain, none];
  assert.deepEqual(colorGroupsOf(all).map((g) => g.familyKey), ["black", "neutral", "brown", "gold"]);
  assert.deepEqual(all.filter((p) => productInColors(p, ["gold"])), [gold]);
  assert.deepEqual(all.filter((p) => productInColors(p, ["brown"])), [camel]);
  assert.deepEqual(all.filter((p) => productInColors(p, ["neutral", "black"])), [gold, plain]);
  assert.equal(all.filter((p) => productInColors(p, [])).length, 4);
}
assert.ok(isColorNamed("اسود", COLOR_FAMILIES[0].members[0]) && isColorNamed("black", COLOR_FAMILIES[0].members[0]) && !isColorNamed("", COLOR_FAMILIES[0].members[0]));

/* ── In English: the name itself, or word by word ── */
for (const [ar, en] of [["جملي", "Camel"], ["بني غامق", "Dark Brown"], ["أسود لميع", "Patent Black"], ["أبيض وأسود", "White & Black"], ["وردي مطفي", "Matte Pink"], ["بني محروق", "Burnt Brown"], ["أسود شمواه", "Black Suede"],
  ["باستيل", "Pastel"], ["متعدد الألوان", "Multicolor"], ["جلد نمر", "Leopard Print"], ["جلد أفعى", "Snake Print"], ["أخضر عسكري", "Army Green"], ["لحمي", "Nude"], ["بيبي بلو", "Baby Blue"], ["كروكو بني", "Croco Brown"],
  ["لون غريب", "لون غريب"], ["", ""], ["Rose Gold", "Rose Gold"], ["Something", "Something"]]) assert.equal(translateColorName(ar, "en"), en, ar);
assert.equal(translateColorName("أسود لميع", "ar"), "أسود لميع");
for (const [name, family] of [["شمباني", "neutral"], ["قهوة", "brown"], ["جينز", "blue"], ["عنبي", "purple"], ["عنابي", "red"], ["تفاحي", "green"], ["سيلفر", "silver"], ["زهر", "pink"]]) assert.equal(getColorFamily(name)?.key, family, name);

/* ── A product's colours: no two are saved under one name, or a sale could not tell which of them it was ── */
assert.deepEqual(namesApart(["بيج", "بيج", "أبيض"]), ["بيج", "بيج 2", "أبيض"]);
assert.deepEqual(namesApart(["أسود", "أوف وايت", " اسود ", "أسود 2", "Black", "black"]), ["أسود", "أوف وايت", "اسود 2", "أسود 2 2", "Black", "black 2"]);
assert.deepEqual(namesApart(["", "", "بني"]), ["", "", "بني"]);

console.log("colour families: all checks passed");
