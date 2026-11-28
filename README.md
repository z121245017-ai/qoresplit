# QoreSplit — Post-Quantum Group Bill Split & Hybrid-Signed Settlement

![QoreSplit Cover](docs/cover-1920x1080.png)

> **QoreChain Developer Fest ("Build Before Q-Day")** · **Quantum Pass Track**  
> Built with official `create-qorechain-dapp@0.14.0`, `@qorechain/sdk@0.14.0`, `@qorechain/evm@0.14.0`, `@qorechain/react@0.14.0`, and `@qorechain/qoresign@0.2.0`.

**QoreSplit** turns messy multi-party group expenses (hackathon team dinners, offsites, shared RPC & cloud bills) into **exact, minimal, post-quantum hybrid-signed settlements** (`secp256k1 + ML-DSA-87`) on **QoreChain Diana Testnet** (`qorechain-diana` / EVM chain ID `9800`).

---

## Why QoreSplit?

Splitting a 6-expense group bill normally requires up to `N × (N - 1)` ad-hoc repayments, suffers from floating-point rounding drift, and leaves no cryptographic proof of what was settled. **QoreSplit** solves all three natively on QoreChain:

1. **Exact Integer Micro-Unit Accounting (`src/lib/splitEngine.ts`)**:
   - Every amount in `QOR` (`uqor`, 6 decimals) and `fUSD` (`erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA`, 6 decimals) is parsed from decimal strings directly into integer micro-units (`10^6`) with zero floating-point math.
   - Indivisible remainders ("dust") are distributed deterministically across sorted participant IDs, strictly preserving the zero-sum conservation invariant (`Σ netMicro === 0`).
2. **Greedy Minimum Cash-Flow Transfer Optimizer**:
   - Collapses multi-expense debt graphs into the minimum number of direct on-chain legs (e.g., **6 expenses across 4 builders → 3 transfers**, cutting on-chain hybrid transactions by 50%).
   - Generates a deterministic **SHA-256 `billHash`** embedded in every `MsgSend` memo (`qoresplit:v1:<billHash16>:<legIndex>`).
3. **Real QoreX Hybrid Signing (`secp256k1 + ML-DSA-87`) & Zero-Bug Write Path (`src/lib/qorexWallet.ts`)**:
   - Detects QoreX via `window.qorex.native` and EIP-6963 (`rdns === "network.qore.qorex"` via `@qorechain/evm`).
   - Broadcasts native settlements strictly through **`window.qorex.native.signAndBroadcast`** with Diana-compliant gas fees (`40,000 uqor / 400,000 gas = 0.10 uqor/gas`, avoiding `@qorechain/react`'s known `useTx` ML-DSA keypair omission bug in `0.9.0–0.14.0`).
   - Integrates **`@qorechain/qoresign`** so judges without the QoreX extension installed can still execute real in-browser **FIPS 204 ML-DSA-87** signing (`2,592 B` pubkey, `4,627 B` signature) and independent `pqVerify` checks on any leg!
4. **Live Post-Quantum Status Badges & On-Chain TX Proof Verifier (`src/lib/dianaVerifier.ts`)**:
   - Queries live Diana Testnet block height, `/lcd/qorechain/pqc/v1/params`, and per-member `/lcd/qorechain/pqc/v1/account/{qor1}` cross-checked against Diana EVM static precompile **`0x0000000000000000000000000000000000000a02`** (`pqcKeyStatus`) plus `@qorechain/react`'s `<PqcStatusBadge/>`.
   - Includes a **Live Diana Testnet Hybrid-TX Proof Verifier** (`/lcd/cosmos/tx/v1beta1/txs/{hash}`) that inspects real on-chain `PQCHybridSignature` extensions (`algorithm_id: 1`, `4,627 B`) and `pqc_verify` / `pqc_hybrid_verify` events.
5. **Companion EVM Contract (`contracts/src/SplitLedger.sol`)**:
   - Lightweight Solidity `0.8.24` ledger targeting **Diana EVM (`9800`)** that enforces zero-sum micro-unit conservation on-chain, commits `billHash` digests, and queries **`0x0000000000000000000000000000000000000a02`** (`pqcKeyStatus`) to tag each participant's `registered && possessionProven && algorithmId == 1` status both at bill commitment and leg settlement.

---

## Builder & Network Registration

| Field | Value |
| :--- | :--- |
| **Registered QoreX Testnet Address (Native)** | `qor1jmd3fgvvz344uhma8r4nat4pglvpgsfng53d4w` |
| **Unified EVM Address** | `0x96db14a18c146b5e5f7d38eb3eaea147d8144133` |
| **Native Network** | QoreChain Diana Testnet (`qorechain-diana`) |
| **EVM Network** | Diana EVM (`chainId: 9800`, RPC: `https://evm-testnet.qore.host`) |
| **REST LCD Proxy** | `/lcd` → `https://api-testnet.qore.host` (configured via Vite proxy) |
| **PQC Precompile (`pqcKeyStatus`)** | `0x0000000000000000000000000000000000000a02` |
| **QoreChain DevFest Page** | https://build.qorechain.io/p/qoresplit |
| **Live Web Demo** | https://z121245017-ai.github.io/qoresplit/ |
| **Narrated Demo Video (59.93s)** | https://raw.githubusercontent.com/z121245017-ai/qoresplit/main/docs/demo.mp4 |
| **Verified QoreX Registration Proof TX** | `3EFA7ADD94556A52D136C894042560178A52EB28AB4C9E3C92C14EFCD4828D30` (`PQC_ACC: found=true`) |
| **Live Diana Settlement TX Hash** | `[Pending live Diana tx broadcast]` (sample verified hybrid `MsgSend` inspectable in-app: `9947675B44D965C741AD3315A5BA98991243BA77A19B15079BBF1CB19BDC7939`) |
| **Deployed `SplitLedger.sol` Address (Diana EVM 9800)** | `[Pending live Diana tx broadcast]` (deploy script ready at `contracts/script/DeploySplitLedger.s.sol`) |

---

## Official QoreChain Kits Used

Scaffolded directly with `npx create-qorechain-dapp@0.14.0 --template fullstack-web --network testnet`:

- **`@qorechain/sdk@0.14.0`** — Diana Testnet network configuration and REST/client primitives.
- **`@qorechain/evm@0.14.0`** — `toEvmAddress`, `discoverEvmProviders` (EIP-6963 `network.qore.qorex`), and `IQORE_PQC_ABI` for precompile `0x...0a02`.
- **`@qorechain/react@0.14.0`** — `<QoreChainProvider>` and `<PqcStatusBadge/>` for read-only PQC status display (writes intentionally routed to `window.qorex.native.signAndBroadcast`).
- **`@qorechain/qoresign@0.2.0`** — `parseAddress` unified `qor1`/`0x` validation plus in-browser FIPS 204 ML-DSA-87 (`pqKeyFromSeed`, `pqSign`, `pqVerify`) settlement attestation.

---

## Project Structure

```text
qoresplit/
├── contracts/
│   ├── foundry.toml
│   ├── src/SplitLedger.sol              # Zero-sum bill ledger + 0x...0a02 PQC precompile attestation
│   ├── test/SplitLedger.t.sol           # 7 Foundry unit + 256-run fuzz tests (0 warnings)
│   └── script/DeploySplitLedger.s.sol   # Diana EVM (9800) deployment script
├── src/
│   ├── lib/
│   │   ├── splitEngine.ts               # Exact micro-unit accounting, min-transfer optimizer, SHA-256 billHash
│   │   ├── splitEngine.test.ts          # 13 Vitest unit tests (conservation, dust, Diana REST/EVM, ML-DSA-87)
│   │   ├── dianaVerifier.ts             # Live Diana LCD + EVM 0x...0a02 reader & Hybrid TX verifier
│   │   ├── qorexWallet.ts               # QoreX native signAndBroadcast + EIP-6963 + @qorechain/qoresign
│   │   ├── splitLedgerAbi.ts            # Typed ABI & commitBill calldata encoder
│   │   └── presets.ts                   # Real Diana Testnet presets (QOR & fUSD)
│   ├── components/
│   │   ├── HeaderBar.tsx                # Live Diana block height telemetry + QoreX connect
│   │   ├── GroupLedgerPanel.tsx         # Participants (live PQC badges) + itemized expense entry
│   │   └── SettlementPanel.tsx          # Min-transfer legs, TX verifier, shareable receipt & EVM calldata
│   ├── App.tsx
│   └── styles.css
├── scripts/
│   ├── qa_capture.mjs                   # Live headless Chrome CDP QA + walkthrough screenshots
│   └── render_cover.swift               # CoreGraphics 1920x1080 cover renderer
├── docs/
│   ├── cover-1920x1080.png
│   ├── qa-01-overview.png
│   ├── qa-02-expense-and-pqc-proof.png
│   └── qa-03-live-tx-verifier.png
├── AI_USAGE.md
└── LICENSE                              # MIT
```

---

## Quick Start & Verification

### 1. Run Frontend Locally (with live Diana `/lcd` proxy)

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev & preview servers proxy `/lcd/*` directly to `https://api-testnet.qore.host` (configured in `.env`).

### 2. Run Unit Tests & Production Build

```bash
npm test && npm run build
```

### 3. Run Companion Smart Contract Tests (Foundry)

```bash
cd contracts
forge test -vv
```

### 4. Run Live Headless Chrome QA Against Diana Testnet

```bash
node scripts/qa_capture.mjs
```

### 5. 1-Command Local Diana EVM (`9800`) Deployment & Settlement Simulation (Judge Quick-Check)

Judges can verify `DeploySplitLedger.s.sol` deployment, `eth_getCode`, `0x...0a02` (`pqcKeyStatus`) precompile attestation, zero-sum bill commitment, and 3-leg finalization against a local Anvil EVM (`chainId 9800`) in one command — zero wallet setup, faucet sign-in, or private keys required:

```bash
npm run demo:local-chain
```

### 6. Deploy `SplitLedger.sol` Live to Diana EVM (`9800`)

> **Diana Testnet Faucet & EVM Window Note:** QoreChain's testnet faucet (`https://dashboard.qorechain.io/faucet`) requires interactive dashboard sign-in, and Diana's EVM ante handler requires an open `MsgOpenEVMWindow` signed by a PQC-registered QoreX wallet (`secp256k1 + ML-DSA-87`).

Open a QoreChain EVM authorization window first (via QoreX / `@qorechain/evm`), then broadcast:

```bash
cd contracts
DEPLOYER_PRIVATE_KEY=0x<your-key> forge script script/DeploySplitLedger.s.sol \
  --rpc-url https://evm-testnet.qore.host --broadcast
```

---

## Walkthrough Screenshots (Captured Live Against Diana Testnet)

| Overview & Live PQC Badges | Interactive Expense + ML-DSA-87 Proof | Live Diana Hybrid-TX Verifier |
| :---: | :---: | :---: |
| ![Overview](docs/qa-01-overview.png) | ![Expense and PQC Proof](docs/qa-02-expense-and-pqc-proof.png) | ![Live TX Verifier](docs/qa-03-live-tx-verifier.png) |

---

## License

Released under the [MIT License](LICENSE).
