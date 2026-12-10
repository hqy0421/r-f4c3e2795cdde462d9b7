import { LIMITS } from "./envelope.js";

const encoder = new TextEncoder();

export function textInspection(value) {
  if (typeof value !== "string") {
    return { problem: "text-value" };
  }
  if (value.length === 0) {
    return { problem: "text-empty" };
  }
  if (value.length > LIMITS.textBytes) {
    return { problem: "text-limit" };
  }
  if (!value.isWellFormed()) {
    return { problem: "text-unicode" };
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
    return { problem: "text-controls" };
  }
  const bytes = encoder.encode(value).length;
  if (bytes > LIMITS.textBytes) {
    return { problem: "text-limit" };
  }
  const lines = value.split(/\r\n|\n|\r/u);
  let longest = 0;
  let nonempty = 0;
  for (const line of lines) {
    longest = Math.max(longest, Array.from(line).length);
    if (line.trim()) {
      nonempty += 1;
    }
  }
  return {
    bytes,
    lines: lines.length,
    nonempty,
    longest,
    characters: Array.from(value).length,
    value
  };
}

export function textPage(inspection, requestedPage, pageSize = 12) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 80) {
    throw new RangeError("Invalid text page size");
  }
  const lines = inspection.value.split(/\r\n|\n|\r/u);
  const count = Math.ceil(lines.length / pageSize);
  const page = Math.min(count - 1, Math.max(0, Math.trunc(requestedPage) || 0));
  const start = page * pageSize;
  return {
    page,
    count,
    start: start + 1,
    end: Math.min(start + pageSize, lines.length),
    lines: lines.slice(start, start + pageSize)
  };
}
