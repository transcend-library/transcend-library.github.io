// The Library databases tab in Obsidian: a form for adding to the lists in
// content/_data/, and a list for changing what's already there.
import { ItemView, Modal, Notice, Plugin } from "obsidian"
import { changesBetween, clean, DATABASES, list, problems, renameInPage } from "./databases.js"
import { addEntry, entries, parse, removeEntry, renameField, updateEntry, updateFile } from "./yaml-lists.js"

const VIEW = "library-databases"

function el(tag, props = {}, ...children) {
  const { attrs = {}, ...rest } = props
  const node = Object.assign(document.createElement(tag), rest)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== ""))
  return node
}
const button = (text, onclick, className = "") => el("button", { type: "button", textContent: text, onclick, className })

class Ask extends Modal {
  constructor(app, { title, text, yes, danger }, done) {
    super(app)
    this.titleEl.textContent = title
    this.titleEl.classList.add("library-dialog-title")
    this.contentEl.classList.add("library-dialog")
    this.done = done
    const answer = button(yes, () => { this.answer = true; this.close() }, danger ? "mod-warning" : "mod-cta")
    this.contentEl.append(el("p", { textContent: text }), el("div", { className: "modal-button-container" }, answer, button("Cancel", () => this.close())))
  }
  onClose() {
    this.done(Boolean(this.answer))
  }
}

let ids = 0

// The same order as the website, which ignores capitals.
const byName = (a, b) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()]
  return x < y ? -1 : x > y ? 1 : 0
}

// ---- Form fields. Each returns { node, get }, where get() is the current value. ----

function textField(field, value, id) {
  const long = field.kind === "long"
  const input = el(long ? "textarea" : "input", { ...(long ? {} : { type: "text" }), id, value: String(value ?? "").trimEnd(), placeholder: field.placeholder ?? "" })
  input.disabled = Boolean(field.locked)
  if (long) input.rows = Math.min(24, Math.max(field.rows, input.value.split("\n").length + 1))
  return { node: input, get: () => input.value }
}

function switchField(field, value, id) {
  const input = el("input", { type: "checkbox", id, checked: Boolean(value) })
  return { node: input, get: () => input.checked }
}

function labelsField(field, value, id, known) {
  const box = el("div", { className: "library-labels" })
  const boxes = []
  const show = (label, checked) => {
    const input = el("input", { type: "checkbox", checked, value: label })
    boxes.push(input)
    box.append(el("label", { className: "library-label" }, input, label))
  }
  const chosen = list(value).map(String)
  for (const label of new Set([...known, ...chosen])) show(label, chosen.includes(label))

  const input = el("input", { type: "text", id, placeholder: "Another label", attrs: { "aria-label": `Another label for “${field.label}”` } })
  const add = () => {
    const label = clean({ kind: "line" }, input.value)
    if (!label) return false
    const match = boxes.find((b) => b.value.toLowerCase() === label.toLowerCase())
    if (match) match.checked = true
    else show(label, true)
    input.value = ""
    input.dispatchEvent(new Event("input", { bubbles: true }))
    return true
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && add()) e.preventDefault()
  })
  return {
    node: el("div", {}, box, el("div", { className: "library-inline" }, input, button("Add label", add))),
    get: () => {
      add() // in case something was typed but not added
      return boxes.filter((b) => b.checked).map((b) => b.value)
    },
  }
}

function rowsField(field, value, id) {
  const box = el("div")
  const rows = []
  const show = (original) => {
    const inputs = field.columns.map((column) => el("input", {
      type: "text", value: String(original[column.key] ?? ""), placeholder: column.placeholder ?? column.label, attrs: { "aria-label": column.label },
    }))
    const row = { original, inputs }
    const remove = button("Remove", () => {
      rows.splice(rows.indexOf(row), 1)
      line.remove()
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
    const line = el("div", { className: "library-row" }, inputs, remove)
    rows.push(row)
    box.append(line)
    return inputs[0]
  }
  list(value).forEach(show)
  const empty = () => (field.style === "pair" ? [] : {})
  const add = button(field.add, () => show(empty()).focus())
  add.id = id
  return {
    node: el("div", {}, box, add),
    get: () => rows.map(({ original, inputs }) => {
      const copy = field.style === "pair" ? [...original] : { ...original }
      field.columns.forEach((column, i) => (copy[column.key] = inputs[i].value))
      return copy
    }),
  }
}

const FIELDS = { line: textField, long: textField, switch: switchField, labels: labelsField, rows: rowsField }

// Kept apart from the view below: Obsidian's views have methods of their own, such as
// open(), and a property here with the same name would break the tab.
class Editor {
  constructor(app, contentEl) {
    this.app = app
    this.contentEl = contentEl
    this.db = DATABASES[0]
    this.tab = "add"
    this.group = 0
    this.search = ""
    this.editing = null // what's being edited
    this.dirty = false
    this.undo = null
  }

  // Shows changes that arrive from other people, unless a form is open.
  fileChanged(file) {
    if (file.path === this.db.file && this.tab === "edit" && !this.editing) this.run(() => this.render())
  }

  async run(action) {
    try {
      await action()
    } catch (error) {
      console.error(error)
      new Notice(error.message, 10000)
    }
  }

  ask(question) {
    return new Promise((done) => new Ask(this.app, question, done).open())
  }

  async leaveForm() {
    return !this.dirty || this.ask({ title: "Leave without saving?", text: "What you’ve typed will be lost.", yes: "Leave", danger: true })
  }

  file() {
    const file = this.app.vault.getFileByPath(this.db.file)
    if (!file) throw new Error(`This vault doesn’t have ${this.db.file}. If you’ve just joined, wait for Obsidian to finish syncing.`)
    return file
  }

  // Changes the newest version of the file. If `change` throws, nothing is written.
  async save(change, message) {
    const undo = { path: this.db.file }
    await this.app.vault.process(this.file(), (text) => {
      undo.before = text
      return (undo.after = change(text))
    })
    this.undo = { db: this.db, files: [undo] }
    this.dirty = false
    new Notice(message)
  }

  // The pages that use a callout. Only these folders are shared and published.
  async pagesUsing(name) {
    const pages = []
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!/^(content|notes)\//.test(file.path)) continue
      const text = await this.app.vault.cachedRead(file)
      if (renameInPage(text, name, `${name}-`) !== text) pages.push(file)
    }
    return pages
  }

  async renameInPages(pages, from, to) {
    const missed = []
    for (const file of pages) {
      try {
        const change = { path: file.path }
        await this.app.vault.process(file, (text) => {
          change.before = text
          return (change.after = renameInPage(text, from, to))
        })
        this.undo.files.push(change)
      } catch (error) {
        console.error(error)
        missed.push(file.path)
      }
    }
    if (missed.length) throw new Error(`The callout was renamed, but these pages still use “${from}”: ${missed.join(", ")}. Click “Undo last change”, or change them by hand.`)
  }

  async undoLast() {
    const files = this.undo.files.map((change) => ({ ...change, file: this.app.vault.getFileByPath(change.path) }))
    for (const { file, path, after } of files) {
      if (!file || (await this.app.vault.read(file)) !== after) throw new Error(`${path} has changed since then, so this can’t be undone here.`)
    }
    for (const { file, before, after } of files) await this.app.vault.process(file, (text) => (text === after ? before : text))
    this.undo = null
    new Notice("Undone.")
  }

  go(changes) {
    return this.run(async () => {
      if (!(await this.leaveForm())) return
      Object.assign(this, { editing: null, dirty: false }, changes)
      await this.render()
      this.contentEl.scrollTop = 0
    })
  }

  async render() {
    const turn = (this.turn = (this.turn ?? 0) + 1)
    const { db } = this
    const body = el("div")
    const parts = [this.header(), body]
    let problem = null
    try {
      const text = await this.app.vault.read(this.file())
      const groups = db.groups(parse(text).toJS())
      body.append(this.editing ? this.editForm(groups) : this.tab === "add" ? this.addForm(text, groups) : this.entryList(text, groups))
    } catch (error) {
      console.error(error)
      problem = el("p", { className: "library-error", textContent: error.message, attrs: { role: "alert" } })
    }
    if (problem) body.replaceChildren(problem)
    if (turn === this.turn) this.contentEl.replaceChildren(...parts)
  }

  header() {
    const picker = el("select", { className: "dropdown", id: `library-${++ids}` }, DATABASES.map((db) => el("option", { value: db.id, textContent: db.title, selected: db === this.db })))
    picker.addEventListener("change", async () => {
      const db = DATABASES.find((d) => d.id === picker.value)
      picker.value = this.db.id // stays if they decide not to leave the form
      await this.go({ db, group: 0, search: "" })
    })
    const tab = (id, text) => {
      const node = button(text, () => this.go({ tab: id }), this.tab === id ? "is-active" : "")
      node.setAttribute("aria-pressed", String(this.tab === id))
      return node
    }
    return el("div", {},
      el("div", { className: "library-inline" }, el("label", { htmlFor: picker.id, textContent: "Database" }), picker),
      el("div", { className: "library-tabs", attrs: { role: "group", "aria-label": "What to do" } }, tab("add", "Add new"), tab("edit", "Edit existing")),
      el("p", { className: "library-hint" }, "Let Ralsei or the repo owner know about the change so that it can be pushed out and published.",
        this.db.page ? [" ", el("a", { href: this.db.page, textContent: "See it on the website", className: "external-link" })] : "",
        this.db.note ? ` ${this.db.note}` : ""),
      this.undo?.db === this.db
        ? el("p", {}, button("Undo last change", () => this.run(async () => {
          if (!(await this.leaveForm())) return
          await this.undoLast()
          Object.assign(this, { editing: null, dirty: false })
          await this.render()
        }))) : null)
  }

  // Builds a form. `save` gets the tidied values once there's nothing to fix.
  form({ title, fields, data, known = {}, extra = [], saveText, save, buttons = [] }) {
    const controls = fields.map((field) => {
      const id = `library-${++ids}`
      const control = FIELDS[field.kind](field, data[field.key], id, known[field.key] ?? [])
      const error = el("p", { className: "library-error", hidden: true, id: `${id}-error` })
      const label = el("label", { htmlFor: id, className: "library-field-name", textContent: field.label + (field.required ? " (required)" : "") })
      const node = el("div", { className: `library-field library-${field.kind}` }, label,
        field.hint ? el("p", { className: "library-hint", textContent: field.hint }) : null, control.node, error)
      return { field, node, error, get: control.get, id }
    })
    const submit = el("button", { type: "submit", className: "mod-cta", textContent: saveText })
    const form = el("form", { noValidate: true }, el("h3", { textContent: title }), extra, controls.map((c) => c.node),
      el("div", { className: "library-inline library-buttons" }, submit, buttons))
    form.addEventListener("input", () => (this.dirty = true))
    form.addEventListener("submit", (event) => {
      event.preventDefault()
      if (submit.disabled) return
      submit.disabled = true
      this.run(async () => {
        const values = Object.fromEntries(controls.map((c) => [c.field.key, c.get()]))
        const found = problems(fields, values)
        for (const { field, error, id } of controls) {
          error.textContent = found[field.key] ?? ""
          error.hidden = !found[field.key]
          const input = form.querySelector(`#${id}`)
          input.toggleAttribute("aria-invalid", Boolean(found[field.key]))
          input.setAttribute("aria-describedby", `${id}-error`)
        }
        const first = controls.find((c) => found[c.field.key])
        if (first) {
          first.node.scrollIntoView({ block: "center" })
          form.querySelector(`#${first.id}`).focus()
          return
        }
        await save(values)
      }).finally(() => (submit.disabled = false))
    })
    return form
  }

  // Labels already used in this list, so that people pick the same ones.
  knownLabels(text, group) {
    const all = entries(text, group.path)
    return Object.fromEntries(group.fields.filter((f) => f.kind === "labels").map((f) =>
      [f.key, [...new Set(all.flatMap((entry) => list(entry.data[f.key]).map(String)))]]))
  }

  addForm(text, groups) {
    const choices = groups.filter((group) => group.path || group.newRecord)
    const group = choices[this.group] ?? choices[0]
    const extra = []
    if (choices.length > 1) {
      const picker = el("select", { className: "dropdown", id: `library-${++ids}` }, choices.map((g, i) => el("option", { value: String(i), textContent: g.title, selected: g === group })))
      picker.addEventListener("input", (event) => event.stopPropagation()) // not typing
      picker.addEventListener("change", async () => {
        const next = Number(picker.value)
        picker.value = String(choices.indexOf(group))
        await this.go({ group: next })
      })
      extra.push(el("div", { className: "library-field" }, el("label", { className: "library-field-name", htmlFor: picker.id, textContent: "Add to" }), picker))
    }
    return group.path ? this.newEntry(text, group, extra) : this.newRecord(group, extra)
  }

  newEntry(text, group, extra) {
    const { path, fields, one } = group
    return this.form({
      title: `Add a ${one}`.replace(/^Add a (?=[aeiou])/, "Add an "), fields, data: {}, known: this.knownLabels(text, group), extra, saveText: "Add to the list",
      save: async (values) => {
        const ready = Object.fromEntries(fields.map((f) => [f.key, clean(f, values[f.key])]))
        const twin = entries(await this.app.vault.read(this.file()), path).some((e) => String(e.data.name).toLowerCase() === ready.name.toLowerCase())
        if (twin && !(await this.ask({ title: "Already listed", text: `“${ready.name}” is already in this list. Add it again?`, yes: "Add it again" }))) return
        await this.save((now) => addEntry(now, path, fields, ready), `Added ${ready.name}.`)
        await this.render()
        this.contentEl.scrollTop = 0
      },
    })
  }

  newRecord(group, extra) {
    const [nameField, wording] = group.newRecord("wording")
    return this.form({
      title: `Add a ${group.one}`, fields: [nameField, wording], data: {}, extra, saveText: "Add to the list",
      save: async (values) => {
        const name = this.shortName(values)
        await this.save((now) => {
          if (Object.hasOwn(parse(now).toJS(), name)) throw new Error(`There’s already a ${group.one} called “${name}”.`)
          return updateFile(now, [{ ...wording, key: name }], { [name]: clean(wording, values.wording) })
        }, `Added ${name}.`)
        await this.render()
        this.contentEl.scrollTop = 0
      },
    })
  }

  shortName(values) {
    const name = values["short-name"].trim()
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error("The short name can only have lowercase letters, numbers and _, and starts with a letter.")
    return name
  }

  // Saves a callout's wording and, if it has changed, its short name.
  async saveCallout(values, back) {
    const { key, data, fields } = this.editing
    const wording = fields[1]
    const changes = changesBetween([wording], data, values)
    const name = this.shortName(values)
    const renamed = name !== key
    if (!renamed && !Object.keys(changes).length) {
      new Notice("Nothing was changed.")
      this.dirty = false
      return back()
    }
    const pages = renamed ? await this.pagesUsing(key) : []
    if (pages.length && !(await this.ask({
      title: `Rename ${key} to ${name}?`, yes: "Rename",
      text: `${pages.length === 1 ? "This page uses it and will be updated" : `These ${pages.length} pages use it and will be updated`} too: ${pages.map((f) => f.path).join(", ")}.`,
    }))) return
    await this.save((now) => {
      if (parse(now).toJS()[key] !== data[key]) throw new Error("Someone else changed this while you had it open. Copy anything you need, then go back and open it again.")
      const text = updateFile(now, [wording], changes)
      return renamed ? renameField(text, key, name) : text
    }, `Saved ${name}.`)
    try {
      await this.renameInPages(pages, key, name)
    } finally {
      await back()
    }
  }

  entryList(text, groups) {
    const data = parse(text).toJS()
    const rows = []
    const sections = groups.map((group) => {
      const items = group.path
        ? entries(text, group.path).map((entry) => ({ group, entry, data: entry.data, name: String(entry.data.name), fields: group.fields, subtitle: group.subtitle(entry.data), known: this.knownLabels(text, group) }))
        : group.records(data).map((record) => ({ group, ...record, data: { ...data, "short-name": record.key } }))
      items.sort((a, b) => byName(a.name, b.name))
      const nodes = items.map((item) => {
        const edit = button("Edit", () => {
          this.scroll = this.contentEl.scrollTop
          this.go({ editing: item })
        })
        edit.setAttribute("aria-label", `Edit ${item.name}`)
        const node = el("li", {}, el("div", {}, el("div", { textContent: item.name }), item.subtitle ? el("div", { className: "library-hint", textContent: item.subtitle }) : null), edit)
        const searchable = item.entry ? JSON.stringify(item.data) : item.name + item.fields.map((f) => item.data[f.key]).join(" ")
        rows.push({ node, text: searchable.toLowerCase() })
        return node
      })
      return el("section", {}, el("h3", { textContent: group.title }), el("ul", { className: "library-entries" }, nodes))
    })
    const none = el("p", { textContent: "Nothing matches that search.", hidden: true })
    const search = el("input", { type: "search", value: this.search, placeholder: "Search names, addresses, notes…", attrs: { "aria-label": "Search this database" } })
    const filter = () => {
      this.search = search.value
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
      for (const row of rows) row.node.hidden = !words.every((word) => row.text.includes(word))
      for (const section of sections) section.hidden = !section.querySelector("li:not([hidden])")
      none.hidden = sections.some((section) => !section.hidden)
    }
    search.addEventListener("input", filter)
    filter()
    return el("div", {}, search, sections, none)
  }

  editForm() {
    const { group, entry, data, name, fields, known } = this.editing
    const back = async () => {
      this.editing = null
      await this.render()
      this.contentEl.scrollTop = this.scroll ?? 0
    }
    const buttons = [button("Cancel", () => this.run(async () => {
      if (!(await this.leaveForm())) return
      this.dirty = false
      await back()
    }))]
    if (entry) {
      buttons.push(button("Remove from the list", () => this.run(async () => {
        if (!(await this.ask({ title: `Remove ${name}?`, text: "This removes the whole entry for everyone. You can undo it until you make another change or close this tab.", yes: "Remove", danger: true }))) return
        await this.save((now) => removeEntry(now, group.path, entry), `Removed ${name}.`)
        await back()
      }), "mod-warning library-remove"))
    }
    return this.form({
      title: `Edit ${name}`, fields, data, known, saveText: "Save changes", buttons,
      save: async (values) => {
        if (this.editing.key) return this.saveCallout(values, back)
        const changes = changesBetween(fields, data, values)
        if (!Object.keys(changes).length) {
          new Notice("Nothing was changed.")
          this.dirty = false
          return back()
        }
        await this.save((now) => {
          if (entry) return updateEntry(now, group.path, entry, fields, changes)
          const latest = parse(now).toJS()
          if (Object.keys(changes).some((key) => latest[key] !== data[key])) throw new Error("Someone else changed this while you had it open. Copy anything you need, then go back and open it again.")
          return updateFile(now, fields, changes)
        }, `Saved ${name}.`)
        await back()
      },
    })
  }
}

class DatabasesView extends ItemView {
  getViewType() { return VIEW }
  getDisplayText() { return "Library databases" }
  getIcon() { return "database" }

  async onOpen() {
    this.contentEl.classList.add("library-databases")
    const editor = new Editor(this.app, this.contentEl)
    this.registerEvent(this.app.vault.on("modify", (file) => editor.fileChanged(file)))
    await editor.run(() => editor.render())
  }
}

export default class LibraryDatabases extends Plugin {
  onload() {
    this.registerView(VIEW, (leaf) => new DatabasesView(leaf))
    this.addRibbonIcon("database", "Library databases", () => this.openTab())
    this.addCommand({ id: "open", name: "Open", callback: () => this.openTab() })
  }

  async openTab() {
    const { workspace } = this.app
    let leaf = workspace.getLeavesOfType(VIEW)[0]
    if (!leaf) {
      leaf = workspace.getLeaf("tab")
      await leaf.setViewState({ type: VIEW, active: true })
    }
    await workspace.revealLeaf(leaf)
  }
}
