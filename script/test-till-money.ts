import assert from "node:assert/strict";
import { agorot, inNotesAndCoins, roundSums, typeAmount } from "../client/src/lib/tillMoney";

/* The payment window's sums. Run with: node_modules/.bin/tsx script/test-till-money.ts */

assert.deepEqual(roundSums(85), [90, 100, 200]);
assert.deepEqual(roundSums(129.9), [130, 150, 200]);
assert.deepEqual(roundSums(170), [200], "what is due itself is not among them");
assert.deepEqual(roundSums(200), []);
assert.deepEqual(roundSums(245), [250, 300, 400]);
assert.deepEqual(roundSums(0.5), [10, 50, 100, 200]);
for (let due = 1; due < 60000; due += 137) for (const sum of roundSums(due / 100)) assert.ok(agorot(sum) > due, `${sum} covers ${due / 100}`);

const said = (sum: number) => inNotesAndCoins(sum).map((n) => `${n.count}x${n.value}`).join(" ");
assert.equal(said(30), "1x20 1x10");
assert.equal(said(287.6), "1x200 1x50 1x20 1x10 1x5 1x2 1x0.5 1x0.1");
assert.equal(said(80), "1x50 1x20 1x10");
assert.equal(said(40), "2x20");
assert.equal(said(0), "");
assert.equal(said(0.04), "", "there is no coin for it");
for (let sum = 0; sum < 50000; sum += 10) assert.equal(inNotesAndCoins(sum / 100).reduce((s, n) => s + agorot(n.value) * n.count, 0), sum);

const type = (keys: string) => [...keys].reduce((typed, key) => typeAmount(typed, key === "<" ? "back" : key), "");
assert.equal(type("200"), "200");
assert.equal(type("0200"), "200", "a zero in front is not kept");
assert.equal(type("0.5"), "0.5");
assert.equal(type(".5"), "0.5");
assert.equal(type("12.345"), "12.34", "two decimals");
assert.equal(type("1.2.3"), "1.23", "one point");
assert.equal(type("1234567"), "12345");
assert.equal(type("20<<"), "");
assert.equal(type("<"), "");

console.log("till money: all checks passed");
