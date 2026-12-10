import { describeError, LIMITS } from "../intake/envelope.js";
import { ReceivingDesk } from "../workbench/desk.js";
import { activityPanel, intakeSheet, shipmentHeader } from "./activity.js";
import { claimsPanel } from "./claims.js";
import { button, element, filePicker } from "./dom.js";
import { detailPanel, incidentPanel, inventoryPanel } from "./inventory.js";
import { readingPanel, routePanel } from "./reader.js";
import { dispatchPanel, handoverPanels, materialPanel } from "./release.js";

const tabs = ["Inventory", "Bag Claims", "Trace", "Isolation", "Packing", "Handover", "Activity"];

export class AssetGateApp {
  constructor(mount) {
    this.mount = mount;
    this.desk = new ReceivingDesk();
    this.tab = "Inventory";
    this.position = 0;
    this.traceMode = "all";
    this.traceTerm = "";
    this.activityMode = "all";
    this.message = "";
    this.error = "";
    this.busy = false;
    this.request = 0;
    this.render();
  }

  async readFile(file, mode) {
    const maximum = mode === "receipt" ? LIMITS.documentBytes * 2 : LIMITS.documentBytes;
    await this.read(async () => {
      if (file.size > maximum) {
        throw new Error("File is larger than the receiving desk can accept");
      }
      const buffer = await file.arrayBuffer();
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    }, mode);
  }

  async readSample() {
    await this.read(async () => {
      const response = await fetch(new URL("../samples/lakeside.json", import.meta.url));
      if (!response.ok) {
        throw new Error("The local sample could not be opened");
      }
      return response.text();
    }, "intake");
  }

  async readBagSample() {
    await this.read(async () => {
      const response = await fetch(new URL("../samples/bag-claims.json", import.meta.url));
      if (!response.ok) {
        throw new Error("The bag-claim sample could not be opened");
      }
      return response.text();
    }, "intake");
  }

  async read(load, mode) {
    const request = ++this.request;
    this.busy = true;
    this.message = "";
    this.error = "";
    this.render();
    try {
      const text = await load();
      if (request !== this.request) {
        return;
      }
      if (mode === "receipt") {
        this.desk.receive(text);
        this.tab = "Handover";
        this.message = "Delivery verified.";
      } else {
        this.desk.open(text);
        this.tab = "Inventory";
        this.position = 0;
        this.traceMode = "all";
        this.traceTerm = "";
        this.activityMode = "all";
        this.message = "Shipment opened.";
      }
    } catch (error) {
      if (request === this.request) {
        this.report(error);
      }
    } finally {
      if (request === this.request) {
        this.busy = false;
        this.render();
      }
    }
  }

  report(error) {
    const details = describeError(error);
    this.error = details.message + (details.at === "$" ? "" : " (" + details.at + ")");
  }

  act(action) {
    this.error = "";
    this.message = "";
    try {
      action();
    } catch (error) {
      this.report(error);
    }
    this.render();
  }

  gotoTrace(root, position) {
    this.act(() => {
      if (root !== this.desk.cursor.rootId ||
          !this.desk.review.roots.get(root).trace.visits.some(visit =>
            visit.key === position && visit.target.toLowerCase().includes(this.traceTerm.toLowerCase()))) {
        this.traceMode = "all";
        this.traceTerm = "";
      }
      this.desk.setCursor(root, position);
      this.tab = "Trace";
    });
  }

  openTab(tab) {
    this.tab = tab;
    this.render();
  }

  renderHeader() {
    const header = element("header", "masthead");
    const identity = element("div", "identity");
    const mark = element("span", "mark", "AG");
    mark.setAttribute("aria-hidden", "true");
    const title = element("div");
    title.append(element("h1", null, "AssetGate"), element("p", "subtle", "Static package receiving desk"));
    identity.append(mark, title);
    const actions = element("div", "actions");
    actions.append(
      filePicker("Open shipment", file => this.readFile(file, "intake")),
      button("Load sample", () => this.readSample(), { id: "sample", style: "button quiet" }),
      button("Load bag sample", () => this.readBagSample(), { id: "sample-bags", style: "button quiet" })
    );
    header.append(identity, actions);
    return header;
  }

  renderTabs() {
    const bar = element("nav", "tabbar");
    bar.setAttribute("aria-label", "Receiving desk");
    for (const tab of tabs) {
      const control = button(tab, () => this.openTab(tab), {
        style: "tab",
        disabled: !this.desk.catalog && !["Handover", "Activity"].includes(tab)
      });
      if (this.tab === tab) {
        control.setAttribute("aria-current", "page");
      }
      bar.append(control);
    }
    return bar;
  }

  renderContent() {
    const main = element("main", "workspace");
    if (this.tab === "Handover") {
      main.append(...handoverPanels(this));
    } else if (this.tab === "Activity") {
      main.append(activityPanel(this));
    } else if (!this.desk.catalog) {
      main.append(intakeSheet());
    } else if (this.tab === "Inventory") {
      main.append(inventoryPanel(this), detailPanel(this));
    } else if (this.tab === "Bag Claims") {
      main.append(claimsPanel(this));
    } else if (this.tab === "Trace") {
      const split = element("div", "trace-layout");
      split.append(routePanel(this), readingPanel(this));
      main.append(split);
    } else if (this.tab === "Isolation") {
      main.append(incidentPanel(this));
    } else if (this.tab === "Packing") {
      main.append(dispatchPanel(this), materialPanel(this));
    }
    return main;
  }

  render() {
    const previous = document.activeElement;
    const label = previous?.getAttribute("aria-label");
    const id = previous?.id;
    const shell = element("div", "shell");
    shell.append(this.renderHeader());
    if (this.desk.catalog) {
      shell.append(shipmentHeader(this.desk));
    }
    shell.append(this.renderTabs());
    const messages = element("div", "messages");
    messages.setAttribute("aria-live", "polite");
    if (this.busy || this.message || this.error) {
      const banner = element("p", this.error ? "banner error" : "banner",
        this.busy ? "Reading local file…" : this.error || this.message);
      if (this.error) {
        banner.setAttribute("role", "alert");
      }
      messages.append(banner);
    }
    shell.append(messages, this.renderContent());
    this.mount.replaceChildren(shell);
    if (id) {
      document.getElementById(id)?.focus();
    } else if (label) {
      const control = [...this.mount.querySelectorAll("input")].find(input =>
        input.getAttribute("aria-label") === label);
      control?.focus();
    }
  }
}
