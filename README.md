# ba3a.dev

This is the content repository of two static sites, built with the coffer engine and published to Cloudflare Pages by a push to `main`:

- **ba3a.dev** (English): projects, project documentation and a devlog.
- **my.ba3a.dev** (Russian): a personal blog about woodworking and hiking.

The engine, coffer, is a separate project, [ba3a/coffer](https://github.com/ba3a/coffer), pinned in `package.json`. Everything else here is configuration, themes and content for the two sites.

To write a post, add a project or set up a new computer, read [AUTHORING.md](AUTHORING.md).

To go live, run the sites or upgrade the engine, read [OPERATIONS.md](OPERATIONS.md).

## Structure

| Path | What it holds |
| ---- | ------------- |
| `content/ba3a.dev/`, `content/my.ba3a.dev/` | Posts, project declarations and texts, the home page, `tags.yaml` and `series.yaml` of each blog. |
| `themes/ba3a/`, `themes/my/` | The look of each site: templates, styles, fonts and strings. |
| `coffer.yaml` | The configuration of both sites and of the media store. |
| `media.lock.json` | The list, by content hash, of the original photos and videos, which are kept in a private R2 bucket and not in git. |
| `generators/` | Scripts that generate project references (for specloop). |
| `build-support/` | Files the project reference builds need (the Dokka setup for roto). |
| `scripts/` | Repository scripts: git hook setup, placeholder pictures, the brand and social pictures of both sites, deploy preparation, the Cloudflare setup, the split of the engine into its own repository, and their tests. |
| `deploy/` | Response headers for Cloudflare Pages. |
| `.github/workflows/` | Deploy, scheduled refresh and keepalive workflows. |

## Commands

Install with `npm install` (see [AUTHORING.md](AUTHORING.md#set-up-a-new-computer) for the one setup step, `.env.local`). Node 24 is required.

| Command | What it does |
| ------- | ------------ |
| `npm run dev` | Previews both sites with live reload, drafts and scheduled posts included. |
| `npm run new -- devlog "Title"` | Creates a draft post (`blog` is the id of the blog of my.ba3a.dev). |
| `npm run build` | Builds both sites into `dist/`. |
| `npm run check` | Checks the finished build in `dist/`. |
| `npm test` | Runs the script and generator tests, builds and checks a fixture site and tests it, and runs the layout tests in a browser. Offline. |
| `npm run test:layout` | Runs only the layout tests (theme frame, header, landing, contents, game, print) in a browser. |
| `npm run check:real` | Builds the real sites and checks their invariants. Needs the network, JDK 21 and the media originals. |

`npm test` needs no network, no clone and no Gradle. It builds a fixture site (`scripts/site-test/fixtures/site/`), so a change of content never fails it. It needs a Chromium-based browser (Chrome, Edge or Chromium) for the layout tests; set `CHROME_PATH` when the script does not find it. It takes about 2.5 minutes. `npm run check:real` builds the real sites: it needs the network (the roto and specloop documentation is cloned from public repositories), JDK 21 (the roto API reference is generated with Gradle and Dokka) and the media originals, which it restores itself. Further scripts are `test:scripts`, `test:generators`, `test:sites` and `test:layout`. They need no order: run any of them, or one test file with `node --test`, alone or at the same time. The tests that read the fixture site build it when it is missing or an input has changed; `npm run build:fixture` always builds it.

## Licenses

- The **content** of the sites (texts, photos, project pages) is all rights reserved. The footers of both sites say so.
- The engine, coffer, is released under the Apache License 2.0; see [LICENSE](https://github.com/ba3a/coffer/blob/v0.1.0/LICENSE) and [NOTICE](https://github.com/ba3a/coffer/blob/v0.1.0/NOTICE).
- The rest of the repository (themes, scripts, configuration) is not part of the engine and is not covered by its license. This repository has no license file of its own.
