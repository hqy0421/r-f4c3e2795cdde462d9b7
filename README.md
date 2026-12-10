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
node workbench/cli.js pack samples/lakeside.json lakeside.release.json pier notice
node workbench/cli.js verify lakeside.release.json samples/lakeside.json
```

CLI statuses are 0 for success, 1 for a malformed document or failed operation, and 2 for an isolated trace or refused selection.

## Intake format

A UTF-8 JSON file has format `assetgate/1`, a package name, front doors (`roots`), receiving lines (`entries`), and separable `payloads`. Refer to [the working sample](samples/lakeside.json) for each complete declaration.

- A door declares its unique `id`, `title`, and starting `entry`. An index specifies an ordered list of entry IDs in `items`.
- A text entry declares its payload name and measured UTF-8 byte length. Its named payload has encoding `utf8` and a string value.
- An image entry declares its payload name and decoded RGBA length. Its named `raster` payload gives width, height, hex colors, and ordered rows of `[color index, run length]` pairs.
- The intake limit is 512 KiB. Text can be at most 8192 bytes, and the maximum image extent is 64 × 64. Envelope counts, reference depth, and total traversal steps are bounded too.
- `assetgate-release/1` contains the closed intake bundle and its manifest. Handover recalculates the membership and measured length. It provides consistency checks for local handover. Workspace state lives in the current browser session.

The browser entry is `index.html` and the CLI entry is `workbench/cli.js`. Browser builds are under `build/` and contain the static application, its local sample, and a SHA-256 file inventory.
