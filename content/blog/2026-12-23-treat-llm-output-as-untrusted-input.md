---
title: "Treat LLM Output as Untrusted Input: Schemas, Validation and Safe Handoffs"
description: "Use structured output to constrain JSON, then check the meaning, permissions and destination of each value before your application takes an action."
date: 2026-12-23
byline: "Innocent Ncube, based in Poland"
tags: [ai, security, validation, developers]
draft: false
image: ""
---

Your support assistant turns a ticket into a proposed account change. The reply parses and all the fields have the expected types. The account identifier belongs to another customer. If the automation uses that identifier as supplied, a valid JSON object can become an unauthorised change.

Treat the model’s reply as a proposal. Check the response state and the shape first. Then validate what the values mean, decide what the caller may do and handle each value according to where it goes.

## 1. Put a check at every hand-off

OWASP calls insufficient validation, sanitisation and handling of model output before it reaches other components Improper Output Handling. Prompt input can steer the model’s output. A browser, database or backend service may interpret that output with more authority than the original user has. OWASP lists consequences including cross-site scripting, server-side request forgery and privilege escalation. [OWASP LLM05:2025 Improper Output Handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/)

Trace the reply past the chat interface. List the values that reach a template, query, tool or external service. At each hand-off, name the component responsible for validation and permissions. If a job can update an account, give it an operation for that specific update and check the caller’s authority against trusted account records. Keep the model’s own account and role labels out of the authorisation decision.

## 2. Constrain the shape and check the response state

Use a schema that describes the data your application accepts. Mark required fields, reject extra properties where appropriate and use a finite set for actions your service understands. Read the API’s completion state before handing the result to your parser. OpenAI’s Structured Outputs docs say completed, non-refusal output is constrained to the supplied schema. Refusals, incomplete responses, API errors and business rules still need their own handling. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

Anthropic documents a supported subset of JSON Schema for structured outputs. For example, numeric `minimum` and `maximum` constraints are unsupported by the API, and SDK helpers can move them into descriptions and validate against the original schema on the client where the helper supports validation. The docs also describe refusals and outputs cut off at the token limit. Check what your SDK sends and which validations it performs, then handle those response states before any downstream call. [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)

Keep server-side checks for meaning. Accept only the action values you recognise. Check ranges and the relationship between fields, such as whether an end date follows a start date. Look up an account, confirm it belongs to the caller’s tenant and check whether the caller can perform the proposed operation on it. Use the same policy the endpoint applies to requests from other clients. [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)

Set bounds before parsing the reply as well. Limit the amount of data you buffer, then apply the parser’s size or nesting limits where available. In a streaming flow, buffer the bounded object and wait for successful completion before acting on its fields. A complete-looking field can arrive before the rest of the response or its final status. Exercise that case when you test the hand-off. [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)

## 3. Use the right control at the destination

Validate the object before use and apply controls where its values cross into another component. The following table maps common destinations to the checks the receiving code should apply.

| Destination | Control |
| --- | --- |
| HTML | Render the value as text by default. Apply context-aware output encoding where it is inserted, and use a maintained sanitiser for deliberately accepted rich HTML. [OWASP output handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/) · [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html) |
| SQL | Keep the query in application code and bind the model’s values through parameterised queries or prepared statements. [OWASP output handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/) |
| OS command | Prefer a library call. If you need a child process, call a fixed executable without a shell, pass arguments separately and validate them against a command-specific allow-list. [OWASP OS Command Injection Defence](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html) |
| Outbound HTTP request | Select from allowed hosts and build the request in your application. Check the resolved destination against permitted networks and enforce the destination policy at connection time. [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) |
| File path | Prefer an allowed file ID that your app maps to a path. When a path is required, resolve it and confine the operation to the approved directory using filesystem access controls. [OWASP Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal) |

Give each integration a small contract. For a database lookup, the model can propose a search term and the application can choose the query and tenant filter. For a file lookup, the model can nominate a document identifier and the app can decide whether that caller may open it. Keep the checks close to the code that acts on the result.

## 4. Plan what happens on failure

Return a clear error or offer a draft for manual handling when a reply fails validation. Only retry failures the application classifies as temporary. Give retries a deadline and an attempt limit, and apply the same checks to every new reply. Treat an explicit refusal as its own outcome, and end a requested action when the caller fails authorisation. Use the [retries and timeouts guide](/blog/retries-timeouts-backoff-llm-api-calls) to decide when the request should stop.

Require human approval before a destructive operation. Show the reviewer the proposed action and the target resolved from trusted records. When the approved operation runs, verify the caller’s permissions and confirm the target still matches what was approved. Record the decision, the validation outcome and a request identifier. Keep sensitive output out of logs unless you have an approved reason to retain it. [OWASP LLM05:2025 Improper Output Handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/)

## Safe hand-off checklist

- **Response state.** Handle refusals, incomplete responses and errors before using structured output.
- **Shape and meaning.** Check required fields, allowed values, ranges and relationships. Validate the rules your provider schema cannot express.
- **Authority.** Resolve resources in trusted records and enforce the caller’s permissions before every action.
- **Destination.** Encode for the output context, bind database parameters and constrain file, process and network access.
- **Failure.** Bound retries, keep rejected proposals out of execution and require approval for destructive changes.

Choose one model-to-tool hand-off and write down which code owns each check. Use the [AI Engineering Toolkit](/toolkit) to record the controls and the [agent sandboxing guide](/blog/sandboxing-ai-coding-agents-mcp) to review the permissions available if a check fails.
