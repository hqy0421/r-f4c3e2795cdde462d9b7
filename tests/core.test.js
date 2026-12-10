import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Catalog } from "../topology/catalog.js";
import { LIMITS } from "../intake/envelope.js";
import { textInspection, textPage } from "../intake/text.js";
import { rasterInspection, rasterPixels } from "../intake/raster.js";
import { receiveRelease } from "../distribution/receipt.js";
import { ReceivingDesk } from "../workbench/desk.js";
import { traceWindow } from "../review/reader.js";

const example = readFileSync(new URL("../samples/lakeside.json", import.meta.url), "utf8");
const newDocument = () => JSON.parse(example);
const open = (document = newDocument()) => {
  const desk = new ReceivingDesk(() => new Date("2026-12-08T12:00:00Z"));
  desk.open(JSON.stringify(document));
  return desk;
};

test("sample independently clears two doors and isolates two reasons", () => {
  const desk = open();
  assert.equal(desk.summary().readyCount, 2);
  assert.deepEqual(desk.incidents().map(item => item.code), ["missing-link", "byte-mismatch"]);
  assert.equal(desk.catalog.locate("wrong-size").check.content, null);
  assert.equal(desk.catalog.locate("welcome").check.content.value.includes("接待"), true);
});

test("envelope errors keep the open desk and its selection", () => {
  const desk = open();
  desk.select("notice", true);
  assert.throws(() => desk.open("{}"), { code: "format" });
  assert.throws(() => desk.open("部".repeat(LIMITS.documentBytes)), { code: "envelope-size" });
  assert.deepEqual([...desk.selection], ["notice"]);
  assert.equal(desk.catalog.shipment.name, "Lakeside displays");
});

test("duplicate entries never resolve even when both copy the same payload", () => {
  const data = newDocument();
  data.entries.push(structuredClone(data.entries.find(row => row.id === "caption")));
  const desk = open(data);
  assert.equal(desk.review.roots.get("notice").closure.ready, false);
  assert.deepEqual(desk.catalog.locate("caption").positions, [4, 8]);
  assert.deepEqual(desk.incidents().find(item => item.target === "caption").roots, ["pier", "notice"]);
});

test("ambiguous payload keys and mismatched kinds have distinct receiving reasons", () => {
  const data = newDocument();
  data.payloads.push(structuredClone(data.payloads[0]));
  data.payloads[2].encoding = "raster";
  const catalog = new Catalog(JSON.stringify(data));
  assert.equal(catalog.locate("welcome").check.issues[0].code, "payload-ambiguous");
  assert.equal(catalog.locate("caption").check.issues[0].code, "encoding");
});

test("UTF-8 byte measurement and page bounds use valid complete characters", () => {
  const value = "页\r\n松\n" + Array.from({ length: 15 }, (_, i) => String(i)).join("\n");
  const check = textInspection(value);
  assert.equal(check.bytes, new TextEncoder().encode(value).length);
  assert.deepEqual(textPage(check, -1, 2).lines, ["页", "松"]);
  assert.deepEqual(textPage(check, 800, 2).lines, ["14"]);
  assert.equal(textInspection("山".repeat(3000)).problem, "text-limit");
});

test("raster admission checks exact runs and decodes colors in reading order", () => {
  const { value } = newDocument().payloads[1];
  const checked = rasterInspection(value);
  assert.equal(checked.bytes, 48);
  assert.deepEqual(checked.frequencies, [3, 3, 6]);
  assert.deepEqual([...rasterPixels(checked).slice(0, 4)], [33, 76, 67, 255]);
  value.rows[1][1][1] = 1;
  assert.deepEqual(rasterInspection(value), { problem: "image-width", row: 2 });
});

test("shared routes are expanded by position while cycle detection follows ancestry", () => {
  const data = newDocument();
  data.entries[0].items.push("tile-group");
  const desk = open(data);
  const first = desk.review.roots.get("pier");
  assert.equal(first.closure.leaves, 5);
  assert.equal(first.closure.payloads.size, 3);
  assert.equal(first.closure.ready, true);
  data.entries[2].items.push("pier-sequence");
  const cyclic = open(data);
  const blocked = cyclic.review.roots.get("pier").closure;
  assert.deepEqual(blocked.failures.map(item => item.key), ["root.2.3", "root.3.3"]);
  assert.equal(blocked.ready, false);
});

test("trace filters retain contextual ancestors", () => {
  const desk = open();
  const assessment = desk.review.roots.get("draft");
  assert.deepEqual(traceWindow(assessment, "blocked", "absent").map(visit =>
    [visit.key, visit.contextOnly]), [["root", true], ["root.3", false]]);
  desk.setCursor("draft", "root.2");
  assert.equal(desk.reader().mode, "isolated");
  assert.throws(() => desk.setCursor("draft", "root.2.2"), /does not belong/u);
  assert.equal(desk.reader().id, "wrong-size");
});

test("a hold removes actual packing clearance for all dependent doors", () => {
  const desk = open();
  desk.select("pier", true);
  desk.select("notice", true);
  assert.equal(desk.plan().ready, true);
  desk.setCursor("pier", "root.2.2");
  desk.updateHold("tile-group", "Second reviewer requested");
  assert.equal(desk.cursor.key, "root");
  assert.equal(desk.plan().ready, false);
  assert.throws(() => desk.dispatch(), /manual-hold/u);
  assert.deepEqual(desk.journal.view("held").items[0].impacts, {
    lost: ["pier"], gained: [], unchangedBlocked: ["draft"]
  });
  desk.updateHold("tile-group", "", true);
  assert.equal(desk.plan().ready, true);
});

test("an unresolved chosen door stops the entire release", () => {
  const desk = open();
  desk.select("pier", true);
  desk.select("draft", true);
  assert.throws(() => desk.dispatch(), /Packing stopped: draft/u);
  assert.equal(desk.handover(), null);
  assert.equal(desk.packing().find(row => row.name === "welcome-copy").disposition, "pending");
});

test("the delivered bundle contains only reachable rows and counts shared bytes once", () => {
  const desk = open();
  desk.select("pier", true);
  desk.select("notice", true);
  const parent = desk.catalog.shipment;
  const expected = parent.entries.find(row => row.id === "caption").bytes;
  assert.equal(desk.plan().sharing[0].savedBytes, expected);
  const raw = JSON.parse(desk.dispatch());
  assert.deepEqual(raw.manifest.payloads, ["welcome-copy", "tile-pixels", "label-copy"]);
  assert.deepEqual(raw.manifest.entries, ["pier-sequence", "welcome", "tile-group", "tile", "caption"]);
  assert.equal(raw.manifest.decodedBytes, desk.handover().summary.bytes);
  assert.equal(parent.payloads.length, 6);
});

test("receiving checks actual membership and declared manifest separately", () => {
  const desk = open();
  desk.select("notice", true);
  const original = desk.dispatch();
  const changed = JSON.parse(original);
  changed.bundle.payloads.push({ name: "plain-spare", encoding: "utf8", value: "unclaimed" });
  assert.throws(() => receiveRelease(JSON.stringify(changed)), /unassigned payload/u);
  const inaccurate = JSON.parse(original);
  inaccurate.manifest.decodedBytes += 1;
  assert.throws(() => receiveRelease(JSON.stringify(inaccurate)), /Manifest byte count/u);
  assert.equal(desk.handover().summary.roots[0].id, "notice");
});

test("workspace replacement clears selection and holds and compares with the delivered snapshot", () => {
  const desk = open();
  desk.select("pier", true);
  desk.dispatch();
  desk.updateHold("tile", "Review color tile");
  assert.equal(desk.handover().comparison.roots[0].state, "blocked");
  const revised = newDocument();
  const label = revised.entries.find(entry => entry.id === "caption");
  label.title = "Revised pier label";
  desk.open(JSON.stringify(revised));
  assert.equal(desk.holds.reasons.size, 0);
  assert.equal(desk.selection.size, 0);
  assert.deepEqual(desk.handover().comparison.roots, [{ id: "pier", state: "changed", changed: ["caption"] }]);
});

test("the delivered reader uses its verified snapshot even after the source workspace changes", () => {
  const desk = open();
  desk.select("notice", true);
  desk.dispatch();
  const revised = newDocument();
  revised.payloads[2].value = "New dock";
  revised.entries[4].bytes = 8;
  desk.open(JSON.stringify(revised));
  assert.equal(desk.receiptReader.open().page.lines[0], "North pier");
  assert.throws(() => desk.receiptReader.go("pier", "root"), /not delivered/u);
  assert.equal(desk.receiptReader.selection.rootId, "notice");
});

test("work queue supports paging, search and a distinct payload disposition", () => {
  const desk = open();
  desk.inventory.size = 2;
  desk.inventory.set("kind", "text");
  desk.inventory.page = 10;
  const view = desk.inventory.result(desk.queue);
  assert.equal(view.page, 1);
  assert.equal(view.total, 4);
  desk.inventory.set("term", "draft byte-mismatch");
  assert.deepEqual(desk.inventory.result(desk.queue).items.map(row => row.id), ["wrong-size"]);
  assert.equal(desk.packing().find(row => row.name === "unclaimed-copy").disposition, "unclaimed");
});
