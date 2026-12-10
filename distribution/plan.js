import { explainSharing } from "../topology/closure.js";

export function planRelease(catalog, review, selected) {
  const chosen = [...new Set(selected)];
  const refused = [];
  const entries = new Set();
  const payloads = new Set();
  const roots = [];
  const allocations = [];
  let bytes = 0;
  for (const id of chosen) {
    const assessment = review.roots.get(id);
    if (!assessment) {
      refused.push({ root: id, key: "root", code: "unknown-root" });
      continue;
    }
    const { closure, trace } = assessment;
    if (!closure.ready) {
      for (const visit of closure.failures) {
        for (const reason of visit.reasons) {
          refused.push({
            root: id,
            key: visit.key,
            target: visit.target,
            code: reason.code
          });
        }
      }
      continue;
    }
    const newEntries = [];
    const newPayloads = [];
    let additionalBytes = 0;
    for (const position of closure.entries) {
      if (!entries.has(position)) {
        entries.add(position);
        newEntries.push(position);
      }
      const check = catalog.inspections[position];
      if (check.payloadPosition === null || payloads.has(check.payloadPosition)) {
        continue;
      }
      payloads.add(check.payloadPosition);
      newPayloads.push(check.payloadPosition);
      additionalBytes += check.measured;
    }
    bytes += additionalBytes;
    allocations.push({
      id,
      newEntries,
      newPayloads,
      additionalBytes,
      wholeBytes: closure.byteLength
    });
    roots.push(trace.root.id);
  }
  return {
    ready: chosen.length > 0 && !refused.length,
    chosen,
    roots,
    refused,
    entries: [...entries].sort((a, b) => a - b),
    payloads: [...payloads].sort((a, b) => a - b),
    claims: [...entries]
      .sort((a, b) => a - b)
      .map(position => catalog.inspections[position]?.bagClaimBasis ?? null)
      .filter(Boolean),
    bytes,
    allocations,
    sharing: explainSharing(catalog, review.roots, chosen)
  };
}

export function packingRows(catalog, plan) {
  const included = new Set(plan.payloads);
  const inventory = catalog.payloadInventory();
  return inventory.map(item => {
    const owners = item.owners.map(position => catalog.inspections[position]);
    const approved = owners.find(check => !check.issues.length);
    const loadedBy = plan.allocations.find(row => row.newPayloads.includes(item.position));
    let disposition = "outside selection";
    if (item.state === "ambiguous" || item.state === "isolated") {
      disposition = "isolated";
    } else if (!item.owners.length) {
      disposition = "unclaimed";
    } else if (included.has(item.position)) {
      disposition = plan.ready ? "packed" : "pending";
    }
    return {
      ...item,
      ownerNames: owners.map(owner => owner.id ?? "#" + (owner.position + 1)),
      measured: approved?.measured ?? null,
      loadedBy: loadedBy?.id ?? null,
      claimedBag: owners.map(owner => owner.bagClaimBasis?.bag ?? null).find(Boolean) ?? null,
      disposition
    };
  });
}
