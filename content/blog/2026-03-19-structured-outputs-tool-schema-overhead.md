---
title: "How Much Do Tool Schemas Add to an API Call?"
description: "Measure the input cost of a large tool catalogue, separate grammar setup from decoding time and set a minimum recall target for tool selection."
date: 2026-03-19
byline: "Innocent Ncube, based in Poland"
tags: [ai, agents, structured outputs, tools, developers]
draft: false
image: ""
---

The support assistant needs an order number and a delivery date. Before it can ask for either, it receives the definitions of 32 tools, including several for invoicing and inventory. The customer typed nine words. The request meter says several thousand tokens.

A schema has two separate costs. The model may have to read it on each call. The serving system may also have to prepare a grammar and enforce it while generating arguments. Reducing one cost can make the other worse.

## 1. Measure the billable difference

Send a fixed conversation to a test endpoint with tool execution disabled. Record input usage with no tools, then with the full catalogue. Keep system instructions, output format and model version identical. Use provider-reported usage because a local count of the JSON misses wrappers the service adds.

Suppose the base request is 1,180 tokens. Adding 32 definitions raises it to 6,300. The catalogue costs 5,120 tokens, or 160 per tool on average. A route-specific set of five brings the total down to 1,980.

| Configuration | Added tokens per call | Added tokens per 100,000 calls |
| --- | ---: | ---: |
| Full catalogue | 5,120 | 512 million |
| Five selected tools | 800 | 80 million |
| Five tools plus a 250-token selector input | 1,050 | 105 million |

At an illustrative $2 per million uncached input tokens, the five-tool version saves $864 per 100,000 calls. A separate selector at the same input rate consumes $50 of that saving before its output or hosting cost. Check cached and uncached usage separately if your provider discounts a stable prefix.

## 2. Split the latency measurement in two

Take a 60-token argument object. Suppose unconstrained generation takes 12 ms per token and constrained generation takes 14 ms. At equal length the decoding premium is 120 ms. A first-use grammar setup of 180 ms brings the cold premium to 300 ms.

If 8% of requests encounter a cold grammar, the average premium is 134.4 ms. That average hides a cold path large enough to reach the slowest 5%. Compare cold and repeat requests with the same schema identity. Record first-token time and completion time separately.

Building a unique schema for each customer can turn every request into a first use. Put customer-specific choices in request data where possible. Keep a small number of stable schemas per task and measure whether the provider reuses them. Check the [Structured Outputs documentation](https://platform.openai.com/docs/guides/structured-outputs) for supported schema features.

## 3. Put a price on a missing tool

The smaller set saves $0.00864 per call before selection costs. If a missing tool sends a case to a human at $3, the affordable increase in escalations is 0.00864 / 3 = 0.288 percentage points. On 10,000 calls, 29 extra escalations erase the saving.

Inspect the costly misses. A short description that drops the difference between dispatch date and delivery date may still produce perfectly formed arguments. Check the intended operation and values against the expected result.

## Schema review checklist

- **Inventory.** Record the incremental input tokens for each definition. Remove repeated examples and fields the application supplies itself.
- **Selection.** Replay ambiguous requests that need two departments. Count whether every required tool appears in the shortlist.
- **Constraint cost.** Compare first and repeat calls with a fixed output length. Include refusals and incomplete responses in the outcome totals.
- **Rollout.** Start with a read-only route. Restore the broader catalogue if escalation cost exceeds the measured saving or a required operation disappears.
