"""Builds the password-protected /notes/ site from notes/ into _notes-site/.

Run it on your own computer, then commit _notes-site/. The Markdown in notes/
is ignored by git, so GitHub only ever gets encrypted pages.

Usage: python3 _quartz/publish-notes.py

It asks for the /notes/ password (or reads NOTES_PASSWORD, if set).

Quartz encrypts the body of each note but not its title, description, tags, file
name or images, so this script also:
  - gives every page a neutral file name (n-1a2b3c...), and updates links to it
  - puts images inside the encrypted text
  - removes titles, contents lists and other details from the unencrypted part
  - stops without publishing if it still finds readable text from a note
"""

import base64
import getpass
import hashlib
import hmac
import html
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote

# The Quartz version /notes/ is built with. To upgrade, change this to a newer
# commit from https://github.com/jackyzha0/quartz/commits/v5 and check the result.
QUARTZ_REF = "97a2d05f80c4c50534959b1d0d41cc4b3895625e"

ROOT = Path(__file__).resolve().parent.parent
NOTES = Path(os.environ.get("NOTES_DIR", ROOT / "notes")).resolve()
OUTPUT = Path(os.environ.get("NOTES_OUTPUT", ROOT / "_notes-site")).resolve()
QUARTZ = ROOT / ".quartz-publish"

SKIP_FOLDERS = {"templates", "private"}
IMAGES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"}

MD_LINK = re.compile(r'(!?)\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)')
WIKI_LINK = re.compile(r"(!?)\[\[([^\]|#]*)(#[^\]|]*)?(?:\|([^\]]*))?\]\]")


def get_password():
    password = os.environ.get("NOTES_PASSWORD")
    if not password:
        password = getpass.getpass("Password for /notes/: ")
        if password != getpass.getpass("Same password again: "):
            sys.exit("The passwords didn't match. Nothing was changed.")
    if not password:
        sys.exit("The password can't be empty. Nothing was changed.")
    if len(password) < 16:
        print("Warning: this password is short. Anyone can download the encrypted")
        print("pages and try to guess it; four or more random words is safer.")
    return password


def run(*command, cwd=None):
    subprocess.run([str(part) for part in command], cwd=cwd, check=True)


def set_up_quartz():
    if not (QUARTZ / ".git").exists():
        run("git", "clone", "--quiet", "https://github.com/jackyzha0/quartz.git", QUARTZ)
    head = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=QUARTZ, check=True, capture_output=True, text=True
    ).stdout.strip()
    if head != QUARTZ_REF:
        run("git", "fetch", "--quiet", "origin", QUARTZ_REF, cwd=QUARTZ)
        run("git", "checkout", "--quiet", "--force", QUARTZ_REF, cwd=QUARTZ)
    installed = QUARTZ / "node_modules" / ".installed-for"
    if not installed.exists() or installed.read_text() != QUARTZ_REF:
        run("npm", "ci", cwd=QUARTZ)
        installed.write_text(QUARTZ_REF)

    # Site look: layout tweaks, header, sidebar credit, styles, icons.
    shutil.copy(ROOT / "_quartz/quartz.config.yaml", QUARTZ)
    shutil.copy(ROOT / "_quartz/quartz.ts", QUARTZ)
    for component in (ROOT / "_quartz/components").glob("*.tsx"):
        shutil.copy(component, QUARTZ / "quartz/components")
    shutil.copy(ROOT / "_quartz/custom.scss", QUARTZ / "quartz/styles")
    shutil.copy(ROOT / "assets/img/favicon.png", QUARTZ / "quartz/static/icon.png")
    shutil.copy(ROOT / "assets/img/social-card.png", QUARTZ / "quartz/static/og-image.png")
    run("npx", "quartz", "plugin", "install", "--from-config", cwd=QUARTZ)


class Note:
    def __init__(self, path, password):
        self.path = path
        self.relative = path.relative_to(NOTES)
        text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        front, self.body = "", text
        match = re.match(r"---\n(.*?)\n?---[ \t]*(?:\n|$)", text, re.S)
        if match:
            front, self.body = match.group(1), text[match.end():]
        self.is_draft = bool(re.search(r"^draft:\s*[\"']?true\b", front, re.M | re.I))
        title = re.search(r"^title:[ \t]*(.+?)[ \t]*$", front, re.M)
        self.title = title.group(1).strip("\"'") if title else path.stem
        self.is_home = self.relative == Path("index.md")
        # Keyed with the password, so names can't be guessed and checked.
        key = hmac.new(password.encode(), self.relative.as_posix().encode(), hashlib.sha256)
        self.slug = "index" if self.is_home else "n-" + key.hexdigest()[:16]


def collect(password):
    notes, files, skipped = [], [], []
    for path in sorted(NOTES.rglob("*")):
        parts = path.relative_to(NOTES).parts
        if not path.is_file() or any(p.startswith(".") for p in parts):
            continue
        if SKIP_FOLDERS & set(parts[:-1]):
            continue
        if path.suffix.lower() == ".md":
            note = Note(path, password)
            if not note.is_draft:
                notes.append(note)
        elif path.suffix.lower() in IMAGES:
            files.append(path)
        else:
            skipped.append(path.relative_to(NOTES))
    return notes, files, skipped


def find(target, note, candidates):
    """The file a link points to: relative to the note, then notes/, then by name."""
    names = [target, target + ".md"]
    for base in (note.path.parent, NOTES):
        for name in names:
            wanted = Path(os.path.normpath(base / name))
            if wanted in candidates:
                return wanted
    for path in candidates:
        if path.name.lower() in (n.lower() for n in names):
            return path
    return None


def image_tag(path, alt, width=""):
    kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    data = base64.b64encode(path.read_bytes()).decode()
    size = f' width="{width}"' if width.isdigit() else ""
    return f'<img src="data:{kind};base64,{data}" alt="{html.escape(alt)}"{size}>'


def rewrite(note, by_path, images):
    candidates = [*by_path, *images]

    def markdown_link(match):
        embed, text, bracketed, plain = match.groups()
        target = unquote(bracketed or plain)
        if re.match(r"[a-z][a-z0-9+.-]*:|#|/", target, re.I):
            return match.group(0)
        name, _, anchor = target.partition("#")
        found = find(name, note, candidates)
        if found in by_path:
            anchor = "#" + anchor.replace(" ", "%20") if anchor else ""
            return f"{embed}[{text}]({by_path[found].slug}.md{anchor})"
        if found and embed:
            alt, _, width = text.rpartition("|") if "|" in text else (text, "", "")
            return image_tag(found, alt, width)
        return match.group(0)

    def wiki_link(match):
        embed, name, anchor, label = match.groups()
        found = find(name.strip(), note, candidates) if name.strip() else None
        if found in by_path:
            target = by_path[found]
            text = "" if embed else "|" + (label or target.title)
            return f"{embed}[[{target.slug}{anchor or ''}{text}]]"
        if found and embed:
            return image_tag(found, found.stem, label or "")
        return match.group(0)

    return WIKI_LINK.sub(wiki_link, MD_LINK.sub(markdown_link, note.body))


def stage(notes, images, password, folder):
    by_path = {note.path: note for note in notes}
    for note in notes:
        # json.dumps gives a double-quoted string, which is also valid YAML.
        front = f"title: {json.dumps(note.title)}\npassword: {json.dumps(password)}"
        # The table of contents would show every heading without the password.
        front += "\nenableToc: false"
        # The page heading is removed below, so put it in the encrypted part.
        heading = "" if note.is_home else f"# {note.title}\n\n"
        body = heading + rewrite(note, by_path, images)
        (folder / f"{note.slug}.md").write_text(f"---\n{front}\n---\n\n{body}", encoding="utf-8")


def clean(site):
    """Removes note details from the part of each page that isn't encrypted."""
    (site / "CNAME").unlink(missing_ok=True)
    for path in site.rglob("*-og-image.webp"):
        if path.name != "index-og-image.webp" or path.parent != site:
            path.unlink()
    for path in site.glob("n-*.html"):
        page = path.read_text(encoding="utf-8")
        page = re.sub(r"<title>.*?</title>", "<title>drafts · transcend library</title>", page, flags=re.S)
        page = re.sub(r'<meta (?:name|property)="(?:og:|twitter:|description)[^>]*>', "", page)
        page = re.sub(r'<nav class="breadcrumb-container.*?</nav>', "", page, flags=re.S)
        page = re.sub(r'<h1 class="article-title.*?</h1>', "", page, flags=re.S)
        page = re.sub(r'<details class="note-properties.*?</details>', "", page, flags=re.S)
        path.write_text(page, encoding="utf-8")


def check(site, notes, password):
    """Stops if a page isn't encrypted or if any note text is readable."""
    problems = []
    for note in notes:
        page = site / f"{note.slug}.html"
        if not page.exists():
            problems.append(f"{note.relative}: no page was built")
        elif "data-encrypted=" not in page.read_text(encoding="utf-8"):
            problems.append(f"{note.relative}: the page isn't encrypted")

    pages = {
        p: html.unescape(p.read_text(encoding="utf-8")).lower()
        for p in site.rglob("*")
        if p.suffix in (".html", ".json", ".xml")
    }
    normal = pages.get(site / "404.html", "")
    for note in notes:
        lines = [line.strip().lstrip("#>*-+ ").strip() for line in note.body.split("\n")]
        phrases = [line for line in lines if len(line) >= 20]
        phrases += [h.strip() for h in re.findall(r"^#+ (.{6,})$", note.body, re.M)]
        if not note.is_home:
            phrases += [p for p in (note.title, note.path.stem) if len(p) >= 6]
        for phrase in phrases:
            if phrase.lower() in normal:
                continue  # part of the site's own menus
            if any(phrase.lower() in text for text in pages.values()):
                problems.append(f"{note.relative}: readable text found ({phrase[:40]!r})")

    # Apart from its encrypted text and address, every note's page should be the
    # same. A difference means something about the note is showing.
    shells = {}
    for note in notes:
        page = site / f"{note.slug}.html"
        if note.is_home or not page.exists():
            continue
        shell = page.read_text(encoding="utf-8").replace(note.slug, "")
        shell = re.sub(r'data-encrypted="[^"]*"', "", shell)
        shell = re.sub(r'"(explorer|list)-\d+"', "", shell)  # Quartz's page counters
        shells.setdefault(shell, note)
    if len(shells) > 1:
        names = ", ".join(str(note.relative) for note in shells.values())
        problems.append(f"details outside the encrypted text differ between: {names}")
    if any(password.lower() in text for text in pages.values()):
        problems.append("the password itself appears in the site")
    if problems:
        sys.exit("Stopped; _notes-site/ was not changed:\n  " + "\n  ".join(problems))


def main():
    if not (NOTES / "index.md").is_file():
        sys.exit(f"{NOTES} has no index.md. Nothing was changed.")
    password = get_password()
    notes, images, skipped = collect(password)
    set_up_quartz()

    # The temporary folder holds readable notes; it's deleted even on errors.
    with tempfile.TemporaryDirectory(prefix="notes-") as temp:
        staged, site = Path(temp, "content"), Path(temp, "site")
        staged.mkdir()
        stage(notes, images, password, staged)
        run("npx", "quartz", "build", "-d", staged, "-o", site, cwd=QUARTZ)
        clean(site)
        check(site, notes, password)
        if OUTPUT.exists():
            shutil.rmtree(OUTPUT)
        shutil.copytree(site, OUTPUT)

    print(f"\nEncrypted {len(notes)} notes into {OUTPUT.name}/. Commit that folder to publish them.")
    if skipped:
        print("Left out (only notes and images can be encrypted):")
        for path in skipped:
            print(f"  {path}")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f"Stopped: {error.cmd[0]} failed. _notes-site/ was not changed.")
