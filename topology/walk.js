import { LIMITS } from "../intake/envelope.js";

function pathKey(slots) {
  return ["root", ...slots.map(slot => slot + 1)].join(".");
}

function visitRecord(target, slots, chain, parent) {
  return {
    key: pathKey(slots),
    target,
    parent,
    depth: slots.length,
    slots,
    chain: [...chain, target],
    kind: null,
    position: null,
    status: "open",
    reasons: []
  };
}

function reject(visit, code, detail) {
  visit.status = "blocked";
  visit.reasons.push({ code, detail: String(detail ?? "") });
}

export function traceRoot(catalog, rootId, holds) {
  const root = catalog.root(rootId);
  const visits = [];
  const stack = [{
    target: root.entry,
    slots: [],
    chain: [],
    parent: null
  }];
  let truncated = false;
  while (stack.length) {
    const next = stack.pop();
    const { target, slots, chain, parent } = next;
    const visit = visitRecord(target, slots, chain, parent);
    visits.push(visit);
    if (visits.length > LIMITS.steps) {
      reject(visit, "trace-limit", LIMITS.steps);
      truncated = true;
      break;
    }
    if (slots.length > LIMITS.depth) {
      reject(visit, "depth-limit", LIMITS.depth);
      continue;
    }
    if (chain.includes(target)) {
      reject(visit, "index-cycle", target);
      continue;
    }
    const found = catalog.locate(target);
    if (found.code) {
      reject(visit, found.code, target);
      continue;
    }
    const { check, row } = found;
    visit.position = check.position;
    visit.kind = check.kind;
    for (const item of check.issues) {
      reject(visit, item.code, [item.field, item.detail].filter(Boolean).join(" "));
    }
    if (holds.has(target)) {
      reject(visit, "manual-hold", holds.get(target));
    }
    if (visit.status === "blocked") {
      continue;
    }
    if (row.kind !== "index") {
      visit.status = "leaf";
      continue;
    }
    visit.status = "index";
    for (let slot = row.items.length - 1; slot >= 0; slot -= 1) {
      stack.push({
        target: row.items[slot],
        slots: [...slots, slot],
        chain: visit.chain,
        parent: visit.key
      });
    }
  }
  return { root, visits, truncated };
}

export function branchSummary(trace, key) {
  const branch = trace.visits.filter(visit => visit.key === key || visit.key.startsWith(key + "."));
  if (!branch.length) {
    throw new Error("Reading position is absent from this trace");
  }
  const distinct = new Set();
  let leaves = 0;
  let blocked = 0;
  for (const visit of branch) {
    distinct.add(visit.target);
    if (visit.status === "leaf") {
      leaves += 1;
    }
    if (visit.status === "blocked") {
      blocked += 1;
    }
  }
  return {
    origin: branch[0],
    visits: branch.length,
    distinct: distinct.size,
    leaves,
    blocked,
    complete: !trace.truncated && blocked === 0
  };
}
