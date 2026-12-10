import { indexRows, inspectEntry } from "../intake/inspect.js";
import { parseShipment, validKey } from "../intake/envelope.js";

export class Catalog {
  constructor(text) {
    this.shipment = parseShipment(text);
    this.entriesById = indexRows(this.shipment.entries, "id");
    this.payloadsByName = indexRows(this.shipment.payloads, "name");
    this.rootsById = new Map(this.shipment.roots.map(root => [root.id, root]));
    this.inspections = this.shipment.entries.map((_, position) =>
      inspectEntry(this.shipment, position, this.entriesById, this.payloadsByName));
    this.incoming = new Map();
    this.payloadOwners = new Map();
    this.buildReferences();
  }

  buildReferences() {
    for (const check of this.inspections) {
      const row = this.shipment.entries[check.position];
      if (check.kind === "index" && Array.isArray(row.items)) {
        for (const [slot, target] of row.items.entries()) {
          if (!validKey(target)) {
            continue;
          }
          const uses = this.incoming.get(target) ?? [];
          uses.push({ position: check.position, owner: check.id, slot });
          this.incoming.set(target, uses);
        }
      }
      if (validKey(row?.payload)) {
        const owners = this.payloadOwners.get(row.payload) ?? [];
        owners.push(check.position);
        this.payloadOwners.set(row.payload, owners);
      }
    }
  }

  locate(id) {
    const positions = this.entriesById.get(id) ?? [];
    if (positions.length !== 1) {
      return { code: positions.length ? "ambiguous-link" : "missing-link", positions };
    }
    const position = positions[0];
    return {
      code: null,
      positions,
      row: this.shipment.entries[position],
      check: this.inspections[position]
    };
  }

  root(id) {
    const root = this.rootsById.get(id);
    if (!root) {
      throw new Error("Unknown front door: " + id);
    }
    return root;
  }

  owners(id) {
    const roots = this.shipment.roots.filter(root => root.entry === id);
    return {
      roots: roots.map(root => root.id),
      incoming: this.incoming.get(id) ?? []
    };
  }

  payloadInventory() {
    return this.shipment.payloads.map((payload, position) => {
      const name = validKey(payload?.name) ? payload.name : null;
      const owners = this.payloadOwners.get(name) ?? [];
      const multiple = (this.payloadsByName.get(name)?.length ?? 0) > 1;
      let state = "available";
      if (!name || multiple) {
        state = "ambiguous";
      } else if (!owners.length) {
        state = "unclaimed";
      } else if (!owners.some(owner => !this.inspections[owner].issues.length)) {
        state = "isolated";
      }
      return {
        position,
        name,
        encoding: payload?.encoding === "raster" ? "raster" : payload?.encoding === "utf8" ? "utf8" : "unknown",
        owners,
        state
      };
    });
  }
}
