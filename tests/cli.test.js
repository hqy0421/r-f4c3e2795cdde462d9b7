import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../workbench/cli.js";

const sample = fileURLToPath(new URL("../samples/lakeside.json", import.meta.url));
const base = fileURLToPath(new URL("../.cache", import.meta.url));

test("CLI inspection and traces report the state of each real front door", async () => {
  const { code, document } = await runCli(["inspect", sample]);
  assert.equal(code, 0);
  assert.deepEqual(document.frontDoors.map(door => [door.id, door.ready]),
    [["pier", true], ["notice", true], ["draft", false]]);
  const trace = await runCli(["trace", sample, "draft"]);
  assert.equal(trace.code, 2);
  assert.deepEqual(trace.document.visits.filter(visit => visit.status === "blocked").map(visit => visit.key),
    ["root.2", "root.3"]);
});

test("CLI stops blocked packing, verifies a real file and protects an existing destination", async () => {
  await mkdir(base, { recursive: true });
  const folder = await mkdtemp(join(base, "native-"));
  const output = join(folder, "checked.json");
  try {
    const refused = await runCli(["pack", sample, output, "notice", "draft"]);
    assert.equal(refused.code, 2);
    await assert.rejects(readFile(output), { code: "ENOENT" });
    const packed = await runCli(["pack", sample, output, "notice"]);
    assert.equal(packed.code, 0);
    const read = await runCli(["verify", output, sample]);
    assert.deepEqual(read.document.comparison.roots, [{ id: "notice", state: "matches", changed: [] }]);
    await assert.rejects(runCli(["pack", sample, output, "pier"]), { code: "EEXIST" });
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")).manifest.roots, ["notice"]);
  } finally {
    assert.ok(resolve(folder).startsWith(resolve(base) + sep));
    await rm(folder, { recursive: true, force: true });
  }
});
