// What a person reads when something goes wrong.   npx tsx script/test-user-errors.ts
import assert from "node:assert/strict";
import { userFriendlyErrorMessage as say } from "../client/src/lib/user-errors";

const session = say("401: Unauthorized", "ar"), many = say("429: Too many requests", "ar"), generic = say("", "ar");
assert.match(session, /تسجيل الدخول/); assert.equal(say("too_many_requests", "ar"), many); assert.match(many, /محاولات كثيرة/); assert.equal(say("HTTP 401", "ar"), session); assert.equal(say("429", "ar"), many);

// The same digits inside a sentence are a price, a code or an invoice's number.
for (const text of ["ما في فاتورة رقمها 401", "ما في منتج بهاد الرقم: 2000000401429", "المبلغ ₪429.00 أكثر من الباقي"]) assert.equal(say(text, "ar"), text);
assert.equal(say("No product has this code: 2000000429", "en"), "No product has this code: 2000000429");
assert.equal(say("2000000000274", "ar"), "2000000000274"); assert.equal(say("₪120.00 / 2", "ar"), "₪120.00 / 2");

// A piece that ran out at the till, in the till's language.
assert.equal(say("بوت كاحل بني (بني / 38) — only 0 left", "ar"), "بوت كاحل بني (بني / 38): نفدت من المخزون");
assert.equal(say("بوت كاحل بني (بني / 38) — only 2 left", "ar"), "بوت كاحل بني (بني / 38): المتبقي منها 2 فقط");
assert.equal(say("Brown boot (38) — only 0 left", "en"), "Brown boot (38): sold out");

// The other language's sentence, or something technical, never reaches her.
assert.equal(say("Something odd", "ar"), generic); assert.equal(say("صار إشي", "en"), say("", "en"));
assert.equal(say('error: relation "orders" does not exist', "en"), say("", "en")); assert.match(say("Failed to fetch", "ar"), /الإنترنت/);
console.log("error messages: all checks passed");
