# Previewing and publishing /notes/

`/notes/` is built by [Quartz](https://quartz.jzhao.xyz), separately from the rest of the
site (Jekyll). This is how to see your drafts on your own computer, and
how to publish them.

This repo is public, so git ignores `notes/`. Only encrypted pages are committed, in
`_notes-site/`. That also means **git does not back up your drafts**.

Run every command from the main folder of this repo.

## First time only: set up Quartz

You need [Node.js](https://nodejs.org) 22 or newer. This puts Quartz in `.quartz-src/`,
which git ignores, and points it at the drafts in `notes/`. The long code is the Quartz
version the live site uses (`QUARTZ_REF` in `_quartz/publish-notes.py`).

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
cp _quartz/quartz.ts .quartz-src/ && cp _quartz/custom.scss .quartz-src/quartz/styles/ && cp _sass/_notion.scss .quartz-src/quartz/styles/_site-notion.scss && cp _quartz/components/*.tsx .quartz-src/quartz/components/
```

## Start the preview

```bash
(cd .quartz-src && npx quartz build --serve --port 8081 --wsPort 3002)
```

Wait for "Started a Quartz server", then open <http://localhost:8081>. Leave the terminal
open while you work: saving a note in Obsidian rebuilds the page and refreshes the browser.

To stop it, press `Ctrl+C` in that terminal.

## Publish

```bash
python3 _quartz/publish-notes.py
```

It asks for the `/notes/` password twice, then builds the encrypted pages. The first run
takes longer because it downloads Quartz. Then commit `_notes-site/` and push `main`:

```bash
git add _notes-site && git commit -m "Update /notes/" -- _notes-site && git push
```

- **Use a long password**, such as four or more random words. Anyone can download the
  encrypted pages and try to guess it.
- **To change the password,** run the script with the new one and push. Older versions stay
  in git's history and still open with the old password.
- **What gets published:** notes and the images in them. Other files (PDFs, canvases, bases)
  can't be encrypted, so they're left out and listed at the end.
- **What isn't hidden:** the number of notes, their rough sizes and when you published.
- **Titles** show in the menu, search and page once unlocked. Browser tabs just say
  "drafts". Tags, descriptions and the contents list aren't published.
- **If it stops with "readable text found",** nothing was published. The message names the
  note to look at.

## Good to know

- **No password locally.** The password is only added by the publish script. While the
  preview runs, others on the same Wi-Fi may be able to open it, so stop it on public networks.
- **What doesn't show up:** notes with `draft: true`, and anything in `private/`.
  Notes made from the note template start with `draft: true`; remove that line to publish
  them. Templates do get published, as pages to copy from.
- Don't use `npx quartz sync`; it's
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
