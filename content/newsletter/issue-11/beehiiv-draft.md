# Friday Signal Briefing · Signal Tech — Issue #11

**Subject line:** Why a 29% Utilization Miss Erases the Dedicated GPU Win Band
**Subtitle:** And why hybrid baseline + p95 TTFT spillover beats buying a second replica.
**Preview text:** The capacity assumption that erases the single-replica GPU saving, plus three production signals and vLLM's benchmark CLI.
**A/B subject variant A:** One 29% miss erases the GPU win band
**A/B subject variant B:** Don't buy GPU replica #2: spill instead
**Scheduled send:** Wednesday, Dec 23, 2026 — 08:30 CET / 02:30 EST
**From:** Innocent Ncube, Signal Tech

---

Early holiday edition — sending Wednesday, Dec 23 instead of Christmas Day.

## The Core Engineering Breakdown: Why a 29% utilization miss erases the GPU win band

*In short: At a 65% utilization planning assumption, a 29% throughput miss pushes the break-even crossover out of reach and the single-replica GPU saving disappears.*

A support assistant that sends 1,000 input tokens and generates 300 output tokens per request costs **$0.000195 per request** on a hosted 8B API at $0.15 per million input and output tokens. One always-on L40S pod at $1.09 per hour × 720 hours costs **$784.80 per month**.

- Hosted 8B API (1,000 in / 300 out): **$0.000195 per request**
- L40S pod ($1.09/hr × 720 hr): **$784.80 per month**
- First break-even: **134,154 requests per day** ($784.8009 API vs. $784.80 for one replica)
- Capacity gate at 65% effective utilization: **~188,070 requests per day** (maximum gross saving **~$315.41 per month**)
- Second-replica cliff at 190,000 requests per day: **$1,111.50** on the API vs. **$1,569.60** for two replicas

The first whole request count where one replica is cheaper is `floor(784.80 / (30 × 0.000195)) + 1 = 134,154 requests per day`. At the 65% capacity ceiling, the hosted API bill is about $1,100.21 against $784.80 for the pod, a maximum gross saving of roughly $315.41 per month before storage, egress and operations. At 190,000 requests per day, the same workload needs two replicas, so the hosted API wins again.

**The sensitivity trap:** The published API and GPU prices are firm inputs, but the 188,070 requests per day capacity at 65% effective utilization is a planning assumption. If real sustained throughput lands about 29% lower, at **~134,000 requests per day**, the first break-even crossover becomes unreachable and the single-replica dedicated GPU win band disappears completely.

**The production pattern:** Run a hybrid baseline on the dedicated pod and spill overflow to a per-token API instead of buying replica #2. Trigger spill on **waiting-request queue depth plus p95 TTFT**, not a static concurrency cap: a fixed cap trips too early on short prompts and too late on long contexts that saturate the KV cache. Use a brief cooldown or hysteresis window so traffic does not flap between backends, and watch prefix-cache locality when requests leave the baseline pod, because a cold prefix on the spillover path can erase the saving.

[Open the 150,000 req/day scenario in Signal Engine](https://signaltechnews.com/engine?workload=chat&reqs=150000&in=1000&out=300&tier=small&privacy=cloud&utm_source=friday-signal&utm_medium=email&utm_campaign=issue-11) · [Read the full break-even guide](https://signaltechnews.com/blog/hosted-llm-apis-vs-dedicated-gpus?utm_source=friday-signal&utm_medium=email&utm_campaign=issue-11)

## Three Production Signals

*In short: Google's proposed $1B settlement follows a Gemini rollout to under-13 users that bypassed parental consent.*

**Google coughs up $1B payout after switching Gemini on for kids.** FTC says under-13 rollout bypassed parental consent as proposed settlement promises chatbot-free Search option. [The Register](https://www.theregister.com/legal/2026/12/17/google-coughs-up-1b-payout-after-switching-gemini-on-for-kids/5317278)

**What breaks in production:** Age gates and parental-consent checks fail when a model is enabled across a consumer surface without per-account enforcement. **Cost impact:** The proposed settlement is $1B, which can dwarf any inference savings from a broad rollout.

*In short: Anthropic's AI tools are cutting corporate IT services budgets, with Zip data showing a 36% median spend reduction in the past year.*

**How Anthropic is Eating IT Services and Niche AI Apps.** Anthropic's AI tools are cutting corporate IT services budgets, with Zip data showing a 36% median spend reduction in the past year. [The Information](https://www.theinformation.com/articles/anthropic-eating-services-niche-ai-apps)

**What breaks in production:** Seat-based service work and manual ticket triage get replaced by agents, so teams must track cost per completed task and keep a human review path. **Cost impact:** Zip's data shows a 36% median reduction in IT services spend over the past year; that saving moves into tokens, tooling and engineering time.

*In short: The new PHP releases address 15 vulnerabilities, with a top CVSS score of 9.3, and PHP 8.2 support ends in December.*

**Security Updates for All Five PHP Branches From 8.2 to 8.6 Fix Five Critical Vulnerabilities.** The new PHP releases address 15 vulnerabilities, with a top CVSS score of 9.3. The fixes cover memory corruption in the JIT compiler and Apache module, as well as critical character-encoding issues. Official PHP 8.2 support ends December 31, 2026. [Joho no Todai](https://joho-todai.com/en/php-8-2-8-6-security-update-5-vulnerabilities/)

**What breaks in production:** Unpatched PHP 8.2–8.6 services remain exposed to 15 flaws, including memory corruption in the JIT compiler and Apache module with a top CVSS score of 9.3. **Cost impact:** Emergency patching and regression testing hit the current sprint, and PHP 8.2's December end of support turns deferred work into a forced migration.

## Tool of the Week: vLLM benchmark CLI

*In short: vLLM's benchmark CLI measures prompt and generation throughput on your own hardware before you trust a capacity estimate.*

The vLLM benchmark CLI ships with vLLM and replays workloads against your serving endpoint, so you can measure real tokens per second at the context lengths and arrival pattern your support assistant sees. Run it at your target concurrency and p95 TTFT, then plug the measured sustained rate back into the break-even sheet instead of relying on the 65% planning assumption. [vLLM benchmark documentation](https://docs.vllm.ai/en/latest/benchmarking/cli/)

That's issue #11! What did you make of it? **Just hit reply**: I read every message, and I'd love to know what you want more (or less) of.

Saved you some scrolling? **Forward it to a friend** who'd enjoy it.

**Share Signal Tech:** [signaltechnews.com](https://signaltechnews.com/?utm_source=friday-signal&utm_medium=email&utm_campaign=issue-11)

Until next Wednesday,
**Innocent Ncube**, curator of Signal Tech

The tech that matters, minus the noise.
