# AssetGate

AssetGate receives small, self-contained static exhibit shipments. A front door leads to one item or an ordered index. The desk traces its references, isolates incomplete material, and packs only the approved doors selected for the next shift. The handover desk checks the actual material before accepting a delivery.

## Run on Windows

Use Node.js 22.13 or later and npm. The package and lockfile contain zero third-party dependencies.

```powershell
npm ci
npm run build
npm test
npm run test:browser
npm start
```

Open http://127.0.0.1:4173 and choose **Load sample**. The browser test launches the installed Chrome or Edge in headless mode. Set `ASSETGATE_CHROME` to an absolute executable path when using a different installation. The test starts and closes its own loopback server on an available port and writes measurements to `.cache/browser-evidence.json` by default.

## Run the sample through the desk

1. Open **Trace**. Under **Pier display**, select `welcome` and then `tile` to see literal text and the decoded color tile.
2. Change the selected door to **Unfinished display**. The draft has a wrong size declaration and a missing reference. The isolated lines show reasons in place of content.
3. In **Inventory**, place a hold on `tile`. The dependent pier display becomes blocked. The information sign is still clear.
4. Lift the hold. In **Packing**, choose **Pier display** and **Information sign**, download the delivery, and open the downloaded file in **Handover**. The shared pier label appears once in the file. Use **Read delivered material** to open the verified delivery’s own positions and check its text and pixels.

The Node CLI uses the same receiving and packing logic. Packing creates a new file in a directory on a filesystem that supports hard links, such as NTFS.

```powershell
node workbench/cli.js inspect samples/lakeside.json
node workbench/cli.js trace samples/lakeside.json pier
node workbench/cli.js claims samples/bag-claims.json
node workbench/cli.js pack samples/lakeside.json lakeside.release.json pier notice
node workbench/cli.js verify lakeside.release.json samples/lakeside.json
```

CLI statuses are 0 for success, 1 for a malformed document or failed operation, and 2 for an isolated trace or refused selection. The `claims` command also exits 2 when a bag-claim batch is ambiguous or incomplete.

## Batch bag claiming

A receiving note can declare candidate physical bags for every line. Add optional `bags` (the physical bag registry) and `claims` (the receiving-note lines) sections to an `assetgate/1` document, as in [samples/bag-claims.json](samples/bag-claims.json) (open it from the **Load bag sample** header button or with the `claims` CLI command):

- Each physical bag has a unique `id` (the bag number), `type`, and `size`.
- Each claim line names an `entry`, a list of `candidates` (bag numbers), and the expected `type` and `size`. A line may claim a bag only when the candidate number is listed **and** the type and size agree.
- The whole note is resolved as one atomic, injective batch pairing: every line receives one distinct bag, while bags may be left unused.
  - Exactly one complete pairing → `unique`: the batch claim takes effect. The determined bag is attached to the entry and becomes its claim basis.
  - Two or more complete pairings → `ambiguous`: the entire batch claim is void; no bag is assigned to any entry. Each claimed entry receives a `claim-ambiguous` inspection issue, so the existing trace and packing gates refuse the release. The **Bag Claims** tab lists the two competing pairings.
  - No complete pairing → `incomplete`: the batch is void with `claim-incomplete` reasons such as `claim-bag-missing`, `claim-type`, `claim-size`, missing coordinates, or a Hall-condition failure (more lines than compatible bags).
- Uniqueness is a property of the full pairing. A line that looks ambiguous on its own (two candidate numbers) can still be settled when the complete batch has exactly one pairing — the worked sample resolves all three lines this way.

The **Bag Claims** tab shows the verdict banner (lines, bags, compatible edges, pairing count), each line's candidate numbers, type/size, surviving matching bags and determined bag, plus the physical registry with the entry that owns each bag (`claimedBy`) or `free`.

When a door is packed, the claim basis for every packed entry is written to `manifest.claims` (`entry`, determined `bag`, `candidates`, `type`, `size`, `bagType`, `bagSize`), and the physical `bags` registry is copied into `bundle.bags`. The Handover reader re-verifies the basis item by item against the package: the determined bag must be one of the declared candidates, its type and size must match the bundled physical bag, and no bag may be reused by two records. This works for a delivery containing only one packed item. A tampered or inconsistent basis fails receipt verification with codes such as `claim-candidate`, `claim-type`, `claim-size`, `claim-entry-package`, or `claim-bag-repeat`.

The matching engine is `intake/claims.js` (also exported through `intake/bags.js`, `receiving/claims.js`, and `distribution/claims.js`); its uniqueness check uses the directed alternating graph and is validated against brute-force pairing enumeration in `tests/bag-claims.test.js`.

## Intake format

A UTF-8 JSON file has format `assetgate/1`, a package name, front doors (`roots`), receiving lines (`entries`), and separable `payloads`. Refer to [the working sample](samples/lakeside.json) for each complete declaration.

- A door declares its unique `id`, `title`, and starting `entry`. An index specifies an ordered list of entry IDs in `items`.
- A text entry declares its payload name and measured UTF-8 byte length. Its named payload has encoding `utf8` and a string value.
- An image entry declares its payload name and decoded RGBA length. Its named `raster` payload gives width, height, hex colors, and ordered rows of `[color index, run length]` pairs.
- The intake limit is 512 KiB. Text can be at most 8192 bytes, and the maximum image extent is 64 × 64. Envelope counts, reference depth, and total traversal steps are bounded too. The optional `bags` registry is bounded to 128 rows and `claims` to 96 lines with at most 64 candidates per line.
- The optional top-level `bags` and `claims` sections drive the atomic batch bag claim described above; they are ignored by documents that do not use them, and existing shipments and tests are unchanged.
- `assetgate-release/1` contains the closed intake bundle and its manifest. Handover recalculates the membership and measured length, and — when the shipment carried a claim batch — re-verifies `manifest.claims` against `bundle.bags` item by item. It provides consistency checks for local handover. Workspace state lives in the current browser session.

The browser entry is `index.html` and the CLI entry is `workbench/cli.js`. Browser builds are under `build/` and contain the static application, its local sample, and a SHA-256 file inventory.
