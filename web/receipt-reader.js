import { button, element, section, select } from "./dom.js";
import { positionContent } from "./reader.js";

function visitLabel(visit) {
  const indent = "　".repeat(Math.min(visit.depth, 6));
  return indent + visit.target + " · " + visit.key;
}

function ancestry(trace, key) {
  const parents = new Map(trace.visits.map(visit => [visit.key, visit]));
  const chain = [];
  let visit = parents.get(key);
  while (visit) {
    chain.push(visit);
    visit = parents.get(visit.parent);
  }
  return chain.reverse();
}

function breadcrumbs(app, reader, trace, key) {
  const bar = element("nav", "actions");
  bar.setAttribute("aria-label", "Delivered reading path");
  for (const visit of ancestry(trace, key)) {
    if (key === visit.key) {
      const current = element("strong", null, visit.target);
      current.setAttribute("aria-current", "location");
      bar.append(current);
    } else {
      bar.append(button(visit.target, () => app.act(() =>
        reader.go(trace.root.id, visit.key)), { style: "link-button" }));
      bar.append(element("span", "subtle", "›"));
    }
  }
  return bar;
}

export function receiptReadingPanel(app, summary) {
  const reader = app.desk.receiptReader;
  const data = reader.open();
  const trace = reader.activeTrace();
  const box = section("Read delivered material", "This reader uses the verified delivery.");
  box.id = "delivered-reader";
  box.dataset.mode = data.mode;
  const fields = element("div", "filters");
  fields.append(
    select("Delivered front door", summary.roots.map(root => [root.id, root.title]), trace.root.id,
      root => app.act(() => reader.go(root, "root"))),
    select("Delivered position", trace.visits.map(visit => [visit.key, visitLabel(visit)]), data.key,
      key => app.act(() => reader.go(trace.root.id, key)))
  );
  box.append(fields, breadcrumbs(app, reader, trace, data.key));
  if (data.title) {
    box.append(element("h3", null, data.title));
  }
  box.append(positionContent(data, {
    go: key => app.act(() => reader.go(trace.root.id, key)),
    turnPage: page => app.act(() => reader.setPage(page))
  }));
  return box;
}
