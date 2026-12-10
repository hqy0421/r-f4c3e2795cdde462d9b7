import { traceRoot } from "../topology/walk.js";
import { collectClosure, rootMembership } from "../topology/closure.js";

export function assessRoots(catalog, holds) {
  const roots = new Map();
  for (const root of catalog.shipment.roots) {
    const trace = traceRoot(catalog, root.id, holds);
    const closure = collectClosure(catalog, trace);
    roots.set(root.id, { trace, closure });
  }
  return {
    roots,
    membership: rootMembership(roots)
  };
}

export function reviewQueue(catalog, assessments, holds) {
  return catalog.inspections.map(check => {
    const membership = assessments.membership.get(check.id) ?? { ready: [], blocked: [] };
    const reason = holds.get(check.id) ?? null;
    let status = "available";
    if (check.issues.length) {
      status = "isolated";
    } else if (reason) {
      status = "held";
    } else if (!membership.ready.length && !membership.blocked.length) {
      status = "unreached";
    }
    return {
      id: check.id,
      position: check.position,
      kind: ["image", "text", "index"].includes(check.kind) ? check.kind : "unknown",
      title: check.title,
      status,
      reason,
      issues: check.issues,
      measured: check.measured,
      membership,
      owners: catalog.owners(check.id)
    };
  });
}

export function summarizeReview(catalog, assessments, queue) {
  const summary = {
    rootCount: assessments.roots.size,
    readyCount: 0,
    badCount: 0,
    heldCount: 0,
    unreachedCount: 0,
    payloadCount: catalog.shipment.payloads.length,
    sharedCount: 0,
    deepest: 0
  };
  for (const { closure } of assessments.roots.values()) {
    if (closure.ready) {
      summary.readyCount += 1;
    }
    summary.deepest = Math.max(closure.depth, summary.deepest);
  }
  for (const entry of queue) {
    if (entry.status === "isolated") {
      summary.badCount += 1;
    } else if (entry.status === "held") {
      summary.heldCount += 1;
    } else if (entry.status === "unreached") {
      summary.unreachedCount += 1;
    }
    if (entry.membership.ready.length + entry.membership.blocked.length > 1) {
      summary.sharedCount += 1;
    }
  }
  return summary;
}
