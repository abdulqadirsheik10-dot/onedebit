# OneDebit

Two workers can sign different Solana transactions for the same saved order. OneDebit lets both finish while crediting the merchant for the purchase once. A restarted buyer can look up settlement from a public wallet address and the saved order ID, even if the merchant is offline.

**[Watch the 73-second demo](https://www.youtube.com/watch?v=X6g_Dyy9Uuw)** · **[Open the receipt checker](https://abdulqadirsheik10-dot.github.io/onedebit/)** · **[Inspect the devnet program](https://explorer.solana.com/address/5tYZusuSXshSAVEttWXVwWb4BGepsuyGS3BZ2fcmopvF?cluster=devnet)**

## Verified devnet run

On 28 November 2026, two separately signed submissions for one 7.50-token order both finalized. Worker A credited 0.00. Worker B credited 7.50. Each submission paid a 5,000-lamport transaction fee. One receipt retained a 1,544,320-lamport deposit. A second example deliberately dropped the HTTP reply, stopped the merchant, and recovered the payment from the buyer’s saved order in a new process. [Public evidence](docs/proof.json) · [Race receipt on Explorer](https://explorer.solana.com/address/HFsSDYP893cqU95FYnqhAjMXf9VLr9udqgL75pCFZ7d9?cluster=devnet) · [Deployment transaction](https://explorer.solana.com/tx/4QkWNbU2XzxoXsx1AHJvHFEUBSkafQZhWeEVgMKFU7Rmbx9RKVienztxKatXYP6PmGuTA5hgtgbu9RdR2hvNuSeC?cluster=devnet)

The narrated demonstration starts with a fresh devnet run and then opens the published example in the browser. The inspector animates the recorded transaction paths. It also provides a static view for people who prefer reduced motion. Its interface uses locally hosted Bootstrap components, Bootstrap Icons, Barlow and IBM Plex Mono. [Component sources and licenses](docs/vendor/ui/SOURCES.md). [Video run transaction records](evidence/video-run.json) · [Browser receipt](docs/media/receipt-checker.jpg)

The comparison run on a disposable local validator sent two ordinary SPL transfers with the same memo. Both credited 7.50, for a total of 15.00. [Local comparison](evidence/local-validator.json)

## Who it is for

A developer operates multiple workers that buy a fixed-price API job. The buyer persists an opaque order ID before sending payment. If the response is lost or a second worker takes the same job, the developer wants to know whether the merchant was already paid. The public x402 discussions about [timeouts](https://github.com/x402-foundation/x402/issues/831) and [seller-side idempotency](https://github.com/x402-foundation/x402/issues/452) describe the problem and existing approaches. Seller-side storage is a good fit in a single service that retains its records. OneDebit is an opt-in settlement program for parties that need independent reconciliation across retries. There is no claim of x402 facilitator compatibility, commercial adoption or customer interviews.

## How it works

1. The buyer saves one random 32-byte order ID and agrees to a destination token account, mint, base-unit price and request fingerprint. Persist the same ID across workers and restarts.
2. The [Rust program](program/src/lib.rs) derives a receipt account from the buyer and order alone. Solana serializes transactions that write that same account. For the first successful attempt, creating the receipt and transferring the quoted tokens happen atomically.
3. The program handles the same terms as already settled. A change of amount, destination, mint or request fingerprint returns conflict code 41. The receipt has no close operation.
4. The [reader](scripts/recover.mjs) independently derives the address and checks finalized state, program ownership, format and identity. An unavailable network gives an unknown result. An absent finalized receipt means the reader has not observed settlement yet.
5. A seller independently checks its expected terms before fulfillment. The [loopback merchant](scripts/merchant-flow.mjs) serves a deliberately public fictional report. Handling private report access, production key custody and exactly-once external job execution are outside this prototype.

## Reproduce

Requirements: Node.js 22+ with npm, Rust and the Solana SBF toolchain. The published build uses Agave CLI 4.4.2, cargo-build-sbf 4.5.0 and platform-tools v1.57. Use a disposable test keypair. Mainnet is outside the demo.

```sh
npm ci --ignore-scripts
cargo test --manifest-path program/Cargo.toml
cargo build-sbf --manifest-path program/Cargo.toml --sbf-out-dir build
```

Start a fresh local validator with the compiled program loaded at its published address. The key in the example belongs to the person running the local test.

```sh
solana-keygen new --no-bip39-passphrase --outfile /tmp/onedebit-local-buyer.json
solana-test-validator --bind-address 127.0.0.1 --ledger test-ledger \
  --mint "$(solana-keygen pubkey /tmp/onedebit-local-buyer.json)" \
  --bpf-program 5tYZusuSXshSAVEttWXVwWb4BGepsuyGS3BZ2fcmopvF build/onedebit.so
```

In a second terminal:

```sh
npm run proof -- http://127.0.0.1:8899 /tmp/onedebit-local-buyer.json local-proof.json
```

The proof creates its own test mint and accounts. It runs simultaneous signed retries, reuses an order with a different amount, sends a genuinely new order, checks rollback after insufficient funds, and drops a real HTTP reply. A fresh process reads the saved order while the merchant is stopped. On a disposable local ledger it also runs two ordinary token transfers as a comparison. To reproduce on devnet, use a funded devnet-only payer, the devnet RPC URL and a fresh output filename.

## Costs and limits

The buyer needs test SOL for transaction fees and the receipt's 176-byte storage deposit. Retrying can incur a second network fee even when it transfers zero merchant tokens. The current design retains a receipt per order. It is aimed at occasional, higher-value jobs. A buyer who assigns a new order ID or pays through another route creates a different payment. The buyer keypair and mint authority never ship with the public app.

## Hackathon authorship

OneDebit was built during the November 2026 Dev3pack hackathon with Codex assistance. The Rust program, client, recovery flow, transaction proof and public checker are project-specific. Solana SDKs and SPL Token supply the underlying primitives. NoahAI was not used. All balances and report data are test fixtures.

[MIT License](LICENSE)
