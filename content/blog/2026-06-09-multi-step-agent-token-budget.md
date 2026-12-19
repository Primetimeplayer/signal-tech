---
title: "How a Six-Step Agent Spends 50,000 Tokens"
description: "Trace the same tool output through six model calls and put a hard spend limit in front of the next call, including parallel branches."
date: 2026-06-09
byline: "Innocent Ncube, based in Poland"
tags: [ai, agents, token budgets, orchestration, developers]
draft: false
image: ""
---

An agent reads a ticket, looks up the account, pulls events, checks a policy, drafts a reply and reviews it. The final answer contains 180 tokens. Finance sees a charge for more than 50,000. Which part of the trace should you shorten?

Look at the first event dump. Anything the agent keeps near the start of the transcript can appear on almost every subsequent invoice.

## 1. Reconstruct the ledger from the trace

Suppose every call includes a 2,000-token base of instructions, tool definitions and ticket details. Each completed step adds 500 model tokens and a 2,000-token tool result to the next request. The last call produces 500 tokens including the short customer reply and internal fields. Assume no discounts.

| Call | Input | Output | Running total |
| --- | ---: | ---: | ---: |
| 1 | 2,000 | 500 | 2,500 |
| 2 | 4,500 | 500 | 7,500 |
| 3 | 7,000 | 500 | 15,000 |
| 4 | 9,500 | 500 | 25,000 |
| 5 | 12,000 | 500 | 37,500 |
| 6 | 14,500 | 500 | 52,500 |

The six base prompts cost 12,000 tokens. The five retained additions contribute 2,500 × (5 + 4 + 3 + 2 + 1) = 37,500 input tokens. Add 3,000 output tokens. A 16,000-token context window fits each individual request, yet the run consumes more than three windows in aggregate.

## 2. Cut the result that travels furthest

Replace the first 2,000-token lookup with 300 tokens of selected fields and a reference to the original. You avoid 1,700 tokens on each of five later calls, saving 8,500. Making the same cut to the fifth result saves only 1,700.

Keep the record ID, version, units and any exception that changes the decision. Have the tool return an explicit missing value for unavailable fields. If the agent has to fetch the full record again, include that extra turn in the comparison.

At $3 per million input tokens and $12 per million output tokens the original run costs $0.1845. The first cut saves $0.0255, taking the run to $0.159. A $0.16 cap now leaves one tenth of a cent for surprises.

## 3. Reserve the next call before sending it

After five original calls you have paid for 35,000 input and 2,500 output tokens, or $0.135. Call six needs another $0.0435 for input alone. The gateway should decline it before sending the transcript.

For each proposed call reserve the counted input at the highest applicable rate plus the enforced output ceiling. Include separately billed reasoning, search and tool charges. If a variable charge has no enforceable ceiling, the agent cannot promise a hard cap on that route.

Use an atomic reservation against a run ID. Two parallel branches seeing $0.025 left can each decide a $0.02 call fits. Only one reservation should succeed. Reconcile against the provider receipt and hold uncertain charges until the ledger catches up.

## Stop-condition checklist

- **Reserve an ending.** Set aside a final-response allowance before starting optional research. Provide a deterministic handoff if even that allowance runs out.
- **Limit work.** Cap model calls, tool calls and elapsed time independently. Stop a repeated lookup with identical arguments and unchanged evidence.
- **Test contention.** Run two workers against the last few cents and interrupt one after dispatch. Confirm a restart cannot spend the reservation again.
- **Review weekly.** Sort runs by dollars per resolved ticket. Label the earliest large result in each expensive trace before trimming the final answer.
