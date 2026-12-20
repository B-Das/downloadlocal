# DownloadLocal

[Open the live app](https://downloadlocal.pages.dev/) · [License](LICENSE)

Download public Instagram and Facebook photos, carousels, and Reels as individual files. Paste a post link, preview the available attachments, then select **Download** on each item. Use only with permission and in accordance with platform terms.

The hosted app runs on Cloudflare Pages and Workers. The desktop version uses Node.js, Python, and FFmpeg. Availability and quality depend on what each platform exposes publicly.

## Run locally

Install Node.js with npm, Python with pip, and FFmpeg with FFprobe. Make sure the commands are on your PATH. On Windows, launch **Start V2.cmd** or run the following commands.

```sh
git clone https://github.com/B-Das/downloadlocal.git
cd downloadlocal
npm ci
npm run setup:local
npm start
```

Open [localhost on port 8788](http://127.0.0.1:8788/). Run `npm test` and `npm run typecheck` to check the project without contacting social platforms.

## Public Cloudflare app

[Open Still](https://downloadlocal.pages.dev/). No sign-in is required. The resolver limits each client to about 12 requests per minute per Cloudflare location. The site requires no tunnel, local process, container or paid API. Cloudflare quotas and upstream availability apply.

This build uses cloud/wrangler.jsonc, independent of the original disabled Worker probe. The Worker reads bounded public HTML, identifies post attachments and returns temporary source URLs. The browser fetches media directly. For high-resolution Reels, the browser downloads video and AAC audio separately and combines them in an MP4 without re-encoding. The preview can be lower resolution. Track limits are 96 MB for video and 12 MB for audio. If combining fails, the app requests the standard video and reports the downgrade. Manual saving remains available when the browser cannot read the standard file. Some devices cannot play VP9 or AV1. Public pages can change or decline requests. Only use with permission.

### Direct Facebook photos on desktop

Facebook sometimes redirects the Worker to login. For these links the free Still photo helper requests the public photo metadata from the browser, without Facebook account cookies. It only accepts a numeric photo ID from this Still site. It also checks single photos returned by the Share link resolver for a larger matching image. The extension does not handle private posts.

On this PC open chrome://extensions or edge://extensions, enable Developer mode, choose Load unpacked, and select the photo-helper folder in this project. On another computer download still-photos.zip from the hosted site, extract it and select that folder. Reload the app and check for Connected. Keep the folder while using the extension. Remove the extension in the same browser settings to stop using it. The extension is separate from site updates. Reload it after changing the local files or download a new copy when the helper changes.

For a live comparison use tests/helper-live.mjs with a local reference file followed by the authorized direct and Share links. The test uses a temporary Chromium profile with the hosted ZIP, compares every saved byte and checks offline dimensions. Set CHROME_TEST_BIN to a compatible Chromium test executable if the Playwright default is unavailable.

### Deploy your own copy

Create a Cloudflare Pages project and a Worker in your own account. Before deploying, replace the project name in `package.json`, `cloud/wrangler.jsonc`, and `pages/wrangler.jsonc`. Update the hostname in `photo-helper/manifest.json`, `photo-helper/worker.js`, and `tests/helper-live.mjs` to your own Pages domain. Keep the extension restricted to your exact origin. The separate `cloud:redirect` script is specific to the original legacy site and is unnecessary for forks.

### Automatic deployments

GitHub Actions owns production deployments. Keep Cloudflare's separate Workers Builds trigger disabled to prevent it from replacing the production API with the legacy probe. The workflow checks both the Pages `/version.txt` file and the API's `X-Deploy-Commit` header against the pushed commit.

Push to `main` to run [Deploy DownloadLocal](https://github.com/B-Das/downloadlocal/actions/workflows/deploy.yml). GitHub Actions installs locked dependencies, checks TypeScript, runs tests, and builds the cloud app and helper ZIP. After these checks pass it deploys the Worker followed by Pages, then checks the live homepage and API. Deployments are sequential, so if Pages fails after the Worker updates, check both deployments and rerun the workflow. Other branches and pull requests do not deploy.

The workflow uses the repository variable `CLOUDFLARE_ACCOUNT_ID` and Actions secret `CLOUDFLARE_API_TOKEN`. Scope the token to the target account with Cloudflare Pages Edit and Workers Scripts Edit. Never commit the token. Forks must update the repository guard, target names, and smoke-test URLs before enabling deployments.

### Manual updates

1. Run `npm.cmd run typecheck`, `npm.cmd test` and `npm.cmd run cloud:check`.
2. Run `npm.cmd run cloud:dev` and test at http://127.0.0.1:8790/. Stop the preview before restarting it.
3. Run `npm.cmd run cloud:deploy` to update the downloadlocal Worker and then the downloadlocal Pages site. The Pages function forwards API requests through a service binding. The optional legacy redirect is excluded from automatic updates. If signed out, use `npx.cmd wrangler login` first.
4. Open the hosted URL in a private window. Check that it opens without a password. Test an authorized photo and Reel from each platform. Save, disconnect and open each file from storage. For automated tests set STILL_CLOUD to the trusted deployed origin in PowerShell and run tests/live.mjs as described below.
5. For rollback select the downloadlocal Pages project or the downloadlocal Worker under Workers & Pages and choose the corresponding tested deployment. The still-private-downloader Worker only redirects the previous URL.

## Desktop downloader

Open **Start V2.cmd** on Windows. The app listens only on [127.0.0.1:8788](http://127.0.0.1:8788/). Keep the server running while using it. A fresh install needs Node, npm, Python with pip, FFmpeg and FFprobe on PATH. Tested with Node 25.3.0 and Python 3.13.7. Manual setup uses npm.cmd ci, npm.cmd run setup:local and npm.cmd start.

Paste a public Instagram post or Reel, or a Facebook photo, post, share, Reel or Watch URL. Click **Get downloads** and download each attachment separately. Use only where you have permission. Anonymous access varies. If Facebook cannot verify a photo, try the link to the containing post. Albums, private posts, account cookies, and complete mixed-post coverage are unsupported.

Local mode adapts V1's public photo and Facebook attachment parsers and file range handling into independent copies. The Node server relays verified photo bytes without conversion. yt-dlp and FFmpeg prepare videos in .local-media. Results expire in ten minutes. Closing the process early can leave temporary files. No V1 server or dependencies are used.

Run npm.cmd test and npm.cmd run typecheck for offline checks. With Chrome installed and local mode running, use node tests/live.mjs followed by one or two authorized URLs in quotes. This performs real downloads, tests every returned attachment offline and removes the test copies.

## Worker experiment

The original Cloudflare plan remains separate. npm.cmd run build outputs the desktop UI in dist and the disabled Worker probe in worker-dist. npm.cmd run preview:worker serves the probe at port 8787. npm.cmd run test:e2e tests this probe with port 8787 free. This legacy probe remains disabled. Use the public Cloudflare app above for downloads.
