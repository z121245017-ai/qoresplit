import type { CurrencyCode, Expense, Participant } from "./splitEngine";

export interface GroupPreset {
  id: string;
  label: string;
  tagline: string;
  groupTitle: string;
  currency: CurrencyCode;
  participants: Participant[];
  expenses: Expense[];
}

/**
 * Real QoreChain Diana Testnet addresses:
 * - qor1jmd3fgvvz344uhma8r4nat4pglvpgsfng53d4w: QoreSplit builder's registered QoreX Testnet address
 * - qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu: Active Diana ML-DSA-87 V2 account (possession_proven=true)
 * - qor12k54uyuewqjus6pvjzpc2z4c6kw5m7m4ukr95a: Active Diana ML-DSA-87 V2 account (possession_proven=true)
 * - qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08: Active Diana hybrid account (faucet / dilithium5)
 * - qor1gmvm2r6landeyh6hq4cdzhhx0jnl37cepec8j0: Active Diana hybrid recipient account
 */
export const REGISTERED_USER_ADDRESS = "qor1jmd3fgvvz344uhma8r4nat4pglvpgsfng53d4w";
export const REGISTERED_USER_EVM_ADDRESS = "0x96db14a18c146b5e5f7d38eb3eaea147d8144133";

/** Verified live Diana Testnet hybrid-signed MsgSend tx hash (ML-DSA-87 / dilithium5). */
export const SAMPLE_LIVE_DIANA_HYBRID_TX =
  "9947675B44D965C741AD3315A5BA98991243BA77A19B15079BBF1CB19BDC7939";

export const GROUP_PRESETS: GroupPreset[] = [
  {
    id: "hackathon-dinner",
    label: "Hackathon Team Dinner",
    tagline: "6 shared expenses across 4 builders → collapses to 3 hybrid transfers",
    groupTitle: "QoreChain Dev Fest — Team Dinner",
    currency: "QOR",
    participants: [
      { id: "p-you", name: "You (Host)", address: REGISTERED_USER_ADDRESS },
      { id: "p-maya", name: "Maya (PQC Eng)", address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu" },
      { id: "p-liam", name: "Liam (EVM Dev)", address: "qor12k54uyuewqjus6pvjzpc2z4c6kw5m7m4ukr95a" },
      { id: "p-sora", name: "Sora (Design)", address: "qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08" },
    ],
    expenses: [
      {
        id: "e-1",
        title: "Ramen & Izakaya Table",
        amountMicro: 64_000_000,
        paidById: "p-maya",
        splitAmongIds: ["p-you", "p-maya", "p-liam", "p-sora"],
        category: "Dining",
      },
      {
        id: "e-2",
        title: "Espresso & Cold Brew Pitchers",
        amountMicro: 18_000_000,
        paidById: "p-you",
        splitAmongIds: ["p-you", "p-maya", "p-liam", "p-sora"],
        category: "Drinks",
      },
      {
        id: "e-3",
        title: "Late-Night Van back to Venue",
        amountMicro: 24_000_000,
        paidById: "p-liam",
        splitAmongIds: ["p-you", "p-maya", "p-liam", "p-sora"],
        category: "Transport",
      },
      {
        id: "e-4",
        title: "Demo Day USB-C Hubs & Cables",
        amountMicro: 15_000_000,
        paidById: "p-maya",
        splitAmongIds: ["p-you", "p-maya", "p-liam"],
        category: "Hardware",
      },
      {
        id: "e-5",
        title: "Matcha Tiramisu & Desserts",
        amountMicro: 12_000_000,
        paidById: "p-sora",
        splitAmongIds: ["p-you", "p-maya", "p-liam", "p-sora"],
        category: "Dining",
      },
      {
        id: "e-6",
        title: "Backup Mobile Hotspot Pass",
        amountMicro: 9_000_000,
        paidById: "p-you",
        splitAmongIds: ["p-you", "p-liam", "p-sora"],
        category: "Infra",
      },
    ],
  },
  {
    id: "lisbon-retreat",
    label: "Lisbon Retreat (fUSD)",
    tagline: "Stablecoin team retreat settled in Diana Fest USD (fUSD)",
    groupTitle: "Lisbon Post-Quantum Summit Retreat",
    currency: "fUSD",
    participants: [
      { id: "p-you", name: "You (Host)", address: REGISTERED_USER_ADDRESS },
      { id: "p-elena", name: "Elena (Protocol)", address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu" },
      { id: "p-noah", name: "Noah (Infra)", address: "qor12k54uyuewqjus6pvjzpc2z4c6kw5m7m4ukr95a" },
      { id: "p-kenji", name: "Kenji (Security)", address: "qor1gmvm2r6landeyh6hq4cdzhhx0jnl37cepec8j0" },
    ],
    expenses: [
      {
        id: "l-1",
        title: "Alfama Villa Deposit (3 Nights)",
        amountMicro: 720_000_000,
        paidById: "p-elena",
        splitAmongIds: ["p-you", "p-elena", "p-noah", "p-kenji"],
        category: "Lodging",
      },
      {
        id: "l-2",
        title: "Airport Transfers & Tram Passes",
        amountMicro: 96_000_000,
        paidById: "p-you",
        splitAmongIds: ["p-you", "p-elena", "p-noah", "p-kenji"],
        category: "Transport",
      },
      {
        id: "l-3",
        title: "Seafood Dinner at Time Out Market",
        amountMicro: 184_000_000,
        paidById: "p-noah",
        splitAmongIds: ["p-you", "p-elena", "p-noah", "p-kenji"],
        category: "Dining",
      },
      {
        id: "l-4",
        title: "Coworking Day Passes & Whiteboard Kit",
        amountMicro: 120_000_000,
        paidById: "p-kenji",
        splitAmongIds: ["p-you", "p-elena", "p-noah", "p-kenji"],
        category: "Workspace",
      },
      {
        id: "l-5",
        title: "Pastel de Nata & Breakfast Groceries",
        amountMicro: 48_000_000,
        paidById: "p-elena",
        splitAmongIds: ["p-you", "p-elena", "p-noah", "p-kenji"],
        category: "Dining",
      },
    ],
  },
  {
    id: "cloud-bills",
    label: "Shared Cloud & RPC",
    tagline: "Monthly validator monitoring, RPC nodes, and CI runners in QOR",
    groupTitle: "QoreSplit Shared DevOps & RPC",
    currency: "QOR",
    participants: [
      { id: "p-you", name: "You (Host)", address: REGISTERED_USER_ADDRESS },
      { id: "p-maya", name: "Maya (PQC Eng)", address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu" },
      { id: "p-liam", name: "Liam (EVM Dev)", address: "qor12k54uyuewqjus6pvjzpc2z4c6kw5m7m4ukr95a" },
    ],
    expenses: [
      {
        id: "c-1",
        title: "Dedicated Diana Archive Node",
        amountMicro: 150_000_000,
        paidById: "p-maya",
        splitAmongIds: ["p-you", "p-maya", "p-liam"],
        category: "Infra",
      },
      {
        id: "c-2",
        title: "Grafana + Prometheus Alerting",
        amountMicro: 45_000_000,
        paidById: "p-you",
        splitAmongIds: ["p-you", "p-maya", "p-liam"],
        category: "Monitoring",
      },
      {
        id: "c-3",
        title: "GitHub Actions GPU / Foundry Runners",
        amountMicro: 36_000_000,
        paidById: "p-liam",
        splitAmongIds: ["p-you", "p-maya", "p-liam"],
        category: "CI/CD",
      },
      {
        id: "c-4",
        title: "Domain & DNSSEC Protection",
        amountMicro: 15_000_000,
        paidById: "p-you",
        splitAmongIds: ["p-you", "p-maya", "p-liam"],
        category: "Infra",
      },
    ],
  },
];
