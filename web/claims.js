import { badge, button, element, section, table } from "./dom.js";

function chips(values) {
  const wrap = element("span", "bag-chips");
  for (const value of values ?? []) {
    wrap.append(element("code", "bag-chip", String(value)));
  }
  return wrap;
}

function verdictCopy(status) {
  if (status === "unique") {
    return {
      tone: "ok",
      title: "One complete pairing — the batch claim is received.",
      body: "Every note line is assigned a distinct bag. The assignment was resolved from the whole batch, so lines that look ambiguous on their own are still settled."
    };
  }
  if (status === "ambiguous") {
    return {
      tone: "warn",
      title: "Two or more complete pairings — the whole batch claim is void.",
      body: "The candidate numbers, types and sizes admit more than one injective pairing. No bag is assigned to any entry; correct the note or the physical registry and reopen the shipment."
    };
  }
  return {
    tone: "warn",
    title: "No complete pairing — the whole batch claim is void.",
    body: "At least one note line cannot be matched to a distinct physical bag using its candidate numbers, type and size. No bag is assigned; correct the note or the physical registry and reopen the shipment."
  };
}

function entryButton(app, entry) {
  if (!entry) {
    return null;
  }
  const located = app.desk.catalog.locate(entry);
  if (!located.code && located.positions.length === 1) {
    return button(entry, () => {
      app.position = located.positions[0];
      app.openTab("Inventory");
    }, { style: "link-button" });
  }
  return element("code", null, entry);
}

function verdictBanner(verdict) {
  const copy = verdictCopy(verdict.status);
  const box = element("div", "claim-verdict " + verdict.status);
  const head = element("div", "claim-verdict-head");
  head.append(badge(verdict.status, copy.tone), element("strong", null, copy.title));
  box.append(head, element("p", "subtle", copy.body));
  const facts = element("dl", "facts");
  for (const [label, value] of [
    ["Claim lines", verdict.counts.lines],
    ["Physical bags", verdict.counts.bags],
    ["Compatible edges", verdict.counts.edges],
    ["Complete pairings", verdict.status === "unique" ? "1" : verdict.status === "ambiguous" ? "2 or more" : "0"]
  ]) {
    const pair = element("div");
    pair.append(element("dt", null, label), element("dd", null, String(value)));
    facts.append(pair);
  }
  box.append(facts);
  return box;
}

function pairingTable(rows, label) {
  return table(
    ["Entry", "Determined bag"],
    rows.map(row => [row.entry ?? row.key, element("code", null, row.bag ?? "—")]),
    label
  );
}

export function claimsPanel(app) {
  const box = section("Bag claims", "Claim every physical bag in one batch from candidate number, type and size.");
  const verdict = app.desk.catalog.claimVerdict;
  if (!verdict) {
    box.append(element("p", "empty",
      "This shipment carries no receiving-note claim batch. Add optional \"bags\" and \"claims\" sections to the intake JSON to claim physical bags by candidate number, type and size."));
    return box;
  }
  box.append(verdictBanner(verdict));

  const lineRows = verdict.lines.map(line => [
    line.position + 1,
    entryButton(app, line.entry) ?? element("code", null, line.key),
    chips(line.candidates),
    line.type ?? "—",
    line.size ?? "—",
    chips(line.eligibleBagIds),
    verdict.status === "unique"
      ? badge(verdict.assignment.find(item => (item.entry ?? item.key) === (line.entry ?? line.key))?.bag ?? "—", "ok")
      : badge("not claimed", "warn")
  ]);
  box.append(
    element("h3", null, "Receiving note lines"),
    table(["Line", "Entry", "Candidate bag numbers", "Type", "Size", "Matching bags", "Determined bag"], lineRows)
  );

  const bagRows = verdict.bags.map(bag => [
    element("code", null, bag.id),
    bag.type ?? "—",
    bag.size ?? "—",
    bag.claimedBy ? badge(bag.claimedBy, "ok") : badge("free", "")
  ]);
  box.append(
    element("h3", null, "Physical bag registry"),
    table(["Bag number", "Type", "Size", "Claimed by entry"], bagRows)
  );

  if (verdict.problems.length) {
    box.append(
      element("h3", null, "Batch problems"),
      table(["Code", "Target", "Detail"], verdict.problems.map(problem => [
        badge(problem.code, "warn"),
        problem.target ?? "—",
        problem.detail ?? "—"
      ]))
    );
  }

  if (verdict.status === "ambiguous" && verdict.alternatives) {
    box.append(
      element("h3", null, "Two complete pairings found"),
      element("p", "subtle", "Either pairing would satisfy the note, so the batch claim is refused and neither is committed."),
      pairingTable(verdict.alternatives[0], "Pairing 1"),
      pairingTable(verdict.alternatives[1], "Pairing 2")
    );
  }
  return box;
}

export function claimVerificationPanel(claimCheck) {
  const box = section("Bag claim re-verification",
    "The successor re-checks each packed entry's determined bag against the claim basis stored in this delivery.");
  if (!claimCheck || !claimCheck.checks.length) {
    box.append(element("p", "empty", "This delivery contains no bag claim records."));
    return box;
  }
  const rows = claimCheck.checks.map(check => [
    check.index + 1,
    element("code", null, check.entry ?? "—"),
    element("code", null, check.bag ?? "—"),
    chips(check.candidates),
    check.type ?? "—",
    check.size ?? "—",
    check.ok
      ? badge("verified", "ok")
      : badge(check.reasons.join(", "), "warn")
  ]);
  box.append(table(
    ["#", "Entry", "Determined bag", "Candidate basis", "Type", "Size", "Re-check"],
    rows
  ));
  if (claimCheck.valid) {
    box.append(element("p", "subtle", claimCheck.checks.length +
      " claim record(s) re-verified: candidate number, type and size agree, and no bag is reused."));
  }
  return box;
}
