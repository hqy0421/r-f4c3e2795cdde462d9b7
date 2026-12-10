export function collectClosure(catalog, trace) {
  const entries = new Set();
  const payloads = new Set();
  const failures = [];
  const counts = { text: 0, image: 0, index: 0 };
  let byteLength = 0;
  let depth = 0;
  let leaves = 0;
  for (const visit of trace.visits) {
    depth = Math.max(depth, visit.depth);
    if (visit.status === "blocked") {
      failures.push(visit);
      continue;
    }
    if (visit.status === "leaf") {
      leaves += 1;
    }
    if (entries.has(visit.position)) {
      continue;
    }
    entries.add(visit.position);
    counts[visit.kind] += 1;
    const check = catalog.inspections[visit.position];
    if (check.payloadPosition !== null && !payloads.has(check.payloadPosition)) {
      payloads.add(check.payloadPosition);
      byteLength += check.measured;
    }
  }
  return {
    rootId: trace.root.id,
    ready: failures.length === 0 && !trace.truncated,
    entries,
    payloads,
    counts,
    byteLength,
    leaves,
    depth,
    failures
  };
}

export function rootMembership(assessments) {
  const membership = new Map();
  for (const [rootId, assessment] of assessments) {
    const seen = new Set();
    for (const visit of assessment.trace.visits) {
      if (seen.has(visit.target)) {
        continue;
      }
      const groups = membership.get(visit.target) ?? { ready: [], blocked: [] };
      groups[assessment.closure.ready ? "ready" : "blocked"].push(rootId);
      membership.set(visit.target, groups);
      seen.add(visit.target);
    }
  }
  return membership;
}

export function explainSharing(catalog, assessments, selection) {
  const uses = new Map();
  for (const rootId of selection) {
    const assessment = assessments.get(rootId);
    if (!assessment?.closure.ready) {
      continue;
    }
    for (const position of assessment.closure.payloads) {
      const owners = uses.get(position) ?? [];
      owners.push(rootId);
      uses.set(position, owners);
    }
  }
  const rows = [];
  for (const [position, roots] of uses) {
    if (roots.length < 2) {
      continue;
    }
    const payload = catalog.shipment.payloads[position];
    const owner = catalog.payloadOwners.get(payload.name)
      .map(index => catalog.inspections[index])
      .find(check => !check.issues.length);
    rows.push({
      name: payload.name,
      roots,
      savedBytes: owner.measured * (roots.length - 1)
    });
  }
  return rows.sort((left, right) => right.savedBytes - left.savedBytes || left.name.localeCompare(right.name));
}
