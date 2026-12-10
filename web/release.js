import { deliveryName } from "../distribution/package.js";
import { claimVerificationPanel } from "./claims.js";
import { receiptReadingPanel } from "./receipt-reader.js";
import { badge, button, bytes, checkbox, element, facts, filePicker, saveJson, section, table } from "./dom.js";

function selectedDoors(app) {
  const { desk } = app;
  const grid = element("div", "door-grid");
  for (const { trace, closure } of desk.review.roots.values()) {
    const root = trace.root;
    const card = element("div", "door");
    card.append(
      checkbox(root.title, desk.selection.has(root.id), enabled => {
        desk.select(root.id, enabled);
        app.render();
      }),
      badge(closure.ready ? "clear" : "blocked", closure.ready ? "ok" : "warn"),
      element("p", "subtle", closure.leaves + " leaves · " + bytes(closure.byteLength)),
      button("Inspect " + root.id, () => app.gotoTrace(root.id, "root"), { style: "link-button" })
    );
    grid.append(card);
  }
  return grid;
}

function listRefusals(app, plan) {
  return table(
    ["Front door", "Position", "Entry", "Reason"],
    plan.refused.map(item => [
      item.root,
      button(item.key, () => app.gotoTrace(item.root, item.key), { style: "link-button" }),
      item.target,
      item.code
    ])
  );
}

export function dispatchPanel(app) {
  const { desk } = app;
  const plan = desk.plan();
  const box = section("Pack for handover", "Select the front doors that the next shift should receive.");
  box.append(selectedDoors(app));
  const information = element("div", "release-line");
  let status = "Pick at least one front door.";
  if (plan.ready) {
    status = plan.roots.length + " doors · " + plan.entries.length + " entries · " + bytes(plan.bytes);
  } else if (plan.refused.length) {
    status = "Selection blocked";
  }
  const state = element("p", "release-status", status);
  state.id = "release-status";
  information.append(state, button("Download delivery", () => app.act(() => {
    const text = desk.dispatch();
    saveJson(text, deliveryName(desk.catalog.shipment.name));
    app.message = "Delivery sealed and checked.";
  }), { id: "dispatch", disabled: !plan.ready }));
  box.append(information);
  if (plan.refused.length) {
    box.append(listRefusals(app, plan));
  }
  if (plan.allocations.length) {
    box.append(
      element("h3", null, "Packing by front door"),
      table(["Door", "New entries", "New payloads", "Additional size", "Door total"],
        plan.allocations.map(row => [
          row.id, row.newEntries.length, row.newPayloads.length, bytes(row.additionalBytes), bytes(row.wholeBytes)
        ]))
    );
  }
  if (plan.sharing.length) {
    box.append(element("h3", null, "Shared packed material"));
    box.append(table(["Payload", "Doors", "Saved"],
      plan.sharing.map(row => [row.name, row.roots.join(", "), bytes(row.savedBytes)])));
  }
  return box;
}

export function materialPanel(app) {
  const box = section("Packing boundary", "Disposition of every received payload under the current selection.");
  const rows = app.desk.packing().map(item => [
    item.position + 1,
    item.name,
    item.encoding,
    item.ownerNames.join(", ") || null,
    bytes(item.measured),
    item.loadedBy,
    item.claimedBag ? element("code", null, item.claimedBag) : null,
    badge(item.disposition, item.disposition === "isolated" ? "warn" : item.disposition === "packed" ? "ok" : "")
  ]);
  box.append(table(["Line", "Payload", "Encoding", "Declared by", "Measured", "First door", "Claimed bag", "Disposition"], rows));
  return box;
}

function comparePanel(app, data) {
  const box = section("Compare with workspace");
  const changes = data.entries.filter(entry => entry.state !== "matches" || entry.held);
  box.append(table(["Door", "Condition", "Affected entries"], data.roots.map(root => [
    root.id, badge(root.state, root.state === "matches" ? "ok" : "warn"), root.changed.join(", ") || null
  ])));
  box.append(table(["Changed entry", "Kind", "Material", "Review"], changes.map(entry => {
    const position = app.desk.catalog.locate(entry.id).positions[0];
    const target = position === undefined ? entry.id : button(entry.id, () => {
      app.position = position;
      app.openTab("Inventory");
    }, { style: "link-button" });
    return [target, entry.kind, entry.state, entry.held ? "held" : null];
  }), "No difference in delivered entries."));
  return box;
}

export function handoverPanels(app) {
  const box = section("Verify a delivery", "Open a delivery file from the packing desk.");
  box.append(filePicker("Open delivery", file => app.readFile(file, "receipt")));
  const handover = app.desk.handover();
  if (!handover) {
    box.append(element("p", "empty", "No verified delivery."));
    return [box];
  }
  const { summary, comparison } = handover;
  box.append(
    element("h3", null, summary.name),
    facts([
      ["Packed entries", summary.entries],
      ["Packed payloads", summary.payloads],
      ["Decoded bytes", bytes(summary.bytes)],
      ["Shared savings", bytes(summary.sharedBytes)]
    ]),
    table(["Door", "Title", "Entries", "Payloads", "Leaf positions", "Bytes"],
      summary.roots.map(root => [root.id, root.title, root.entries, root.payloads, root.leaves, bytes(root.bytes)]))
  );
  const reading = receiptReadingPanel(app, summary);
  const claimCheck = handover.claims;
  const claimPanel = claimCheck ? claimVerificationPanel(claimCheck) : null;
  return comparison
    ? [box, claimPanel, reading, comparePanel(app, comparison)].filter(Boolean)
    : [box, claimPanel, reading].filter(Boolean);
}
