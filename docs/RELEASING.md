# Releasing

Pushing a version tag publishes the extension. GitHub Actions runs all tests, publishes the tested
package to the VS Code Marketplace, and creates a GitHub release with the changelog notes.

## Each release

1. Set the new version: `npm version 2.7.0 --no-git-tag-version`
2. Add a `## [2.7.0] - YYYY-MM-DD` section to `CHANGELOG.md`.
3. Commit, and get it onto `main` with CI passing.
4. Tag that commit and push the tag:

   ```bash
   git tag v2.7.0
   git push origin v2.7.0
   ```

The release stops before publishing if the tag, `package.json` and changelog disagree, or a test fails.
If a step fails for a temporary reason, use **Re-run failed jobs** on GitHub.
A version can't be published twice: to fix a published release, release a new version.

## One-time setup

The Marketplace trusts this repository's workflow, so there is no token to store or renew.

1. Open <https://marketplace.visualstudio.com/manage> and select the publisher `hsynkmk`.
2. Select **Trusted Publishing**, then **Create**.
3. Enter the owner `hsynkmk`, repository `Advanced-MD-to-PDF` and workflow `publish.yml`. Leave the
   environment empty.

Renaming `publish.yml` or moving the repository means updating this entry.

## Minimum VS Code version

When raising `engines.vscode`, also change `@types/vscode` in `package.json`, the version in
`.github/workflows/ci.yml`, and the requirement in the README.
