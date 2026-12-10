import { AssetGateApp } from "./app.js";

const host = document.getElementById("assetgate");
if (!host) {
  throw new Error("AssetGate root missing");
}
new AssetGateApp(host);
