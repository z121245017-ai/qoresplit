# AI Usage & Engineering Log — QoreSplit

This document transparently details how AI-assisted engineering was used to design, empirically verify, implement, and test **QoreSplit** for the **QoreChain Developer Fest ("Build Before Q-Day")** and the **Best AI-Native Build** special award.

---

## 1. AI Tooling & Roles

- **Primary Coding & Verification Agent**: Antigravity (Google DeepMind agentic workspace) orchestrating live RPC/REST probing, Solidity + TypeScript implementation, automated Foundry/Vitest testing, and headless Chrome DevTools Protocol QA.
- **Visual QA Subagent**: Dedicated read-only visual inspection subagent reviewing every rendered walkthrough screenshot (`docs/qa-01-overview.png` through `docs/qa-03-live-tx-verifier.png`) and the `1920×1080` cover (`docs/cover-1920x1080.png`) for alignment, clipping, contrast, and layout defects.

---

## 2. Empirical Protocol Discoveries Made During Build

Instead of relying on static docs or assumptions, the AI workflow probed live **QoreChain Diana Testnet** (`https://api-testnet.qore.host` and `https://evm-testnet.qore.host`) before writing contract or frontend code. This uncovered four critical production details:

1. **Exact 4-Tuple Wire Format of Diana's `0x...0a02` (`pqcKeyStatus`) Precompile**:
   - Calling live `eth_call` on `0x0000000000000000000000000000000000000a02` for an active ML-DSA-87 account returned **2,752 bytes**:
     - Word 0: `bool registered` (`0x...01`)
     - Word 1: `uint8 algorithmId` (`0x...01` = Dilithium5 / ML-DSA-87)
     - Word 2: `0x80` (`128`, dynamic offset indicating **4** static head words before `bytes pubkey`)
     - Word 3: `bool possessionProven` (absent from `@qorechain/evm@0.14.0`'s 3-output `IQORE_PQC_ABI`)
     - Word 4+: `2,592`-byte ML-DSA-87 public key (`128 + 32 + 2592 = 2752` bytes)
   - Because of this live probe, both `contracts/src/SplitLedger.sol` (`queryPqcKeyStatus`) and `src/lib/dianaVerifier.ts` (`parseEvmPqcKeyStatusHex`) inspect Word 2 (`0x80` vs `0x60`) to decode Diana's live 4-tuple **with `possessionProven`** while staying backwards-compatible with 3-tuple mocks!
2. **Exact Active Precompile Casing**:
   - `/cosmos/evm/vm/v1/params` confirmed `active_static_precompiles` lists `0x0000000000000000000000000000000000000a02` in strictly lowercase. Both Solidity (`PQC_KEY_STATUS_PRECOMPILE`) and TypeScript (`PQC_KEY_STATUS_PRECOMPILE`) use the exact lowercase address.
3. **Live `fUSD` Native Denom & Decimals**:
   - Probing recent Diana `MsgSend` transactions and calling `erc20.metadata` via `@qorechain/evm` confirmed **Fest USD (`fUSD`)** has `6` decimals with native bank denom `erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA` — matching native `uqor`'s `6` decimals so integer micro-unit arithmetic (`10^6`) natively supports both assets without precision conversion bugs.
4. **Avoiding `@qorechain/react` `useTx` Hybrid Bug**:
   - Per QoreChain `0.9.0–0.14.0` SDK behavior, `useTx` omits the ML-DSA-87 keypair on writes. We used `@qorechain/react` strictly for `<QoreChainProvider>` and `<PqcStatusBadge/>` reads, and routed all live settlement writes exclusively through `window.qorex.native.signAndBroadcast` with fee `40,000 uqor / 400,000 gas` (`0.10 uqor/gas >= 0.1 uqor/gas` Diana floor).

---

## 3. AI-Generated vs. Verified Artifacts

| Component | AI Workflow Contribution | Independent Verification |
| :--- | :--- | :--- |
| **Scaffolding** | Executed official `npx create-qorechain-dapp@0.14.0 --template fullstack-web --network testnet` | Preserved Vite `/lcd` proxy and official `@qorechain/*` kit versions |
| **`contracts/src/SplitLedger.sol`** | Authored zero-sum bill ledger + `0x...0a02` precompile reader + deploy script | `forge test -vv`: 7/7 tests passing (including 256-run fuzz test), **0 compiler warnings** |
| **`src/lib/splitEngine.ts`** | Authored zero-float decimal parser, deterministic dust splitter, greedy min-transfer engine, pure RFC 6234 SHA-256 | `npm test`: 13/13 Vitest tests passing (RFC 6234 vectors, conservation, dust, Diana REST/EVM, real FIPS 204 ML-DSA-87 signing) |
| **`src/lib/dianaVerifier.ts` & `qorexWallet.ts`** | Authored live Diana REST + EVM `0x...0a02` verifier, EIP-6963 QoreX detector, `@qorechain/qoresign` offline prover | Verified live against `api-testnet.qore.host` & `evm-testnet.qore.host` |
| **React Workspace (`src/components/*`, `src/styles.css`)** | Built responsive dark Quantum Ledger UI | `tsc --noEmit && vite build` clean; live headless Chrome CDP QA (`scripts/qa_capture.mjs`) verified **0 page errors, 0 console errors**, live block height sync, dynamic expense recalculation (`6 → 3` to `7 → 3`), in-browser ML-DSA-87 signing, and live TX verification |
| **Cover Artwork (`scripts/render_cover.swift`)** | Programmatic CoreGraphics renderer producing deterministic `1920×1080` PNG | Visually inspected by QA subagent for alignment, contrast, and zero clipping |

---

## 4. Guardrails & Honesty Standards

- **Zero fabricated on-chain claims**: Unbroadcasted contract deployments and personal settlement TX hashes are explicitly labeled `[Pending live Diana tx broadcast]`; the in-app sample verifier loads a real, independently verifiable Diana Testnet hybrid `MsgSend` transaction.
- **Zero secrets in code or logs**: Deployment uses `vm.envUint("DEPLOYER_PRIVATE_KEY")`; offline ML-DSA-87 proofs derive ephemeral non-spendable demo keys strictly from public bill metadata.
- **Reproducible verification**: Every claim in `README.md` can be reproduced locally in under 30 seconds via `forge test -vv`, `npm test && npm run build`, and `node scripts/qa_capture.mjs`.
