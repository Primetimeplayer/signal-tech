---
title: "Prompt Caching in Practice: Structure Your Prompts So the Cache Actually Hits"
description: "Put stable prompt content first, read each provider’s cache usage fields and estimate whether a higher prefix hit rate will reduce your input costs."
date: 2026-12-08
byline: "Innocent Ncube, based in Poland"
tags: [ai, llm, costs, developers]
draft: false
image: ""
---

Every request to your internal policy assistant sends the same instructions and handbook. You expect the second question to reuse that work. But your request template opens with a timestamp and an employee ID, so two requests can diverge before the handbook begins.

Move the shared material to the front of the prompt. Leave the changing question and request data at the end. Use the provider’s usage fields to check whether the prefix was actually read from cache and whether the savings cover the cost of writing it.

## 1. Think in prefixes

When a model processes input, it calculates intermediate states that later tokens can refer to. OpenAI’s prompt-caching guide explains that an eligible, unchanged prefix can reuse those states when a later request finds a matching cache entry. The model still processes the new input and generates a new reply. OpenAI checks eligible cache boundaries and looks for the longest matching saved prefix. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

On the Claude Messages API, opt in with `cache_control`. You can mark the block where the reusable material ends, or use automatic caching where its moving breakpoint suits your conversation. The cached prefix covers tools, system content and messages in that order, up to and including the designated block. The cache needs a matching entry at an eligible boundary. [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)

Google describes implicit context caching in the Gemini API as reusing matching prompt prefixes without a setup call. The provider pages explain the options for each API and model. Choose where to put your boundary after checking the matching rules for the request format you use. [Gemini context caching](https://ai.google.dev/gemini-api/docs/caching)

## 2. Put the stable material first

Start with reusable instructions and tool definitions. Follow with reference documents that you actually send unchanged, then add request-specific input such as authorised retrieval results and the user’s latest question. On APIs that let you choose a breakpoint, place it just after the material that stays stable. Keep required system instructions in their designated fields.

Look at what your application sends to the API after it builds the request, including the order of the tools and the text it inserts around documents. A timestamp or user ID near the front can change the prefix for everything that follows. A reordered tool list or a slightly different passage order can have the same effect. Keep tool ordering predictable. If passages change by question or tenant, put them in the changing part of the prompt and preserve the application’s access checks. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)

Version the shared template and the documents it includes. When a policy changes, send the new text and expect a fresh cache entry. For a busy route, compare requests from before and after the deployment by template version. That gives you a way to separate a cold start after a content change from an accidental prefix change on every request.

## 3. Measure reads and writes per route

On OpenAI’s Responses API, read `usage.input_tokens_details.cached_tokens`. Where the API returns cache-write tokens, count those separately from ordinary input tokens and cache reads. For Claude, read `cache_read_input_tokens` and `cache_creation_input_tokens` in the usage object. To get Claude’s total input, add those counts to `input_tokens`. If both cache counts are zero, the request had neither a write nor a read. A prefix below the cacheable minimum is one reason. For Gemini, use the cache usage metadata returned by the API you call. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) · [Gemini context caching](https://ai.google.dev/gemini-api/docs/caching)

For each route and template version, log total input tokens, tokens read from cache, tokens written where reported, and time to first output. Divide the sum of cached-read tokens by the sum of input tokens for the route. You can also count the fraction of requests with any cached read. That answers a different question. A route can often find a short matching prefix and still pay the ordinary input rate for most of its tokens. Log the counts and template version without copying prompt text into the usage logs.

## 4. Check whether the savings cover the writes

**Illustrative example.** Assume 4,000 requests per day for 30 days, each with a 1,800-token shared section and a 400-token changing section. Use a fictional ordinary input rate of £2 per million tokens and a cached-read multiplier of 0.25, giving £0.50 per million cached-read tokens. Assume zero reads with a varying prefix and full reads of the shared section on 75% of requests with a stable prefix. Exclude output, separate cache-write charges and storage charges.

| Prompt layout | Ordinary input per month | Cached reads per month | Monthly input cost |
| --- | ---: | ---: | ---: |
| Shared section follows changing input | 264 million tokens | 0 | £528 |
| Shared section comes first | 102 million tokens | 162 million tokens | £285 |

The stable layout costs £243 less per month under those assumptions. Multiply the request count by the eligible prefix length and the assumed hit share to get the cached-read volume. Charge the remaining input at the ordinary rate. Replace every assumption with usage and prices for your route before budgeting against the saving.

Check the current documentation for the minimum cacheable length, cache lifetime and write charges. Short prefixes may be ineligible, and low-traffic routes can go cold between requests. A stable prefix that is repeatedly written and seldom read can cost more to serve. Include the writes in your calculation before you change the template or select a longer lifetime. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) · [Gemini context caching](https://ai.google.dev/gemini-api/docs/caching)

## Prompt caching checklist

- **Boundary.** Put the unchanged instructions, tools and documents before request data.
- **Ordering.** Check the rendered request for timestamps, shifting tool order and changing passages inside the shared prefix.
- **Usage.** Track reads, writes and total input tokens separately per route and template version.
- **Economics.** Compare realised input cost, including cache writes, over an interval that captures quiet periods and deployments.
- **Quality.** Replay representative questions after moving prompt content so you can catch changes in answer quality and citation accuracy.

Pick a route with repeated context and compare its cache-read share before and after moving the changing input. Use the [AI Engineering Toolkit](/toolkit) to record the decision, the [RAG cost guide](/blog/production-rag-cost-traps) to account for retrieval, and the [RAG workload in Signal Engine](/engine?workload=rag&reqs=4000&in=2200&out=300) to compare generation at the example’s request and input volumes.
