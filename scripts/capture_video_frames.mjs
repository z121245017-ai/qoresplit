#!/usr/bin/env node
/**
 * Captures 4 crisp 16:9 (1280x720 @ 2x = 2560x1440, fullPage: false) walkthrough frames
 * for QoreSplit's <= 3 minute QoreChain Developer Fest demo video.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = process.argv[2] || "/tmp/qore_video_frames/qoresplit";
const CHROME_BIN =
  process.env.CHROME_BIN ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const VITE_PORT = 4181;
const CDP_PORT = 9341;
const APP_URL = `http://127.0.0.1:${VITE_PORT}/`;

fs.mkdirSync(OUT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const h of handlers) h(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page eval exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }
  async waitFor(predicateJs, description, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await this.eval(predicateJs);
      if (val) return val;
      await sleep(300);
    }
    throw new Error(`Timed out waiting for: ${description}`);
  }
  async scrollToSelector(selector) {
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (el) el.scrollIntoView({ behavior: "instant", block: "center" });
      return Boolean(el);
    })()`);
    await sleep(350);
  }
  async screenshotViewport(outPath) {
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    fs.writeFileSync(outPath, Buffer.from(data, "base64"));
  }
  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function run() {
  const userDataDir = `/tmp/qoresplit-video-chrome-${Date.now()}`;
  const server = spawn(
    "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(VITE_PORT), "--strictPort"],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
  );

  let chrome;
  let cdp;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForHttp(APP_URL, 15000);

    chrome = spawn(
      CHROME_BIN,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        "--window-size=1280,720",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 15000);
    const targets = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json());
    const pageTarget = targets.find((t) => t.type === "page");
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("Could not find Chrome page target for CDP.");
    }

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 2,
      mobile: false,
    });

    cdp.on("Runtime.exceptionThrown", (params) => {
      pageErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || "Unknown page error");
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        consoleErrors.push(text);
      }
    });
    cdp.on("Log.entryAdded", (params) => {
      if (params.entry?.level === "error") {
        consoleErrors.push(`${params.entry.source}: ${params.entry.text}`);
      }
    });

    await cdp.send("Page.navigate", { url: APP_URL });

    const blockHeight = await cdp.waitFor(
      `document.querySelector('[data-testid="diana-block-height"]')?.textContent?.trim() || ""`,
      "live Diana block height",
      20000,
    );
    const quantumReadiness = await cdp.waitFor(
      `(() => {
        const t = document.querySelector('[data-testid="kpi-quantum-readiness"]')?.textContent?.trim() || "";
        return t && !t.startsWith("0/") ? t : "";
      })()`,
      "live PQC readiness badges",
      20000,
    );

    const initialTotal = await cdp.eval(
      `document.querySelector('[data-testid="kpi-total-spend"]')?.textContent?.trim()`,
    );

    // Frame 1: Top hero & live Diana Testnet telemetry
    await cdp.eval(`window.scrollTo(0, 0)`);
    await sleep(300);
    await cdp.screenshotViewport(path.join(OUT_DIR, "01_hero_diana.png"));

    // Frame 2: Add custom expense & capture live netting matrix + deterministic billHash
    await cdp.eval(`(() => {
      const setVal = (sel, val) => {
        const el = document.querySelector(sel);
        const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
        proto.call(el, val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      setVal("#exp-title", "Post-Demo Ramen Round");
      setVal("#exp-amount", "40.00");
      document.querySelector('[data-testid="add-expense-submit"]').click();
      return true;
    })()`);
    const updatedTotal = await cdp.waitFor(
      `(() => {
        const t = document.querySelector('[data-testid="kpi-total-spend"]')?.textContent?.trim() || "";
        return t && t !== ${JSON.stringify(initialTotal)} ? t : "";
      })()`,
      "updated KPI total spend",
      10000,
    );
    await cdp.scrollToSelector('[data-testid="bill-hash-display"]');
    await cdp.screenshotViewport(path.join(OUT_DIR, "02_expense_matrix.png"));

    // Frame 3: In-browser @qorechain/qoresign ML-DSA-87 offline proof
    await cdp.eval(`document.querySelector('[data-testid="offline-proof-leg-0"]')?.click()`);
    const proofText = await cdp.waitFor(
      `(() => {
        const btn = document.querySelector('[data-testid="offline-proof-leg-0"]')?.textContent?.trim() || "";
        return btn.includes("Verified") ? btn : "";
      })()`,
      "ML-DSA-87 offline proof verified",
      10000,
    );
    await cdp.scrollToSelector('[data-testid="offline-proof-leg-0"]');
    await cdp.screenshotViewport(path.join(OUT_DIR, "03_ml_dsa_proof.png"));

    // Frame 4: Live Diana Testnet hybrid TX verifier
    await cdp.eval(`document.querySelector('[data-testid="load-sample-tx-btn"]')?.click()`);
    const verifiedTxText = await cdp.waitFor(
      `document.querySelector('[data-testid="verified-tx-result"]')?.textContent?.trim() || ""`,
      "live Diana hybrid TX verifier result",
      20000,
    );
    if (!verifiedTxText.includes("PQCHybridSignature")) {
      throw new Error(`Expected PQCHybridSignature, got: ${verifiedTxText}`);
    }
    await cdp.scrollToSelector('[data-testid="verified-tx-result"]');
    await cdp.screenshotViewport(path.join(OUT_DIR, "04_live_tx_verifier.png"));

    console.log(JSON.stringify({
      status: "PASS",
      outDir: OUT_DIR,
      blockHeight,
      quantumReadiness,
      initialTotal,
      updatedTotal,
      proofText,
      liveTxVerified: verifiedTxText.includes("PQCHybridSignature"),
      pageErrorsCount: pageErrors.length,
      consoleErrorsCount: consoleErrors.length,
    }, null, 2));

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      console.error("Errors:", { pageErrors, consoleErrors });
      process.exitCode = 1;
    }
  } finally {
    cdp?.close();
    chrome?.kill("SIGTERM");
    server?.kill("SIGTERM");
    await sleep(350);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // ignore
    }
  }
}

run().catch((err) => {
  console.error("CAPTURE FAILED:", err);
  process.exit(1);
});
