import { branchSummary } from "../topology/walk.js";
import { textPage } from "../intake/text.js";
import { paletteUsage, rasterPixels } from "../intake/raster.js";

export function readPosition(catalog, assessment, key, page = 0) {
  const branch = branchSummary(assessment.trace, key);
  const visit = branch.origin;
  const common = {
    key: visit.key,
    id: visit.target,
    path: visit.chain,
    branch,
    root: assessment.trace.root.id
  };
  if (visit.status === "blocked") {
    return { ...common, mode: "isolated", reasons: visit.reasons };
  }
  const entry = catalog.inspections[visit.position];
  if (entry.issues.length) {
    throw new Error("Reading position has lost clearance");
  }
  if (visit.kind === "index") {
    const children = assessment.trace.visits.filter(child => child.parent === key);
    return {
      ...common,
      mode: "index",
      title: entry.title,
      children: children.map(child => ({
        key: child.key,
        id: child.target,
        kind: child.kind,
        status: child.status
      }))
    };
  }
  if (entry.kind === "text") {
    return {
      ...common,
      mode: "text",
      title: entry.title,
      measured: entry.measured,
      characters: entry.content.characters,
      nonempty: entry.content.nonempty,
      longest: entry.content.longest,
      page: textPage(entry.content, page)
    };
  }
  return {
    ...common,
    mode: "image",
    title: entry.title,
    measured: entry.measured,
    width: entry.content.width,
    height: entry.content.height,
    runs: entry.content.runs,
    palette: paletteUsage(entry.content),
    pixels: rasterPixels(entry.content)
  };
}

export function traceWindow(assessment, mode, query) {
  const term = query.trim().toLowerCase();
  const { visits } = assessment.trace;
  const matches = visits.filter(visit => {
    if (mode === "blocked" && visit.status !== "blocked") {
      return false;
    }
    if (mode === "leaves" && visit.status !== "leaf") {
      return false;
    }
    return !term || visit.target.toLowerCase().includes(term) || visit.key === term;
  });
  const matched = new Set(matches.map(visit => visit.key));
  const context = new Set();
  for (const key of matched) {
    let parent = key;
    while (parent.includes(".")) {
      parent = parent.slice(0, parent.lastIndexOf("."));
      if (context.has(parent)) {
        break;
      }
      context.add(parent);
    }
  }
  return visits.filter(visit => matched.has(visit.key) || context.has(visit.key))
    .map(visit => ({ ...visit, contextOnly: !matched.has(visit.key) }));
}
