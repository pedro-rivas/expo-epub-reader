# Releasing

Pushing a version tag (`v1.2.3`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml). It:

1. checks the tag matches `package.json` and that `CHANGELOG.md` has an entry for the version;
2. runs the typecheck, lint, unit and book QA tests;
3. publishes to npm with **trusted publishing**, so no npm token is stored anywhere and npm adds provenance automatically;
4. waits until npm serves the new version (npm processes new versions for a few minutes), then installs it in a clean project and parses a book with it;
5. creates the GitHub release, using the CHANGELOG entry as its notes.

Versions with a pre-release suffix (`1.3.0-beta.1`) are published under the npm `next` tag and marked as pre-releases on GitHub. A version that is already on npm is not published again, so re-running the workflow is safe.

## One-time setup (npmjs.com)

From a terminal (npm asks you to confirm with two-factor authentication):

```sh
npx npm@11 trust github expo-epub-reader --file release.yml --repo pedro-rivas/expo-epub-reader --allow-publish
npx npm@11 trust list expo-epub-reader   # check it
```

Or on npmjs.com, open **expo-epub-reader → Settings → Trusted publishing** and add a GitHub Actions publisher:

| Field | Value |
| --- | --- |
| Organization or user | `pedro-rivas` |
| Repository | `expo-epub-reader` |
| Workflow filename | `release.yml` |
| Environment name | *(empty)* |
| Allowed actions | tick **npm publish** |

- **Allowed actions:** publishers created after 3 September 2026 only allow `npm stage publish` unless **npm publish** is ticked.
- **First publish:** a new publisher must complete a publish within 2 days, or it expires and has to be recreated.
- **Afterwards (recommended):** set **Settings → Publishing access** to *Require two-factor authentication and disallow tokens*. Local `npm publish` still works with two-factor authentication, but no token can publish.

## Making a release

1. **Update the CHANGELOG:** in `CHANGELOG.md`, turn the changes since the last release into an entry headed `## 1.2.3 — YYYY-MM-DD`.
2. **Bump the version** without creating a tag yet:

   ```sh
   npm version 1.2.3 --no-git-tag-version
   ```

3. **Land it on `main`:** commit both files (for example "Release 1.2.3"), open a PR and merge it once CI passes.
4. **Tag the merge commit** on `main`:

   ```sh
   git switch main && git pull
   git tag v1.2.3 && git push origin v1.2.3
   ```

5. **Watch the run:** follow the **Release** workflow in the repository's Actions tab.

You can check a release locally before tagging:

```sh
node internal/release/release.js check v1.2.3   # tag ↔ package.json ↔ CHANGELOG
node internal/release/release.js notes 1.2.3    # the GitHub release notes
```

## Troubleshooting

- **Tag check fails:** the tag doesn't match `package.json`, usually because it was pushed before the release commit was merged. Nothing was published. Delete the tag (`git tag -d v1.2.3 && git push origin :refs/tags/v1.2.3`), merge the release PR, and tag again.
- **`E404 Not Found - PUT …/expo-epub-reader`:** npm didn't accept the workflow as a trusted publisher. Run `npx npm@11 trust list expo-epub-reader`. If there's no GitHub entry, or its repository or workflow file is wrong, set it up as in *One-time setup*.
- **Re-running:** a failed run can be re-run with `gh run rerun <run id>`. A version that is already on npm isn't published again; the run goes on to create the GitHub release.
