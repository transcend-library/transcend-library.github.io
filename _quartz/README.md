# Previewing /notes/ with Quartz

`/notes/` is built by [Quartz](https://quartz.jzhao.xyz), separately from the rest of the
site (Jekyll). This is how to see your drafts on your own computer before publishing.

Run every command from the main folder of this repo.

## First time only: set up Quartz

You need [Node.js](https://nodejs.org) 22 or newer. This puts Quartz in `.quartz-src/`,
which git ignores, and points it at the drafts in `notes/`. The long code is the Quartz
version the live site uses (`QUARTZ_REF` in `.github/workflows/pages.yml`).

```bash
git clone https://github.com/jackyzha0/quartz.git .quartz-src
git -C .quartz-src checkout 97a2d05f80c4c50534959b1d0d41cc4b3895625e
rm -rf .quartz-src/content
ln -s ../notes .quartz-src/content
ln -sf ../_quartz/quartz.config.yaml .quartz-src/quartz.config.yaml
cp assets/img/favicon.png .quartz-src/quartz/static/icon.png
cp assets/img/social-card.png .quartz-src/quartz/static/og-image.png
npm ci --prefix .quartz-src
```

Then copy in the site's styling:

```bash
cp _quartz/quartz.ts .quartz-src/ && cp _quartz/custom.scss .quartz-src/quartz/styles/ && cp _quartz/components/SiteChrome.tsx .quartz-src/quartz/components/
```

## Start the preview

```bash
(cd .quartz-src && npx quartz build --serve --port 8081 --wsPort 3002)
```

Wait for "Started a Quartz server", then open <http://localhost:8081>. Leave the terminal
open while you work: saving a note in Obsidian rebuilds the page and refreshes the browser.

To stop it, press `Ctrl+C` in that terminal.

## Good to know

- **No password locally.** The password is only added when the site is published. While the
  preview runs, others on the same Wi-Fi may be able to open it, so stop it on public networks.
- **What doesn't show up:** notes with `draft: true`, and anything in `templates/` or
  `private/`. (If you edit a template while the preview is running, it may appear until you
  restart the preview. It won't be published.)
- **Publishing** happens when you push `main` to GitHub. Don't use `npx quartz sync`; it's
  for a different kind of setup.
- **Changing how /notes/ looks:** changes to `quartz.config.yaml` are picked up by
  themselves. After editing anything else in `_quartz/`, stop the preview (copying while it
  runs can crash it), run the styling copy command above again, then start it again. If the
  page looks half-updated, hard-refresh it (`Cmd+Shift+R`).

## If something goes wrong

- **"Port 8081 is already in use":** a preview is already running; try
  <http://localhost:8081>. To run a second one, use `--port 8083 --wsPort 3004` instead.
- **"command not found: npx":** install [Node.js](https://nodejs.org) 22 or newer.
- **Warnings about Excalidraw, or notes "not yet tracked by git":** safe to ignore, unless
  you use Excalidraw drawings.
- **Quartz stops with an error:** read the "Reason" line. It's often a typo in the
  settings between the `---` lines at the top of a note.
