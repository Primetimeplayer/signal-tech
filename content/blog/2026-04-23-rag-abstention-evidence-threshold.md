---
title: "When Should a RAG Assistant Say It Cannot Answer?"
description: "Choose an evidence threshold using the cost of a wrong answer and a handoff. Measure coverage, false answers and the cases hidden by a good average."
date: 2026-04-23
byline: "Innocent Ncube, based in Poland"
tags: [ai, rag, evidence, calibration, developers]
draft: false
image: ""
---

A support bot can always find a cancellation policy. The hard question is whether it found the policy that applies to this customer’s plan on the date they signed. The nearest page might be accurate, current and completely irrelevant to a grandfathered contract.

Give the system three possible actions. It can answer from evidence, ask for a missing fact or pass the case to a person. Each action needs its own success measure.

## 1. Label the evidence before scoring the answer

Take 1,000 representative questions and freeze the document revisions available at the time of each question. Have reviewers mark which source and passage would justify an answer. Include cases where the right outcome is “no applicable policy”.

Separate missing customer details from missing documentation. If the customer can supply a plan name, a clarification may resolve the case. Asking for a plan name again will achieve nothing when the contract itself is absent.

For the worked example, assume all useful clarifications have already been collected. A verifier scores how well the evidence supports the proposed answer. The score orders candidates. A score of 0.8 carries no promise of an 80% chance of being right.

## 2. Price three cutoffs on the same questions

Suppose a handoff costs $4 and a wrong automated answer costs $80 including follow-up work. Correct automated answers have negligible incremental cost here. Charge every answered question with unsupported material as a failure, even if the answer happens to be true.

| Minimum score | Answered | Wrong | Handed off | Total loss |
| --- | ---: | ---: | ---: | ---: |
| 0.60 | 900 | 45 | 100 | $4,000 |
| 0.75 | 780 | 12 | 220 | $1,840 |
| 0.90 | 600 | 3 | 400 | $1,840 |

The last two rows tie. Moving from 0.90 to 0.75 saves 180 handoffs worth $720 and adds nine errors worth $720. That band has a 5% error rate, exactly the break-even point of $4 / $80.

Now apply a separate reliability requirement. If fewer than 1% of automated answers may be wrong, the middle row fails at 12 / 780 = 1.54%. The strict row comes in at 0.5%, with only three observed failures. Its approximate 95% Wilson upper bound is 1.46%. Collect more evidence before treating the sample result as a guarantee.

## 3. Test what changes the decision

If a refund mistake costs $400, the economic limit falls to 1%. A documentation lookup with a $20 correction cost can tolerate a higher error rate on cost grounds. Set explicit policy limits for each route before optimising coverage.

Some evidence should fail regardless of score. A policy from the wrong jurisdiction or a page published after the requested effective date cannot authorise the answer. Check those fields before invoking the verifier. Save the reason for each refusal so the documentation team can distinguish missing pages from a scoring problem.

## Rollout checklist

- **Hold out a later week.** Choose the threshold on the earlier sample and freeze it. Recheck after a corpus or verifier change.
- **Inspect both denominators.** Report errors per automated answer and the fraction of all questions answered. A bot can improve the first number by refusing almost everything.
- **Audit the boundary.** Sample accepted and rejected cases just either side of the cutoff. Look for an entire product family missing from the evidence.
- **Check staffing.** The strict policy sends 400 cases per thousand to a person. Confirm the queue can absorb them before switching traffic.
