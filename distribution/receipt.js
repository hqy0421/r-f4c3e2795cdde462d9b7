import { fieldsOutside, LIMITS, record } from "../intake/envelope.js";
import { assertClaimRecords } from "../intake/claims.js";
import { Catalog } from "../topology/catalog.js";
import { assessRoots } from "../review/assess.js";
import { planRelease } from "./plan.js";

function readRelease(text) {
  if (typeof text !== "string" || text.length > LIMITS.documentBytes * 2 ||
      new TextEncoder().encode(text).length > LIMITS.documentBytes * 2) {
    throw new Error("Delivery exceeds receiving limit");
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw new Error("Delivery is not readable JSON");
  }
  if (!record(document) || document.format !== "assetgate-release/1") {
    throw new Error("Unrecognized delivery format");
  }
  if (fieldsOutside(document, ["format", "manifest", "bundle", "claims"]).length) {
    throw new Error("Unexpected attachment in delivery");
  }
  const manifest = document.manifest;
  if (!record(manifest) || fieldsOutside(manifest, ["roots", "entries", "payloads", "decodedBytes", "claims"]).length) {
    throw new Error("Invalid delivery manifest");
  }
  return document;
}

function requireList(stated, actual, label) {
  if (!Array.isArray(stated) || stated.length !== actual.length) {
    throw new Error(label + " count differs from packed material");
  }
  for (const [index, value] of actual.entries()) {
    if (stated[index] !== value) {
      throw new Error(label + " differs at position " + (index + 1));
    }
  }
}

export function receiveRelease(text) {
  const document = readRelease(text);
  const catalog = new Catalog(JSON.stringify(document.bundle));
  const review = assessRoots(catalog, new Map());
  const ids = catalog.shipment.roots.map(root => root.id);
  const plan = planRelease(catalog, review, ids);
  if (!plan.ready) {
    throw new Error("Packed material includes a blocked front door");
  }
  if (plan.entries.length !== catalog.shipment.entries.length) {
    throw new Error("Delivery contains an entry outside its front doors");
  }
  if (plan.payloads.length !== catalog.shipment.payloads.length) {
    throw new Error("Delivery contains an unassigned payload");
  }
  const { manifest } = document;
  requireList(manifest.roots, plan.roots, "Front-door list");
  requireList(manifest.entries, catalog.shipment.entries.map(row => row.id), "Entry list");
  requireList(manifest.payloads, catalog.shipment.payloads.map(row => row.name), "Payload list");
  if (manifest.decodedBytes !== plan.bytes) {
    throw new Error("Manifest byte count differs from measured material");
  }
  // Re-verify every packed entry's determined bag against the claim basis
  // carried in the package. This is item-by-item and works even when the
  // delivery contains only one packed item.
  const claimRecords = manifest.claims ?? document.claims ?? [];
  const claimCheck = assertClaimRecords(claimRecords, {
    entryIds: manifest.entries,
    bags: Array.isArray(document.bundle?.bags) ? document.bundle.bags : []
  });
  return { catalog, review, plan, manifest, claimCheck };
}

export function receiptSummary(receipt) {
  const { catalog, review, plan } = receipt;
  const roots = plan.roots.map(id => {
    const { closure, trace } = review.roots.get(id);
    return {
      id,
      title: trace.root.title,
      entries: closure.entries.size,
      payloads: closure.payloads.size,
      leaves: closure.leaves,
      bytes: closure.byteLength
    };
  });
  const claimCheck = receipt.claimCheck ?? null;
  return {
    name: catalog.shipment.name,
    roots,
    entries: plan.entries.length,
    payloads: plan.payloads.length,
    bytes: plan.bytes,
    sharedBytes: plan.sharing.reduce((sum, row) => sum + row.savedBytes, 0),
    claims: claimCheck ? {
      total: claimCheck.checks.length,
      verified: claimCheck.checks.filter(check => check.ok).length,
      valid: claimCheck.valid
    } : null
  };
}
