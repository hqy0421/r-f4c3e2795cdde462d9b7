export const LIMITS = Object.freeze({
  documentBytes: 524288,
  entries: 96,
  roots: 24,
  payloads: 96,
  links: 24,
  depth: 16,
  steps: 768,
  textBytes: 8192,
  imageBytes: 16384,
  side: 64,
  colors: 16,
  label: 96,
  bags: 128,
  claimLines: 96,
  claimCandidates: 64
});

export class IntakeError extends Error {
  constructor(code, message, field) {
    super(message);
    this.name = "IntakeError";
    this.code = code;
    this.field = field;
  }
}

export function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validKey(value) {
  return typeof value === "string" && /^[a-z][a-z0-9._-]{0,47}$/u.test(value);
}

export function validLabel(value) {
  return typeof value === "string" &&
    value.length <= LIMITS.label &&
    value.trim().length > 0 &&
    !/[\u0000-\u001f\u007f]/u.test(value);
}

export function fieldsOutside(value, allowed) {
  if (!record(value)) {
    return [];
  }
  const known = new Set(allowed);
  return Object.keys(value).filter(key => !known.has(key)).sort();
}

function requireCollection(document, field, maximum, minimum) {
  const value = document[field];
  if (!Array.isArray(value)) {
    throw new IntakeError("collection", field + " must be a list", field);
  }
  if (value.length < minimum || value.length > maximum) {
    throw new IntakeError("count", field + " count outside intake limits", field);
  }
}

export function readDocument(text) {
  if (typeof text !== "string" || text.length > LIMITS.documentBytes ||
      new TextEncoder().encode(text).length > LIMITS.documentBytes) {
    throw new IntakeError("envelope-size", "Document exceeds the receiving limit", "$");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new IntakeError("json", "The document is not readable JSON", "$");
  }
}

export const DOCUMENT_FIELDS = Object.freeze([
  "format", "name", "roots", "entries", "payloads",
  // Optional physical bag registry and receiving-note claim batch.
  "bags", "claims",
  "physicalBags", "bagInventory", "bagList", "bagRegistry",
  "bagClaims", "claimLines", "receiving", "receivingNote",
  "receivingNotes", "claimNote", "claim", "receipt"
]);

export function inspectEnvelope(document) {
  if (!record(document) || document.format !== "assetgate/1") {
    throw new IntakeError("format", "Expected an AssetGate intake document", "format");
  }
  const extra = fieldsOutside(document, DOCUMENT_FIELDS);
  if (extra.length) {
    throw new IntakeError("field", "Unknown envelope field: " + extra[0], extra[0]);
  }
  if (!validLabel(document.name)) {
    throw new IntakeError("label", "Supply a short package name", "name");
  }
  requireCollection(document, "entries", LIMITS.entries, 1);
  requireCollection(document, "payloads", LIMITS.payloads, 0);
  requireCollection(document, "roots", LIMITS.roots, 1);
  for (const field of ["bags", "claims"]) {
    if (document[field] !== undefined) {
      if (!Array.isArray(document[field])) {
        throw new IntakeError("collection", field + " must be a list", field);
      }
      if (document[field].length > (field === "bags" ? LIMITS.bags : LIMITS.claimLines)) {
        throw new IntakeError("count", field + " count outside intake limits", field);
      }
    }
  }
  const ids = new Set();
  for (const [position, root] of document.roots.entries()) {
    const path = "roots[" + position + "]";
    if (!record(root) || !validKey(root.id) || !validKey(root.entry) || !validLabel(root.title)) {
      throw new IntakeError("root", "Invalid front-door declaration", path);
    }
    if (fieldsOutside(root, ["id", "title", "entry"]).length) {
      throw new IntakeError("root-field", "Unrecognized front-door field", path);
    }
    if (ids.has(root.id)) {
      throw new IntakeError("root-repeat", "Front-door name is not unique", path);
    }
    ids.add(root.id);
  }
  return document;
}

export function parseShipment(text) {
  return inspectEnvelope(readDocument(text));
}

export function describeError(error) {
  if (error instanceof IntakeError) {
    return { code: error.code, at: error.field, message: error.message };
  }
  return { code: "operation", at: "$", message: String(error?.message ?? error) };
}
