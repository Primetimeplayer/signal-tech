---
title: "Hosted LLM APIs vs. Renting Dedicated GPUs: Where the Break-Even Line Actually Sits"
description: "Calculate when a dedicated GPU can beat pay-per-token inference, then test how traffic bursts, spare capacity, caching and output quality move the line."
date: 2026-12-02
byline: "Innocent Ncube, based in Poland"
tags: [ai, chips, developers]
draft: false
image: ""
---

A support assistant that sends 1,000 input tokens and generates 300 output tokens per request can cross from pay-per-token pricing to a cheaper dedicated GPU at **134,154 requests per day**. At 190,000 requests per day, the same GPU configuration needs a second replica and the hosted API becomes cheaper again. Both estimates depend on how much useful work one replica can handle.

Start with one route and a representative day of traffic. Enter its request count and token mix in [Signal Engine](/engine), then use the estimates to choose which deployments to benchmark.

## 1. Work out the cost of a request and a replica

For the API, multiply input and output tokens separately by their respective rates per million. Sum those amounts to get the cost per request. Use a standard uncached price for the first pass, then rerun the model with the cache hits, retries and routing mix you actually observe. Include billed reasoning tokens where the provider reports them.

For a dedicated replica, multiply the hourly GPU rate by the GPUs in each replica and the hours you keep it running. A 30-day month has 720 hours. If two GPUs are needed to fit the model and its working memory, both are on the bill whenever the replica runs. Add a second replica when the first can no longer serve the workload within its latency and error targets.

With that setup, the first whole daily request count at which the rented GPU is cheaper is `floor(monthly replica cost / (30 × API cost per request)) + 1`. Use the result only if a replica can sustain that many requests a day. Repeat the check with the capacity and cost of any spare replicas you plan to carry.

## 2. Run the numbers for a support assistant

This example uses 2 December 2026 reference prices in USD. Mistral lists Ministral 3 8B at $0.15 per million input tokens and $0.15 per million output tokens. Runpod lists an L40S Secure Cloud Pod at $1.09 per GPU-hour. That puts the API at **$0.000195 per request** and the always-on GPU at **$784.80 per month**. The rental estimate assumes a representative small open-weight model. Use the same weights and revision where possible when you measure both deployments. [Mistral API pricing](https://docs.mistral.ai/inference/pricing) · [Runpod GPU pricing](https://www.runpod.io/pricing)

The Engine planning assumption for this GPU is 9,000 input tokens per second for prompt processing and 1,600 output tokens per second for generation. At 65% effective utilisation, the capacity estimate is about 188,070 requests per day. Those are aggregate planning rates for a warm serving replica with continuous batching. Actual capacity depends on the runtime, precision, context lengths and arrival pattern.

| Requests per day | Monthly tokens | Hosted API | L40S rental |
| --- | --- | --- | --- |
| 100,000 | 3.90 billion | $585.00 | $784.80 for one replica |
| 134,154 | 5,232,006,000 | $784.8009 | $784.80 for one replica |
| 150,000 | 5.85 billion | $877.50 | $784.80 for one replica |
| 190,000 | 7.41 billion | $1,111.50 | $1,569.60 for two replicas |

Unlike the published API and GPU prices, the **188,070 requests per day** capacity at 65% effective utilisation is a planning assumption. If real sustained throughput lands about 29% lower (**~134,000 requests per day**), the first break-even crossover becomes unreachable and the single-replica dedicated GPU win band disappears completely.

Extra digits show which bill is lower at the first whole request count. At 150,000 requests per day, the gross saving is $92.70 per month before storage, egress, additional headroom or operations. A single always-on spare would erase it. [Open this workload in Signal Engine](/engine?workload=chat&reqs=150000&in=1000&out=300&tier=small&privacy=cloud)

## 3. Price the levers on both sides

| If the workload changes | Check on the hosted API | Check on the GPU rental |
| --- | --- | --- |
| Requests share a long prefix | Use billed cache reads, writes and misses to calculate an effective rate. | Test prefix reuse alongside cold prompts and concurrent sessions. Check how much memory the cache occupies. |
| Traffic has short, sharp peaks | Check throughput limits, throttling and retry behaviour in the busiest window. | Replay the same peaks. Compare extra always-on replicas with GPU workers that start on demand, including billed startup and warm time. |
| A job can finish later | Check batch pricing, the completion window and how failed requests are retried. | Test larger batches against the job deadline. Price any replicas that need to stay warm between jobs. |
| Outputs get longer | Recalculate with the actual output mix and any reasoning charges. | Measure generation capacity and end-to-end latency as responses get longer. Recheck how many replicas the busy hour needs. |

Set gates for output quality, time to first token, end-to-end latency and stream errors. Replay the same sanitised requests and arrival pattern on both candidates, then divide the full bill by the requests that met those gates. Use your peak window and a restart under load to set the required capacity. A tokens-per-second reading from one stream gives you limited evidence about a busy replica. [vLLM benchmark documentation](https://docs.vllm.ai/en/latest/benchmarking/cli/) · [Inference engine decision framework](/blog/inference-engine-decision-framework)

## Decision checklist

- Record average and long-tail token counts, peak concurrency and the required region for one workload.
- Price the observed API bill, the GPUs per replica, idle time, spare capacity and the work of running the service.
- Verify model quality and serving behaviour on both paths before comparing cost per successful request.
- Find the crossover and check which side wins after the next replica is added.
- Rehearse switching backends before depending on an alternate provider or accelerator. [GPU and TPU portability checklist](/blog/ai-accelerator-portability-checklist) · [AI API rewrite verification](/blog/ai-api-rewrite-parity-checklist)

Keep the assumptions, measured rates and rollback conditions together in the decision record. The benchmark worksheets and architecture templates are available in the [AI Engineering Decision Toolkit](/toolkit).
