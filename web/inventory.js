import { badge, button, bytes, element, facts, pager, search, section, select, table } from "./dom.js";

function stateBadge(state) {
  const tone = state === "available" ? "ok" : state === "unreached" ? "" : "warn";
  return badge(state, tone);
}

function inventoryControls(app) {
  const { desk } = app;
  const inventory = desk.inventory;
  const filter = inventory.filter;
  const controls = element("div", "filters");
  const set = key => value => {
    inventory.set(key, value);
    app.render();
  };
  const roots = desk.catalog.shipment.roots.map(root => [root.id, root.title]);
  controls.append(
    search("Search inventory", filter.term, set("term")),
    select("Kind", ["all", "text", "image", "index", "unknown"], filter.kind, set("kind")),
    select("Condition", ["all", "available", "unreached", "isolated", "held"], filter.status, set("status")),
    select("Front door", [["*", "All doors"], ...roots], filter.root, set("root")),
    select("Order", ["intake", "title", "size", "reach"], filter.order, set("order"))
  );
  return controls;
}

export function inventoryPanel(app) {
  const { desk } = app;
  const view = desk.inventory.result(desk.queue);
  const box = section("Receiving lines", view.total + " matching entries");
  box.append(inventoryControls(app));
  const rows = view.items.map(item => [
    item.position + 1,
    button(item.id ?? "Unidentified", () => {
      app.position = item.position;
      app.render();
    }, { style: "link-button" }),
    item.title,
    item.kind,
    bytes(item.measured),
    stateBadge(item.status),
    item.membership.ready.length + " clear · " + item.membership.blocked.length + " blocked"
  ]);
  box.append(table(["Line", "Entry", "Description", "Kind", "Measured", "Condition", "Reach"], rows));
  if (view.pages > 1) {
    box.append(pager(view.page, view.pages, page => {
      desk.inventory.page = page;
      app.render();
    }));
  }
  return box;
}

function holdForm(app, row) {
  const box = element("form", "hold-form");
  if (row.status === "held") {
    box.append(
      element("span", "subtle", row.reason),
      button("Lift hold", () => app.act(() => app.desk.updateHold(row.id, "", true)))
    );
    return box;
  }
  if (!row.id || row.issues.length) {
    box.append(element("p", "subtle", "Correct the declaration in a new shipment to clear isolation."));
    return box;
  }
  const label = element("label", "field");
  const note = element("input");
  note.name = "reason";
  note.maxLength = 96;
  note.required = true;
  label.append(element("span", "field-name", "Hold reason"), note);
  const submit = element("button", "button", "Place hold");
  submit.type = "submit";
  box.append(label, submit);
  box.addEventListener("submit", event => {
    event.preventDefault();
    app.act(() => app.desk.updateHold(row.id, note.value));
  });
  return box;
}

export function detailPanel(app) {
  const { row, declared, impact } = app.desk.detail(app.position);
  const sectionTitle = row.id ?? "Unidentified receiving line";
  const box = section(sectionTitle, row.title);
  box.append(facts([
    ["Intake position", row.position + 1],
    ["Kind", row.kind],
    ["Condition", row.status],
    ["Declared payload", typeof declared?.payload === "string" ? declared.payload : null],
    ["Declared bytes", Number.isSafeInteger(declared?.bytes) ? bytes(declared.bytes) : null],
    ["Measured bytes", bytes(row.measured)]
  ]));
  if (row.issues.length) {
    box.append(table(
      ["Isolation reason", "Field", "Detail"],
      row.issues.map(item => [item.code, item.field, item.detail || "—"])
    ));
  }
  const claim = row.id ? app.desk.catalog.claimForEntry(row.id) : null;
  if (claim) {
    box.append(element("h3", null, "Bag claim basis"));
    box.append(table(["Determined bag", "Candidate numbers", "Type", "Size", "Physical bag"], [
      [
        badge(claim.bag, "ok"),
        claim.candidates.join(", "),
        claim.type ?? "—",
        claim.size ?? "—",
        (claim.bagType ?? "—") + " / " + (claim.bagSize ?? "—")
      ]
    ]));
  }
  if (impact) {
    box.append(element("h3", null, "Front-door impact"));
    const rows = impact.roots.map(root => [
      button(root.rootId, () => app.gotoTrace(root.rootId, root.first), { style: "link-button" }),
      root.ready ? "clear" : "blocked",
      root.occurrences
    ]);
    box.append(table(["Door", "Condition", "Occurrences"], rows, "No traced front door reaches this line."));
    if (impact.direct.incoming.length) {
      box.append(element("h3", null, "Direct references"));
      box.append(table(
        ["Index", "Slot"],
        impact.direct.incoming.map(use => [
          button(use.owner ?? "Unidentified", () => {
            app.position = use.position;
            app.render();
          }, { style: "link-button" }),
          use.slot + 1
        ])
      ));
    }
    if (impact.siblings.length) {
      box.append(element("p", "subtle", "Also names this payload: " +
        impact.siblings.map(item => item.id ?? "unidentified").join(", ")));
    }
  }
  box.append(holdForm(app, row));
  return box;
}

export function incidentPanel(app) {
  const box = section("Isolation review");
  const groups = app.desk.incidents();
  if (!groups.length) {
    box.append(element("p", "empty", "All traced entries cleared inspection."));
  }
  for (const group of groups) {
    const card = element("details", "incident");
    const title = element("summary");
    title.append(
      badge(group.code, "warn"),
      element("strong", null, group.target),
      element("span", "subtle", group.visits + " occurrences across " + group.roots.length + " doors")
    );
    card.append(title);
    if (group.detail) {
      card.append(element("p", null, group.detail));
    }
    const paths = group.positions.map(item => [
      item.rootId,
      button(item.key, () => app.gotoTrace(item.rootId, item.key), { style: "link-button" }),
      item.chain.join(" › ")
    ]);
    card.append(table(["Door", "Position", "Reference chain"], paths));
    if (group.candidates.length) {
      const candidates = group.candidates.map(item =>
        button("Line " + (item.position + 1) + " · " + item.title, () => {
          app.position = item.position;
          app.openTab("Inventory");
        }, { style: "link-button" }));
      const bar = element("div", "actions");
      bar.append(...candidates);
      card.append(bar);
    }
    box.append(card);
  }
  return box;
}
