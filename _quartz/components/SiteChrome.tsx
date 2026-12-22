// Site-specific pieces for the /notes/ Quartz site, so it matches the main
// Jekyll site (transcend-library.github.io). Copied into Quartz's components
// folder by .github/workflows/pages.yml; wired into the layout by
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
// password-locked note unlocks, without removing the first set. One click then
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
  Bar.beforeDOMLoaded = oneClickPerButton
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
