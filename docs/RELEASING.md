# Releasing

1. Move the notes under `[Unreleased]` in `CHANGELOG.md` and `apps/web/src/data/changelog.ts` to the new version and date.
2. Set the same version in every `package.json`, and in the `McpServer` call in `apps/worker/src/index.ts`.
3. Merge to `main` and wait for CI.
4. Tag that commit and push the tag:

   ```bash
   git tag v0.3.0
   git push origin v0.3.0
   ```

The tag starts `.github/workflows/release.yml`. It runs CI again, then pushes the Docker image to GHCR. It also publishes to npm and deploys the Cloudflare Worker when those are set up. Create the GitHub release by hand from the changelog.

## Publishing to npm from GitHub Actions

This uses npm [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored in GitHub and each release carries a provenance statement. Set it up once:

1. On npmjs.com, open the `hivemd` package, then **Settings → Trusted publisher → GitHub Actions**.
2. Enter organization or user `pyaephyomaungdev`, repository `HiveMD`, workflow filename `release.yml`. Leave the environment empty.
3. In the GitHub repository, add the Actions variable `NPM_TRUSTED_PUBLISHING` with the value `true`.

Until then the npm job is skipped, and `pnpm publish:npm` publishes from your machine.

## Deploying the Cloudflare Worker

Add the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets, and a D1 `database_id` in `wrangler.jsonc`. Without them the job is skipped.
