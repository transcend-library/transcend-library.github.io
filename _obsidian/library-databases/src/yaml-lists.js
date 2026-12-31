// Changes one entry in a .yml file and leaves the rest of the file exactly as it was,
// including comments, blank lines and the way other entries are written.
//
// A "record" is a block of `key: value` lines: an entry in a list, or the whole file.
// Every change is read back before it's returned. If the result isn't exactly what was
// asked for, it throws and nothing should be saved.
import { isMap, isSeq, parseDocument, stringify } from "yaml"

// Jekyll reads YAML 1.1, where words like `no` and `on` aren't text.
const YAML_1_1 = { version: "1.1" }

export function parse(text) {
  const doc = parseDocument(text, YAML_1_1)
  if (doc.errors.length) {
    const { message, linePos } = doc.errors[0]
    const line = linePos?.[0]?.line
    throw new Error(`There's a mistake in this file${line ? ` on line ${line}` : ""}: ${message.split("\n")[0]}`)
  }
  return doc
}

export function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
}

const lineStart = (text, at) => text.lastIndexOf("\n", at - 1) + 1
const indentOf = (line) => line.length - line.trimStart().length
const isBlank = (line) => !line.trim()

// Splits off the blank lines and comments at the end of a block.
function splitTail(block, indent) {
  const lines = block.split(/(?<=\n)/)
  let end = lines.length
  while (end > 1) {
    const line = lines[end - 1]
    if (!isBlank(line) && !(line.trimStart().startsWith("#") && indentOf(line) <= indent)) break
    end--
  }
  return [lines.slice(0, end).join(""), lines.slice(end).join("")]
}

function readRecord(text, map) {
  if (!isMap(map) || map.flow || !map.items.length) {
    throw new Error("Part of this file is written in a way this form can't change.")
  }
  const starts = map.items.map((pair) => pair.key.range[0])
  const start = starts[0]
  const indent = start - lineStart(text, start)
  starts.forEach((at, i) => {
    if (at - lineStart(text, at) !== indent) throw new Error("Part of this file isn't lined up properly.")
    if (i) starts[i] = lineStart(text, at)
  })

  // The record ends at the first line that is further left.
  let end = text.indexOf("\n", starts.at(-1)) + 1
  while (end < text.length) {
    const next = text.indexOf("\n", end) + 1
    const line = text.slice(end, next)
    if (!isBlank(line) && !line.trimStart().startsWith("#") && indentOf(line) < indent) break
    end = next
  }

  const parts = map.items.map((pair, i) => {
    const [body, tail] = splitTail(text.slice(starts[i], starts[i + 1] ?? end), indent)
    return { key: String(pair.key.value), body, tail }
  })
  const last = parts.at(-1)
  return { start, end: end - last.tail.length, indent, parts, tail: last.tail }
}

// ---- Writing values ----

const NOT_TEXT = /^(y|n|yes|no|on|off|true|false|null|~)$/i

function scalar(value) {
  const plain = stringify(value, { ...YAML_1_1, lineWidth: 0 }).trimEnd()
  if (plain.includes("\n")) return JSON.stringify(value)
  // Phone numbers, dates and the like could be read as something other than text.
  return NOT_TEXT.test(plain) || /^[\d.+=<-]/.test(plain) ? JSON.stringify(value) : plain
}

const flowScalar = (value) =>
  /^[a-z][\w /&.'()-]*$/i.test(value) && !NOT_TEXT.test(value) ? value : JSON.stringify(value)

const pad = (text, by) => text.split("\n").map((line) => (line ? " ".repeat(by) + line : line)).join("\n")

function writeField(field, value) {
  const { key, kind } = field
  if (kind === "long") {
    const keepsNewline = value.endsWith("\n")
    return `${key}: ${keepsNewline ? "|" : "|-"}\n${pad(keepsNewline ? value.slice(0, -1) : value, 2)}\n`
  }
  if (kind === "switch") return `${key}: true\n`
  if (kind === "labels") return `${key}:\n${value.map((v) => `  - ${scalar(v)}\n`).join("")}`
  if (kind === "rows") {
    const rows = value.map((row) => {
      if (field.style === "pair") return `  - [${row.map(flowScalar).join(", ")}]\n`
      const entries = Object.entries(row)
      if (field.style === "inline") return `  - { ${entries.map(([k, v]) => `${k}: ${flowScalar(v)}`).join(", ")} }\n`
      return entries.map(([k, v], i) => `  ${i ? " " : "-"} ${k}: ${scalar(v)}\n`).join("")
    })
    return `${key}:\n${rows.join("")}`
  }
  return `${key}: ${scalar(value)}\n`
}

const writeRecord = (fields, values, indent) =>
  pad(fields.filter((f) => values[f.key] !== undefined).map((f) => writeField(f, values[f.key])).join(""), indent).slice(indent)

// ---- Changes ----

const at = (data, path) => path.reduce((value, key) => value?.[key], data)
const nodeAt = (doc, path) => (path.length ? doc.getIn(path, true) : doc.contents)

// Runs a change with plain line endings, then checks the result.
function edit(text, change) {
  const windows = text.includes("\r\n")
  let source = text.replaceAll("\r\n", "\n")
  if (!source.endsWith("\n")) source += "\n"
  const doc = parse(source)
  const expected = doc.toJS()
  const result = change(source, doc, expected)
  if (!same(parse(result).toJS(), expected)) {
    throw new Error("That change couldn't be written safely, so nothing was saved.")
  }
  return windows ? result.replaceAll("\n", "\r\n") : result
}

function readList(source, doc, path) {
  const list = nodeAt(doc, path)
  if (!isSeq(list) || list.flow || !list.items.length) throw new Error("This list is empty or missing from the file.")
  return list.items.map((item) => {
    const record = readRecord(source, item)
    return { ...record, source: source.slice(record.start, record.end) }
  })
}

/** The entries of a list, each with its values and its text in the file. */
export function entries(text, path) {
  const source = text.replaceAll("\r\n", "\n").replace(/\n?$/, "\n")
  const doc = parse(source)
  const data = at(doc.toJS(), path)
  return readList(source, doc, path).map((record, index) => ({ index, data: data[index], source: record.source }))
}

// Someone else's changes can arrive while a form is open, so look entries up by their text.
function findEntry(list, entry) {
  if (list[entry.index]?.source === entry.source) return entry.index
  const index = list.findIndex((record) => record.source === entry.source)
  if (index < 0) throw new Error("Someone else changed or removed this entry while you had it open. Copy anything you need, then go back and open it again.")
  return index
}

function applyChanges(source, record, fields, changes, target) {
  const parts = record.parts.map((part) => ({ ...part }))
  fields.forEach((field, order) => {
    if (!Object.hasOwn(changes, field.key)) return
    let value = changes[field.key]
    const where = parts.findIndex((part) => part.key === field.key)
    if (value === undefined) {
      delete target[field.key]
      if (where < 0) return
      if (!where) throw new Error("The first line of an entry can't be removed.")
      parts[where - 1].tail += parts[where].tail
      parts.splice(where, 1)
      return
    }
    if (field.kind === "long" && String(target[field.key] ?? "").endsWith("\n")) value += "\n"
    target[field.key] = value
    const body = pad(writeField(field, value), record.indent)
    if (where >= 0) {
      parts[where].body = where ? body : body.slice(record.indent)
      return
    }
    // A new field goes after the closest one that comes before it in the form, or at the end.
    const before = fields.slice(0, order).map((f) => f.key)
    let after = parts.length - 1
    while (before.length && after > 0 && !before.includes(parts[after].key)) after--
    parts.splice(after + 1, 0, { key: field.key, body, tail: parts[after].tail })
    parts[after].tail = ""
  })
  const written = parts.map((part) => part.body + part.tail).join("")
  return source.slice(0, record.start) + written + source.slice(record.end + record.tail.length)
}

/** Changes some of an entry's fields. A field set to undefined is removed. */
export function updateEntry(text, path, entry, fields, changes) {
  return edit(text, (source, doc, expected) => {
    const list = readList(source, doc, path)
    const index = findEntry(list, entry)
    return applyChanges(source, list[index], fields, changes, at(expected, path)[index])
  })
}

/** Adds an entry at the end of the list. */
export function addEntry(text, path, fields, values) {
  return edit(text, (source, doc, expected) => {
    const list = readList(source, doc, path)
    const { start, end, indent } = list.at(-1)
    const dash = source.slice(lineStart(source, start), start)
    if (!/^ *- +$/.test(dash)) throw new Error("Part of this file is written in a way this form can't change.")
    const gap = list.length === 1 || list.slice(0, -1).some((record) => isBlank(record.tail.split("\n")[0]) && record.tail)
    const present = Object.fromEntries(fields.filter((f) => values[f.key] !== undefined).map((f) => [f.key, values[f.key]]))
    at(expected, path).push(present)
    return source.slice(0, end) + (gap ? "\n" : "") + dash + writeRecord(fields, present, indent) + source.slice(end)
  })
}

export function removeEntry(text, path, entry) {
  return edit(text, (source, doc, expected) => {
    const list = readList(source, doc, path)
    if (list.length === 1) throw new Error("This is the only entry in the list, so it can't be removed here.")
    const index = findEntry(list, entry)
    const { start, end, tail } = list[index]
    at(expected, path).splice(index, 1)
    let before = source.slice(0, lineStart(source, start))
    let rest = source.slice(end)
    // Take one gap with it: the one after it, or before it if it was last.
    if (index < list.length - 1) rest = tail.replace(/^(?:[ \t]*\n)+/, "") + rest.slice(tail.length)
    else before = before.replace(/\n(?:[ \t]*\n)+$/, "\n")
    return before + rest
  })
}

/** Renames a field of the file itself. */
export function renameField(text, from, to) {
  return edit(text, (source, doc, expected) => {
    const record = readRecord(source, doc.contents)
    if (Object.hasOwn(expected, to)) throw new Error(`“${to}” is already used.`)
    const where = record.parts.findIndex((part) => part.key === from)
    if (where < 0) throw new Error(`“${from}” isn’t in the file any more.`)
    const { body } = record.parts[where]
    if (!body.startsWith(`${from}:`)) throw new Error("Part of this file is written in a way this form can't change.")
    expected[to] = expected[from]
    delete expected[from]
    const start = record.start + record.parts.slice(0, where).reduce((sum, part) => sum + part.body.length + part.tail.length, 0)
    return source.slice(0, start) + to + source.slice(start + from.length)
  })
}

/** Changes, adds or removes fields of the file itself, such as a heading. */
export function updateFile(text, fields, changes) {
  return edit(text, (source, doc, expected) => {
    const record = readRecord(source, doc.contents)
    return applyChanges(source, record, fields, changes, expected)
  })
}
