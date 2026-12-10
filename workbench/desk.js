import { Catalog } from "../topology/catalog.js";
import { assessRoots, reviewQueue, summarizeReview } from "../review/assess.js";
import { groupIncidents, impactOfEntry } from "../review/incidents.js";
import { HoldRegister } from "../review/holds.js";
import { readPosition } from "../review/reader.js";
import { assembleRelease, releaseText } from "../distribution/package.js";
import { receiveRelease, receiptSummary } from "../distribution/receipt.js";
import { compareDelivery } from "../distribution/compare.js";
import { packingRows, planRelease } from "../distribution/plan.js";
import { InventoryView } from "./inventory.js";
import { Journal } from "./journal.js";
import { ReceiptReader } from "./receipt-reader.js";

export class ReceivingDesk {
  constructor(clock) {
    this.journal = new Journal(clock);
    this.catalog = null;
    this.review = null;
    this.holds = new HoldRegister();
    this.selection = new Set();
    this.inventory = new InventoryView();
    this.queue = [];
    this.receipt = null;
    this.receiptReader = new ReceiptReader();
    this.cursor = null;
  }

  open(text) {
    const catalog = new Catalog(text);
    const holds = new HoldRegister();
    const review = assessRoots(catalog, holds.reasons);
    const queue = reviewQueue(catalog, review, holds.reasons);
    this.catalog = catalog;
    this.review = review;
    this.holds = holds;
    this.queue = queue;
    this.selection = new Set();
    this.inventory = new InventoryView();
    this.setCursor(catalog.shipment.roots[0].id, "root");
    this.journal.append(
      "received",
      catalog.shipment.name,
      catalog.inspections.length + " declared entries"
    );
    const verdict = catalog.claimVerdict;
    if (verdict) {
      if (verdict.status === "unique") {
        this.journal.append(
          "claimed",
          catalog.shipment.name,
          verdict.counts.lines + " claim lines resolved to one complete pairing"
        );
      } else {
        this.journal.append(
          "claim-rejected",
          catalog.shipment.name,
          verdict.status + " pairing · " + verdict.problems.length + " problem(s); no bag assigned"
        );
      }
    }
  }

  requireOpen() {
    if (!this.catalog) {
      throw new Error("Receive a shipment first");
    }
  }

  summary() {
    this.requireOpen();
    return summarizeReview(this.catalog, this.review, this.queue);
  }

  incidents() {
    this.requireOpen();
    return groupIncidents(this.catalog, this.review);
  }

  detail(position) {
    this.requireOpen();
    const row = this.queue[position];
    if (!row) {
      throw new Error("No such receiving line");
    }
    return {
      row,
      declared: this.catalog.shipment.entries[position],
      impact: row.id ? impactOfEntry(this.catalog, this.review, row.id) : null
    };
  }

  updateHold(id, note, release = false) {
    this.requireOpen();
    const previous = this.review;
    if (release) {
      this.holds.clear(id);
    } else if (!this.holds.place(this.catalog, id, note)) {
      return;
    }
    this.review = assessRoots(this.catalog, this.holds.reasons);
    this.queue = reviewQueue(this.catalog, this.review, this.holds.reasons);
    const impact = this.holds.impact(previous, this.review);
    const current = this.review.roots.get(this.cursor.rootId);
    if (!current.trace.visits.some(visit => visit.key === this.cursor.key)) {
      this.setCursor(this.cursor.rootId, "root");
    }
    this.journal.append(
      release ? "cleared" : "held",
      id,
      release ? "Manual hold lifted" : this.holds.reasons.get(id),
      impact
    );
  }

  setCursor(rootId, key) {
    this.requireOpen();
    const assessment = this.review.roots.get(rootId);
    if (!assessment?.trace.visits.some(visit => visit.key === key)) {
      throw new Error("Position does not belong to this front door");
    }
    this.cursor = { rootId, key, page: 0 };
  }

  reader() {
    const { rootId, key, page } = this.cursor;
    return readPosition(this.catalog, this.review.roots.get(rootId), key, page);
  }

  select(id, enabled) {
    this.requireOpen();
    this.catalog.root(id);
    if (enabled) {
      this.selection.add(id);
    } else {
      this.selection.delete(id);
    }
  }

  plan() {
    this.requireOpen();
    return planRelease(this.catalog, this.review, this.selection);
  }

  packing() {
    return packingRows(this.catalog, this.plan());
  }

  dispatch() {
    this.requireOpen();
    const delivery = assembleRelease(this.catalog, this.review, this.selection);
    const text = releaseText(delivery);
    const receipt = receiveRelease(text);
    this.receipt = receipt;
    this.receiptReader.attach(receipt);
    this.journal.append("packed", receipt.catalog.shipment.name, receipt.plan.roots.join(", "));
    return text;
  }

  receive(text) {
    const receipt = receiveRelease(text);
    this.receipt = receipt;
    this.receiptReader.attach(receipt);
    this.journal.append("checked", receipt.catalog.shipment.name, receipt.plan.bytes + " decoded bytes");
  }

  handover() {
    if (!this.receipt) {
      return null;
    }
    return {
      summary: receiptSummary(this.receipt),
      comparison: this.catalog ?
        compareDelivery(this.receipt, this.catalog, this.review, this.holds.reasons) : null,
      claims: this.receipt.claimCheck ?? null
    };
  }

  bagClaims() {
    this.requireOpen();
    return {
      model: this.catalog.claimModel,
      verdict: this.catalog.claimVerdict
    };
  }
}
