import { traceWindow } from "../review/reader.js";
import { badge, button, bytes, element, facts, pager, search, section, select, table } from "./dom.js";

function frontDoorControl(app) {
  const { catalog, cursor } = app.desk;
  const choices = catalog.shipment.roots.map(root => [root.id, root.title]);
  return select("Inspect front door", choices, cursor.rootId, id => app.gotoTrace(id, "root"));
}

export function routePanel(app) {
  const { cursor, review } = app.desk;
  const assessment = review.roots.get(cursor.rootId);
  const box = section("Reference trace");
  const controls = element("div", "filters");
  controls.append(
    frontDoorControl(app),
    select("Positions", ["all", "blocked", "leaves"], app.traceMode, value => {
      app.traceMode = value;
      app.render();
    }),
    search("Find entry or position", app.traceTerm, value => {
      app.traceTerm = value;
      app.render();
    })
  );
  box.append(controls);
  const view = traceWindow(assessment, app.traceMode, app.traceTerm);
  const list = element("ol", "trace");
  for (const visit of view) {
    const item = element("li", visit.key === cursor.key ? "current" : "");
    item.style.setProperty("--depth", String(Math.min(visit.depth, 8)));
    const pick = button(visit.target, () => app.gotoTrace(cursor.rootId, visit.key), {
      style: visit.contextOnly ? "trace-link context" : "trace-link"
    });
    pick.dataset.position = visit.key;
    if (visit.key === cursor.key) {
      pick.setAttribute("aria-current", "location");
    }
    item.append(
      element("code", null, visit.key),
      pick,
      badge(visit.status, visit.status === "blocked" ? "warn" : "")
    );
    list.append(item);
  }
  box.append(list);
  if (!view.length) {
    box.append(element("p", "empty", "No positions match these filters."));
  }
  return box;
}

function paint(canvas, data) {
  canvas.width = data.width;
  canvas.height = data.height;
  canvas.className = "raster";
  canvas.setAttribute("aria-label", data.title + ", " + data.width + " by " + data.height + " pixels");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("A 2D canvas is needed to read this image");
  }
  context.putImageData(new ImageData(data.pixels, data.width, data.height), 0, 0);
}

function imageView(data) {
  const fragment = document.createDocumentFragment();
  const canvas = document.createElement("canvas");
  paint(canvas, data);
  const frame = element("div", "image-frame");
  frame.append(canvas);
  fragment.append(frame, facts([
    ["Dimensions", data.width + " × " + data.height],
    ["Decoded size", bytes(data.measured)],
    ["Encoded runs", data.runs]
  ]));
  const colors = data.palette.map(item => {
    const swatch = element("span", "swatch");
    const chip = element("i");
    chip.style.backgroundColor = item.color;
    swatch.append(chip, element("code", null, item.color));
    return [item.index, swatch, item.pixels, item.percent + "%"];
  });
  fragment.append(table(["Index", "Color", "Pixels", "Coverage"], colors));
  return fragment;
}

function textView(data, turnPage) {
  const fragment = document.createDocumentFragment();
  const text = element("pre", "text-preview", data.page.lines.join("\n"));
  text.dataset.preview = "text";
  fragment.append(text, facts([
    ["Measured", bytes(data.measured)],
    ["Characters", data.characters],
    ["Nonempty lines", data.nonempty],
    ["Longest line", data.longest],
    ["Reading lines", data.page.start + "–" + data.page.end]
  ]));
  if (data.page.count > 1) {
    fragment.append(pager(data.page.page, data.page.count, turnPage));
  }
  return fragment;
}

export function positionContent(data, { go, turnPage }) {
  if (data.mode === "isolated") {
    return table(["Reason", "Detail"], data.reasons.map(item => [item.code, item.detail]));
  }
  if (data.mode === "text") {
    return textView(data, turnPage);
  }
  if (data.mode === "image") {
    return imageView(data);
  }
  const rows = data.children.map((child, index) => [
    index + 1,
    button(child.id, () => go(child.key), { style: "link-button" }),
    child.kind,
    child.status
  ]);
  return table(["Slot", "Entry", "Kind", "Condition"], rows);
}

export function readingPanel(app) {
  const data = app.desk.reader();
  const box = section(data.title ?? data.id, data.path.join(" › "));
  box.id = "reader";
  box.dataset.mode = data.mode;
  box.append(facts([
    ["Position", data.key],
    ["Reached lines", data.branch.distinct],
    ["Leaf occurrences", data.branch.leaves],
    ["Blocked positions", data.branch.blocked]
  ]));
  box.append(positionContent(data, {
    go: key => app.gotoTrace(data.root, key),
    turnPage: page => {
      app.desk.cursor.page = page;
      app.render();
    }
  }));
  return box;
}
