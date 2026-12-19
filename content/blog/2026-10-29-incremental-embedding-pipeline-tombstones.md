---
title: "Incremental Embeddings: Update Changed Documents Without Rebuilding the Index"
description: "Use a content manifest to distinguish edits, moves and deletions. Calculate the embedding work avoided and set a cleanup threshold for obsolete vectors."
date: 2026-10-29
byline: "Innocent Ncube, based in Poland"
tags: [ai, rag, data pipelines, embeddings, developers]
draft: false
image: ""
---

A documentation export rewrites every file’s modification time each night. A job that trusts timestamps embeds the whole site again. A job that skips everything it has seen before keeps serving the page the legal team removed on Monday.

The useful unit of work is a change between two complete source snapshots. Keep a manifest that explains which piece of text each live vector represents and which readers can see it.

## 1. Give identity and content different jobs

Use a stable source ID and a section identifier for the logical record. Store the current revision, access policy, location and the fingerprint of the exact text sent to the embedding model. Include the model revision and preprocessing version in the embedding key.

A page move can change the citation URL without changing the model input. A title edit changes the input if you prepend the title to every passage. A permission change may require an immediate visibility update with zero embedding calls.

For example, the installation section of document 847 moves from one path to another. Its source ID and text stay the same. Update the URL in the manifest and verify the citation. If a heading changes above the section, compare the rendered embedding input before deciding to reuse the vector.

## 2. Price a day of changes

Suppose the index contains two million passages averaging 400 tokens each. A full pass embeds 800 million tokens. A complete nightly comparison produces these mutually exclusive changes.

| Change | Passages | New embeddings |
| --- | ---: | ---: |
| Text edited | 24,000 | 24,000 |
| Added | 8,000 | 8,000 |
| Moved or relabelled | 15,000 | 0 |
| Deleted | 6,000 | 0 |

The new embedding workload is 32,000 × 400 = 12.8 million tokens, or 1.6% of a full pass. At an illustrative $0.10 per million tokens, the embedding charge falls from $80 to $1.28 per run. At 20,000 tokens per second, the model stage takes about 10 minutes 40 seconds instead of 11 hours 7 minutes. Snapshot reads, parsing and writes still take time.

## 3. Publish changes without reviving old text

Write replacements under a new generation ID. Validate the expected record count and sample retrieval before switching the active manifest. A delayed worker must check the generation before publishing. Otherwise an old import can overwrite a newer correction.

Record a tombstone for a retired vector and exclude it from serving immediately. Physical removal may happen later. Apply revocations independently of the generation switch so a rollback cannot restore access to a withdrawn document.

The example retires 24,000 old versions and 6,000 deletions per day. With no cleanup, after eight days there are 240,000 retired slots out of 2,256,000 allocated, or 10.6%. At seven days the fraction is about 9.4%. If a load test shows p95 deteriorating above 10%, schedule cleanup before day eight. Use actual slot counts if the engine reuses deleted space.

## Pipeline checklist

- **Check completeness.** Require the source snapshot’s completion marker before inferring deletions. A failed page of an export must never become a mass removal.
- **Replay a batch.** Run the same generation twice. Confirm the second pass creates no additional vectors and leaves the active count unchanged.
- **Test removal.** Delete a known page and query it before compaction, after compaction and after a rollback. Check cached answers as well as direct search.
- **Track lag.** Alert on the oldest unapplied change and the retired fraction. A model revision needs a separate migration budget even when every source document is unchanged.
