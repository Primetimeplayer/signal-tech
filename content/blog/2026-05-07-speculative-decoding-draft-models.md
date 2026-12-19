---
title: "Speculative Decoding: How Many Draft Tokens Have to Survive?"
description: "Calculate the useful tokens per verification pass, include the draft model’s cost and find the batch size where ordinary decoding catches up."
date: 2026-05-07
byline: "Innocent Ncube, based in Poland"
tags: [ai, inference, speculative decoding, latency, developers]
draft: false
image: ""
---

Autocomplete feels quicker with a draft model on a developer laptop. On the shared endpoint, the accelerator spends more time busy and the completion arrives later. Both observations can be right. The draft model has to earn back its time on every round, including the rounds where its first suggestion is wrong.

Use one traffic class at a time. Repetitive configuration files and open-ended explanations can have very different acceptance patterns even with the same target model.

## 1. Count the prefix you can actually use

Suppose a small model proposes four tokens. The target checks the block in one pass. On the first rejection the sampler emits a replacement and discards the rest of the draft. If all four pass, it emits a fifth token from the target. Ignore end-of-sequence and output caps for the moment.

A round therefore delivers at least one token. A second requires one acceptance, a third requires two consecutive acceptances, and so on. With a constant conditional acceptance probability of 0.75, the expected progress is:

`1 + 0.75 + 0.75² + 0.75³ + 0.75⁴ = 3.051 tokens`

Four times 75% plus one would predict four tokens. That overstates progress by nearly a third. A plausible word in position four earns nothing when position two was rejected.

For a live measurement, count how many rounds reached each prefix length. Out of 1,000 rounds, suppose 810 accepted at least one token, 590 reached two, 400 reached three and 260 reached four. That gives 3,060 output tokens including the initial 1,000. Use actual emitted counts for short completions that end inside a block.

## 2. Price a round at two batch sizes

These are illustrative timings for the same four-token proposal. The draft column includes four sequential calls. Verification includes sampling and cache bookkeeping.

| Active sequences | Normal step | Draft | Verify | Tokens needed to break even |
| --- | ---: | ---: | ---: | ---: |
| 1 | 12 ms | 5 ms | 15 ms | 1.67 |
| 32 | 18 ms | 14 ms | 46 ms | 3.33 |

For one sequence, ordinary decoding needs about 36.6 ms to make 3.05 tokens of progress. The speculative round takes 20 ms, a 1.83× speedup. At batch 32 the same progress takes 54.9 ms normally and 60 ms with the draft. The larger batch already uses much of the target’s compute capacity. Verifying extra positions now has a visible cost.

## 3. Decide whether to propose a fifth token

At 75% conditional acceptance, a fifth proposal adds just 0.75⁵, or 0.237 expected tokens. The single-sequence setup currently spends 20 / 3.051 = 6.56 ms per output token. The extra proposal must add less than 1.56 ms to the round to improve that rate. Measure the incremental verification cost too.

The [original speculative decoding paper](https://arxiv.org/abs/2211.17192) describes the sampling correction that preserves the target distribution. A shortcut that accepts the draft whenever its top choice looks close changes what you are testing.

## Deployment checklist

- **Separate traffic.** Record accepted prefix lengths by task, sampling settings and active batch. Report first-token latency separately from generation speed.
- **Account for memory.** Include draft weights and both caches. Replay peak demand with the reduced number of target cache blocks.
- **Set the cutoff.** Test proposal lengths of two and four against ordinary decoding. Disable drafting in the first sustained load band where completed work per second falls.
- **Check the stream.** Measure the longest gap users see between bursts. Five tokens delivered together can still feel slower than five evenly spaced tokens.
