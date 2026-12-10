import { readPosition } from "../review/reader.js";

export class ReceiptReader {
  constructor() {
    this.receipt = null;
    this.cursor = null;
  }

  attach(receipt) {
    this.receipt = receipt;
    this.cursor = {
      rootId: receipt.plan.roots[0],
      key: "root",
      page: 0
    };
  }

  get selection() {
    return this.cursor && { ...this.cursor };
  }

  go(rootId, key) {
    if (!this.receipt) {
      throw new Error("Verify a delivery before opening its material");
    }
    const assessment = this.receipt.review.roots.get(rootId);
    if (!assessment?.trace.visits.some(visit => visit.key === key)) {
      throw new Error("Position was not delivered under this front door");
    }
    this.cursor = { rootId, key, page: 0 };
  }

  setPage(page) {
    if (!this.cursor || !Number.isSafeInteger(page) || page < 0) {
      throw new Error("Invalid delivery text page");
    }
    this.cursor.page = page;
  }

  activeTrace() {
    const rootId = this.cursor?.rootId;
    return this.receipt?.review.roots.get(rootId)?.trace ?? null;
  }

  open() {
    if (!this.cursor) {
      return null;
    }
    const { rootId, key, page } = this.cursor;
    const { catalog, review } = this.receipt;
    return readPosition(catalog, review.roots.get(rootId), key, page);
  }
}
