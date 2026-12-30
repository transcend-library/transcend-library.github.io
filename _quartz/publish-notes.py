"""Builds the encrypted /notes/ site from notes/ into _notes-site/.

Run it on your own computer, then commit _notes-site/. The Markdown in notes/
is ignored by git, so GitHub only ever gets encrypted pages.

Usage: python3 _quartz/publish-notes.py [--new-link]

It prints the access link, which has the key to the notes after the "#". Browsers
don't send that part to the website. --new-link replaces the link, so old ones stop
working once the new pages are pushed.

Quartz encrypts the body of each note but not its title, description, tags, file
name or images, so this script also:
  - gives every page a neutral file name (n-1a2b3c...), and updates links to it
  - puts images inside the encrypted text
  - removes titles, contents lists and other details from the unencrypted part
  - stops without publishing if it still finds readable text from a note
"""

import base64
import hashlib
import hmac
import html
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import unquote

# The Quartz version /notes/ is built with. To upgrade, change this to a newer
# commit from https://github.com/jackyzha0/quartz/commits/v5 and check the result.
QUARTZ_REF = "97a2d05f80c4c50534959b1d0d41cc4b3895625e"

ROOT = Path(__file__).resolve().parent.parent
NOTES = Path(os.environ.get("NOTES_DIR", ROOT / "notes")).resolve()
OUTPUT = Path(os.environ.get("NOTES_OUTPUT", ROOT / "_notes-site")).resolve()
QUARTZ = ROOT / ".quartz-publish"
KEY_FILE = ROOT / ".notes-access-key"

SITE = "https://transcend-library.github.io"
SKIP_FOLDERS = {"private"}
TEMPLATES = "templates"
GUIDES = "guides"
IMAGES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"}

MD_LINK = re.compile(r'(!?)\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)')
CODE = re.compile(r"^[ \t]*(`{3,}|~{3,})[^\n]*\n.*?^[ \t]*\1[ \t]*$|(?<!`)(`+)(?!`)[^\n]+?(?<!`)\2(?!`)", re.S | re.M)
WIKI_LINK = re.compile(r"(!?)\[\[([^\]|#]*)(#[^\]|]*)?(?:\|([^\]]*))?\]\]")


def get_key():
    """The random key in the access link, and whether it's new.

    It's kept in .notes-access-key, which git ignores, so the link stays the same
    from one publish to the next. --new-link makes a new one.
    """
    key = os.environ.get("NOTES_KEY")
    if not key and KEY_FILE.exists() and "--new-link" not in sys.argv:
        key = KEY_FILE.read_text().strip()
    if not key:
        return secrets.token_hex(32), True
    if not re.fullmatch(r"[0-9a-f]{64}", key):
        sys.exit(f"The key in {KEY_FILE.name} is damaged. Run this again with --new-link to replace it.")
    return key, False


def save_key(key):
    KEY_FILE.touch(mode=0o600)
    KEY_FILE.chmod(0o600)
    KEY_FILE.write_text(key + "\n")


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
    shutil.copy(ROOT / "_sass/_notion.scss", QUARTZ / "quartz/styles/_site-notion.scss")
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
        self.is_template = TEMPLATES in self.relative.parts[:-1]
        if self.is_template:
            self.is_draft = False  # "draft: true" is for notes made from the template
            settings = [line for line in front.split("\n") if line.strip() and not line.startswith("title:")]
            if settings:
                # The settings are the point of these, so show the whole file to copy.
                self.title = path.stem
                self.body = f"~~~~~markdown\n{text.rstrip()}\n~~~~~\n"
            if self.title.startswith("database - "):
                # File names can't have a colon.
                self.title = "Database: " + self.title.removeprefix("database - ")
            elif not self.title.lower().startswith("template"):
                self.title = f"Template: {self.title}"
        self.settings = dict(re.findall(r"^(\w+):[ \t]*(.+?)[ \t]*$", front, re.M))
        self.is_home = self.relative == Path("index.md")
        # Keyed with the password, so names can't be guessed and checked.
        key = hmac.new(password.encode(), self.relative.as_posix().encode(), hashlib.sha256)
        self.slug = "index" if self.is_home else "n-" + key.hexdigest()[:16]

    def sidebar_tags(self):
        """The sidebar group it goes in, and whether it comes first there. See quartz.config.yaml."""
        introductions = {"README.md": GUIDES, f"{TEMPLATES}/start here.md": TEMPLATES}
        if group := introductions.get(self.relative.as_posix()):
            return [group, "first"]
        if self.is_template:
            return [TEMPLATES]
        return [GUIDES] if self.relative.parts[0] == GUIDES else []


def collect(password):
    notes, files, skipped, drafts = [], [], [], []
    for path in sorted(NOTES.rglob("*")):
        parts = path.relative_to(NOTES).parts
        if not path.is_file() or any(p.startswith(".") for p in parts):
            continue
        if SKIP_FOLDERS & set(parts[:-1]):
            continue
        if path.suffix.lower() == ".md":
            note = Note(path, password)
            (drafts if note.is_draft else notes).append(note)
        elif path.suffix.lower() in IMAGES:
            files.append(path)
        else:
            skipped.append(path.relative_to(NOTES))
    return notes, files, skipped, drafts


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


def rewrite(note, text, by_path, images):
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

    return WIKI_LINK.sub(wiki_link, MD_LINK.sub(markdown_link, text))


def read_notices():
    """The wording in content/_data/notices.yml, by name."""
    text = (ROOT / "content/_data/notices.yml").read_text(encoding="utf-8")
    found = re.findall(r"^(\w+): *>-\n((?:[ \t]+.*\n?)+)", text, re.M)
    return {name: " ".join(line.strip() for line in body.splitlines()) for name, body in found}


def read_list(name):
    """One of the lists in content/_data/."""
    path = ROOT / "content/_data" / name
    # Python can't read YAML by itself, so this borrows the reader that comes with Quartz.
    script = ("import fs from 'node:fs'; import YAML from 'yaml';"
              "console.log(JSON.stringify(YAML.parse(fs.readFileSync(process.argv[1], 'utf8'))))")
    result = subprocess.run(["node", "--input-type=module", "-e", script, str(path)],
                            cwd=QUARTZ, capture_output=True, text=True)
    if result.returncode:
        reason = re.search(r"^YAMLParseError: (.*)", result.stderr, re.M)
        sys.exit(f"Stopped: there's a mistake in {path.relative_to(ROOT)}. {reason.group(1) if reason else result.stderr}")
    return json.loads(result.stdout)


def card_links(entry):
    links = " ".join(f'<a href="{html.escape(link["url"])}">{html.escape(link.get("label") or "Website")}</a>'
                     for link in entry.get("links") or [])
    return f'<p class="db-card-links">{links}</p>\n' if links else ""


def mental_health_cards(name):
    """One list from content/_data/mental-health.yml. The main site's copy is _includes/mental-health.html."""
    def text(value):
        value = html.escape(str(value).strip(), quote=False)
        value = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", r'<a href="\2">\1</a>', value)
        value = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", value)
        return re.sub(r"\*(.+?)\*", r"<em>\1</em>", value).replace("\n", "<br>")

    provides = "What can they provide?" if name == "psychiatrists" else "What else can they provide?"
    labels = (("prices", "Prices and costs"), ("provides", provides), ("remarks", "Remarks"))
    cards = []
    for entry in read_list("mental-health.yml")[name]:
        card = f'<article class="db-card">\n<h3 class="db-card-title">{html.escape(str(entry["name"]))}</h3>\n'
        if entry.get("role"):
            card += f'<div class="db-card-type"><span class="db-card-role">{html.escape(entry["role"])}</span></div>\n'
        fields = "".join(f"<dt>{label}</dt><dd>{text(entry[key])}</dd>" for key, label in labels if entry.get(key))
        if fields:
            card += f'<dl class="db-card-fields">{fields}</dl>\n'
        cards.append(card + card_links(entry) + "</article>\n")
    return f'<div class="db-cards">\n{"".join(cards)}</div>'


def doctor_cards():
    """The cards for content/_data/doctors.yml. The main site's copy is _includes/doctors.html."""
    data = read_list("doctors.yml")
    colours = data.get("colours") or {}
    text = lambda value: html.escape(str(value))
    lines = lambda value: text(value).strip().replace("\n", "<br>")
    tags = lambda names: "".join(
        f'<span class="tag tag-{text(colours.get(name, "default"))}">{text(name)}</span>' for name in names)
    cards = []
    for doctor in data["doctors"]:
        card = f'<article class="db-card">\n<h3 class="db-card-title">{text(doctor["name"])}</h3>\n'
        if doctor.get("type"):
            card += f'<div class="db-card-type">{tags(doctor["type"])}</div>\n'
        if doctor.get("provides"):
            card += ('<p class="db-card-label">What they provide</p>'
                     f'<div class="db-card-tags">{tags(doctor["provides"])}</div>\n')
        fields = "".join(f"<dt>{label}</dt><dd>{lines(doctor[name])}</dd>" for name, label in
                         (("address", "Clinic Address"), ("notes", "Notes")) if doctor.get(name))
        if fields:
            card += f'<dl class="db-card-fields">{fields}</dl>\n'
        cards.append(card + card_links(doctor) + "</article>\n")
    return f'<div class="db-cards">\n{"".join(cards)}</div>'


def long_date(text):
    try:
        day = date.fromisoformat(text.strip("\"'")[:10])
    except ValueError:
        return ""
    return f"{day.day} {day:%B %Y}"


def site_markup(body):
    """Turns the main site's own code (Jekyll) into something Quartz understands."""
    notices = read_notices()

    def include(match):
        name, options = match.group(1), dict(re.findall(r'(\w+)="([^"]*)"', match.group(2)))
        if name == "notice":
            return notices.get(options.get("audience"), notices["community"])
        if name == "doctors":
            return doctor_cards()
        if name == "mental-health" and options.get("list") in ("psychiatrists", "providers"):
            return mental_health_cards(options["list"])
        if name == "relative-time" and long_date(options.get("date", "")):
            return options.get("prefix", "") + long_date(options["date"])
        return match.group(0)

    body = re.sub(r"\{%-?\s*include ([\w-]+)\.html(.*?)-?%\}", include, body)
    body = re.sub(r"\{\{\s*site\.baseurl\s*\}\}", "", body)
    # Links and images on the main site, written from its root.
    body = re.sub(r'(\]\(|(?:href|src)=")(/(?!/))', rf"\g<1>{SITE}\2", body)
    body = re.sub(r"^[*-] .*\n\{:toc\}[ \t]*$", "", body, flags=re.M)
    # A heading's own id, so links to it work; then drop other {: ...} lines.
    body = re.sub(r"^(#+ .*)\n\{:\s*#([\w-]+)[^}]*\}[ \t]*$", r'<a id="\2"></a>\n\n\1', body, flags=re.M)
    return re.sub(r"^[ \t]*\{:[^}\n]*\}[ \t]*$\n?", "", body, flags=re.M)


def reading_time(body):
    """Minutes to read a note, worked out as on the main site (_layouts/guide.html)."""
    text = re.sub(r"\]\([^)]*\)|<[^>]+>|^\s*\{:.*\}\s*$", " ", body, flags=re.M)
    words = len(re.findall(r"\S*\w\S*", text))
    return max(1, -(-words // 240))


def heading(note, body):
    """The page's title, with the cover, dates and reading time if it's written as a guide."""
    if note.is_home:
        return ""
    settings = {} if note.is_template else note.settings
    if settings.get("layout") != "guide":
        return f"# {note.title}\n\n"
    value = lambda name: html.escape(settings.get(name, "").strip("\"'"))
    parts = []
    if cover := value("cover"):
        src = SITE + cover if cover.startswith("/") else cover
        full = " cover-full" if value("cover_full") == "true" else ""
        position = value("cover_position") or "50%"
        parts.append(f'<div class="cover{full}"><img src="{src}" alt="{value("cover_alt")}" '
                     f'style="object-position: center {position}"></div>')
    parts.append(f'<h1 class="page-title">{html.escape(note.title)}</h1>')
    dates = [f"{label} {long_date(value(name))}" for label, name in
             (("Published", "date"), ("Updated", "last_modified_at")) if long_date(value(name))]
    if dates:
        parts.append(f'<p class="page-meta">{" · ".join(dates)} · {reading_time(body)} min read</p>')
    return "\n".join(parts) + "\n\n"


def stage(notes, images, password, folder):
    by_path = {note.path: note for note in notes}
    for note in notes:
        # json.dumps gives a double-quoted string, which is also valid YAML.
        front = f"title: {json.dumps(note.title)}\npassword: {json.dumps(password)}"
        # The table of contents would show every heading without the password.
        front += "\nenableToc: false"
        if tags := note.sidebar_tags():
            front += f"\ntags: {json.dumps(tags)}"
        # The page heading is removed below, so put it in the encrypted part.
        # Code is set aside so that examples of links and settings stay as written.
        code = []
        text = CODE.sub(lambda m: code.append(m.group(0)) or f"\0{len(code) - 1}\0", note.body)
        body = rewrite(note, text, by_path, images)
        if not note.is_template:
            body = site_markup(body)
        body = heading(note, body) + body
        body = re.sub("\0(\\d+)\0", lambda m: code[int(m.group(1))], body)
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


def use_link(site):
    """Replaces Quartz's password box with a note about the access link."""
    # \u2019 is an apostrophe that can't end the text early in JavaScript.
    message = (r"You need the library\u2019s access link to read this. Open your link again, or ask a "
               "librarian for the latest one.")
    changed = 0
    for path in site.rglob("*.js"):
        text = path.read_text(encoding="utf-8")
        new, words = re.subn(r"This page is encrypted\. Enter the password to view its content\.", lambda _: message, text)
        new, box = re.subn(r"""'<div class="encrypted-page-input-row">',.*?"</div>",""", "", new, flags=re.S)
        if words and box:
            path.write_text(new, encoding="utf-8")
            copy = site.parent / "check.mjs"
            copy.write_text(new, encoding="utf-8")
            run("node", "--check", copy)  # stops if the edit broke the script
            changed += 1
    if changed != 1:
        sys.exit("Stopped: Quartz's password script has changed, so use_link() needs updating.")


def refresh_menu(site):
    """Makes open tabs load the new menu after each publish.

    Quartz's password plugin saves the unlocked menu in the browser tab by position,
    so after an update it can mix old and new entries up and hide notes. Giving each
    build its own saved menu and file addresses avoids that.
    """
    index = site / "static/encryptedContentIndex.json"
    build = hashlib.sha256(index.read_bytes()).hexdigest()[:12]
    saved = "encrypted-pages:decryptedShadowEntries"
    scripts = [p for p in site.rglob("*.js") if saved in p.read_text(encoding="utf-8")]
    if not scripts:
        sys.exit("Stopped: Quartz's password script has changed, so refresh_menu() needs updating.")
    for path in scripts:
        text = path.read_text(encoding="utf-8").replace(saved, f"{saved}:{build}")
        text = text.replace("encryptedContentIndex.json", f"encryptedContentIndex.json?v={build}")
        path.write_text(text, encoding="utf-8")
    # Point to the changed scripts at new addresses: first in the script that loads
    # them, then in the pages that load that one.
    loaders = [p for p in site.glob("postscript-*.js")]
    for changed, users in ((scripts, loaders), (loaders, site.rglob("*.html"))):
        for path in users:
            text = path.read_text(encoding="utf-8")
            for script in changed:
                text = text.replace(f'{script.name}"', f'{script.name}?v={build}"')
            path.write_text(text, encoding="utf-8")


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
    password, is_new = get_key()  # Quartz calls it a password
    notes, images, skipped, drafts = collect(password)
    set_up_quartz()

    # The temporary folder holds readable notes; it's deleted even on errors.
    with tempfile.TemporaryDirectory(prefix="notes-") as temp:
        staged, site = Path(temp, "content"), Path(temp, "site")
        staged.mkdir()
        stage(notes, images, password, staged)
        run("npx", "quartz", "build", "-d", staged, "-o", site, cwd=QUARTZ)
        clean(site)
        use_link(site)
        refresh_menu(site)
        check(site, notes, password)
        if OUTPUT.exists():
            shutil.rmtree(OUTPUT)
        shutil.copytree(site, OUTPUT)
        if is_new:
            save_key(password)

    print(f"\nEncrypted {len(notes)} notes into {OUTPUT.name}/. Commit that folder to publish them.")
    if drafts:
        print("Left out (these have \"draft: true\" at the top; remove that line to publish them):")
        for note in drafts:
            print(f"  {note.relative}")
    if skipped:
        print("Left out (only notes and images can be encrypted):")
        for path in skipped:
            print(f"  {path}")
    print("\nAccess link (only share it privately, with librarians):")
    print(f"  {SITE}/notes/#key={password}")
    if is_new:
        print("This link is new. It works once you push, and any older link stops working then.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f"Stopped: {error.cmd[0]} failed. _notes-site/ was not changed.")
