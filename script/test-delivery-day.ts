/** The day an order should arrive: the tracker and the chat say the same one. */
import assert from "node:assert/strict";
import { expectedDay, expectedDelivery, sayDay, shopDay } from "../shared/deliveryDay";

const iso = (day: number) => new Date(day).toISOString().slice(0, 10);
const arrives = (placed: string) => iso(expectedDay(placed));
// December 2026: the 25th is a Friday.
assert.equal(arrives("2026-12-20T10:00:00+02:00"), "2026-12-22"); // Sunday → Tuesday
assert.equal(arrives("2026-12-22T10:00:00+02:00"), "2026-12-24"); // Tuesday → Thursday
assert.equal(arrives("2026-12-23T10:00:00+02:00"), "2026-12-26"); // Wednesday → Saturday: Friday isn't counted
assert.equal(arrives("2026-12-24T10:00:00+02:00"), "2026-12-27"); // Thursday → Sunday
assert.equal(arrives("2026-12-25T10:00:00+02:00"), "2026-12-28"); // on a Friday it counts from Saturday
assert.equal(arrives("2026-12-26T10:00:00+02:00"), "2026-12-28"); // Saturday → Monday
// The shop's day, not the server's: half past eleven at night in UTC is already tomorrow in Ramallah.
assert.equal(iso(shopDay("2026-12-26T23:30:00Z")), "2026-12-27");
assert.equal(arrives("2026-12-26T23:30:00Z"), "2026-12-29");
assert.equal(arrives("2026-12-31T20:00:00Z"), "2027-01-03"); // over the new year, with a Friday between
assert.equal(arrives("2026-10-23T21:30:00Z"), "2026-10-26"); // the night the clocks go back
assert.ok(Number.isNaN(expectedDay("never")));

const now = +new Date("2026-12-27T09:00:00+02:00");
const order = (more: any = {}) => expectedDelivery({ createdAt: "2026-12-26T15:00:00+02:00", status: "Pending", deliveryMethod: "delivery", ...more }, now);
assert.deepEqual([iso(order()!.day), order()!.inDays], ["2026-12-28", 1]);
assert.equal(order({ status: "OnTheWay" })!.inDays, 1);
assert.equal(order({ createdAt: "2026-12-24T15:00:00+02:00" })!.inDays, 0); // today
assert.equal(order({ createdAt: "2026-12-19T15:00:00+02:00" })!.inDays, -6); // late
for (const none of [{ status: "Delivered" }, { status: "Cancelled" }, { deliveryMethod: "pickup" }, { createdAt: null }, { createdAt: "x" }]) assert.equal(order(none), null, JSON.stringify(none));

assert.equal(sayDay(expectedDay("2026-12-26T10:00:00+02:00"), "ar"), "الاثنين، 28 ديسمبر");
assert.equal(sayDay(expectedDay("2026-12-26T10:00:00+02:00"), "en").replace(",", ""), "Monday 28 December");
console.log("delivery day: all good");
