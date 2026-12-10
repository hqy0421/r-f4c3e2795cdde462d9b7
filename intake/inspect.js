import { fieldsOutside, LIMITS, record, validKey, validLabel } from "./envelope.js";
import { rasterInspection } from "./raster.js";
import { textInspection } from "./text.js";

export function indexRows(rows, field) {
  const index = new Map();
  for (const [position, row] of rows.entries()) {
    const key = row?.[field];
    if (!validKey(key)) {
      continue;
    }
    const group = index.get(key) ?? [];
    group.push(position);
    index.set(key, group);
  }
  return index;
}

export function issue(code, field, detail = "") {
  return { code, field, detail: String(detail) };
}

function inspectIndex(row, issues) {
  if (!Array.isArray(row.items) || !row.items.length || row.items.length > LIMITS.links) {
    issues.push(issue("index-count", "items"));
    return;
  }
  for (const [position, id] of row.items.entries()) {
    if (!validKey(id)) {
      issues.push(issue("index-target", "items", position + 1));
    }
  }
}

function inspectContent(row, shipment, payloadIndex, result) {
  const { issues } = result;
  if (!validKey(row.payload)) {
    issues.push(issue("payload-key", "payload"));
    return;
  }
  const matches = payloadIndex.get(row.payload) ?? [];
  if (matches.length !== 1) {
    issues.push(issue(matches.length ? "payload-ambiguous" : "payload-missing", "payload", row.payload));
    return;
  }
  result.payloadPosition = matches[0];
  const payload = shipment.payloads[matches[0]];
  if (fieldsOutside(payload, ["name", "encoding", "value"]).length) {
    issues.push(issue("payload-field", "payload", row.payload));
  }
  const wanted = row.kind === "text" ? "utf8" : "raster";
  if (payload.encoding !== wanted) {
    issues.push(issue("encoding", "payload", wanted));
    return;
  }
  const content = row.kind === "text" ? textInspection(payload.value) : rasterInspection(payload.value);
  if (content.problem) {
    issues.push(issue(content.problem, "value", content.row ?? ""));
    return;
  }
  result.measured = content.bytes;
  if (content.bytes !== row.bytes) {
    issues.push(issue("byte-mismatch", "bytes", content.bytes));
  }
  if (!issues.length) {
    result.content = content;
  }
}

export function inspectEntry(shipment, position, entryIndex, payloadIndex) {
  const row = shipment.entries[position];
  const issues = [];
  const result = {
    position,
    id: validKey(row?.id) ? row.id : null,
    title: validLabel(row?.title) ? row.title : "Unnamed entry",
    kind: row?.kind,
    issues,
    measured: null,
    payloadPosition: null,
    content: null
  };
  if (!record(row)) {
    issues.push(issue("entry-record", "entry"));
    return result;
  }
  if (!result.id) {
    issues.push(issue("entry-id", "id"));
  } else if (entryIndex.get(result.id).length > 1) {
    issues.push(issue("entry-repeat", "id", result.id));
  }
  if (!validLabel(row.title)) {
    issues.push(issue("entry-title", "title"));
  }
  if (!["text", "image", "index"].includes(row.kind)) {
    issues.push(issue("entry-kind", "kind"));
    return result;
  }
  const allowed = ["id", "title", "kind"];
  if (row.kind === "index") {
    allowed.push("items");
  } else {
    allowed.push("payload", "bytes");
  }
  for (const field of fieldsOutside(row, allowed)) {
    issues.push(issue("entry-field", field));
  }
  if (row.kind === "index") {
    inspectIndex(row, issues);
  } else {
    const limit = row.kind === "text" ? LIMITS.textBytes : LIMITS.imageBytes;
    if (!Number.isSafeInteger(row.bytes) || row.bytes <= 0 || row.bytes > limit) {
      issues.push(issue("declared-size", "bytes"));
    }
    inspectContent(row, shipment, payloadIndex, result);
  }
  return result;
}
