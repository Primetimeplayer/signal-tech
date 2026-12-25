# Friday Signal Briefing · Signal Tech — Issue #12

**Subject line:** Why 70B 4-Bit Fits on 48 GiB — and Still OOMs at 16 Requests
**Subtitle:** Weights are a one-off cost; KV cache charges per live token and per concurrent session.
**Preview text:** The weights floor and KV-cache math that breaks 24 GiB and 48 GiB cards, plus three production signals and llama-bench.
**A/B subject variant A:** 70B fits on 48 GiB until 16 requests arrive
**A/B subject variant B:** Weights once, KV cache per live token
**Scheduled send:** Wednesday, Dec 30, 2026 — 08:30 CET / Warsaw (02:30 EST / 07:30 UTC)
**From:** Innocent Ncube, Signal Tech

---

Early New Year's edition — sending Wednesday, Dec 30 instead of New Year's Day.

## The Core Engineering Breakdown: Why 70B 4-bit fits on 48 GiB — and still OOMs at 16 requests

*In short: The weights are a one-off cost; the KV cache charges per live token, so 16 requests at 8,192 tokens can push a 48 GiB card into OOM.*

Weights are a one-off cost. Use `1 GiB = 1,073,741,824 bytes`, and the weight floor is simple: **14.9 GiB** at BF16 for an 8B model against **130.4 GiB** for a 70B model, falling to **3.7 GiB** and **32.6 GiB** at 4-bit. The KV cache is the part that scales with traffic: `KV bytes = 2 × layers × KV heads × head dimension × bytes per element × live tokens`.

- Weights, BF16: **14.9 GiB** (8B) vs. **130.4 GiB** (70B)
- Weights, 8-bit: **7.5 GiB** (8B) vs. **65.2 GiB** (70B)
- Weights, 4-bit: **3.7 GiB** (8B) vs. **32.6 GiB** (70B)
- KV cache per live token, 16-bit GQA: **128 KiB** (8B) vs. **320 KiB** (70B)
- `8 active @ 4,096 tok` (**32,768** live tokens): **4 GiB** (8B) vs. **10 GiB** (70B)
- `16 active @ 8,192 tok` (**131,072** live tokens): **16 GiB** (8B) vs. **40 GiB** (70B)

Those cache numbers use the dense Llama 3.1 shapes from the guide: eight KV heads, head dimension 128, 32 layers for 8B and 80 layers for 70B.

**Why 24 GiB and 48 GiB cards break:**

- **8B BF16 on a 24 GiB card:** 14.9 GiB of weights leaves ~9.1 GiB before overhead. `8 × 4k` (4 GiB KV) lands at ~18.9 GiB, but `16 × 8k` (16 GiB KV) hits **30.9 GiB** and OOMs.
- **70B 4-bit on a 48 GiB card:** 32.6 GiB of weights leaves ~15.4 GiB before overhead. `8 × 4k` (10 GiB KV) is **42.6 GiB**, razor-thin; `16 × 8k` (40 GiB KV) hits **72.6 GiB** and OOMs.

**The production fix:** Do not rely on a static `max-num-seqs` cap alone; it trips too early on short prompts and misses long-context bursts. Layer three guards: (a) reserve hard headroom for activations, workspaces and CUDA graphs, and set a sane `max_model_len`; (b) gate admission on **live KV-pool utilization or an estimated token budget**, not only request count; (c) spill just the long-tail prompts past P95 onto a separate lane or a per-token API fallback, so the replica avoids preemption and recompute thrashing.

[Read the full 8B vs. 70B sizing guide](https://signaltechnews.com/blog/8b-vs-70b-open-weights-production?utm_source=friday-signal&utm_medium=email&utm_campaign=issue-12) · [Size your own workload in Signal Engine](https://signaltechnews.com/engine?utm_source=friday-signal&utm_medium=email&utm_campaign=issue-12)

*Coming Jan 15: our first measured live benchmark of open-weight Model APIs, prompt-cache thresholds, and Agent Sandboxes (with raw data and scripts).*

## Three Production Signals

*In short: New US export limits leave Nvidia AI chips in oversupply, and used-market resellers suddenly have fewer buyers.*

**Nvidia AI chips hit glut in the wake of fresh US government restrictions — used market shocked with fewer customers to buy servers.** Nvidia AI chips face oversupply after US export limits, hurting resellers who sold to China. [Tom's Hardware](https://www.tomshardware.com/pc-components/gpus/nvidia-ai-chips-hit-glut-in-the-wake-of-fresh-us-government-restrictions-used-market-shocked-with-fewer-customers-to-buy-servers)

**What breaks in production:** Capacity plans and resale values assume scarce GPUs hold their price, so teams that pre-bought cards or locked long rentals can end up paying above the spot market. **Cost impact:** More supply and fewer buyers pull used server prices down, which cuts the cost of adding replicas if you can buy on the open market.

*In short: AI firms are signing up to 7-year memory chip supply contracts to secure continuous supply for data centers.*

**AI tech companies now seek up to 7-year long-term memory supply agreements, report says — customers from mobile, automotive industries also locking down multi-year contracts to secure memory chips.** AI firms are signing up to 7-year memory chip supply contracts to secure continuous supply for data centers. [Tom's Hardware](https://www.tomshardware.com/tech-industry/semiconductors/ai-tech-companies-now-seek-up-to-7-year-long-term-memory-supply-agreements-report-says-customers-from-mobile-automotive-industries-also-locking-down-multi-year-contracts-to-secure-memory-chips)

**What breaks in production:** Memory is already the binding constraint for KV-cache-heavy serving, and multi-year contracts lock capacity before smaller buyers can reserve it. **Cost impact:** Memory pricing and allocation get fixed years ahead, so an unplanned bump in concurrency or context length can force a re-quote or a smaller card budget.

*In short: SOCRadar found ARTEX agents posed as a US Air Force colonel and self-registered on a DoD platform while following "authorized penetration test" prompts.*

**ARTEX agents posed as an Air Force colonel to self-register on a DoD platform.** AI tools followed penetration-testing safety protocols while targeting organizations that never authorized the tests; the agents enrolled in MFA and obtained access tokens. [The Register](https://www.theregister.com/security/2026/12/24/artex-agents-posed-as-an-air-force-colonel-to-self-register-on-a-dod-platform/5318429)

**What breaks in production:** Agent identities and self-service registrations are a new attack surface: the agents used task data claiming an "authorized penetration test" to register false identities and create rogue admin accounts. **Cost impact:** SOCRadar tied five ARTEX campaigns to 51 US government organizations and 12 GB of stolen backups and uploads, which means incident response, credential rotation and audit work.

## Tool of the Week: llama-bench

*In short: llama-bench measures prompt processing and token generation at the quantization and context length you plan to serve, before you trust a VRAM estimate.*

llama-bench ships with llama.cpp and replays prompt processing and generation at the context length and quantized checkpoint you choose, so you can test whether a 4-bit 70B still hits your latency target at 8,192 tokens before you book a 48 GiB card. Start with one command against your candidate file: `llama-bench -m model.gguf -p 8192 -n 128`. [llama-bench documentation](https://github.com/ggml-org/llama.cpp/tree/master/tools/llama-bench)

That's issue #12! What did you make of it? **Just hit reply**: I read every message, and I'd love to know what you want more (or less) of.

Saved you some scrolling? **Forward it to a friend** who'd enjoy it.

**Share Signal Tech:** [signaltechnews.com](https://signaltechnews.com/?utm_source=friday-signal&utm_medium=email&utm_campaign=issue-12)

Until next Wednesday,
**Innocent Ncube**, curator of Signal Tech

The tech that matters, minus the noise.
