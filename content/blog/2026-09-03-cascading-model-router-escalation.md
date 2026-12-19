---
title: "Cascading Model Routers: How Much Traffic Can the Small Model Keep?"
description: "Route 80% of easy cases to a cheaper model, then check the expensive mistakes, slow escalations and worst customer queues before expanding coverage."
date: 2026-09-03
byline: "Innocent Ncube, based in Poland"
tags: [ai, agents, routing, evaluation, developers]
draft: false
image: ""
---

A classifier marks a password reset as easy. The small model drafts a useful reply. On another ticket the same classifier misses a sentence about a disputed payment. Both answers sound confident. Only one should go out without review.

The policy you need is a decision about when to accept the first answer. A target like “send 80% to the cheap model” leaves out the cost of deciding which answers to keep.

## 1. Separate easy-case coverage from total traffic

Take 10,000 labelled support requests. Reviewers mark 8,000 as routine and 2,000 as complex. For this example the small model attempts every request. A gate inspects the request, the proposed answer and available account evidence. Everything it rejects goes to the larger model.

Suppose a held-out replay gives these counts. A failure means a reviewer would have to correct the accepted small-model reply.

| Gate | Routine kept | Complex kept | Failures among kept |
| --- | ---: | ---: | ---: |
| Strict | 6,000 | 20 | 32 |
| Middle | 6,400 | 50 | 53 |
| Loose | 6,800 | 180 | 139 |

The middle gate keeps 80% of easy cases and 64.5% of all cases. Its accepted error rate is 53 / 6,450 = 0.82%. The loose gate gets to 85% of easy cases at a 1.99% accepted error rate. A 1% ceiling rules it out even before you inspect individual failures.

## 2. Check quality where traffic is thin

A percentile needs an ordered measurement. For binary pass or fail outcomes, define the tail over groups. For example, compute the correction rate for each of 100 customer queues with enough reviewed answers, then sort the rates from best to worst. The nearest-rank p95 is the 95th value.

If that queue needs 9 corrections in 200 accepted replies, its rate is 4.5%. A 3% queue-level limit blocks the middle gate despite the good pooled figure. Report the worst queues too. Investigate sparse queues separately and keep them on the larger model until you have evidence.

Compare the same cases against the large-only baseline. The escalated cases are unusually difficult, so applying the large model’s average error rate to them can understate actual failures.

## 3. Price both calls on the slow path

Assume the first pass plus the gate costs $0.002 and the large call costs $0.012. At the middle setting you pay $20 for all first passes and $42.60 for 3,550 escalations. That saves $57.40 against $120 large-only.

Now give the first pass 350 ms and the second 1,100 ms. With serial execution, 35.5% of requests take at least 1,450 ms under these fixed timings. A 1,200 ms p95 target is already out of reach. Send recognisably complex cases directly to the large model and replay the revised path.

## Routing checklist

- **Set exclusions.** Route payment disputes and irreversible actions directly to review. A confidence score cannot waive a policy requirement.
- **Freeze the gate.** Tune on one time window and test on the next. Include new customers, language changes and missing account data.
- **Count final outcomes.** Include errors after escalation and the labour spent correcting answers. Check whether the savings cover the incremental corrections.
- **Roll back by queue.** Keep a switch for each customer group. Start with the strict gate and expand only where both the quality and latency limits hold.
