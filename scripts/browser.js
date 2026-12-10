import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";
import { startLocal } from "./serve.js";

const home = fileURLToPath(new URL("../", import.meta.url));
const cache = join(home, ".cache");
const chromeOptions = [
  process.env.ASSETGATE_CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
].filter(Boolean);
const chrome = chromeOptions.find(path => existsSync(path));
assert.ok(chrome, "Set ASSETGATE_CHROME to the local Chromium executable");

async function until(read, label, timeout = 8000) {
  const started = performance.now();
  while (performance.now() - started < timeout) {
    const value = await read();
    if (value) {
      return value;
    }
    await pause(45);
  }
  throw new Error("Timed out: " + label);
}

class Protocol {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.ready = once(this.socket, "open");
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.id);
          if (message.error) {
            pending.reject(new Error(message.error.message));
          } else {
            pending.resolve(message.result);
          }
        }
      } else {
        this.events.push(message);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Browser did not respond: " + method));
      }, 8000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const answer = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (answer.exceptionDetails) {
      throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    }
    return answer.result.value;
  }

  click(selector) {
    return this.evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
  }

  byText(label, scope = "button") {
    return this.evaluate(
      "[...document.querySelectorAll(" + JSON.stringify(scope) + ")].find(node => " +
      "node.textContent.trim() === " + JSON.stringify(label) + ").click()"
    );
  }
}

async function run(page, browser, address, downloads) {
  const timeline = [];
  const started = performance.now();
  const checkpoint = (stage, detail) => timeline.push({
    stage, sinceStartMs: Number((performance.now() - started).toFixed(2)), ...detail
  });
  await Promise.all([page.send("Network.enable"), page.send("Runtime.enable"), page.send("Page.enable")]);
  await page.send("Page.navigate", { url: address });
  await until(() => page.evaluate("Boolean(document.querySelector('#sample'))"), "AssetGate mounted");
  checkpoint("mounted", { title: await page.evaluate("document.title") });
  await page.click("#sample");
  await until(() => page.evaluate("document.querySelector('.shipment-name h2')?.textContent === 'Lakeside displays'"),
    "sample fetch and inspection");
  checkpoint("intake", {
    clearDoors: await page.evaluate("document.querySelector('.metric strong').textContent")
  });
  assert.equal(timeline.at(-1).clearDoors, "2 / 3");

  await page.byText("Trace");
  await page.click('[data-position="root.1"]');
  const text = await page.evaluate("({ text: document.querySelector('#reader pre').textContent, children: document.querySelector('#reader pre').childElementCount })");
  assert.equal(text.children, 0);
  assert.match(text.text, /接待时间/u);
  await page.click('[data-position="root.2.1"]');
  const image = await page.evaluate("(() => { const c = document.querySelector('canvas'); return { width: c.width, height: c.height, firstPixel: [...c.getContext('2d').getImageData(0, 0, 1, 1).data] }; })()");
  assert.deepEqual(image, { width: 4, height: 3, firstPixel: [33, 76, 67, 255] });
  checkpoint("preview", { literalText: text.children === 0, ...image });

  await page.evaluate("(() => { const s = document.querySelector('select'); s.value = 'draft'; s.dispatchEvent(new Event('change')); })()");
  await page.click('[data-position="root.2"]');
  const quarantine = await page.evaluate("({ mode: document.querySelector('#reader').dataset.mode, preview: Boolean(document.querySelector('#reader canvas, #reader pre')), message: document.querySelector('#reader table').textContent })");
  assert.equal(quarantine.mode, "isolated");
  assert.equal(quarantine.preview, false);
  assert.match(quarantine.message, /byte-mismatch/u);
  checkpoint("isolated-preview", quarantine);

  await page.byText("Packing");
  await page.byText("Pier display", ".choice span");
  await page.byText("Unfinished display", ".choice span");
  assert.equal(await page.evaluate("document.querySelector('#dispatch').disabled"), true);
  await page.byText("Unfinished display", ".choice span");
  assert.equal(await page.evaluate("document.querySelector('#dispatch').disabled"), false);
  await page.byText("Inventory");
  await page.byText("tile");
  await page.evaluate("document.querySelector('input[name=reason]').value = 'Pending color review'");
  await page.byText("Place hold");
  await page.byText("Packing");
  assert.equal(await page.evaluate("document.querySelector('#dispatch').disabled"), true);
  checkpoint("hold-gate", { status: await page.evaluate("document.querySelector('#release-status').textContent") });
  await page.byText("Inventory");
  await page.byText("Lift hold");
  await page.byText("Packing");
  await page.byText("Information sign", ".choice span");
  await page.click("#dispatch");

  const file = await until(async () => (await readdir(downloads)).find(name => name.endsWith(".release.json")),
    "browser download");
  const deliveryPath = join(downloads, file);
  const raw = await readFile(deliveryPath, "utf8");
  const delivery = JSON.parse(raw);
  assert.deepEqual(delivery.manifest.roots, ["pier", "notice"]);
  assert.deepEqual(delivery.manifest.payloads, ["welcome-copy", "tile-pixels", "label-copy"]);
  assert.deepEqual(delivery.bundle.entries.map(row => row.id), ["pier-sequence", "welcome", "tile-group", "tile", "caption"]);
  checkpoint("download", { file, serializedBytes: Buffer.byteLength(raw), ...delivery.manifest });
  await page.byText("Handover");
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: '[aria-label="Open delivery"]' });
  assert.ok(nodeId);
  await page.send("DOM.setFileInputFiles", { nodeId, files: [deliveryPath] });
  await until(() => page.evaluate("document.querySelector('.banner')?.textContent === 'Delivery verified.'"),
    "the downloaded file is verified from disk");
  checkpoint("verified", { message: "Delivery verified." });
  await page.evaluate("(() => { const s = document.querySelector('#delivered-reader label:nth-child(2) select'); s.value = 'root.2.1'; s.dispatchEvent(new Event('change')); })()");
  const deliveredPixel = await page.evaluate("(() => { const c = document.querySelector('#delivered-reader canvas'); return [...c.getContext('2d').getImageData(0, 0, 1, 1).data]; })()");
  assert.deepEqual(deliveredPixel, image.firstPixel);
  checkpoint("delivered-preview", { firstPixel: deliveredPixel });

  const resources = await page.evaluate("performance.getEntriesByType('resource').map(r => ({ path: new URL(r.name).pathname, initiator: r.initiatorType, transferBytes: r.transferSize, startMs: +r.startTime.toFixed(2), endMs: +r.responseEnd.toFixed(2) }))");
  assert.ok(resources.some(item => item.path === "/samples/lakeside.json" && item.transferBytes > 0));
  const responses = page.events.filter(event => event.method === "Network.responseReceived")
    .map(event => event.params.response);
  assert.ok(responses.length >= 20);
  assert.ok(responses.every(response => response.url.startsWith(address + "/")));
  assert.ok(page.events.every(event => event.method !== "Runtime.exceptionThrown"));
  assert.ok(!page.events.some(event => event.method === "Network.requestWillBeSent" &&
    !event.params.request.url.startsWith(address + "/") &&
    !event.params.request.url.startsWith("blob:" + address + "/")));
  const sampleResponse = responses.find(response => response.url.endsWith("/samples/lakeside.json"));
  assert.equal(sampleResponse.status, 200);
  assert.match(sampleResponse.mimeType, /json/u);

  return {
    browser, boundAddress: address, timeline, resources,
    responses: responses.map(response => ({
      path: new URL(response.url).pathname,
      status: response.status,
      mime: response.mimeType,
      typeOptions: Object.entries(response.headers).find(([name]) => name.toLowerCase() === "x-content-type-options")?.[1]
    }))
  };
}

await mkdir(cache, { recursive: true });
const scratch = await mkdtemp(join(cache, "browser-"));
const downloads = join(scratch, "downloads");
await mkdir(downloads);
const { server, address } = await startLocal(0);
const child = spawn(chrome, [
  "--headless=new", "--disable-background-networking", "--disable-component-update",
  "--disable-default-apps", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=0", "--window-size=1280,900",
  "--user-data-dir=" + join(scratch, "profile"), "about:blank"
], { stdio: "ignore", windowsHide: true });
let browserSession;
let page;
try {
  const portFile = join(scratch, "profile", "DevToolsActivePort");
  const port = await until(async () => {
    try {
      return (await readFile(portFile, "utf8")).split(/\r?\n/u)[0];
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      return null;
    }
  }, "Chromium launches");
  const origin = "http://127.0.0.1:" + port;
  const browser = await fetch(origin + "/json/version").then(response => response.json());
  const targets = await fetch(origin + "/json/list").then(response => response.json());
  browserSession = new Protocol(browser.webSocketDebuggerUrl);
  await browserSession.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  page = new Protocol(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  const evidence = await run(page, browser.Browser, address, downloads);
  const destination = process.argv[2] ?? join(cache, "browser-evidence.json");
  await writeFile(destination, JSON.stringify(evidence, null, 2) + "\n");
  console.log(browser.Browser + " passed " + evidence.timeline.length + " workflow checkpoints and observed " + evidence.responses.length + " local responses.");
} finally {
  page?.socket.close();
  if (browserSession) {
    await browserSession.send("Browser.close").catch(() => {});
    browserSession.socket.close();
  }
  if (child.exitCode === null) {
    await Promise.race([once(child, "exit"), pause(2000)]);
  }
  if (child.exitCode === null) {
    child.kill();
    await Promise.race([once(child, "exit"), pause(2000)]);
  }
  await new Promise(complete => server.close(complete));
  assert.ok(resolve(scratch).startsWith(resolve(cache) + sep));
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
