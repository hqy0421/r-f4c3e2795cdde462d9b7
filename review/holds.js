import { validLabel } from "../intake/envelope.js";

export class HoldRegister {
  constructor() {
    this.reasons = new Map();
  }

  place(catalog, id, input) {
    const found = catalog.locate(id);
    if (found.code) {
      throw new Error("A hold requires one identified entry");
    }
    if (found.check.issues.length) {
      throw new Error("Entry already isolated by inspection");
    }
    const reason = typeof input === "string" ? input.trim() : "";
    if (!validLabel(reason)) {
      throw new Error("Provide a review note of one to 96 characters");
    }
    const previous = this.reasons.get(id);
    if (previous === reason) {
      return false;
    }
    this.reasons.set(id, reason);
    return true;
  }

  clear(id) {
    if (!this.reasons.has(id)) {
      throw new Error("This entry has no review hold");
    }
    this.reasons.delete(id);
  }

  impact(before, after) {
    const lost = [];
    const gained = [];
    const unchangedBlocked = [];
    for (const [rootId, assessment] of after.roots) {
      const wasReady = before.roots.get(rootId).closure.ready;
      const ready = assessment.closure.ready;
      if (wasReady && !ready) {
        lost.push(rootId);
      } else if (!wasReady && ready) {
        gained.push(rootId);
      } else if (!ready) {
        unchangedBlocked.push(rootId);
      }
    }
    return { lost, gained, unchangedBlocked };
  }
}
