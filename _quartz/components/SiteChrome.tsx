// Site-specific pieces for the /notes/ Quartz site, so it matches the main
// Jekyll site (transcend-library.github.io). Copied into Quartz's components
// folder by _quartz/publish-notes.py; wired into the layout by
// _quartz/quartz.ts. Styles for these live in _quartz/custom.scss.
//
// Links and images are root-relative: /notes/ is served from the same site.

import { readFileSync } from "fs"
import { join } from "path"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

let quartzVersion = "v5"
try {
  quartzVersion = "v" + JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).version
} catch {}

// Quartz sets up its sidebar buttons when a page opens, and again when a
// locked note unlocks, without removing the first set. One click then
// counts twice and the light/dark button switches straight back. This keeps
// only the newest click handler on each of those buttons.
const oneClickPerButton = `
const buttons = ".darkmode, .readermode, .explorer-toggle, .folder-icon, .folder-button"
const latest = new WeakMap()
const add = EventTarget.prototype.addEventListener
Element.prototype.addEventListener = function (type, handler, options) {
  if (type === "click" && this.matches(buttons)) {
    this.removeEventListener("click", latest.get(this))
    latest.set(this, handler)
  }
  return add.call(this, type, handler, options)
}
`

// The sidebar's groups start open. After that, they stay how the reader left them.
const openGroups = `
try {
  const saved = JSON.parse(localStorage.getItem("fileTree") || "[]")
  for (const path of ["drafts/index", "guides/index", "templates/index"]) {
    if (!saved.some((folder) => folder.path === path)) saved.push({ path, collapsed: false })
  }
  localStorage.setItem("fileTree", JSON.stringify(saved))
} catch {}
`

// Opens the notes with the key in the access link (/notes/#key=...). The key is only
// kept until the tab closes, for people who share a computer, and it's taken out of
// the address bar so it doesn't end up in screenshots.
const accessLink = `
const useLink = () => {
  const key = /^#key=([0-9a-f]{64})$/.exec(location.hash)?.[1]
  if (!key) return false
  sessionStorage.setItem("encrypted-pages-passwords", JSON.stringify([key]))
  history.replaceState(history.state, "", location.pathname + location.search)
  return true
}
useLink()
window.addEventListener("hashchange", () => useLink() && location.reload())
`

// The main site's card filters and table tidying. They run once on whatever is on
// the page, so load them again when a note opens or unlocks.
const siteScripts = `
const load = (name) => {
  const script = document.createElement("script")
  script.src = "/assets/js/" + name
  script.onload = () => script.remove()
  document.head.append(script)
}
const enhance = () => {
  const fresh = (selector) => {
    const found = [...document.querySelectorAll(selector)].filter((el) => !el.dataset.enhanced)
    found.forEach((el) => (el.dataset.enhanced = "true"))
    return found.length > 0
  }
  if (fresh("article .db-cards")) load("db-filter.js")
  if (fresh("article table")) load("tables.js")
}
document.addEventListener("nav", enhance)
document.addEventListener("render", enhance)
`

// The main site's header: logo and wordmark on the left, menu on the right,
// between two dashed rules (see _includes/header.html).
export const SiteBar = (() => {
  const Bar: QuartzComponent = (_props: QuartzComponentProps) => (
    <div class="site-bar">
      <a href="/" class="site-bar-logo">
        <img class="light-only" src="/assets/img/brand/brandmark-light.svg" alt="" width={32} height={32} />
        <img class="dark-only" src="/assets/img/brand/brandmark-dark.svg" alt="" width={32} height={32} />
        <span>transcend library</span>
      </a>
      <nav aria-label="Main">
        <a href="/guide/">/guide</a>
        <a href="/about/">/about</a>
        <a href="/friends/">/friends</a>
      </nav>
    </div>
  )
  Bar.beforeDOMLoaded = oneClickPerButton + openGroups + accessLink
  Bar.afterDOMLoaded = siteScripts
  return Bar
}) satisfies QuartzComponentConstructor

// "Back to the library" link at the top of the sidebar.
export const SiteHome = (() => {
  const Home: QuartzComponent = (_props: QuartzComponentProps) => (
    <a class="site-home" href="/">
      ← back to the library
    </a>
  )
  return Home
}) satisfies QuartzComponentConstructor

// The "Created with Quartz" credit line, at the bottom of the sidebar.
export const SiteCredit = (() => {
  const Credit: QuartzComponent = (_props: QuartzComponentProps) => (
    <div class="site-credit">
      <p>
        Created with <a href="https://quartz.jzhao.xyz/">Quartz {quartzVersion}</a> ©{" "}
        {new Date().getFullYear()}
      </p>
    </div>
  )
  return Credit
}) satisfies QuartzComponentConstructor
