# Releasing Crafleet

Publishing requires explicit authorization.
Publish only the tarball verified by `release:prepare`.
Never publish `packages/cli` directly.

On the first release to a new destination, check the [repository protections](#repository-owner-setup) before tagging.
If a publish command timed out, [check npm for the version](#interrupted-publication) before retrying.

## Prepare a version

1. Keep unreleased user-visible changes under `Unreleased` in `CHANGELOG.md`. Before release, create `## <version> - YYYY-MM-DD` and `docs/releases/v<version>.md` starting with `# Crafleet <version>`.
2. Link the version in the [changelog](../CHANGELOG.md) to its release notes. Keep the overview, upgrade steps and compatibility changes for that version in the notes.
   Run `pnpm check:release-notes` to verify the package version, dated changelog heading, filename and title.
3. Commit a clean, signed release on `master`, push it, and wait for the full required CI matrix.
4. Run `pnpm release:prepare`, create the exact `v<version>` tag at that commit, then run `pnpm release:check`.

The release checks verify the signer, confirm that `origin/master` contains the commit and compare the package, changelog, notes and tag versions.
The receipt must match the commit and the tarball's size and hash.
When changing the authorized signer, update `.github/keys/release-signing-key.asc` and both fingerprint checks together.

## Trusted publishing

Push the protected version tag once the [repository rules and npm trust](#repository-owner-setup) are in place.
The [publish job](../.github/workflows/ci.yml) runs only on a protected tag push with `CRAFLEET_NPM_TRUSTED_PUBLISHING=true`.
A manual workflow run skips publication.

After the required CI jobs pass and the release owner approves the `npm` environment, CI prepares the tarball.
It creates the GitHub release from the tracked notes, publishes and verifies the console addon JARs and checksums, then publishes the tarball to npm with provenance.

### Local publication

Crafleet's first npm release established package ownership before the project configured trusted publishing.
Local publication has no provenance. Use this route only for an explicitly authorized local release.

1. Authenticate with `npm login --auth-type=web --registry=https://registry.npmjs.org/` and verify the account with `npm whoami`.
2. Push the verified tag. Run `node scripts/release-addons.mjs` with `GITHUB_REF_NAME=v<version>` and `GITHUB_REPOSITORY=sya-ri/crafleet`.
3. Wait for the addon helper to verify the public assets against the checksums embedded in the CLI. It never replaces existing assets.
4. Run `pnpm release:publish`.

### Repository-owner setup

The version-controlled rulesets require signed master commits and prevent force pushes/deletion; release tags cannot be moved or deleted. The `npm` environment is restricted to version tags and requires the release owner's review.

When initially configuring these protections, apply the reviewed files:

```sh
gh api --method POST repos/sya-ri/crafleet/rulesets --input .github/rulesets/master.json
gh api --method POST repos/sya-ri/crafleet/rulesets --input .github/rulesets/release-tags.json
gh api --method PUT repos/sya-ri/crafleet/environments/npm --input .github/environments/npm.json
gh api --method POST repos/sya-ri/crafleet/environments/npm/deployment-branch-policies --field name='v*' --field type=tag
```

After the initial npm and GitHub release exists, configure trust as the package owner. Inspect existing settings before reapplying setup:

```sh
npm trust github crafleet --file ci.yml --repo sya-ri/crafleet --env npm --allow-publish --yes
npm trust list crafleet
gh variable set CRAFLEET_NPM_TRUSTED_PUBLISHING --repo sya-ri/crafleet --body true
```

Set the variable only after the trust relationship and protections are active. Keep registry tokens out of Git and GitHub; CI uses trusted publishing.

## Interrupted publication

Check the exact version on npm first.
A publish command can lose its connection after npm has accepted the package.

- If the version exists, publication is complete. The public GitHub addon assets should already match the package. Inspect them if a later step failed and never replace their bytes.
- If a local publish stopped and the version is absent, inspect `artifacts/.release-publish.lock`. Confirm that no npm or Node publisher still owns it. Remove only that stale lock and its matching staged `.release-*.tgz`, run `pnpm release:check` and retry.
- If CI failed and the version is absent, fix the cause without moving the tag. Recheck npm before rerunning the failed workflow.
