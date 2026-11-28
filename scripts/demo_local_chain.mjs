#!/usr/bin/env node
/**
 * 1-Command Local Diana EVM (chainId 9800) Judge Verification for QoreSplit.
 *
 * Boots an ephemeral Anvil node (chainId 9800), mounts QoreChain's 0x...0a02
 * PQC key-status precompile, broadcasts `DeploySplitLedger.s.sol`, verifies
 * deployed bytecode (`eth_getCode`), commits a 4-builder zero-sum group bill,
 * settles all 3 optimized legs on-chain, and asserts final ledger state.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CONTRACTS_DIR = path.join(ROOT_DIR, "contracts");

// Standard deterministic Anvil local dev accounts (#0..#3) — never used on live networks
const ANVIL_PK_0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ALICE = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const BOB = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const CHARLIE = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const DAVE = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const PQC_KEY_STATUS_PRECOMPILE = "0x0000000000000000000000000000000000000a02";

const ENV = {
  ...process.env,
  PATH: `${path.join(os.homedir(), ".foundry", "bin")}:${process.env.PATH || ""}`,
  NO_PROXY: "127.0.0.1,localhost",
  no_proxy: "127.0.0.1,localhost",
};

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on("error", reject);
  });
}

function rpcCall(port, method, params = []) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (parsed.error) reject(new Error(parsed.error.message || JSON.stringify(parsed.error)));
            else resolve(parsed.result);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function waitForAnvil(port, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const chainHex = await rpcCall(port, "eth_chainId");
      if (chainHex === "0x2648") return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for local Anvil (chainId 9800) to start");
}

function runFoundry(bin, args, extraEnv = {}) {
  return execFileSync(bin, args, {
    cwd: CONTRACTS_DIR,
    env: { ...ENV, ...extraEnv },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

async function main() {
  const port = await getFreePort();
  const rpcUrl = `http://127.0.0.1:${port}`;

  console.log("=== QoreSplit Local Diana EVM (chainId 9800) End-to-End Simulation ===");
  runFoundry("forge", ["build", "--quiet"]);

  const mockArtifactPath = path.join(
    CONTRACTS_DIR,
    "out",
    "SplitLedger.t.sol",
    "MockPqcPrecompile.json",
  );
  const mockArtifact = JSON.parse(fs.readFileSync(mockArtifactPath, "utf8"));
  const mockRuntimeCode = mockArtifact.deployedBytecode.object;
  assert.ok(mockRuntimeCode && mockRuntimeCode.length > 10, "Missing MockPqcPrecompile bytecode");

  const anvil = spawn("anvil", ["--chain-id", "9800", "--port", String(port), "--silent"], {
    env: ENV,
    stdio: "ignore",
  });

  try {
    await waitForAnvil(port);
    console.log(`[1/5] Local Anvil booted at ${rpcUrl} (chainId = 9800 / 0x2648)`);

    await rpcCall(port, "anvil_setCode", [PQC_KEY_STATUS_PRECOMPILE, mockRuntimeCode]);
    console.log(`[2/5] Mounted QoreChain pqcKeyStatus precompile mock at ${PQC_KEY_STATUS_PRECOMPILE}`);

    runFoundry(
      "forge",
      [
        "script",
        "script/DeploySplitLedger.s.sol",
        "--rpc-url",
        rpcUrl,
        "--broadcast",
      ],
      { DEPLOYER_PRIVATE_KEY: ANVIL_PK_0 },
    );

    const broadcastFile = path.join(
      CONTRACTS_DIR,
      "broadcast",
      "DeploySplitLedger.s.sol",
      "9800",
      "run-latest.json",
    );
    const broadcast = JSON.parse(fs.readFileSync(broadcastFile, "utf8"));
    const deployTx = broadcast.transactions.find((t) => t.transactionType === "CREATE");
    assert.ok(deployTx, "CREATE tx missing from DeploySplitLedger broadcast");
    const ledgerAddr = deployTx.contractAddress;
    const deployHash = deployTx.hash;

    const deployedCode = await rpcCall(port, "eth_getCode", [ledgerAddr, "latest"]);
    const codeBytes = (deployedCode.length - 2) / 2;
    assert.ok(codeBytes > 100, "SplitLedger eth_getCode unexpectedly empty");
    console.log(`[3/5] Deployed SplitLedger.sol at ${ledgerAddr} (${codeBytes} B runtime code, tx ${deployHash})`);

    // Register Alice & Bob as ML-DSA-87 possessionProven=true on 0x...0a02
    for (const [acct, pkHex] of [
      [ALICE, "0x01020304"],
      [BOB, "0x05060708"],
    ]) {
      runFoundry("cast", [
        "send",
        PQC_KEY_STATUS_PRECOMPILE,
        "setEntry(address,bool,uint8,bytes,bool)",
        acct,
        "true",
        "1",
        pkHex,
        "true",
        "--rpc-url",
        rpcUrl,
        "--private-key",
        ANVIL_PK_0,
      ]);
    }

    const billHash = runFoundry("cast", ["keccak", "qoresplit:local-diana-9800:v1"]);
    const commitOut = runFoundry("cast", [
      "send",
      ledgerAddr,
      "commitBill(bytes32,address[],int256[],uint8,uint32)",
      billHash,
      `[${ALICE},${BOB},${CHARLIE},${DAVE}]`,
      "[45000000,-15000000,-20000000,-10000000]",
      "0",
      "3",
      "--rpc-url",
      rpcUrl,
      "--private-key",
      ANVIL_PK_0,
      "--json",
    ]);
    const commitTxHash = JSON.parse(commitOut).transactionHash;
    console.log(`[4/5] Committed 4-member zero-sum QOR bill (${billHash.slice(0, 14)}…, tx ${commitTxHash})`);

    const legs = [
      [0, BOB, ALICE, 15_000_000, runFoundry("cast", ["keccak", "native-hybrid-leg-0"])],
      [1, CHARLIE, ALICE, 20_000_000, runFoundry("cast", ["keccak", "native-hybrid-leg-1"])],
      [2, DAVE, ALICE, 10_000_000, runFoundry("cast", ["keccak", "native-hybrid-leg-2"])],
    ];
    for (const [idx, from, to, amount, nativeTx] of legs) {
      runFoundry("cast", [
        "send",
        ledgerAddr,
        "recordLegSettlement(bytes32,uint256,address,address,uint256,bytes32)",
        billHash,
        String(idx),
        from,
        to,
        String(amount),
        nativeTx,
        "--rpc-url",
        rpcUrl,
        "--private-key",
        ANVIL_PK_0,
      ]);
    }

    const billCount = runFoundry("cast", ["call", ledgerAddr, "getBillCount()(uint256)", "--rpc-url", rpcUrl]);
    const billTuple = runFoundry("cast", [
      "call",
      ledgerAddr,
      "getBill(bytes32)((bytes32,address,uint64,uint8,uint32,uint32,uint32,uint32,bool))",
      billHash,
      "--rpc-url",
      rpcUrl,
    ]);
    assert.equal(billCount, "1");
    assert.match(billTuple, /true\s*\)?$/);
    console.log(`[5/5] Verified all 3 settlement legs on-chain -> getBillCount()=${billCount}, record=${billTuple}`);
    console.log("PASS: SplitLedger.sol local Diana EVM (9800) deployment + PQC precompile simulation succeeded.");
  } finally {
    anvil.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
