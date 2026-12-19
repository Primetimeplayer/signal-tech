---
title: "Tensor Parallelism Across GPUs: When the Link Eats the Speedup"
description: "Work out how much time a two-GPU decoder can spend exchanging activations before a single GPU wins. Then price the alternative of two independent replicas."
date: 2026-02-12
byline: "Innocent Ncube, based in Poland"
tags: [ai, gpu, tensor parallelism, networking, developers]
draft: false
image: ""
---

A team moves a decoder from one GPU to two. The matrix multiplies finish earlier. The next token still arrives late. On the trace, a short collective appears between almost every pair of compute kernels. There are enough of them to use up the entire saving.

Should you split the model across both devices or put a copy on each? Start with a checkpoint that fits on one device at your target context length. If it only fits when split, the useful comparison is between two different placements of the same pair.

## 1. Count the exchanges in one decoding step

Take a 48-layer transformer with a hidden width of 6,144. Assume the runtime uses two all-reduces per layer, one after attention and one after the feed-forward block. That gives you 96 collective calls per step. Check that count in a trace. Fused kernels and different partitioning schemes can change it.

With 16 active sequences each producing one token, the activation tensor for one call contains 16 × 6,144 values. At two bytes per value that is 196,608 bytes, or 192 KiB.

For a two-rank ring all-reduce, each rank sends half a tensor during reduce-scatter and half during all-gather. Each GPU sends 18 MiB across the 96 calls and receives the same amount. Use measured one-way throughput for the send calculation if both directions operate at once. The [NCCL tests bandwidth notes](https://github.com/NVIDIA/nccl-tests/blob/master/doc/PERFORMANCE.md) explain the distinction between algorithm and bus bandwidth.

## 2. Find the slowest link you can afford

Suppose a single GPU takes 8.4 ms per step. With two GPUs, the compute portion takes 5.9 ms. You have 2.5 ms left for communication before the pair loses its advantage.

For a first estimate assume no overlap and 12 microseconds of fixed overhead per collective, including both phases. That costs 1.152 ms before the payload moves. The remaining 1.348 ms has to carry 18,874,368 bytes. You need about 14 GB/s of effective payload bandwidth.

| Effective rate | Payload time | Total step |
| --- | ---: | ---: |
| 10 GB/s | 1.89 ms | 8.94 ms |
| 25 GB/s | 0.75 ms | 7.81 ms |
| 100 GB/s | 0.19 ms | 7.24 ms |

At 25 GB/s you save about 0.59 ms. A placement that adds just 7 microseconds of startup per call costs another 0.672 ms. Two hosts with the same device names can land on opposite sides of the decision.

## 3. Compare the work you could have done separately

At 16 sequences per replica the single GPU produces roughly 1,905 tokens per second. Two busy replicas give about 3,810. The split pair at the same batch size delivers about 2,049. It buys a shorter step for one batch at a substantial cost in aggregate capacity.

That comparison changes if the split frees enough memory to run a larger batch. Repeat the trace at the new batch size. Doubling the batch also doubles the payload in this example. Keep the same arrival trace and output lengths when comparing completed requests.

## Placement checklist

- **Topology.** Record device IDs, peer access and the actual path between the allocated GPUs. Repeat after rescheduling the job.
- **Small messages.** Measure startup and payload separately at the message sizes in the trace. A large-buffer bandwidth result misses most of the calls that matter here.
- **Overlap.** Count only the communication that delays the next dependent kernel. Avoid charging twice for time already included in the compute measurement.
- **Release.** Keep two replicas if both meet the token deadline and they finish more requests per paid hour. Reserve the faster link for the route that needs it.
