import { badge, element, facts, metric, section, select, table } from "./dom.js";

export function shipmentHeader(desk) {
  const box = element("section", "shipment");
  const identity = element("div", "shipment-name");
  identity.append(
    element("h2", null, desk.catalog.shipment.name),
    element("p", "subtle", desk.catalog.shipment.format + " · Local receiving")
  );
  const summary = desk.summary();
  const totals = element("div", "metrics");
  totals.append(
    metric(summary.readyCount + " / " + summary.rootCount, "Clear doors"),
    metric(summary.badCount, "Isolated entries"),
    metric(summary.heldCount, "Manual holds"),
    metric(summary.payloadCount, "Payloads")
  );
  box.append(identity, totals);
  return box;
}

function impactList(impacts) {
  if (!impacts) {
    return "—";
  }
  const effects = [];
  if (impacts.lost.length) {
    effects.push(["Newly blocked", impacts.lost.join(", ")]);
  }
  if (impacts.gained.length) {
    effects.push(["Newly clear", impacts.gained.join(", ")]);
  }
  if (impacts.unchangedBlocked.length) {
    effects.push(["Still blocked", impacts.unchangedBlocked.join(", ")]);
  }
  return effects.length ? facts(effects) : "No change in door clearance";
}

export function activityPanel(app) {
  const { journal } = app.desk;
  const view = journal.view(app.activityMode);
  const box = section("Receiving log", "Actions in this browser session");
  box.append(select("Action", ["all", ...view.actions], app.activityMode, mode => {
    app.activityMode = mode;
    app.render();
  }));
  const rows = view.items.map(entry => [
    entry.sequence,
    new Date(entry.time).toLocaleTimeString(),
    badge(entry.action),
    entry.subject,
    entry.detail,
    impactList(entry.impacts)
  ]);
  box.append(table(["No.", "Local time", "Action", "Subject", "Detail", "Door impact"], rows));
  if (view.discarded) {
    box.append(element("p", "subtle", view.discarded + " earlier events aged out of the session log."));
  }
  return box;
}

export function intakeSheet() {
  const box = section("Receive a shipment");
  box.append(element("p", null, "Open an AssetGate intake file to inspect its material, or start with the local sample."));
  const instructions = element("ul", "receive-list");
  for (const step of [
    "Check which front doors are clear for use.",
    "Read verified text or color tiles along their index paths.",
    "Pack just the front doors needed for the next shift."
  ]) {
    instructions.append(element("li", null, step));
  }
  box.append(instructions);
  return box;
}
