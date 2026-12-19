---
title: "Continuous Batching in vLLM: Fit Prefill Between Streaming Tokens"
description: "Turn a 600 ms first-token target and a 45 ms streaming gap into a prefill budget, a queue limit and a load test for long prompts."
date: 2026-08-18
byline: "Innocent Ncube, based in Poland"
tags: [ai, inference, vllm, scheduling, developers]
draft: false
image: ""
---

A 12,000-token document lands while 32 people are reading live replies. Processing the whole document at once makes those replies pause. Slicing it into tiny pieces keeps the streams moving, but the new reader waits too long for the first word.

Time to first token (TTFT) measures the wait from request arrival to the first token a client receives. Inter-token latency (ITL) measures the gaps after that. You need both clocks to choose a chunk size.

## 1. Find the largest safe prefill chunk

Use a replay with fixed output lengths and 32 active decodes. Assume each stream gets one token per iteration. Set a p95 ITL target of 45 ms and reserve 5 ms for delivery variation. That leaves a planning limit of 40 ms per scheduler iteration.

Here is an illustrative sweep. Each row adds fresh prompt tokens alongside the same decodes.

| Prefill tokens per iteration | Total scheduled tokens | p95 iteration |
| --- | ---: | ---: |
| 256 | 288 | 23 ms |
| 512 | 544 | 31 ms |
| 1,024 | 1,056 | 48 ms |

Start with 544 for `max_num_batched_tokens` on this workload. With chunked prefill enabled, vLLM can use the space left after scheduling decodes for prompt work. The budget covers the whole iteration. If 64 decodes run, the same setting leaves at most 480 prompt tokens. Check your version’s [scheduler settings](https://docs.vllm.ai/en/stable/configuration/optimization/) before applying the numbers.

## 2. Work backwards from the first-token deadline

Give a 4,096-token interactive request 600 ms. Reserve 80 ms for ingress, tokenisation and delivery, plus one 31 ms step for first-token work. Eight chunks at 31 ms consume another 248 ms. The queue allowance is 600 − 80 − 31 − 248 = 241 ms.

Seven full iterations ahead cost 217 ms. Eight cost 248 ms. At 512 prompt tokens per iteration you can afford roughly 3,584 queued prompt tokens ahead of this request, assuming it gets the remaining prefill capacity once admitted.

A request-count cap of seven is dangerous. Seven 2,000-token prompts mean 14,000 tokens of work. Track pending uncached prompt tokens at the gateway and include unfinished chunks already in the scheduler. Use a separate cap on running sequences to protect the cache.

## 3. Give long documents a different deadline

Even with an empty queue, the 12,000-token document needs 24 chunks. At the planning rate that is 744 ms before overhead. Rejecting more interactive arrivals cannot make this document meet 600 ms.

Offer a background route, or return an explicit limit before accepting the upload. If the route allows prefix reuse, make the admission estimate conservative on a cold replica. A cache hit on yesterday’s host buys no time here.

## Load-test checklist

- **Replay arrivals.** Inject a long document every ten seconds during a burst of short requests. Include a cold-cache run and a sustained run.
- **Measure from the client.** Record arrival, first token, each subsequent token and completion. Summing stage percentiles gives a planning envelope, never a measured p95.
- **Watch fairness.** Plot the oldest waiting prompt alongside running sequences and cache preemptions. A healthy median can hide a document that never gets scheduled.
- **Release one change.** Keep the smallest budget that meets both client targets at peak load. Revert if either p95 crosses its limit in two consecutive five-minute windows.
