---
title: "Sandboxing AI Coding Agents and MCP Tools in Production Without Slowing Down Engineers"
description: "A deployment checklist for scoped agent workspaces, MCP tool permissions and approval gates, with a way to measure security costs in a real engineering queue."
date: 2026-12-02
byline: "Innocent Ncube, based in Poland"
tags: [ai, agents, mcp, security, developers]
draft: false
image: ""
---

A coding agent can run a test, read an issue through Model Context Protocol (MCP), and propose a fix in the same session. Each action needs a different permission. A test needs a writable worktree. An issue lookup needs access to a particular repository. A merge changes what ships. Give the agent the first two capabilities within the job it was assigned, then put the merge behind the repository's normal review.

Start with one repository, one common task, and the tools an engineer already uses for it. A useful pilot makes the safe path quick enough that people finish the job there.

## 1. Put the workspace and the tool credentials behind different boundaries

Start each job from a pinned, patched image and a fresh checkout. Run as an unprivileged user with a writable worktree and a bounded temporary directory. Apply CPU, memory, process and time limits. Keep the host home directory, SSH agent, developer credentials and container daemon socket outside the workspace. A rootless container reduces privileges on the host. A VM or microVM gives workloads with different trust levels a separate guest kernel, at the cost of more startup and image maintenance. [Docker rootless mode](https://docs.docker.com/engine/security/rootless/) · [Firecracker design](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)

Give package installation an approved registry or mirror and a lockfile. Enforce outbound rules outside the worker so they apply to subprocesses as well as the agent. Block access to services such as cloud metadata and private admin endpoints by default. Keep approved build inputs in a read-only cache keyed by trusted inputs such as the base image and lockfile. Keep caches that workers can write scoped to a job or trust boundary.

Treat local MCP servers as executable dependencies. Pin their versions, start them with an explicit environment, and give them their own filesystem and network restrictions. An HTTP MCP server runs outside the job and can still act with the credentials you gave it. Grant that service only the repository or environment access its tool requires. [MCP guidance on local server security](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices#local-mcp-server-compromise)

## 2. Grant tools by action and target

Put authorization in the tool service or broker. Tool names, descriptions and annotations help clients present tools, while the service decides what the authenticated caller can do with the arguments. For HTTP MCP, validate the issuer and confirm the token was issued for that server. Use separately scoped, short-lived credentials for downstream systems. [MCP tools specification](https://modelcontextprotocol.io/specification/latest/server/tools) · [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)

| Action | Default for the pilot | Boundary to check |
| --- | --- | --- |
| Read an issue or file | Allow within the assigned repository | Resolve the target against the caller's repository grant. Treat issue text and tool output as untrusted input. |
| Edit files and run tests | Allow in the disposable workspace | Mount only the assigned checkout. Run tests without release credentials. |
| Push a branch or open a draft PR | Allow through a scoped publishing tool | Bind the grant to the assigned repository and agent branch. Require standard branch protection. |
| Modify release workflows, publish a package, or change deployment state | Hand off to a human-owned workflow | Show the exact destination and change. Recheck permissions before any approved operation runs. |

Make an approval specific to the action, target and revision. If the branch head or arguments change, the approval expires. For tools that can change shared state, have the broker check whether that exact operation already ran before retrying after a timeout. Record the actor, job, tool, destination and decision. Redact credentials and keep source files or full tool replies out of routine logs.

An agent branch can contain edits to the CI configuration as well as application code. Run checks for agent-authored branches in an unprivileged context, with controlled access to secrets and publishing credentials. GitHub's Copilot cloud agent is one managed example to evaluate against your branch restrictions, network controls and workflow approval settings. [GitHub cloud agent risks and mitigations](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/risks-and-mitigations)

## 3. Measure the minutes engineers actually spend

Track worker startup, dependency setup, agent execution, approval wait and time until a reviewer sees the draft. Measure the whole job at p50 and p95. A rare approval can dominate the slowest jobs even when the average improves. Record policy denials by tool and reason so engineers can distinguish a missing registry route from a legitimate access denial.

For example, suppose a pilot runs 40 jobs per day, each with a 90-second setup. If a pinned image and read-only dependency cache remove 60 seconds from every setup, that saves 40 worker-minutes per day. If four jobs wait five minutes for a publishing approval, that's 20 minutes of elapsed queue time across those jobs. Measure those two figures independently and track whether an engineer actually had to stop and wait. Speed up setup for everyone and keep approvals for actions that change a shared system.

Repeat two representative tasks with the network allow-list and tool policy enabled. Check that the ordinary path works without manual exceptions. Replay a synthetic request aimed at an out-of-scope repository, a denied destination and an expired approval. Each should fail with a reason an operator can act on. Finish by revoking one test job's access and checking that it cannot use a cached credential to keep calling tools.

## Pilot checklist

- The job starts from a known image, can write only inside its workspace, and has no access to the host's developer credentials.
- Network restrictions cover child processes. Each enabled MCP tool enforces the assigned identity, action and target.
- The agent can open a reviewable draft. Protected branch merges, release credentials and deploy permissions stay with the normal release workflow.
- An approval expires if the action, destination or revision changes. Retrying an approved write does not repeat the side effect.
- The team can see policy denials and setup and approval times, and has rehearsed revoking access for a job.

Once the draft reaches a reviewer, use the [AI agent pull request review guide](/blog/how-to-review-ai-agent-pull-requests) for the scope, correctness and blast-radius checks. Use [Signal Engine's coding assistant workload](/engine?workload=coding) to compare the cost of model calls with the token volume you measured. The [AI Engineering Toolkit](/toolkit) includes checklists and templates for documenting the decisions and verifying the rollout.
