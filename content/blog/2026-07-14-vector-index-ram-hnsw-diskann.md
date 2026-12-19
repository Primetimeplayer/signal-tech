---
title: "How Much RAM Do 10 Million Vectors Need? HNSW, Quantization and DiskANN"
description: "Build a per-replica memory budget for float32, int8 and binary vectors. Compare an in-memory graph with an SSD-backed index under a 32 GiB limit."
date: 2026-07-14
byline: "Innocent Ncube, based in Poland"
tags: [ai, rag, vector databases, hnsw, diskann, developers]
draft: false
image: ""
---

An index fits comfortably on a developer machine with one million rows. The production plan calls for ten million rows, two replicas and a rolling rebuild. The spreadsheet has a single line for vector memory. It misses the graph, the reranking copies and the hour when two versions have to coexist.

Start with a per-host budget. A replica on a second machine improves availability, but its spare RAM cannot help the first machine load an oversized index.

## 1. Separate the vector from the graph

Assume 10 million vectors, 768 dimensions and one complete copy per serving host. Use GiB throughout, dividing bytes by 1,073,741,824. A float32 row takes 3,072 bytes. An int8 row takes 768 bytes before scales. A one-bit code takes 96 bytes if packed.

For an illustrative HNSW configuration with M = 32, allow 64 neighbour slots on the lowest layer at four bytes each. Budget another 64 bytes per row for upper levels, offsets and labels. That gives 320 bytes per row, or 2.98 GiB across the graph. The [hnswlib parameter guide](https://github.com/nmslib/hnswlib/blob/master/ALGO_PARAMS.md) gives a useful cross-check on link overhead. Inspect the actual implementation’s ID width and allocation strategy.

| Representation | Vector GiB | Graph GiB | Combined GiB |
| --- | ---: | ---: | ---: |
| Float32 | 28.61 | 2.98 | 31.59 |
| Int8 | 7.15 | 2.98 | 10.13 |
| Binary | 0.89 | 2.98 | 3.87 |

The binary row shrinks the raw vectors by 32×. The combined index shrinks by about 8.2×. Once codes get small, another 32 graph links per row would cost more than the entire binary payload.

## 2. Test the rebuild against the host limit

On a 32 GiB host, reserve 6 GiB for the operating system, query buffers, filters and other services. Require the index to stay below 80% of the remaining 26 GiB, or 20.8 GiB.

Float32 fails before traffic starts. Two copies of the int8 estimate consume 20.26 GiB. That leaves about 0.54 GiB for scales, allocation overhead and construction scratch space. One four-byte scale per row alone adds about 38 MiB per copy. Build on a separate host unless a measured peak fits.

Keeping full-precision originals in memory for rescoring adds 28.61 GiB to either compressed configuration. If originals live on SSD, include the reads in your latency test.

## 3. Compare a disk-backed layout

For a [DiskANN](https://github.com/microsoft/DiskANN) deployment, sketch a different layout. Assume a 64-byte product-quantization code per point in RAM, a 4 GiB hot-node cache and 1 GiB of routing and lookup structures. That is roughly 5.60 GiB resident before working buffers. The full graph and vectors still need disk space.

Suppose a cold query needs 40 independent 4 KiB reads. At 500 queries per second that is 20,000 reads per second, about 78 MiB/s. A drive can meet the bandwidth figure and still miss the deadline when reads depend on earlier graph hops. Measure queue depth and p99 with a cold cache.

## Capacity checklist

- **Check recall.** Compare recall at ten against exact neighbours for a held-out sample. Reject a smaller index if it misses the agreed floor after rescoring.
- **Measure process memory.** Capture resident and file-backed pages after warm-up, during writes and at cutover. Avoid counting shared pages twice.
- **Size the failure case.** Replay all traffic on one replica and repeat with a cold disk cache. Include metadata filters that force extra graph visits.
- **Plan the swap.** Keep the old index available until the new one passes both memory and latency checks. Budget separately for build hosts and serving hosts.
