function incidentKey(reason, visit) {
  return JSON.stringify([reason.code, visit.target, reason.detail]);
}

export function groupIncidents(catalog, review) {
  const incidents = new Map();
  for (const [rootId, assessment] of review.roots) {
    for (const visit of assessment.closure.failures) {
      for (const reason of visit.reasons) {
        const key = incidentKey(reason, visit);
        let group = incidents.get(key);
        if (!group) {
          group = {
            code: reason.code,
            target: visit.target,
            detail: reason.detail,
            positions: [],
            roots: new Set(),
            visits: 0
          };
          incidents.set(key, group);
        }
        group.visits += 1;
        group.roots.add(rootId);
        group.positions.push({
          rootId,
          key: visit.key,
          chain: visit.chain
        });
      }
    }
  }
  const groups = [...incidents.values()].map(group => ({
    ...group,
    roots: [...group.roots],
    candidates: catalog.locate(group.target).positions.map(position => ({
      position,
      title: catalog.inspections[position].title
    }))
  }));
  return groups.sort((left, right) =>
    right.roots.length - left.roots.length ||
    right.visits - left.visits ||
    left.target.localeCompare(right.target) ||
    left.code.localeCompare(right.code));
}

export function impactOfEntry(catalog, review, id) {
  const found = catalog.locate(id);
  const roots = [];
  for (const [rootId, assessment] of review.roots) {
    const paths = assessment.trace.visits.filter(visit => visit.target === id);
    if (!paths.length) {
      continue;
    }
    roots.push({
      rootId,
      ready: assessment.closure.ready,
      occurrences: paths.length,
      first: paths[0].key
    });
  }
  const direct = catalog.owners(id);
  const siblings = [];
  if (!found.code && found.check.payloadPosition !== null) {
    for (const position of catalog.payloadOwners.get(found.row.payload) ?? []) {
      if (position !== found.check.position) {
        siblings.push(catalog.inspections[position]);
      }
    }
  }
  return {
    roots,
    direct,
    siblings,
    ambiguous: Boolean(found.code && found.positions.length)
  };
}
