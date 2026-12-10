import { IntakeError, record } from "./envelope.js";

/**
 * Batch bag claiming for the receiving desk.
 *
 * A receiving note lists claim lines. Every line declares candidate bag
 * numbers plus the physical bag `type` and `size` it expects. The desk holds
 * the physical bag registry. A line may claim a bag only when all three
 * coordinates agree (candidate number, type, size), and a bag may belong to
 * at most one line.
 *
 * The whole note is resolved as one batch:
 *   - exactly one complete pairing  -> `unique`  (the claim takes effect),
 *   - two or more complete pairings -> `ambiguous` (the batch claim is void),
 *   - no complete pairing           -> `incomplete` (the batch claim is void).
 *
 * Uniqueness is a property of the full bipartite pairing, so a line that is
 * individually ambiguous can still be resolved when the batch has exactly one
 * complete pairing.
 */

export class ClaimError extends IntakeError {
  constructor(code, message, field = "claims", verdict = null) {
    super(code, message, field);
    this.name = "ClaimError";
    if (verdict) {
      this.verdict = verdict;
    }
  }
}

export const CLAIM_STATUS = Object.freeze({
  UNIQUE: "unique",
  AMBIGUOUS: "ambiguous",
  INCOMPLETE: "incomplete"
});

const BAG_ID_MAX = 48;

export function validBagId(value) {
  if (typeof value !== "string") {
    return false;
  }
  const id = value.trim();
  if (!id || Array.from(id).length > BAG_ID_MAX) {
    return false;
  }
  // Bag numbers may carry uppercase letters, digits, CJK characters and the
  // usual separator marks; control characters are never allowed.
  return !/[\u0000-\u001f\u007f]/u.test(id);
}

/** Normalize a type/size coordinate for equality comparison. */
export function claimAttribute(value) {
  if (typeof value === "string") {
    return value.trim();
  }
  return value === undefined ? null : value;
}

export function sameClaimAttribute(left, right) {
  const a = claimAttribute(left);
  const b = claimAttribute(right);
  if (a === null || b === null) {
    return a === b;
  }
  if (typeof a === "number" && typeof b === "number") {
    return Number.isFinite(a) && Number.isFinite(b) && a === b;
  }
  return a === b;
}

function cleanId(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return String(value);
  }
  return null;
}

const CANDIDATE_KEYS = [
  "candidates",
  "candidateBags",
  "candidateBagIds",
  "candidateIds",
  "bagCandidates",
  "bagNumbers",
  "candidate",
  "bags"
];

export function readCandidates(raw) {
  if (!record(raw)) {
    return [];
  }
  let value;
  for (const key of CANDIDATE_KEYS) {
    if (raw[key] !== undefined) {
      value = raw[key];
      break;
    }
  }
  let list;
  if (Array.isArray(value)) {
    list = value;
  } else if (typeof value === "string") {
    // A single declared candidate is one number; comma/semicolon separated
    // lists are accepted as a convenience for hand-written notes.
    list = value.split(/[;,]/u).map(part => part.trim()).filter(Boolean);
  } else if (value !== undefined && value !== null) {
    list = [value];
  } else {
    list = [];
  }
  const ids = [];
  const seen = new Set();
  for (const item of list) {
    let id = null;
    if (typeof item === "string" || typeof item === "number") {
      id = cleanId(item);
    } else if (record(item)) {
      id = cleanId(item.id ?? item.bagId ?? item.bagNumber ?? item.number ?? item.code);
    }
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

const ENTRY_KEYS = ["entry", "entryId", "entry_id", "target", "item", "ref", "id"];
const TYPE_KEYS = ["type", "claimType", "bagType", "category", "kind"];
const SIZE_KEYS = ["size", "claimSize", "bagSize", "dimension", "measure"];
const BAG_TYPE_KEYS = ["type", "bagType", "physicalType", "category", "kind"];
const BAG_SIZE_KEYS = ["size", "bagSize", "physicalSize", "dimension", "measure"];

function readKey(raw, keys) {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null) {
      return raw[key];
    }
  }
  return null;
}

function normalizeBagRow(raw, position) {
  if (!record(raw)) {
    return { error: { code: "bag-record", target: "bags[" + position + "]", detail: "Bag must be an object" } };
  }
  const id = cleanId(readKey(raw, ["id", "bagId", "bagNumber", "number", "code"]));
  if (!validBagId(id)) {
    return { error: { code: "bag-id", target: "bags[" + position + "]", detail: String(raw.id ?? "") } };
  }
  return {
    bag: {
      id,
      type: claimAttribute(readKey(raw, BAG_TYPE_KEYS)),
      size: claimAttribute(readKey(raw, BAG_SIZE_KEYS)),
      title: typeof raw.title === "string" ? raw.title.trim() : null,
      position
    }
  };
}

function normalizeLineRow(raw, position) {
  if (!record(raw)) {
    return { error: { code: "claim-record", target: "claims[" + position + "]", detail: "Claim line must be an object" } };
  }
  const entry = cleanId(readKey(raw, ENTRY_KEYS));
  const candidates = readCandidates(raw);
  const line = {
    key: entry ?? "claim-line-" + position,
    entry,
    position,
    candidates,
    type: claimAttribute(readKey(raw, TYPE_KEYS)),
    size: claimAttribute(readKey(raw, SIZE_KEYS))
  };
  const errors = [];
  if (!candidates.length) {
    errors.push({ code: "claim-candidates", target: line.key, detail: "No candidate bag numbers" });
  }
  if (line.type === null) {
    errors.push({ code: "claim-type-missing", target: line.key, detail: "Declare the bag type" });
  }
  if (line.size === null) {
    errors.push({ code: "claim-size-missing", target: line.key, detail: "Declare the bag size" });
  }
  return { line, errors };
}

/**
 * Pull the bag registry and claim lines out of any supported document shape:
 * a canonical `{ bags, claims }` note, a standalone `{ lines, bags }` note,
 * a `{ receiving: [...] }` section, or claim declarations embedded in
 * `entries[].claim`.
 */
export function extractClaimModel(document) {
  if (!record(document)) {
    return { bags: [], lines: [] };
  }
  let bagRows = null;
  for (const key of ["bags", "physicalBags", "bagInventory", "bagList", "bagRegistry", "physical"]) {
    if (Array.isArray(document[key])) {
      bagRows = document[key];
      break;
    }
  }

  let note = null;
  for (const key of ["claims", "bagClaims", "claimLines", "receiving", "receivingNote",
    "receivingNotes", "claimNote", "claim", "receipt"]) {
    if (document[key] !== undefined) {
      note = document[key];
      break;
    }
  }

  const lines = [];
  if (Array.isArray(note)) {
    lines.push(...note);
  } else if (record(note)) {
    if (Array.isArray(note.lines)) {
      lines.push(...note.lines);
    } else if (Array.isArray(note.claims)) {
      lines.push(...note.claims);
    } else if (Array.isArray(note.items)) {
      lines.push(...note.items);
    }
    if (!bagRows) {
      for (const key of ["bags", "physicalBags", "bagInventory", "bagList"]) {
        if (Array.isArray(note[key])) {
          bagRows = note[key];
          break;
        }
      }
    }
  } else if (Array.isArray(document.lines)) {
    lines.push(...document.lines);
  }

  // Claim declarations may live on the receiving entries themselves.
  if (Array.isArray(document.entries)) {
    for (const entry of document.entries) {
      if (!record(entry)) {
        continue;
      }
      const embedded = entry.claim ?? entry.bagClaim ?? entry.receiving ?? entry.claimNote;
      if (record(embedded)) {
        lines.push({
          entry: embedded.entry ?? embedded.entryId ?? entry.id,
          candidates: embedded.candidates ?? embedded.candidateBags ?? embedded.candidateIds ??
            embedded.bagNumbers ?? embedded.candidate ?? embedded.bags,
          type: embedded.type ?? embedded.bagType ?? embedded.claimType ?? entry.kind,
          size: embedded.size ?? embedded.bagSize ?? embedded.claimSize ?? entry.bytes
        });
      } else if (entry.candidates !== undefined || entry.candidateBags !== undefined ||
        entry.bagNumbers !== undefined) {
        lines.push({
          entry: entry.id,
          candidates: entry.candidates ?? entry.candidateBags ?? entry.bagNumbers,
          type: entry.claimType ?? entry.bagType ?? entry.type ?? entry.kind,
          size: entry.claimSize ?? entry.bagSize ?? entry.size ?? entry.bytes
        });
      }
    }
  }

  return { bags: bagRows ?? [], lines };
}

function assignmentFor(lines, bags, matchLine) {
  return lines.map((line, index) => {
    const bagIndex = matchLine[index];
    return {
      key: line.key,
      entry: line.entry,
      position: line.position,
      bag: bagIndex === undefined || bagIndex < 0 ? null : bags[bagIndex].id,
      bagIndex,
      candidates: [...line.candidates],
      type: line.type,
      size: line.size
    };
  });
}

/**
 * Find an alternative complete pairing from a known matching using the
 * directed alternating graph. Nodes are line nodes `0..L-1` and bag nodes
 * `L..L+B-1`. Matched arcs run bag -> line; every other compatibility arc runs
 * line -> bag. A directed cycle or a path to a bag unused by the current
 * matching is exactly an alternative complete pairing.
 *
 * Returns the flipped line->bag index array, or null when the matching is the
 * unique complete pairing.
 */
function findAlternateMatching(lines, bags, edges, matchLine) {
  const lineCount = lines.length;
  const bagCount = bags.length;
  const nodeCount = lineCount + bagCount;

  const matchedLineOfBag = new Array(bagCount).fill(-1);
  for (let line = 0; line < lineCount; line += 1) {
    if (Number.isInteger(matchLine[line]) && matchLine[line] >= 0) {
      matchedLineOfBag[matchLine[line]] = line;
    }
  }

  // Nodes are line nodes `0..L-1` and bag nodes `L..L+B-1`. Matched arcs run
  // bag -> line; every other compatibility arc runs line -> bag.
  const outgoing = node => {
    if (node < lineCount) {
      const matchedBag = matchLine[node];
      return edges[node]
        .filter(bag => bag !== matchedBag)
        .map(bag => lineCount + bag);
    }
    const matchedLine = matchedLineOfBag[node - lineCount];
    return matchedLine === -1 ? [] : [matchedLine];
  };

  // Build the flipped line->bag array from the line -> bag arcs of an
  // alternating walk. Bag -> line arcs only mark an old matched edge that is
  // dropped; the copied `matchLine` already holds that old assignment and the
  // line arc of the same moved line overwrites it. Applying line arcs only is
  // therefore order-independent and cannot clobber a reassignment.
  const flipFromArcs = arcs => {
    const candidate = matchLine.slice();
    for (const [from, to] of arcs) {
      if (from < lineCount) {
        candidate[from] = to - lineCount;
      }
    }
    const used = new Set();
    for (let line = 0; line < lineCount; line += 1) {
      const bag = candidate[line];
      if (!Number.isInteger(bag) || bag < 0 || bag >= bagCount || used.has(bag)) {
        return null;
      }
      if (!edges[line].includes(bag)) {
        return null;
      }
      used.add(bag);
    }
    return candidate;
  };

  for (let start = 0; start < lineCount; start += 1) {
    const color = new Array(nodeCount).fill(0); // 0 unseen, 1 on stack, 2 done
    const parent = new Array(nodeCount).fill(-1);
    let flip = null;

    const dfs = node => {
      color[node] = 1;

      // The walk reaches a bag unused by the known matching: flipping along
      // the parent chain yields another complete pairing. The start line's
      // old bag is released; every line on the chain moves to the bag that
      // follows it.
      if (node >= lineCount && matchedLineOfBag[node - lineCount] === -1 &&
          parent[node] !== -1) {
        const chain = [];
        let cursor = node;
        while (cursor !== -1) {
          chain.push(cursor);
          if (cursor === start) {
            break;
          }
          cursor = parent[cursor];
        }
        chain.reverse();
        if (chain[0] === start) {
          const arcs = chain.slice(0, -1).map((value, index) => [value, chain[index + 1]]);
          const candidate = flipFromArcs(arcs);
          if (candidate) {
            flip = candidate;
            return true;
          }
        }
      }

      for (const next of outgoing(node)) {
        if (color[next] === 0) {
          parent[next] = node;
          if (dfs(next)) {
            return true;
          }
        } else if (color[next] === 1) {
          // Back edge to a stack ancestor: extract the alternating cycle in
          // traversal order `next -> ... -> node -> next`. The parent walk
          // from `node` up to `next` is reversed to obtain that order.
          const tail = [];
          let cursor = node;
          let guard = 0;
          while (cursor !== next && guard < nodeCount + 1) {
            tail.push(cursor);
            cursor = parent[cursor];
            guard += 1;
          }
          if (cursor === next) {
            const cycle = [next, ...tail.reverse()];
            const arcs = cycle.map((value, index) => [
              value,
              cycle[(index + 1) % cycle.length]
            ]);
            const candidate = flipFromArcs(arcs);
            if (candidate) {
              flip = candidate;
              return true;
            }
          }
        }
      }
      color[node] = 2;
      return false;
    };

    dfs(start);
    if (flip) {
      return flip;
    }
  }
  return null;
}

function computeVerdict(model) {
  const problems = [];
  const bags = [];
  const bagIds = new Map();
  let structuralBlock = false;

  for (const [position, raw] of model.bags.entries()) {
    const normalized = normalizeBagRow(raw, position);
    if (normalized.error) {
      problems.push(normalized.error);
      structuralBlock = true;
      continue;
    }
    const bag = normalized.bag;
    if (bagIds.has(bag.id)) {
      problems.push({
        code: "bag-repeat",
        target: bag.id,
        detail: "Duplicate physical bag number at bags[" + position + "]"
      });
      structuralBlock = true;
    }
    const index = bags.length;
    bags.push(bag);
    if (!bagIds.has(bag.id)) {
      bagIds.set(bag.id, []);
    }
    bagIds.get(bag.id).push(index);
  }

  const lines = [];
  for (const [position, raw] of model.lines.entries()) {
    const normalized = normalizeLineRow(raw, position);
    if (normalized.error) {
      problems.push(normalized.error);
      structuralBlock = true;
      continue;
    }
    if (normalized.errors.length) {
      problems.push(...normalized.errors);
      structuralBlock = true;
    }
    lines.push(normalized.line);
  }

  const enrichedLines = lines.map(line => {
    const eligible = [];
    const rejected = [];
    for (const candidate of line.candidates) {
      const matches = bagIds.get(candidate) ?? [];
      if (!matches.length) {
        rejected.push({ candidate, code: "claim-bag-missing", detail: candidate });
        continue;
      }
      for (const bagIndex of matches) {
        const bag = bags[bagIndex];
        if (!sameClaimAttribute(line.type, bag.type)) {
          rejected.push({
            candidate,
            code: "claim-type",
            detail: "note " + String(line.type) + " vs bag " + String(bag.type)
          });
          continue;
        }
        if (!sameClaimAttribute(line.size, bag.size)) {
          rejected.push({
            candidate,
            code: "claim-size",
            detail: "note " + String(line.size) + " vs bag " + String(bag.size)
          });
          continue;
        }
        if (!eligible.includes(bagIndex)) {
          eligible.push(bagIndex);
        }
      }
    }
    eligible.sort((a, b) => a - b);
    return { ...line, eligible, rejected, eligibleBagIds: eligible.map(index => bags[index].id) };
  });

  const edges = enrichedLines.map(line => line.eligible);
  const base = {
    lines: enrichedLines.map(line => ({
      key: line.key,
      entry: line.entry,
      position: line.position,
      candidates: [...line.candidates],
      type: line.type,
      size: line.size,
      eligibleBagIds: [...line.eligibleBagIds],
      rejected: line.rejected.map(item => ({ ...item }))
    })),
    bags: bags.map(bag => ({ ...bag })),
    counts: { lines: lines.length, bags: bags.length, edges: edges.reduce((sum, edge) => sum + edge.length, 0) },
    problems
  };

  const failIncomplete = detailProblems => ({
    ...base,
    status: CLAIM_STATUS.INCOMPLETE,
    ok: false,
    unique: false,
    complete: false,
    pairingCount: 0,
    pairings: 0,
    assignment: [],
    assignments: [],
    byEntry: {},
    alternatives: null,
    problems: [...problems, ...detailProblems]
  });

  if (!lines.length) {
    return failIncomplete([{
      code: "claim-no-lines",
      target: "claims",
      detail: "The receiving note declares no claim lines"
    }]);
  }

  if (structuralBlock) {
    return failIncomplete([{
      code: "claim-invalid",
      target: "claims",
      detail: "Correct the receiving note or physical bag registry"
    }]);
  }

  const emptyLines = enrichedLines.filter(line => line.eligible.length === 0);
  if (emptyLines.length) {
    return failIncomplete(emptyLines.map(line => ({
      code: "claim-incomplete",
      target: line.entry ?? line.key,
      line: line.position + 1,
      detail: line.rejected.length ?
        line.rejected.map(item => item.code + ":" + item.candidate).join(", ") :
        "No candidate bag matches type and size"
    })));
  }

  // One feasibility matching via augmenting paths (Kuhn).
  const matchBag = new Array(bags.length).fill(-1); // bag index -> line index
  const augment = (line, seen) => {
    for (const bag of edges[line]) {
      if (seen[bag]) {
        continue;
      }
      seen[bag] = true;
      if (matchBag[bag] === -1 || augment(matchBag[bag], seen)) {
        matchBag[bag] = line;
        return true;
      }
    }
    return false;
  };
  for (let line = 0; line < lines.length; line += 1) {
    const seen = new Array(bags.length).fill(false);
    if (!augment(line, seen)) {
      return failIncomplete([{
        code: "claim-incomplete",
        target: lines[line].entry ?? lines[line].key,
        line: lines[line].position + 1,
        detail: "Candidate bags cannot be assigned injectively to every line"
      }]);
    }
  }

  const matchLine = new Array(lines.length).fill(-1);
  for (const [bag, line] of matchBag.entries()) {
    if (line !== -1) {
      matchLine[line] = bag;
    }
  }

  const firstAssignment = assignmentFor(lines, bags, matchLine);
  const alternate = findAlternateMatching(lines, bags, edges, matchLine);

  const markBagsClaimed = assignment => {
    const claimedBy = new Map();
    for (const item of assignment) {
      if (item.bagIndex >= 0) {
        claimedBy.set(item.bagIndex, item.entry ?? item.key);
      }
    }
    return bags.map((bag, index) => ({ ...bag, claimedBy: claimedBy.get(index) ?? null }));
  };

  const toAssignmentRows = assignment => assignment.map(item => ({
    entry: item.entry,
    key: item.key,
    bag: item.bag
  }));

  if (alternate) {
    const secondAssignment = assignmentFor(lines, bags, alternate);
    return {
      ...base,
      status: CLAIM_STATUS.AMBIGUOUS,
      ok: false,
      unique: false,
      complete: false,
      pairingCount: 2,
      pairings: 2, // capped count: 2 means "two or more"
      assignment: [],
      assignments: [],
      byEntry: {},
      alternatives: [toAssignmentRows(firstAssignment), toAssignmentRows(secondAssignment)],
      assignmentCandidates: [firstAssignment, secondAssignment],
      bags: markBagsClaimed(firstAssignment),
      problems: [...problems, {
        code: "claim-ambiguous",
        target: "claims",
        detail: "At least two complete bag pairings satisfy the note; the batch claim is void"
      }]
    };
  }

  const byEntry = {};
  for (const item of firstAssignment) {
    if (item.entry) {
      byEntry[item.entry] = item.bag;
    }
  }
  return {
    ...base,
    status: CLAIM_STATUS.UNIQUE,
    ok: true,
    unique: true,
    complete: true,
    pairingCount: 1,
    pairings: 1,
    assignment: firstAssignment.map(item => ({
      key: item.key,
      entry: item.entry,
      position: item.position,
      bag: item.bag,
      candidates: item.candidates,
      type: item.type,
      size: item.size
    })),
    assignments: toAssignmentRows(firstAssignment),
    byEntry,
    alternatives: null,
    bags: markBagsClaimed(firstAssignment),
    problems
  };
}

/**
 * Resolve a receiving-note batch. Accepts `(lines, bags)`,
 * `{ lines, bags }`, `{ claims, bags }`, or a full intake document.
 * Always returns a verdict; semantic failure is reported via `status`,
 * never thrown.
 */
export function resolveBagClaims(input, bagsArg) {
  let model;
  if (Array.isArray(input)) {
    model = { lines: input, bags: Array.isArray(bagsArg) ? bagsArg : [] };
  } else if (record(input)) {
    if (Array.isArray(input.lines) && (Array.isArray(input.bags) || bagsArg === undefined)) {
      model = { lines: input.lines, bags: Array.isArray(input.bags) ? input.bags : [] };
    } else if (Array.isArray(input.claims) || Array.isArray(input.claimLines) ||
      Array.isArray(input.receiving) || Array.isArray(input.entries) ||
      record(input.claims) || record(input.receiving)) {
      model = extractClaimModel(input);
      if (Array.isArray(bagsArg)) {
        model.bags = bagsArg;
      }
    } else {
      model = {
        lines: Array.isArray(input.lines) ? input.lines : (Array.isArray(input.claims) ? input.claims : []),
        bags: Array.isArray(input.bags) ? input.bags : (Array.isArray(bagsArg) ? bagsArg : [])
      };
    }
  } else {
    model = { lines: [], bags: [] };
  }
  return computeVerdict(model);
}

export function assertUniqueClaim(input, bagsArg) {
  const verdict = resolveBagClaims(input, bagsArg);
  if (verdict.status !== CLAIM_STATUS.UNIQUE) {
    throw new ClaimError(
      verdict.status === CLAIM_STATUS.AMBIGUOUS ? "claim-ambiguous" : "claim-incomplete",
      verdict.status === CLAIM_STATUS.AMBIGUOUS ?
        "Two or more complete bag pairings are possible; the whole batch claim is void" :
        "The receiving note cannot be paired completely with the physical bags; the whole batch claim is void",
      "claims",
      verdict
    );
  }
  return verdict;
}

/** Manifest-ready, self-contained claim basis records for a unique verdict. */
export function claimBasisRecords(verdict) {
  if (!verdict || verdict.status !== CLAIM_STATUS.UNIQUE) {
    return [];
  }
  const bagById = new Map(verdict.bags.map(bag => [bag.id, bag]));
  return verdict.assignment.map(item => {
    const line = verdict.lines.find(candidate =>
      (item.entry && candidate.entry === item.entry) || candidate.key === item.key) ?? null;
    const bag = bagById.get(item.bag) ?? null;
    return {
      entry: item.entry ?? item.key,
      bag: item.bag,
      candidates: [...(item.candidates ?? line?.candidates ?? [])],
      type: item.type ?? line?.type ?? null,
      size: item.size ?? line?.size ?? null,
      bagType: bag?.type ?? null,
      bagSize: bag?.size ?? null
    };
  });
}

function normalizeClaimRecord(raw, index) {
  if (!record(raw)) {
    return { index, entry: null, bag: null, candidates: [], type: null, size: null, bagType: null, bagSize: null };
  }
  const entry = cleanId(readKey(raw, ["entry", "entryId", "entry_id", "target", "id"]));
  const bag = cleanId(readKey(raw, ["bag", "bagId", "bagNumber", "determinedBag", "assignedBag", "claimedBag"]));
  const candidates = readCandidates(raw);
  return {
    index,
    entry,
    bag,
    candidates,
    type: claimAttribute(readKey(raw, TYPE_KEYS)),
    size: claimAttribute(readKey(raw, SIZE_KEYS)),
    bagType: claimAttribute(readKey(raw, ["bagType", "physicalType", "actualType"])),
    bagSize: claimAttribute(readKey(raw, ["bagSize", "physicalSize", "actualSize", "dimension"]))
  };
}

function unwrapClaimRecords(records) {
  if (Array.isArray(records)) {
    return records;
  }
  if (record(records)) {
    if (Array.isArray(records.records)) {
      return records.records;
    }
    if (Array.isArray(records.lines)) {
      return records.lines;
    }
    if (Array.isArray(records.items)) {
      return records.items;
    }
    if (Array.isArray(records.claims)) {
      return records.claims;
    }
  }
  return null;
}

/**
 * Re-verify the claim basis carried by a handover package, item by item:
 * the determined bag must be one of the note's candidate numbers and must
 * agree on type and size with the physical bag evidence; no bag may be used
 * by two packed entries.
 */
export function verifyClaimRecords(records, options = {}) {
  const list = unwrapClaimRecords(records);
  if (list === null) {
    return {
      valid: false,
      checks: [{
        index: -1, entry: null, bag: null, candidates: [], type: null, size: null,
        ok: false, reasons: ["claim-record-list"]
      }]
    };
  }
  const entryIds = new Set(Array.isArray(options.entryIds) ? options.entryIds : []);
  const registry = new Map();
  for (const bag of Array.isArray(options.bags) ? options.bags : []) {
    if (record(bag)) {
      const id = cleanId(bag.id ?? bag.bagId ?? bag.number);
      if (id && !registry.has(id)) {
        registry.set(id, bag);
      }
    }
  }
  const usedBags = new Map();
  const checks = list.map((raw, index) => {
    const rec = normalizeClaimRecord(raw, index);
    const reasons = [];
    if (!record(raw)) {
      return { ...rec, ok: false, reasons: ["claim-record"] };
    }
    if (!rec.entry) {
      reasons.push("claim-entry");
    } else if (entryIds.size && !entryIds.has(rec.entry)) {
      reasons.push("claim-entry-package");
    }
    if (!rec.bag) {
      reasons.push("claim-bag");
    }
    if (!rec.candidates.length) {
      reasons.push("claim-candidates");
    } else if (rec.bag && !rec.candidates.includes(rec.bag)) {
      reasons.push("claim-candidate");
    }
    const registryBag = rec.bag ? registry.get(rec.bag) : null;
    const actualType = registryBag ?
      claimAttribute(readKey(registryBag, BAG_TYPE_KEYS)) : rec.bagType;
    const actualSize = registryBag ?
      claimAttribute(readKey(registryBag, BAG_SIZE_KEYS)) : rec.bagSize;
    if (rec.type !== null && actualType !== null && !sameClaimAttribute(rec.type, actualType)) {
      reasons.push("claim-type");
    }
    if (rec.size !== null && actualSize !== null && !sameClaimAttribute(rec.size, actualSize)) {
      reasons.push("claim-size");
    }
    if (rec.bag) {
      if (usedBags.has(rec.bag)) {
        reasons.push("claim-bag-repeat");
      } else {
        usedBags.set(rec.bag, rec.entry);
      }
    }
    return { ...rec, ok: reasons.length === 0, reasons };
  });
  return { valid: checks.every(check => check.ok), checks };
}

export function assertClaimRecords(records, options = {}) {
  const result = verifyClaimRecords(records, options);
  if (!result.valid) {
    const failed = result.checks.find(check => !check.ok);
    const where = failed?.entry ? String(failed.entry) : "claim #" + ((failed?.index ?? 0) + 1);
    throw new Error(
      "Bag claim re-verification failed: " + (failed?.reasons.join(", ") ?? "claim-record") +
      " (" + where + (failed?.bag ? " → " + failed.bag : "") + ")"
    );
  }
  return result;
}

// Convenience aliases for callers that name the operation differently.
export const claimBags = resolveBagClaims;
export const matchBagClaims = resolveBagClaims;
export const matchClaims = resolveBagClaims;
export const resolveClaims = resolveBagClaims;
export const batchClaimBags = resolveBagClaims;
export const claimBatch = resolveBagClaims;
