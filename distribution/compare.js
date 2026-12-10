function sameSequence(left, right) {
  return Array.isArray(left) && Array.isArray(right) &&
    left.length === right.length && left.every((value, index) => value === right[index]);
}

function rasterEqual(left, right) {
  if (left.width !== right.width || left.height !== right.height) {
    return false;
  }
  if (!sameSequence(left.palette, right.palette)) {
    return false;
  }
  for (let y = 0; y < left.height; y += 1) {
    const oldRow = left.rows[y];
    const newRow = right.rows[y];
    if (oldRow.length !== newRow.length) {
      return false;
    }
    if (oldRow.some((run, index) => !sameSequence(run, newRow[index]))) {
      return false;
    }
  }
  return true;
}

function compareRow(oldItem, current) {
  if (current.code) {
    return current.positions.length ? "ambiguous" : "absent";
  }
  if (current.check.issues.length) {
    return "isolated";
  }
  const oldRow = oldItem.row;
  const newRow = current.row;
  if (oldRow.kind !== newRow.kind) {
    return "kind changed";
  }
  if (oldRow.kind === "index") {
    if (!sameSequence(oldRow.items, newRow.items)) {
      return "links changed";
    }
  } else {
    const before = oldItem.check.content.value;
    const after = current.check.content.value;
    const equal = oldRow.kind === "text" ? before === after : rasterEqual(before, after);
    if (!equal) {
      return "material changed";
    }
    if (oldRow.payload !== newRow.payload) {
      return "payload renamed";
    }
  }
  return oldRow.title === newRow.title ? "matches" : "title changed";
}

export function compareDelivery(receipt, catalog, review, holds) {
  const prior = receipt.catalog;
  const entries = prior.inspections.map(check => {
    const id = check.id;
    const oldItem = prior.locate(id);
    const current = catalog.locate(id);
    return {
      id,
      kind: check.kind,
      state: compareRow(oldItem, current),
      held: holds.has(id)
    };
  });
  const roots = prior.shipment.roots.map(root => {
    const assessment = review.roots.get(root.id);
    if (!assessment) {
      return { id: root.id, state: "absent", changed: [] };
    }
    const before = receipt.review.roots.get(root.id).closure;
    const members = new Set([...before.entries].map(position => prior.inspections[position].id));
    const changed = entries.filter(entry => members.has(entry.id) &&
      (entry.state !== "matches" || entry.held)).map(entry => entry.id);
    let state = "matches";
    if (!assessment.closure.ready) {
      state = "blocked";
    } else if (root.entry !== assessment.trace.root.entry) {
      state = "retargeted";
    } else if (root.title !== assessment.trace.root.title || changed.length) {
      state = "changed";
    }
    return { id: root.id, state, changed };
  });
  return { roots, entries };
}
