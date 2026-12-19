---
title: "Serverless GPU Cold Starts: When to Keep One Replica Warm"
description: "Estimate the time to load 24 GB of weights, then use idle gaps and the cost of a late response to decide whether to pay for a warm GPU."
date: 2026-11-09
byline: "Innocent Ncube, based in Poland"
tags: [ai, gpu, serverless, capacity, developers]
draft: false
image: ""
---

An image editor gets 30 requests an hour. One customer sends all 30 after lunch. Another sends one every two minutes. With a five-minute idle timeout those patterns buy radically different amounts of GPU time. Quoting an hourly request threshold without the gap distribution can put the wrong service on a permanent replica.

## 1. Put a lower bound on startup

Assume a cold worker fetches 24 decimal GB of weights at a sustained 1.5 GB/s. That takes 16 seconds. Copying the weights from host memory to the GPU at 12 GB/s adds two seconds if the stages run serially. Allow another seven seconds for allocation, process startup and a representative warm-up request.

That is a 25-second start before the first real generation. Pipelining the two transfers perfectly saves at most two seconds here. A local weight cache that reads at 6 GB/s drops the serial estimate to 13 seconds. Both miss a five-second first-response target.

Instrument the first usable response after a scale-up. A health check that returns before kernels have been initialised will give you an attractive startup number and a very unhappy first customer.

## 2. Count the gaps that trigger another start

Suppose the service keeps a worker for five minutes after the last completion. Use a simple model with independent arrivals and negligible service time relative to that timeout. At a rate of r requests per hour the probability of a gap longer than five minutes is `exp(-r / 12)`.

| Requests per hour | Cold fraction | Expected starts per hour |
| --- | ---: | ---: |
| 6 | 60.7% | 3.64 |
| 24 | 13.5% | 3.25 |
| 48 | 1.8% | 0.88 |

If every cold response misses and every warm one passes, fewer than 5% may start cold. Solving the gap equation gives just under 36 requests per hour. This threshold describes latency under the model. The economics need another input.

## 3. Price a missed response

Assume the same $2.40 per GPU-hour for either policy, billing during startup and idle time. A cold start uses $0.0167 of GPU time. Suppose support credits and lost transactions cost an estimated $0.08 per cold arrival.

Let p be the cold fraction. Approximate hourly cost with scale-to-zero as `2.40 × (1 − p) + r × p × (0.0167 + 0.08)`. The first term estimates the fraction of time inside an idle window. The second charges startup and the business loss. This approximation ignores overlapping startup and idle windows.

Against a fixed $2.40 warm replica, p cancels for positive p. The break-even rate is about 24.8 requests per hour. At 30 per hour you would keep one warm. If the business loss falls to two cents, the threshold rises to roughly 65 per hour. A hard latency commitment can still justify paying earlier.

## Replica checklist

- **Replay a week.** Group requests by deployment and region. Merge overlapping busy and idle intervals before adding up billable seconds.
- **Check the invoice.** Substitute the actual minimum billing period, storage charges and any premium on serverless compute.
- **Measure fan-out.** Count how many requests queue behind one cold start. Charge the loss per affected request and the startup bill once.
- **Schedule the floor.** Keep one worker during the measured busy window, then test the first arrival after it ends. Track overflow replicas separately.
