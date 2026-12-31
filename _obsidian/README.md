# Library Databases

An Obsidian plugin for editing the lists in `content/_data/` with forms: private doctors, mental
health support, friends, helplines and callouts
(the sharing notices and warnings in `notices.yml`).

The plugin itself (`main.js`, `manifest.json`, `styles.css`) is in `assets/library-databases/`, because
LiveSync shares `assets/` with every editor. The website leaves that folder out. Its source is here.

## Install it

Copy the folder `assets/library-databases` into `.obsidian/plugins/`, then turn on **Library Databases**
in **Settings → Community plugins**. Editors follow the steps in `notes/guides/website.md`.

To update it, copy the folder again, then reload Obsidian.

## Use it

Click the database icon in the left-hand bar, or press **Cmd/Ctrl+P** and choose **Library Databases: Open**.

- **Add new** is a form for a new entry.
- **Edit existing** lists what's there. Search, then click **Edit** to change or remove something.

Nothing is saved until you click the button at the end of the form. After that it syncs to everyone,
and goes on the website the next time someone publishes. **Undo last change** works until you make
another change or close the tab.

Entries are shown in alphabetical order, here and on the website, whatever order they have in the
file. The exception is the website's helplines, which stay in the file's order.

Renaming a callout also updates the pages in `content/` and `notes/` that use it. `community` can't be
renamed, because the site falls back to it. If you rename `transcend`, also change it in `NOTICES` in
`_tools/notion2jekyll.py`, which is only used for bringing in pages from Notion.

These still have to be done in the file itself: the colours of doctor labels (a new label is plain),
new sections on the Friends page, and the order of the helplines.

## Change it

The forms are described in `library-databases/src/databases.js`. After a change:

```bash
cd ~/tcd-library/_obsidian/library-databases && npm install && npm test && npm run build
```

The build goes to `assets/library-databases/`, so it syncs to editors straight away, but nobody's Obsidian
uses it until they copy it over. Raise the version in `manifest.json` there, and tell editors to update.

Delete `node_modules` afterwards, so that Obsidian doesn't search it.
