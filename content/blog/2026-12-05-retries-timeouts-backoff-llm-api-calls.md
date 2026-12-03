---
title: "Retries, Timeouts and Backoff for LLM API Calls: How to Fail Without Making Things Worse"
description: "Set separate deadlines for LLM calls, classify rate limits and failures, and use jitter, idempotency and retry budgets to keep a brief outage from spreading."
date: 2026-12-05
byline: "Innocent Ncube, based in Poland"
tags: [ai, reliability, apis, developers]
draft: false
image: ""
---

Your support chat starts returning blank replies. Some requests are waiting for the first token. Others have started streaming and then gone quiet. The SDK retries, your application retries, and customers press Send again. Requests keep piling up while the service is already struggling.

Start with a deadline for the customer’s request and give one layer ownership of retries. Then decide which failures that layer may retry, how much time and traffic it can spend, and what the customer will see when it stops.

## 1. Put a timer on each phase

Give connection establishment, time to first token and the whole response separate limits. The connection timer bounds the wait to open a connection. Check whether your client includes DNS and TLS in that timer, and measure new connections separately from reused ones. AWS describes both connection and request timeouts and explains how missing pieces of connection setup can skew them. [AWS Builders’ Library](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)

The first-token timer covers the wait for useful output. For a streaming reply, start tracking that wait once you send the request and stop it at the first event that carries what the user needs. A connection opening or a stream sending metadata is a different milestone. Log those events separately so you can see which phase used the time.

Keep a deadline for finishing the whole stream. Pass the caller’s remaining time down to each attempt and leave room for whatever the application does after generation, such as validating a reply or handing it to a browser. Cancel outstanding work when the caller leaves or the deadline expires. Pick the limits from your latency target and timing data from the actual route. Record where a timeout fired so the next person can tell a slow connection from a slow generation.

## 2. Classify the failure before you retry

Try again on selected transient server errors, such as overload, or on a temporary network failure if a repeat is safe. Return validation errors to the application so it can correct the request. Handle a user cancellation as the end of the request. Classify errors by status and provider error details, and keep the provider request ID where your client exposes it.

OpenAI documents a temporary rate-limit response as HTTP 429. If it carries a valid `Retry-After` value, wait at least that long and add a small random delay. If the waiting time exceeds the remaining deadline, defer the request or stop. On eligible failures without a usable hint, use capped exponential backoff with jitter. OpenAI also documents retryable overload responses and notes that unsuccessful requests can count towards per-minute limits. [OpenAI rate limits](https://developers.openai.com/api/docs/guides/rate-limits)

Anthropic documents a different 429 for reaching the spend cap. The Messages API gives it type `rate_limit_error` and sets `error.details.error_code` to `enforced_spend_limit_reached`. It carries no `retry-after` header, and retries, including automatic SDK retries, fail until access resumes. Route that case to the owner of the spend limit. Use the documented error details to distinguish it from temporary throttling. [Claude API rate and spend limits](https://platform.claude.com/docs/en/api/rate-limits)

## 3. Give retries a budget and side effects an identity

Backoff increases the delay between attempts. Jitter spreads those attempts out so clients that failed together have a better chance of coming back at different times. Set both an attempt limit and an elapsed-time limit. Give the service a shared retry budget as well, so a surge of failures across many requests cannot consume all available capacity. Watch how often retries succeed and cut back when the dependency is struggling. [AWS Builders’ Library](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) · [OpenAI rate limits](https://developers.openai.com/api/docs/guides/rate-limits)

**Illustrative example.** Assume 120 clients each need one reply during the same outage, every attempt fails, and each client makes one original attempt plus up to three retries. With no retries you send 120 × 1 = 120 requests. If every client uses all its retries you send 120 × (1 + 3) = 480 requests, four times the original volume. Backoff spreads those attempts over time. An attempt budget cuts the number that can be sent.

Count attempts at the provider boundary. Check whether your SDK already retries and choose where the policy lives. Give any operation with side effects, such as opening a support ticket, an idempotency key tied to the intended action. Reuse that key for a retry and look up the original result when completion is uncertain. A timeout tells you the caller stopped waiting. The side effect may already have happened. [AWS Builders’ Library](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)

## 4. Decide how the request ends

If no reply has started and you still have time, a cheaper route can be a reasonable fallback. Decide which requests it can handle and apply the same permission and quality rules there. Search results may be enough for a documentation question. For work the user can receive later, place it in a bounded queue with an expiry and a way to check progress.

If the stream already delivered part of an answer, make the interruption visible. An automatic restart can append a different answer to the same conversation. Let a user request a fresh reply explicitly and keep any pending external action tied to its original key. When there is no suitable fallback, explain whether the user can try again or needs to contact support. Record that outcome separately from a completed answer.

## Retry checklist

- **Timers.** Record connection time, time to first useful output and time to completion. Use a single end-to-end deadline across all attempts.
- **Error policy.** Map provider errors to retry, defer, correct or stop. Honour server wait hints within the caller’s remaining time.
- **Budget.** Track provider attempts per user request and share a retry budget across callers. Check the SDK’s retry settings.
- **Side effects.** Record the operation key and result so a retry can recover a known outcome. Keep partial replies visibly incomplete.
- **Fallback.** Decide which queue, simpler route or error fits each request. Include an exhausted budget and a broken stream in your release checks.

Take one streaming route and write down what happens when the connection fails, the first token stalls or the stream ends early. Use the [AI Engineering Toolkit](/toolkit) to record the rollout checks, the [API rewrite parity checklist](/blog/ai-api-rewrite-parity-checklist) to compare error behaviour, and the [chat workload in Signal Engine](/engine?workload=chat) to compare the cost of the available paths.
