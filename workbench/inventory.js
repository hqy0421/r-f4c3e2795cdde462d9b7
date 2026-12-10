const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function normalized(value) {
  return String(value ?? "").trim().toLowerCase();
}

function matchesRow(row, filter) {
  if (filter.kind !== "all" && filter.kind !== row.kind) {
    return false;
  }
  if (filter.status !== "all" && filter.status !== row.status) {
    return false;
  }
  const reachable = [...row.membership.ready, ...row.membership.blocked];
  if (filter.root !== "*" && !reachable.includes(filter.root)) {
    return false;
  }
  const term = normalized(filter.term);
  const words = term.split(/\s+/u).filter(Boolean);
  const haystack = [
    row.title,
    row.id,
    row.reason,
    ...row.issues.map(issue => issue.code)
  ].map(normalized).join(" ");
  return words.every(word => haystack.includes(word));
}

function ordering(order, left, right) {
  if (order === "title") {
    return collator.compare(left.title, right.title) || left.position - right.position;
  }
  if (order === "size") {
    return (right.measured ?? -1) - (left.measured ?? -1) || left.position - right.position;
  }
  if (order === "reach") {
    const a = left.membership.ready.length + left.membership.blocked.length;
    const b = right.membership.ready.length + right.membership.blocked.length;
    return b - a || left.position - right.position;
  }
  return left.position - right.position;
}

export class InventoryView {
  constructor() {
    this.filter = {
      kind: "all",
      status: "all",
      root: "*",
      term: "",
      order: "intake"
    };
    this.page = 0;
    this.size = 10;
  }

  set(key, value) {
    if (!Object.hasOwn(this.filter, key)) {
      throw new Error("Unknown inventory filter");
    }
    this.filter[key] = value;
    this.page = 0;
  }

  result(queue) {
    const matches = queue.filter(row => matchesRow(row, this.filter));
    matches.sort((left, right) => ordering(this.filter.order, left, right));
    const pages = Math.max(1, Math.ceil(matches.length / this.size));
    this.page = Math.max(0, Math.min(this.page, pages - 1));
    const offset = this.page * this.size;
    return {
      items: matches.slice(offset, offset + this.size),
      page: this.page,
      pages,
      total: matches.length,
      offset
    };
  }
}
