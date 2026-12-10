import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  resolveBagClaims,
  assertUniqueClaim,
  claimBasisRecords,
  verifyClaimRecords,
  assertClaimRecords,
  ClaimError
} from "../intake/claims.js";
import { receiveRelease } from "../distribution/receipt.js";
import { ReceivingDesk } from "../workbench/desk.js";
import { runCli } from "../workbench/cli.js";

const sampleBagPath = fileURLToPath(new URL("../samples/bag-claims.json", import.meta.url));
const sampleBag = JSON.parse(readFileSync(sampleBagPath, "utf8"));
const cacheBase = fileURLToPath(new URL("../.cache", import.meta.url));
const clock = () => new Date("2026-12-10T09:00:00Z");

const openSample = (document = sampleBag) => {
  const desk = new ReceivingDesk(clock);
  desk.open(JSON.stringify(document));
  return desk;
};

const twoByTwo = () => ({
  lines: [
    { entry: "a", candidates: ["x", "y"], type: "t", size: "s" },
    { entry: "b", candidates: ["x", "y"], type: "t", size: "s" }
  ],
  bags: [
    { id: "x", type: "t", size: "s" },
    { id: "y", type: "t", size: "s" }
  ]
});

test("global uniqueness resolves lines that are individually ambiguous", () => {
  // Each row alone can reach either bag; the type/size coordinates carve the
  // graph so the whole batch has exactly one complete pairing.
  const verdict = resolveBagClaims({
    lines: [
      { entry: "a", candidates: ["x", "y"], type: "doc", size: "A4" },
      { entry: "b", candidates: ["x", "y"], type: "doc", size: "A3" }
    ],
    bags: [
      { id: "x", type: "doc", size: "A4" },
      { id: "y", type: "doc", size: "A3" }
    ]
  });
  assert.equal(verdict.status, "unique");
  assert.equal(verdict.pairingCount, 1);
  assert.deepEqual(verdict.byEntry, { a: "x", b: "y" });
});

test("the bag sample has exactly one complete batch pairing", () => {
  const verdict = resolveBagClaims(sampleBag);
  assert.equal(verdict.status, "unique");
  assert.equal(verdict.ok, true);
  assert.deepEqual(Object.fromEntries(verdict.assignments.map(item => [item.entry, item.bag])), {
    "arrival-note": "bag-a1",
    "pier-label": "bag-a2",
    "color-tile": "bag-c1"
  });
  // Row-level uncertainty is real: arrival and pier each list two candidates.
  assert.deepEqual(verdict.lines[0].eligibleBagIds, ["bag-a1", "bag-a2"]);
  assert.deepEqual(verdict.lines[1].eligibleBagIds, ["bag-a2"]);
});

test("two complete pairings make the whole batch ambiguous and commit nothing", () => {
  const verdict = resolveBagClaims(twoByTwo());
  assert.equal(verdict.status, "ambiguous");
  assert.equal(verdict.pairingCount, 2);
  assert.deepEqual(verdict.assignment, []);
  assert.deepEqual(verdict.assignments, []);
  assert.deepEqual(verdict.byEntry, {});
  assert.equal(verdict.alternatives.length, 2);
  const keys = verdict.alternatives.map(pairing =>
    pairing.map(row => row.entry + "=" + row.bag).sort().join("|"));
  assert.notEqual(keys[0], keys[1]);
  assert.ok(verdict.problems.some(problem => problem.code === "claim-ambiguous"));

  assert.throws(
    () => assertUniqueClaim(twoByTwo()),
    error => error instanceof ClaimError &&
      error.code === "claim-ambiguous" &&
      error.verdict.status === "ambiguous"
  );
});

test("an alternating three-cycle is detected as ambiguous", () => {
  const verdict = resolveBagClaims({
    lines: [
      { entry: "a", candidates: ["x0", "x1"], type: "t", size: "s" },
      { entry: "b", candidates: ["x1", "x2"], type: "t", size: "s" },
      { entry: "c", candidates: ["x2", "x0"], type: "t", size: "s" }
    ],
    bags: [
      { id: "x0", type: "t", size: "s" },
      { id: "x1", type: "t", size: "s" },
      { id: "x2", type: "t", size: "s" }
    ]
  });
  assert.equal(verdict.status, "ambiguous");
  assert.equal(verdict.alternatives.length, 2);
});

test("a single line with three candidate bags is ambiguous (count capped at two)", () => {
  const verdict = resolveBagClaims({
    lines: [{ entry: "solo", candidates: ["p", "q", "r"], type: "t", size: "s" }],
    bags: [
      { id: "p", type: "t", size: "s" },
      { id: "q", type: "t", size: "s" },
      { id: "r", type: "t", size: "s" }
    ]
  });
  assert.equal(verdict.status, "ambiguous");
  assert.equal(verdict.pairingCount, 2);
});

test("no complete pairing is incomplete for missing, mismatched or contested bags", () => {
  const missing = resolveBagClaims({
    lines: [{ entry: "a", candidates: ["ghost"], type: "t", size: "s" }],
    bags: [{ id: "x", type: "t", size: "s" }]
  });
  assert.equal(missing.status, "incomplete");
  assert.ok(missing.problems.some(p => p.code === "claim-incomplete"));

  const typeClash = resolveBagClaims({
    lines: [{ entry: "a", candidates: ["x"], type: "doc", size: "A4" }],
    bags: [{ id: "x", type: "tube", size: "A4" }]
  });
  assert.equal(typeClash.status, "incomplete");
  assert.ok(typeClash.lines[0].rejected.some(r => r.code === "claim-type"));

  const sizeClash = resolveBagClaims({
    lines: [{ entry: "a", candidates: ["x"], type: "doc", size: "A4" }],
    bags: [{ id: "x", type: "doc", size: "A3" }]
  });
  assert.equal(sizeClash.status, "incomplete");
  assert.ok(sizeClash.lines[0].rejected.some(r => r.code === "claim-size"));

  // Hall failure: two lines, one compatible bag.
  const contested = resolveBagClaims({
    lines: [
      { entry: "a", candidates: ["x"], type: "t", size: "s" },
      { entry: "b", candidates: ["x"], type: "t", size: "s" }
    ],
    bags: [{ id: "x", type: "t", size: "s" }]
  });
  assert.equal(contested.status, "incomplete");
  assert.throws(
    () => assertUniqueClaim({
      lines: [{ entry: "a", candidates: ["x"], type: "t", size: "s" }],
      bags: [{ id: "x", type: "u", size: "s" }]
    }),
    error => error.code === "claim-incomplete"
  );
});

test("a bag outside the candidate list never creates an alternative", () => {
  const verdict = resolveBagClaims({
    lines: [{ entry: "a", candidates: ["x"], type: "t", size: "s" }],
    bags: [
      { id: "x", type: "t", size: "s" },
      { id: "free", type: "t", size: "s" }
    ]
  });
  assert.equal(verdict.status, "unique");
  assert.equal(verdict.byEntry.a, "x");
  assert.equal(verdict.bags.find(bag => bag.id === "free").claimedBy, null);
});

test("the engine accepts positional, wrapper and alias input shapes", () => {
  const lines = sampleBag.claims;
  const bags = sampleBag.bags;
  const positional = resolveBagClaims(lines, bags);
  const wrapped = resolveBagClaims({ lines, bags });
  const documentShape = resolveBagClaims(sampleBag);
  const aliased = resolveBagClaims({
    claimLines: lines,
    physicalBags: bags.map(bag => ({ bagNumber: bag.id, category: bag.type, measure: bag.size }))
  });
  for (const verdict of [positional, wrapped, documentShape, aliased]) {
    assert.equal(verdict.status, "unique");
    assert.equal(verdict.byEntry["arrival-note"], "bag-a1");
  }
});

test("claim basis records and item-by-item re-verification accept the genuine batch", () => {
  const verdict = resolveBagClaims(sampleBag);
  const records = claimBasisRecords(verdict);
  assert.equal(records.length, 3);
  assert.deepEqual(records[0], {
    entry: "arrival-note",
    bag: "bag-a1",
    candidates: ["bag-a1", "bag-a2"],
    type: "document",
    size: "A4",
    bagType: "document",
    bagSize: "A4"
  });
  const check = verifyClaimRecords(records, {
    entryIds: sampleBag.entries.map(entry => entry.id),
    bags: sampleBag.bags
  });
  assert.equal(check.valid, true);
  assert.deepEqual(check.checks.map(item => [item.entry, item.ok, item.reasons]), [
    ["arrival-note", true, []],
    ["pier-label", true, []],
    ["color-tile", true, []]
  ]);
  assert.equal(assertClaimRecords(records, { bags: sampleBag.bags }).valid, true);
});

test("re-verification rejects a bag outside the candidate basis", () => {
  const records = claimBasisRecords(resolveBagClaims(sampleBag));
  const tampered = structuredClone(records);
  tampered[0].bag = "bag-free"; // exists in the registry with matching attrs, not a candidate
  const result = verifyClaimRecords(tampered, { bags: sampleBag.bags });
  assert.equal(result.valid, false);
  assert.deepEqual(result.checks[0].reasons, ["claim-candidate"]);
  assert.throws(
    () => assertClaimRecords(tampered, { bags: sampleBag.bags }),
    /claim-candidate \(arrival-note → bag-free\)/u
  );
});

test("re-verification rejects a bag shared by two packed entries", () => {
  const records = claimBasisRecords(resolveBagClaims(sampleBag));
  const tampered = structuredClone(records);
  tampered[1].bag = tampered[0].bag;
  const result = verifyClaimRecords(tampered, { bags: sampleBag.bags });
  assert.equal(result.valid, false);
  assert.ok(result.checks[1].reasons.includes("claim-bag-repeat"));
  assert.throws(() => assertClaimRecords(tampered, { bags: sampleBag.bags }), /claim-bag-repeat/u);
});

test("re-verification catches type and size disagreement with the physical registry", () => {
  const records = claimBasisRecords(resolveBagClaims(sampleBag));
  const wrongType = structuredClone(records);
  wrongType[0].type = "board";
  assert.deepEqual(
    verifyClaimRecords(wrongType, { bags: sampleBag.bags }).checks[0].reasons,
    ["claim-type"]
  );

  const tamperedRegistry = structuredClone(sampleBag.bags);
  tamperedRegistry[0].type = "tube"; // bag-a1 is now physically a tube
  const result = verifyClaimRecords(records, { bags: tamperedRegistry });
  assert.ok(result.checks[0].reasons.includes("claim-type"));

  const wrongSize = structuredClone(records);
  wrongSize[2].size = "A1";
  assert.deepEqual(
    verifyClaimRecords(wrongSize, { bags: sampleBag.bags }).checks[2].reasons,
    ["claim-size"]
  );
});

test("re-verification rejects records for entries absent from the package manifest", () => {
  const records = claimBasisRecords(resolveBagClaims(sampleBag));
  const result = verifyClaimRecords(records, {
    entryIds: ["arrival-note"], // only one item was packed
    bags: sampleBag.bags
  });
  assert.equal(result.valid, false);
  assert.ok(result.checks[1].reasons.includes("claim-entry-package"));
});

test("the desk opens the sample, commits the unique basis and plans all claimed bags", () => {
  const desk = openSample();
  assert.equal(desk.catalog.claimVerdict.status, "unique");
  assert.equal(desk.catalog.claimsByEntry.size, 3);
  assert.equal(desk.catalog.claimForEntry("pier-label").bag, "bag-a2");
  const arrivalCheck = desk.catalog.locate("arrival-note").check;
  assert.equal(arrivalCheck.bagClaimBasis.bag, "bag-a1");
  assert.ok(desk.journal.view("claimed").items.some(event =>
    event.subject === sampleBag.name && /3 claim lines/u.test(event.detail)));

  const plan = desk.plan();
  desk.select("bag-desk", true);
  const readyPlan = desk.plan();
  assert.equal(readyPlan.ready, true);
  assert.equal(readyPlan.claims.length, 3);
  assert.deepEqual(readyPlan.claims.map(record => record.bag).sort(),
    ["bag-a1", "bag-a2", "bag-c1"]);
  const rows = desk.packing();
  const byPayload = Object.fromEntries(rows.map(row => [row.name, row.claimedBag]));
  assert.equal(byPayload["arrival-copy"], "bag-a1");
  assert.equal(byPayload["label-copy"], "bag-a2");
  assert.equal(byPayload["tile-board"], "bag-c1");
  assert.equal(desk.summary().readyCount, 1);
});

test("a unique batch survives dispatch and the successor re-verifies every basis", () => {
  const desk = openSample();
  desk.select("bag-desk", true);
  const text = desk.dispatch();
  const release = JSON.parse(text);
  assert.equal(release.format, "assetgate-release/1");
  assert.equal(release.bundle.format, "assetgate/1");
  assert.equal(release.bundle.bags.length, 5);
  assert.equal(release.manifest.claims.length, 3);
  assert.deepEqual(release.manifest.claims.map(record => record.bag),
    ["bag-a1", "bag-c1", "bag-a2"]); // plan entries sorted by position

  const receipt = receiveRelease(text);
  assert.equal(receipt.claimCheck.valid, true);
  assert.equal(receipt.claimCheck.checks.length, 3);
  assert.ok(receipt.claimCheck.checks.every(check => check.ok));

  const handover = desk.handover();
  assert.equal(handover.claims.valid, true);
  assert.deepEqual(handover.summary.claims, { total: 3, verified: 3, valid: true });
  assert.equal(handover.summary.roots[0].id, "bag-desk");
});

test("a single packed item still carries and passes its item-by-item claim basis", () => {
  const oneItem = structuredClone(sampleBag);
  oneItem.roots = [{ id: "arrival-door", title: "Arrival only", entry: "arrival-note" }];
  const desk = openSample(oneItem);
  // The whole note batch is still unique over all three lines...
  assert.equal(desk.catalog.claimVerdict.status, "unique");
  desk.select("arrival-door", true);
  const text = desk.dispatch();
  const release = JSON.parse(text);

  // ...but the package contains exactly the one packed entry and its basis.
  assert.deepEqual(release.manifest.entries, ["arrival-note"]);
  assert.equal(release.manifest.claims.length, 1);
  assert.equal(release.manifest.claims[0].entry, "arrival-note");
  assert.equal(release.manifest.claims[0].bag, "bag-a1");
  assert.deepEqual(release.bundle.entries.map(row => row.id), ["arrival-note"]);
  assert.deepEqual(release.bundle.payloads.map(row => row.name), ["arrival-copy"]);
  assert.equal(release.bundle.bags.length, 5);

  const receipt = receiveRelease(text);
  assert.equal(receipt.claimCheck.valid, true);
  assert.deepEqual(receipt.claimCheck.checks.map(check => [check.entry, check.bag, check.ok]),
    [["arrival-note", "bag-a1", true]]);
  assert.deepEqual(desk.handover().summary.claims, { total: 1, verified: 1, valid: true });
});

test("an ambiguous batch injects claim issues and blocks the entire dispatch", () => {
  const document = structuredClone(sampleBag);
  document.claims = [
    { entry: "arrival-note", candidates: ["bag-a1", "bag-a2"], type: "document", size: "A4" },
    { entry: "pier-label", candidates: ["bag-a1", "bag-a2"], type: "document", size: "A4" },
    { entry: "color-tile", candidates: ["bag-c1"], type: "board", size: "4x3" }
  ];
  const desk = openSample(document);
  assert.equal(desk.bagClaims().verdict.status, "ambiguous");
  assert.equal(desk.catalog.claimsByEntry.size, 0);
  for (const id of ["arrival-note", "pier-label", "color-tile"]) {
    assert.ok(desk.catalog.locate(id).check.issues.some(issue => issue.code === "claim-ambiguous"),
      id + " should carry claim-ambiguous");
  }
  assert.ok(desk.journal.view("claim-rejected").items.some(event => /ambiguous/u.test(event.detail)));

  desk.select("bag-desk", true);
  const plan = desk.plan();
  assert.equal(plan.ready, false);
  assert.ok(plan.refused.some(row => row.code === "claim-ambiguous"));
  assert.throws(() => desk.dispatch(), /claim-ambiguous/u);
  assert.equal(desk.handover(), null);
});

test("an incomplete batch blocks dispatch with claim-incomplete and assigns nothing", () => {
  const document = structuredClone(sampleBag);
  document.claims[0] = {
    entry: "arrival-note",
    candidates: ["bag-missing"],
    type: "document",
    size: "A4"
  };
  const desk = openSample(document);
  assert.equal(desk.bagClaims().verdict.status, "incomplete");
  assert.equal(desk.catalog.claimsByEntry.size, 0);
  assert.ok(desk.catalog.locate("arrival-note").check.issues
    .some(issue => issue.code === "claim-incomplete"));
  desk.select("bag-desk", true);
  assert.equal(desk.plan().ready, false);
  assert.throws(() => desk.dispatch(), /claim-incomplete|Bag claim batch/u);
  assert.equal(desk.handover(), null);
});

test("a tampered claim in a delivered package is rejected at receipt", () => {
  const desk = openSample();
  desk.select("bag-desk", true);
  const text = desk.dispatch();

  const wrongCandidate = JSON.parse(text);
  wrongCandidate.manifest.claims[0].bag = "bag-free";
  assert.throws(
    () => receiveRelease(JSON.stringify(wrongCandidate)),
    /claim-candidate/u
  );

  const duplicate = JSON.parse(text);
  duplicate.manifest.claims[1].bag = duplicate.manifest.claims[0].bag;
  assert.throws(
    () => receiveRelease(JSON.stringify(duplicate)),
    /claim-bag-repeat/u
  );

  const wrongAttr = JSON.parse(text);
  wrongAttr.manifest.claims[0].type = "board";
  assert.throws(
    () => receiveRelease(JSON.stringify(wrongAttr)),
    /claim-type/u
  );

  const wrongRegistry = JSON.parse(text);
  const a1 = wrongRegistry.bundle.bags.find(bag => bag.id === "bag-a1");
  a1.type = "tube";
  assert.throws(
    () => receiveRelease(JSON.stringify(wrongRegistry)),
    /claim-type/u
  );
});

test("CLI claims reports exit 0 for a unique batch and exit 2 for ambiguity", async () => {
  const ok = await runCli(["claims", sampleBagPath]);
  assert.equal(ok.code, 0);
  assert.equal(ok.document.claim.status, "unique");
  assert.equal(ok.document.claim.assignments.length, 3);

  const inspect = await runCli(["inspect", sampleBagPath]);
  assert.equal(inspect.code, 0);
  assert.equal(inspect.document.claimBatch.status, "unique");
  assert.equal(inspect.document.frontDoors[0].ready, true);

  await mkdir(cacheBase, { recursive: true });
  const folder = await mkdtemp(join(cacheBase, "claims-"));
  try {
    const ambiguousPath = join(folder, "ambiguous.json");
    const ambiguousDoc = structuredClone(sampleBag);
    ambiguousDoc.claims = [
      { entry: "arrival-note", candidates: ["bag-a1", "bag-a2"], type: "document", size: "A4" },
      { entry: "pier-label", candidates: ["bag-a1", "bag-a2"], type: "document", size: "A4" }
    ];
    // Keep the third entry out of the note so the batch is exactly the 2x2.
    await writeFile(ambiguousPath, JSON.stringify(ambiguousDoc), "utf8");
    const bad = await runCli(["claims", ambiguousPath]);
    assert.equal(bad.code, 2);
    assert.equal(bad.document.claim.status, "ambiguous");

    const output = join(folder, "delivery.json");
    const packed = await runCli(["pack", sampleBagPath, output, "bag-desk"]);
    assert.equal(packed.code, 0);
    assert.deepEqual(packed.document.claims, { total: 3, verified: 3, valid: true });

    const verified = await runCli(["verify", output, sampleBagPath]);
    assert.equal(verified.code, 0);
    assert.equal(verified.document.claims.valid, true);
    assert.equal(verified.document.claims.checks.length, 3);
    assert.equal(verified.document.comparison.roots[0].state, "matches");

    const delivered = JSON.parse(await readFile(output, "utf8"));
    assert.equal(delivered.manifest.claims.length, 3);
  } finally {
    assert.ok(resolve(folder).startsWith(resolve(cacheBase) + sep));
    await rm(folder, { recursive: true, force: true });
  }
});
