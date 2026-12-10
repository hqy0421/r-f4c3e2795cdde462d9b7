import { inspectEnvelope } from "../intake/envelope.js";
import { planRelease } from "./plan.js";

function copyRows(rows, positions) {
  return positions.map(position => structuredClone(rows[position]));
}

export function assembleRelease(catalog, review, selection) {
  const plan = planRelease(catalog, review, selection);
  if (!plan.ready) {
    const first = plan.refused[0];
    const reason = first ? first.root + " / " + first.key + " / " + first.code : "empty selection";
    throw new Error("Packing stopped: " + reason);
  }
  const claimVerdict = catalog.claimVerdict;
  if (claimVerdict && claimVerdict.status !== "unique") {
    throw new Error("Packing stopped: Bag claim batch did not take effect (" + claimVerdict.status + ")");
  }
  const source = catalog.shipment;
  const bundle = {
    format: source.format,
    name: source.name,
    roots: plan.roots.map(id => structuredClone(catalog.root(id))),
    entries: copyRows(source.entries, plan.entries),
    payloads: copyRows(source.payloads, plan.payloads)
  };
  // The physical bag registry is part of the closed package so the successor
  // can re-check every determined bag against the actual bag attributes.
  if (Array.isArray(source.bags) && source.bags.length) {
    bundle.bags = structuredClone(source.bags);
  }
  inspectEnvelope(bundle);
  return {
    format: "assetgate-release/1",
    manifest: {
      roots: plan.roots,
      entries: bundle.entries.map(row => row.id),
      payloads: bundle.payloads.map(row => row.name),
      decodedBytes: plan.bytes,
      claims: plan.claims.map(record => structuredClone(record))
    },
    bundle
  };
}

export function releaseText(release) {
  return JSON.stringify(release);
}

export function deliveryName(label) {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
  return (slug || "local-package") + ".release.json";
}
