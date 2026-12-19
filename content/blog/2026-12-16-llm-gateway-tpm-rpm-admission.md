---
title: "TPM vs. RPM: How to Divide an LLM Gateway Between Teams"
description: "Build a two-limit admission policy for interactive and batch traffic. Calculate how many document jobs fit without taking the capacity reserved for live users."
date: 2026-12-16
byline: "Innocent Ncube, based in Poland"
tags: [ai, agents, api quotas, gateways, developers]
draft: false
image: ""
---

A gateway reports 34% utilisation. The support team still gets throttled every time finance starts a document run. The dashboard tracks requests per minute. The provider also limits tokens per minute, and a single finance request uses as much of that allowance as 20 support messages.

How many document jobs can you start while keeping the chat route responsive? Treat the two quotas as separate balances and reserve both before dispatch.

## 1. Find the binding limit

Assume one deployment allows 600 requests per minute (RPM) and 600,000 tokens per minute (TPM). Leave 10% of each for differences between your accounting and the provider’s enforcement. Your working limits are 540 calls and 540,000 tokens.

For this example the provider charges the prompt plus the requested output ceiling at admission. Confirm the rule for your actual deployment. Some providers split input and output limits or enforce smaller windows. The [OpenAI rate limit guide](https://platform.openai.com/docs/guides/rate-limits) describes the different units and response headers.

| Route | Input | Output reserve | Total per call |
| --- | ---: | ---: | ---: |
| Ticket classification | 400 | 200 | 600 |
| Document extraction | 10,000 | 2,000 | 12,000 |

At 600 tokens per call, ticket traffic can exhaust RPM while leaving 216,000 tokens unused. With extraction alone the token budget runs out at 45 calls. The crossover is 540,000 / 540 = 1,000 tokens per call. Watch the rolling mix around that point.

## 2. Reserve interactive capacity first

The support team needs 300 ticket calls per minute during its busiest staffed hour. Set aside 300 requests and 180,000 tokens. Finance can spend at most 240 requests and 360,000 tokens. The smaller of 240 and floor(360,000 / 12,000) is 30 document jobs per minute.

A 900-document run now takes at least 30 minutes. To finish in 20 minutes, finance needs 45 jobs per minute at 8,000 reserved tokens each. Lowering the output ceiling to zero would still leave a 10,000-token prompt. Reduce the input, move the job outside the peak or purchase more capacity.

If support uses only half its allocation, lending the balance looks attractive. A document already admitted can tie up tokens for the rest of the window. Permit borrowing only if the support owner accepts that recovery delay.

## 3. Pace starts across workers

Thirty jobs per minute suggests one dispatch every two seconds. Three workers each enforcing that rate locally would submit 90. Use one shared decision per quota scope and debit request and token balances together. If either check fails, leave both balances untouched and return the job to its queue.

With a rolling window, track when each reservation expires. With a provider that also enforces a one-second limit, add a short-window check. A full minute of credits at the top of the hour gives no guarantee that the provider will accept a burst of 30 jobs.

## Gateway checklist

- **Map the scope.** Identify which keys, models and regions share limits. Group traffic by the provider’s actual quota boundary.
- **Test both extremes.** Flood the gateway with small tickets, then switch to long documents. Confirm the recorded limiting dimension changes.
- **Bound the queue.** At 30 jobs per minute, 150 waiting jobs imply five minutes before a new job starts. Reject or reschedule work that will miss its deadline.
- **Verify the reserve.** Replay the staffed-hour peak during the batch run. Compare provider limit headers with your ledger before reducing the safety margin.
