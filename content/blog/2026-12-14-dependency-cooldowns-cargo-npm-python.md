---
title: "Dependency Cooldowns: Wait a Few Days Before Adopting New Package Versions"
description: "Set a minimum release age for Cargo, Dependabot, pnpm and uv, keep an escape hatch for urgent fixes and review what each cooldown holds back."
date: 2026-12-14
byline: "Innocent Ncube, based in Poland"
tags: [security, supply-chain, dependencies, developers]
draft: false
image: ""
---

A routine dependency update opens while your team is busy. CI turns green and the lockfile lands that morning. Later, the maintainer pulls the release. Your team has to work out where the version ran and how to get back to the last good lockfile.

Give fresh releases an adoption window. Add the policy where your tools choose new versions or propose updates. Write down how you will handle an urgent patch before the first one falls inside the window.

## 1. Decide which step should wait

A cooldown delays eligibility based on publication or upload time. That gives maintainers and other users a chance to find problems before you adopt a release. Treat the window as one check in your update process. Keep reviewing dependency changes, committing lockfiles where your project uses them and running your audits. A version can pass the age check and still need attention. [uv resolution guide](https://docs.astral.sh/uv/concepts/resolution/) · [pnpm resolution settings](https://pnpm.io/settings/dependency-resolution)

Decide whether you want to delay update pull requests, new resolutions, or both. Dependabot applies its policy when it proposes version updates. A resolver policy operates when the package manager selects eligible versions. That distinction matters when someone updates a dependency locally or an urgent fix arrives in an automated pull request. Try the rule in the same commands people use to change your lockfiles. [Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference) · [Cargo resolver](https://doc.rust-lang.org/cargo/reference/resolver.html)

Check what happens to versions you already use. Cargo’s policy admits a young version already present in its lockfile. Treat rollout as a change to the update process and review the current dependency tree separately. If a version is already flagged for removal, use your incident or patch process on the existing lockfile. [Cargo resolver](https://doc.rust-lang.org/cargo/reference/resolver.html)

## 2. Put the window in the tool that enforces it

**Cargo.** Cargo 1.100, dated 12 November 2026 in the changelog, stabilised minimum publish age. Set the global window in `.cargo/config.toml`. A registry-specific `registries.<name>.min-publish-age` overrides it where the registry supplies publish times. With `resolver.incompatible-publish-age` set to its default of `deny`, Cargo ignores versions inside the window unless they already appear in `Cargo.lock`. If a fresh resolution needs a compatible version and every candidate is too young, the version range may be unsatisfiable. [Cargo changelog](https://github.com/rust-lang/cargo/blob/master/doc/book/src/CHANGELOG.md) · [Cargo configuration](https://doc.rust-lang.org/stable/cargo/reference/config.html) · [Cargo resolver](https://doc.rust-lang.org/cargo/reference/resolver.html)

```toml
[registry]
global-min-publish-age = "7 days"
```

**Dependabot.** Put `cooldown` inside the relevant `updates` entry in `.github/dependabot.yml`. This example makes the documented three-day default explicit. Check the package-manager table for support before adding `semver-major-days`, `semver-minor-days` or `semver-patch-days`. The `include` and `exclude` lists narrow the rule to selected dependencies, and an exclusion takes precedence if both match. Dependabot’s cooldown applies to version updates. Its security updates have a separate path. [Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)

```yaml
cooldown:
  default-days: 3
```

**pnpm.** In `pnpm-workspace.yaml`, `minimumReleaseAge` takes minutes and covers transitive dependencies as well as direct ones. The settings reference uses `1440` for one day. With `minimumReleaseAgeStrict` enabled, resolution fails when the requested range has no eligible version. With it disabled, pnpm can fall back to a younger version. The current docs say strict mode defaults to enabled when you explicitly configure the age. [pnpm settings index](https://pnpm.io/settings) · [pnpm resolution settings](https://pnpm.io/settings/dependency-resolution)

```yaml
minimumReleaseAge: 1440
```

Check the source of the publish time if you use a registry mirror. pnpm documents `minimumReleaseAgeIgnoreMissingTime`, which controls whether packages from a registry with missing time metadata skip the age check. Set it to `false` if you want missing metadata to fail resolution and check that your mirrors can meet that policy. [pnpm resolution settings](https://pnpm.io/settings/dependency-resolution)

**uv.** Use a duration in `exclude-newer` for a moving window. The resolution guide shows the following `pyproject.toml` setting and supports duration forms such as `P7D`. The cutoff applies to each distribution’s upload time. PyPI supplies `upload-time`. Check private indexes for this field because uv can treat an artefact with missing upload time as unavailable. uv records the resolved cutoff in `uv.lock` and recalculates it when you perform a new resolution. [uv resolution guide](https://docs.astral.sh/uv/concepts/resolution/)

```toml
[tool.uv]
exclude-newer = "1 week"
```

## 3. Make an exception for an urgent fix

Give someone a documented way to select a needed security fix inside the window. For Cargo, apply `CARGO_RESOLVER_INCOMPATIBLE_PUBLISH_AGE=allow` to the update command. The resolver guide describes pairing that setting with a precise update to pick the intended version. Remove the environment override after generating and reviewing the lockfile. [Cargo configuration](https://doc.rust-lang.org/stable/cargo/reference/config.html) · [Cargo resolver](https://doc.rust-lang.org/cargo/reference/resolver.html)

Dependabot security updates already skip the cooldown. If the package manager also applies an age rule, check that rule when reviewing the fix. For pnpm, `minimumReleaseAgeExclude` accepts package names and can target a specific version. For uv, the docs show how to opt a package out with `exclude-newer-package`. Limit an exception to the affected dependency and review any transitive changes before merging. [Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference) · [pnpm resolution settings](https://pnpm.io/settings/dependency-resolution) · [uv resolution guide](https://docs.astral.sh/uv/concepts/resolution/)

Keep a separate CI job that resolves the latest compatible versions in a disposable checkout and runs your tests. Keep that job’s lockfile out of the release path. Its results can give you a preview of changes that the normal update job will see after the window. Check its permissions and avoid passing release credentials to a job that installs newly published packages.

## 4. Review the releases the window holds back

Pick a window the team can explain with its current update cadence. Try it in one repository first. Run a normal update and check what happens when the eligible range is empty or the registry has incomplete timestamps. Record which settings need a supported tool version on developers’ machines and in CI.

Put the setting alongside the rest of the repository’s dependency policy. Include the command a maintainer should use when an update fails to resolve. If different repositories use different windows, record the reason, such as a separate patch cadence or a registry with different metadata.

Review held-back updates each week. Record which ones became eligible, which needed exceptions and whether the delay got in the way of a fix. Use the record to decide whether to shorten the window or make a specific policy stricter. Give temporary exceptions an owner and a date for review so they stay visible.

## Dependency cooldown checklist

- **Scope.** Write down which tools delay pull requests and which apply the age rule during resolution.
- **Units.** Check days, minutes and duration syntax in the docs for the tool version you run.
- **Urgent fixes.** Give the patch owner a scoped override and require a lockfile review.
- **CI.** Test the normal resolution path and use a separate job to check the latest compatible versions.
- **Upkeep.** Review blocked updates and expiring exceptions each week.

Pick one repository and record its window, update commands and patch exception in the [AI Engineering Toolkit](/toolkit). Keep the [Friday briefing archive](/issues) handy when you review new tooling and dependency changes.
