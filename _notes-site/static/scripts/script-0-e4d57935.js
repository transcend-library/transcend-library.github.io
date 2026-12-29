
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
