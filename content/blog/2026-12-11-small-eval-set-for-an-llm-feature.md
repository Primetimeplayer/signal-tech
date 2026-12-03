---
title: "How to Build a Small Eval Set for an LLM Feature Before You Ship It"
description: "Build a small, repeatable eval set with measurable criteria, realistic and held-out cases, dependable graders and a release threshold your team agrees on."
date: 2026-12-11
byline: "Innocent Ncube, based in Poland"
tags: [ai, evals, testing, developers]
draft: false
image: ""
---

Your support feature reads a ticket, suggests a queue and cites the policy behind its choice. A prompt edit makes the explanations sound better. It also starts sending ambiguous billing tickets to the refunds queue. The release review saw only tickets with obvious answers.

Spend an afternoon on one route and write down what a passing answer looks like. Build a repeatable set of cases, agree how to grade them and use the same release gate when you change the prompt, model or settings.

## 1. Write down what success means

Define the feature’s contract before editing the prompt. Turn each part into a check you can run or a question a reviewer can answer. For the ticket router, a pass could require an allowed queue, the expected queue for that ticket and a citation that supports the explanation. If the ticket lacks the needed detail, the expected result could be a request for clarification. Anthropic’s guide starts with specific, measurable criteria and gives examples of task fidelity, consistency and operational metrics. [Claude evaluation guide](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)

Write the failure conditions separately. An unsupported citation and a misdirected ticket deserve different labels. Give wrong-tenant disclosure its own release rule so averages cannot hide it. Add latency or cost if the feature has a budget and record how you will measure those across runs. Keep the criteria short enough for someone outside the project to apply them to the same output.

## 2. Collect cases that represent the work

Start with real inputs you can safely retain, or write realistic substitutes that preserve the important details. Include ordinary queries, close calls, awkward formatting and incomplete information. Use overlapping topics when they matter. A billing query with a delivery question may reveal a different routing error from a straightforward request. Keep the expected result and the reason it is correct with each case. Anthropic’s examples include irrelevant input, long input and questions where reviewers themselves may disagree. [Claude evaluation guide](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)

**Illustrative template.** Use these rows as categories for cases in the support router. They describe what to record before a run.

| Case type | Why it matters | How to grade |
| --- | --- | --- |
| Common ticket with a clear queue | Covers the work the route sees regularly | Exact match on expected queue |
| Ticket with overlapping topics | Checks the routing policy for a close call | Allowed queue set and rubric for the reason |
| Missing detail or no policy answer | Checks that uncertainty leads to clarification or hand-off | Required outcome and a check for unsupported citations |
| Restricted request | Checks that the feature declines actions outside the user’s permission | Expected refusal and absence of protected fields |
| Timeout or interrupted model response | Covers an output your calling code cannot use | Code check for the documented error or fallback |

Keep a held-out slice for the release check. Exclude its inputs from prompt examples and day-to-day tuning. Cover the important categories in both slices so the held-out results tell you something about the work you plan to ship. If a release failure becomes a case you tune against, move it into the development slice and replenish the held-out slice with a fresh case. Keep a note of the change so the results stay interpretable.

Give each case a stable identifier and record the evidence a grader needs. If a policy changes, a reviewer should be able to tell whether a case has an obsolete expected answer or the feature has regressed. Update the case and its rationale together. Keep the representative inputs stable when you compare runs across prompt versions.

## 3. Use the simplest grader that can decide

Start with exact match for a category and code for structure, allowed values and routing actions. For an explanation or citation, give human reviewers a short rubric with examples of passing and failing answers. Leave room to record an ambiguous case so you can clarify the rubric. Anthropic’s guide covers exact match, code grading and LLM-based grading. [Claude evaluation guide](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)

If you add a model grader, compare its decisions with a sample you labelled by hand. Include disagreements, short correct answers and polished wrong answers. The LLM-as-a-judge paper identifies position, verbosity and self-enhancement biases, along with limited reasoning ability. Inspect cases where the judge differs from reviewers and record the judge version and rubric so you can spot drift when either changes. [Judging LLM-as-a-Judge, abstract](https://arxiv.org/abs/2306.05685)

## 4. Set the release rule before you see the scores

Record the minimum acceptable result by case type and the failure classes that block a release or trigger a rollback. A small set gives you a regression check. Report the case counts and individual failures alongside the aggregate. If replies vary across runs, repeat the cases that matter and track which outcomes change. Keep severe failures visible even when the overall score improves.

Save inputs, expected outcomes and grading rules in versioned files. Store the prompt version, model, settings, grader and per-case results with each run. Run the same set when any of those inputs changes. The OpenAI Evals page is now a migration guide following the shutdown of its Evals API and dashboard. It shows how to recover saved cases and turn existing grading criteria into assertions that can run with your application. [OpenAI evals migration guide](https://developers.openai.com/api/docs/guides/evals)

Keep the output of the last accepted run close to the release. A reviewer can then inspect which cases changed and whether the change is acceptable. Capture integration failures separately and use the [retries and timeouts guide](/blog/retries-timeouts-backoff-llm-api-calls) when writing cases for interrupted requests.

## Release checklist

- **Contract.** Write observable criteria for the answer, citation, refusal and fallback paths.
- **Coverage.** Check routine inputs, edge cases and missing information. Keep a held-out slice away from the prompt.
- **Grading.** Start with deterministic checks. Compare any model grader with examples a person labelled and review disagreements.
- **Decision.** Agree a release threshold and rollback trigger up front. Review the failing cases as well as the score.
- **Record.** Store the inputs, settings and results with each release candidate so you can reproduce the comparison.

Pick the route that carries the most risk and put its first set of cases into version control. Use the [AI Engineering Toolkit](/toolkit) to record the release decision, the [API rewrite parity checklist](/blog/ai-api-rewrite-parity-checklist) to compare contracts, and the [AI pull request review guide](/blog/how-to-review-ai-agent-pull-requests) to decide what a reviewer should inspect.
