---
title: "Hardening GitHub Actions Workflows: Pin Actions, Cut Token Permissions, Guard Secrets"
description: "Limit what CI jobs can write, verify the actions they run and keep untrusted event data and sensitive credentials out of generated scripts and logs."
date: 2026-12-17
byline: "Innocent Ncube, based in Poland"
tags: [security, ci, github, developers]
draft: false
image: ""
---

Your workflow checks formatting and runs the test suite on branches in your repository. An issue-opening job was added later, so the workflow now has permission to write issues. Every job inherits that permission. The formatter and all the actions it calls run with access they have no reason to use.

Start with one workflow. List what each job needs to read and write, verify the code it pulls in, and look at the data it receives from GitHub events. Then follow each secret to the step that needs it.

## 1. Give each job the token permissions it needs

GitHub lets you set `permissions` for the whole workflow or for individual jobs. Give your workflow a read-only default where that fits, then grant the necessary write scope to the job that performs the write. Check the effective permissions of the actions the job runs. An action can access `github.token` even when you leave the token out of its inputs. [GitHub token tutorial](https://docs.github.com/en/actions/tutorials/authenticate-with-github_token) · [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

The following policy snippets adapt the GitHub tutorial’s issue-opening job. Before the change, every job can write issues under the workflow policy.

```yaml
permissions:
  contents: read
  issues: write
```

After the change, a normal job gets read access to repository contents. The existing `open-issue` job gets the permissions its operation needs.

```yaml
permissions:
  contents: read
jobs:
  open-issue:
    # Keep this job's runner and steps here.
    permissions:
      contents: read
      issues: write
```

Review the jobs that comment, label, publish or deploy. Write down which operation needs each scope as you make the edit. If a scope looks unused, remove it and run that job through its normal path before you rely on the new policy. Use the same review when you add a step to an existing write-enabled job.

Check which credentials the job uses to perform each operation. The `permissions` setting governs the built-in token. A credential you supply separately has its own scope. If the built-in token can perform the operation, use the job’s narrow policy to grant the access. Review any separately supplied credentials at the service that issued them. [GitHub token tutorial](https://docs.github.com/en/actions/tutorials/authenticate-with-github_token)

## 2. Verify and pin the code CI pulls in

For repositories using SHA pins, GitHub recommends a full-length commit SHA for each third-party action. Look up the selected commit in the action’s own repository and verify its relationship to the release you intend to use. A commit surfaced by a fork is insufficient evidence of provenance. Keep the release name in a comment so the next update is easier to review. Read the action definition and scripts at the commit you plan to pin. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Review updates to pins as code changes. Check the destination commit and what it changes, particularly steps that use secrets or write to the repository. If an action calls other actions, look at that dependency chain too. GitHub’s secure use reference describes workflow dependency lockfiles for repositories that adopt them. They record exact commits for direct and transitive action dependencies and verify source repository identity at run time. Include changes to the lockfile in your normal review if your repository uses one. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Start at the action definition and follow the code it actually runs. Check which inputs become environment variables, whether it downloads anything at run time, and what it puts in the workspace or uploads. Give extra attention to steps that receive a deployment credential or read build output. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

## 3. Keep event data out of the script text

Treat pull request titles and branch names as input from someone outside the workflow. When an inline script needs a title, assign the GitHub expression to a step environment variable such as `TITLE`. In the script, pass `"$TITLE"` as a quoted value to a check with a fixed purpose. GitHub recommends the intermediate variable so the title reaches the shell as data. Apply the same pattern to other event fields you pass into inline scripts. Keep the command and its options under workflow control. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Read the trigger at the top of the file when you review an expression. Reserve `pull_request_target` for work that needs its privileged context, and keep it away from checking out or running code from untrusted pull requests. Give tests of proposed code their own low-permission workflow. If a privileged workflow consumes output from another run, review the origin and use of those artefacts as part of the trust boundary. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Exercise the normal title check with spaces, quotes and punctuation. Define which results should pass and which should fail, and have the job emit a short reason. That gives the author a way to correct a title while keeping the diagnostic independent of the text supplied by the event.

## 4. Follow secrets through the job

Give each credential the smallest scope its destination needs. Pass it to the step that uses it and check what that step writes to logs, especially on an error path. Keep secrets out of `echo`, verbose command output and uploaded artefacts. GitHub warns that automatic redaction can miss transformed values. Mask sensitive values created during a run, and review how tools handle errors before using real credentials. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Read the logs for successful and failing runs using non-sensitive inputs. If a credential was exposed in a log, rotate it and delete the log. Review the credential’s scope when you replace it. Keep a note of the jobs that use it and the account that owns it so the next rotation has a clear path. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

For secrets tied to an environment such as production, consider requiring a reviewer before a job can access them. Keep formatting and tests outside that environment so they can run independently. During the review, check which ref and job are asking to use the credentials and what that job will deploy. [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

## Workflow review checklist

- **Token.** Read the workflow defaults and every job override. Match each write scope to a specific operation.
- **Dependencies.** Verify upstream commits for action pins. Review action source and dependency lockfile changes where applicable.
- **Inputs.** Find inline scripts that read event data. Pass those values through quoted environment variables and validate them for the operation.
- **Triggers.** Review privileged workflows for checkouts, scripts and artefacts that come from untrusted runs.
- **Secrets.** Trace credentials through the steps that need them and inspect error logging. Assign an owner to rotate each credential.

Review one job with write access this week and record the scopes it needs using the [AI Engineering Toolkit](/toolkit). Use the [dependency cooldown guide](/blog/dependency-cooldowns-cargo-npm-python) when you plan how changes to CI dependencies enter the same repository.
