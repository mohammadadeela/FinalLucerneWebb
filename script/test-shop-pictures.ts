import assert from "node:assert/strict";
import { buildProductRowPrompt, buildThemedPrompt, ratioOf, sceneFor, slotRatio } from "../server/aiPhotoGen";

/* What the pictures and clips that the AI makes for the shop's pages show: the shop's own products.
   Run with: node_modules/.bin/tsx script/test-shop-pictures.ts */

async function run() {
  // A picture never needs more products than there are, and shows all of those that were chosen.
  for (let i = 0; i < 40; i++) {
    assert.ok(sceneFor("pageHero", "women's dresses", 2).products <= 2);
    assert.equal(sceneFor("pageHero", "women's dresses", 3, true).products, 3);
    assert.equal(sceneFor("circle", "women's dresses", 5).products, 1);
    assert.equal(sceneFor("clip", "women's dresses", 1).products, 1);
  }
  // A clip of a dress is of a model who wears it, one of shoes shows only her legs; only the walk ends elsewhere than it began.
  assert.match(sceneFor("clip", "women's dresses").idea, /model wearing/);
  assert.match(sceneFor("clip", "women's shoes").idea, /legs from the knee down/);
  assert.match(sceneFor("clip", "women's belts").idea, /shoulders to the hips/);
  assert.equal(sceneFor("clip", "an elegant dress, with the model walking").leads, true);
  assert.ok(!sceneFor("clip", "women's shoes").leads);
  // With the shop's products at hand, the picture is told to show exactly them, in their own colours.
  const real = buildThemedPrompt("circle", "women's shoes", sceneFor("circle", "women's shoes", 1), 1);
  assert.match(real, /exactly this product and no other/);
  assert.match(real, /their own, exactly as they are/);
  assert.doesNotMatch(buildThemedPrompt("circle", "women's shoes"), /attached photo/);
  assert.match(buildProductRowPrompt("women's dresses", 5), /these 5 products/);
  assert.match(buildProductRowPrompt("women's dresses", 5), /slim gold hanger/);
  assert.match(buildProductRowPrompt("women's shoes", 1), /this product/);
  // Each place in its own shape, and a picture that is made again in the shape it has.
  assert.equal(slotRatio("promo"), "4:1");
  const sharp = (await import("sharp")).default;
  const blank = async (width: number, height: number) => ({ data: (await sharp({ create: { width, height, channels: 3, background: "#fff" } }).png().toBuffer()).toString("base64") });
  assert.equal(await ratioOf(await blank(1024, 1024)), "1:1");
  assert.equal(await ratioOf(await blank(1584, 672)), "21:9");
  assert.equal(await ratioOf(await blank(1200, 896)), "4:3");
  console.log("shop pictures: ok");
}
void run();
