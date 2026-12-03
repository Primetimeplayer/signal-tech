---
title: "Why LLM Decoding Is Memory-Bound: A Back-of-the-Envelope Ceiling for Tokens per Second"
description: "Estimate a bandwidth ceiling for single-stream LLM decoding, then see how batching, quantisation and attention change what your server can deliver."
date: 2026-12-20
byline: "Innocent Ncube, based in Poland"
tags: [ai, inference, hardware, developers]
draft: false
image: ""
---

A model fits comfortably in accelerator memory and starts answering quickly. Then you watch the reply come out more slowly than expected. The device has spare compute. During generation, much of the time can go into moving weights and attention data to the units that do the calculation.

Separate the wait for the first token from the pace of the reply. Estimate the bytes the device has to move for each decode step, then use measured bandwidth and realistic traffic to see which limit you are approaching.

## 1. Separate prefill from decode

In prefill, the model has the input tokens already, so it can process them in parallel and compute the keys and values used by attention. This work helps determine the wait for the first new token. In ordinary autoregressive decoding, the model generates a token and then uses it to produce the next one. A single sequence keeps the decode steps in order. NVIDIA describes how loading weights, keys, values and activations can dominate latency in this phase. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

The key-value cache keeps the attention tensors from previous tokens so the server can reuse them during decoding. Each new token adds state. When you profile an endpoint, record prompt length and context at the measurement point. Two requests that stream replies of the same length can start with very different amounts of cached state to read. Record queueing separately from prefill and decode if your runtime exposes it. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

## 2. Divide bandwidth by bytes per token

For one sequence on a device with a given memory bandwidth, a bandwidth ceiling is bytes per second divided by bytes moved per output token. In a simple dense model with weights streamed from device memory each step, the weight bytes make a starting estimate. A fuller count includes reads from the key-value cache and other traffic. Use the weight-only figure as an optimistic ceiling for that execution path. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

**Illustrative example.** Assume a dense model with eight billion parameters, one active sequence and one output token per step. Every step reads each weight once from device memory. Assume an invented memory bandwidth of 800 GB/s. Use decimal units, with one GB equal to one billion bytes and eight bits to a byte. Ignore key-value cache reads, weight metadata, other overhead and kernel efficiency.

| Bits per weight | Weight traffic per token | Weight-only ceiling |
| --- | ---: | ---: |
| 16 | 16 GB | 50 tokens/s |
| 8 | 8 GB | 100 tokens/s |
| 4 | 4 GB | 200 tokens/s |

Multiply the parameter count by the bits per weight and divide by eight to get bytes per step. At 16 bits, 800 GB/s divided by 16 GB per token gives 50 tokens/s. These are ideal upper bounds for the stated assumptions. Use the hardware’s sustained bandwidth and account for the actual format and context when you estimate a production rate.

Keep the capacity calculation beside the bandwidth calculation. Capacity tells you whether the weights and cache fit at the same time. Bandwidth tells you how fast the device can move the data that each step reads. A model that fits can still stream slowly if the step keeps moving a large fraction of that memory. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

## 3. Batch requests to share weight traffic

A decode step can use the same loaded weights for several active sequences. You spread the weight reads over more output tokens and can raise total throughput. At a fixed model configuration and precision, key-value memory grows linearly with batch size for equal-length sequences and linearly with the length of those sequences. At longer contexts, the key-value cache uses more of the device’s capacity and its additional traffic can limit throughput. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

Use your expected mix of short and long requests when you sweep concurrency. Record both output tokens per second across the server and the pace each user sees. Include the delay before the first token and the slow end of the latency distribution. Pick an operating point that meets your latency target and leaves enough room for requests with longer contexts.

## 4. Match the lever to the traffic you want to cut

**Quantisation** represents weights with fewer bits. This shrinks the weight traffic if the runtime reads the lower-precision representation. Check which kernels handle the format and measure output quality with your own inputs when changing precision. The weight-only arithmetic is one input to that change. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)

**Multi-query attention** shares one key-value head across the query heads. **Grouped-query attention** shares a key-value head within each group of query heads. Both reduce key-value storage compared with a head for each query head. The GQA paper reports quality close to multi-head attention for its uptrained models, while the MQA paper describes a quality trade-off in its experiments. Check the architecture of the model you intend to serve. [Multi-query attention, abstract](https://arxiv.org/abs/1911.02150) · [Grouped-query attention, abstract](https://arxiv.org/abs/2305.13245)

**PagedAttention** divides the key-value cache into fixed-size blocks that can live in non-contiguous memory. Allocate blocks as a request grows and the server can waste less space on reserved cache, leaving room for larger batches. **FlashAttention** tiles exact attention work to reduce reads and writes between high-bandwidth device memory and on-chip memory. These changes address cache allocation and memory movement within attention, respectively. [NVIDIA inference guide](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/) · [PagedAttention, abstract](https://arxiv.org/abs/2309.06180) · [FlashAttention, abstract](https://arxiv.org/abs/2205.14135)

Recent [Friday briefings](/issues) have followed the hardware behind inference and how cloud providers offer it. Set the workload and latency target first when you compare what each platform can deliver.

## Decode measurement checklist

- **Timing.** Log time to first token and time between later tokens. Capture queueing separately where the runtime reports it.
- **Bytes.** Record the model’s actual weight format and size, available device memory and the key-value cache footprint at your context lengths.
- **Bandwidth.** Compare against sustained bandwidth and capture device memory traffic during decode where profiling is available.
- **Concurrency.** Sweep active sequences and prompt lengths. Record aggregate throughput, per-request speed and peak memory.
- **Quality.** Use the same inputs and quality checks when you compare precision, models or runtimes.

Make a bandwidth estimate for one model you intend to serve and save it alongside the measurements from the same workload. Use the [AI Engineering Toolkit](/toolkit) to record the decision, the [weights and KV cache guide](/blog/8b-vs-70b-open-weights-production) for capacity planning, and [Signal Engine](/engine) for the cost comparison.
