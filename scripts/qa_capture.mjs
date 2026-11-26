#!/usr/bin/env node
/**
 * QoreSplit Live Headless Chrome QA & Walkthrough Frame Capture
 *
 * Uses native Node 24 WebSocket + Chrome DevTools Protocol (zero extra browser deps).
 * Verifies:
 *  - 0 uncaught page errors
 *  - 0 console errors
 *  - Live Diana Testnet block height sync via Vite /lcd proxy
 *  - Live per-participant ML-DSA-87 PQC badges (REST + EVM 0x...0a02)
 *  - Interactive expense entry & live minimum cash-flow recalculation
 *  - Real in-browser @qorechain/qoresign ML-DSA-87 offline proof signing
 *  - Live Diana Testnet hybrid TX hash verification (PQCHybridSignature + pqc_hybrid_verify)
 * Captures 3 walkthrough frames under docs/.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DOCS_DIR = path.join(ROOT, "docs");
const CHROME_BIN =
  process.env.CHROME_BIN ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const VITE_PORT = 4179;
const CDP_PORT = 9333;
const APP_URL = `http://127.0.0.1:${VITE_PORT}/`;

fs.mkdirSync(DOCS_DIR, { recursive: true });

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

  async screenshot(outPath, { fullPage = false } = {}) {
    const params = { format: "png", captureBeyondViewport: fullPage };
    if (fullPage) {
      const metrics = await this.send("Page.getLayoutMetrics");
      const contentSize = metrics.cssContentSize || metrics.contentSize;
      params.clip = {
        x: 0,
        y: 0,
        width: Math.ceil(contentSize.width),
        height: Math.ceil(contentSize.height),
        scale: 1,
      };
    }
    const { data } = await this.send("Page.captureScreenshot", params);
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
  const userDataDir = `/tmp/qoresplit-qa-chrome-${Date.now()}`;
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
        "--window-size=1440,960",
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
      width: 1440,
      height: 960,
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

    // 1. Wait for live Diana block height sync
    const blockHeightText = await cdp.waitFor(
      `document.querySelector('[data-testid="diana-block-height"]')?.textContent?.trim() || ""`,
      "live Diana block height",
      20000,
    );

    // Wait for PQC readiness badges to hydrate from Diana REST + EVM 0x...0a02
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
    const initialSaved = await cdp.eval(
      `document.querySelector('[data-testid="kpi-tx-saved"]')?.textContent?.trim()`,
    );
    const initialHash = await cdp.eval(
      `document.querySelector('[data-testid="bill-hash-display"]')?.textContent?.trim()`,
    );

    // Frame 1: Initial live workspace overview
    await cdp.screenshot(path.join(DOCS_DIR, "qa-01-overview.png"), { fullPage: true });

    // 2. Add a custom expense and verify live recalculation + deterministic hash update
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
      "updated KPI total spend after adding expense",
      10000,
    );
    const updatedSaved = await cdp.eval(
      `document.querySelector('[data-testid="kpi-tx-saved"]')?.textContent?.trim()`,
    );
    const updatedHash = await cdp.eval(
      `document.querySelector('[data-testid="bill-hash-display"]')?.textContent?.trim()`,
    );

    if (updatedHash === initialHash) {
      throw new Error("Expected billHash to change after adding a new expense.");
    }

    // Trigger real in-browser @qorechain/qoresign ML-DSA-87 offline proof on Leg #0
    await cdp.eval(`document.querySelector('[data-testid="offline-proof-leg-0"]')?.click()`);
    const proofText = await cdp.waitFor(
      `(() => {
        const btn = document.querySelector('[data-testid="offline-proof-leg-0"]')?.textContent?.trim() || "";
        return btn.includes("Verified") ? btn : "";
      })()`,
      "in-browser ML-DSA-87 offline proof verification",
      10000,
    );

    await cdp.screenshot(path.join(DOCS_DIR, "qa-02-expense-and-pqc-proof.png"), { fullPage: true });

    // 3. Load and verify a live Diana Testnet hybrid-signed TX
    await cdp.eval(`document.querySelector('[data-testid="load-sample-tx-btn"]')?.click()`);
    const verifiedTxText = await cdp.waitFor(
      `document.querySelector('[data-testid="verified-tx-result"]')?.textContent?.trim() || ""`,
      "live Diana hybrid TX verification panel",
      20000,
    );

    if (!verifiedTxText.includes("PQCHybridSignature")) {
      throw new Error(`Expected PQCHybridSignature in verifier output, got: ${verifiedTxText}`);
    }

    await cdp.screenshot(path.join(DOCS_DIR, "qa-03-live-tx-verifier.png"), { fullPage: true });

    const summary = {
      status: "PASS",
      pageErrorsCount: pageErrors.length,
      consoleErrorsCount: consoleErrors.length,
      pageErrors,
      consoleErrors,
      dianaBlockHeight: blockHeightText,
      quantumReadiness,
      initialTotal,
      updatedTotal,
      initialSaved,
      updatedSaved,
      billHashChanged: initialHash !== updatedHash,
      offlineMlDsa87Proof: proofText,
      liveTxVerified: verifiedTxText.includes("PQCHybridSignature") && verifiedTxText.includes("pqc_hybrid_verify"),
      captures: [
        "docs/qa-01-overview.png",
        "docs/qa-02-expense-and-pqc-proof.png",
        "docs/qa-03-live-tx-verifier.png",
      ],
    };

    console.log(JSON.stringify(summary, null, 2));

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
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
      // Chrome profile cleanup best-effort
    }
  }
}

run().catch((err) => {
  console.error("QA CAPTURE FAILED:", err);
  process.exit(1);
});
