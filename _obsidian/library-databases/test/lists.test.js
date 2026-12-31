// Runs every kind of change on the real lists in content/_data/ (in memory; nothing is saved).
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { changesBetween, clean, DATABASES, problems, renameInPage } from "../src/databases.js"
import { addEntry, entries, parse, removeEntry, renameField, updateEntry, updateFile } from "../src/yaml-lists.js"

const read = (db) => readFileSync(new URL(`../../../${db.file}`, import.meta.url), "utf8")
const doctors = DATABASES[0]
const { path, fields } = doctors.groups()[0]
const SAMPLE = {
  line: "Dr O’Example: #1 \"quoted\" & co", long: "First: line # not a comment\n\n  - indented\n\t* tab\nLast 'line'",
  switch: true, labels: ["HRT", "no", "New: label"],
}
const sample = (field) => {
  if (field.kind !== "rows") return field.check ? "https://example.org/?a=1&b=#c" : SAMPLE[field.kind]
  const cell = (c) => (c.check ? "tel:+6512345678" : "1, [2] {3}: no")
  return field.style === "pair" ? [["A, B", "no"], ["C", "1771"]] : [Object.fromEntries(field.columns.map((c) => [c.key, cell(c)]))]
}
const noSpaces = (text) => text.replace(/^ +$/gm, "") // on blank lines
const lines = (text) => text.split("\n")

for (const db of DATABASES) {
  const text = read(db)
  const data = parse(text).toJS()
  for (const group of db.groups(data)) {
    if (!group.path) {
      for (const record of group.records(data)) {
        test(`${db.id}: ${record.name}`, () => {
          const fields = record.fields.filter((f) => f.key !== "short-name")
          assert.deepEqual(problems(fields, data), {})
          assert.equal(updateFile(text, fields, changesBetween(fields, data, data)), text)
          for (const field of fields) {
            const result = parse(updateFile(text, [field], { [field.key]: clean(field, sample(field)) })).toJS()
            assert.equal(result[field.key].trimEnd(), clean(field, sample(field)))
          }
        })
      }
      continue
    }
    test(`${db.id}: ${group.title}`, () => {
      const all = entries(text, group.path)
      for (const entry of all) {
        assert.deepEqual(problems(group.fields, entry.data), {}, entry.data.name)
        // Opening an entry and saving it unchanged leaves the file alone.
        const same = changesBetween(group.fields, entry.data, structuredClone(entry.data))
        assert.deepEqual(same, {})
        assert.equal(updateEntry(text, group.path, entry, group.fields, same), text)
        for (const field of group.fields) {
          const value = clean(field, sample(field))
          const changed = updateEntry(text, group.path, entry, group.fields, { [field.key]: value })
          assert.deepEqual(clean(field, entries(changed, group.path)[entry.index].data[field.key]), value)
          if (!field.required) updateEntry(text, group.path, entry, group.fields, { [field.key]: undefined })
        }
        const values = Object.fromEntries(group.fields.map((f) => [f.key, clean(f, sample(f))]))
        const added = addEntry(text, group.path, group.fields, values)
        const fresh = entries(added, group.path).at(-1)
        assert.deepEqual(fresh.data, values)
        assert.equal(noSpaces(removeEntry(added, group.path, fresh)), noSpaces(text), `add then remove after ${entry.data.name}`)
        if (all.length > 1) assert.equal(entries(removeEntry(text, group.path, entry), group.path).length, all.length - 1)
      }
    })
  }
}

test("changing one field only touches its lines", () => {
  const text = read(doctors)
  const entry = entries(text, path)[1]
  const result = updateEntry(text, path, entry, fields, { notes: "Changed." })
  const before = lines(text), after = lines(result)
  assert.equal(before.length, after.length)
  assert.equal(before.filter((line, i) => line !== after[i]).length, 1)
})

test("a new doctor goes above the colours, in the usual style", () => {
  const text = read(doctors)
  const result = addEntry(text, path, fields, { name: "Dr New", type: ["Psychiatrist"], address: "1 Example St\n\n2 Example St", links: [{ label: "Website", url: "https://example.org/" }] })
  assert.ok(result.includes(`
  - name: Dr New
    type:
      - Psychiatrist
    address: |-
      1 Example St

      2 Example St
    links:
      - label: Website
        url: https://example.org/

# The colour of each label.`))
})

test("an entry is found after others move, but not after it changes", () => {
  const text = read(doctors)
  const [first, second] = entries(text, path)
  const moved = removeEntry(text, path, first)
  assert.equal(entries(updateEntry(moved, path, second, fields, { name: "New name" }), path)[0].data.name, "New name")
  const changed = updateEntry(text, path, second, fields, { notes: "Someone else's edit" })
  assert.throws(() => updateEntry(changed, path, second, fields, { name: "Mine" }), /Someone else/)
})

test("Windows line endings and a missing last line ending are fine", () => {
  const text = read(doctors)
  const windows = text.replaceAll("\n", "\r\n")
  const entry = entries(windows, path)[0]
  const changes = { notes: "One\n\nTwo" }
  assert.equal(updateEntry(windows, path, entry, fields, changes), updateEntry(text, path, entry, fields, changes).replaceAll("\n", "\r\n"))
  assert.equal(entries(addEntry("doctors:\n  - name: A", path, fields, { name: "B" }), path).length, 2)
})

test("comments stay when the fields around them change", () => {
  const text = "doctors:\n  - name: A\n    # about the notes\n    notes: x\n\n  # next\n  - name: B\n"
  const [a, b] = entries(text, path)
  assert.equal(updateEntry(text, path, a, fields, { notes: undefined, links: [{ url: "https://a.org/" }] }).match(/#/g).length, 2)
  assert.ok(removeEntry(text, path, b).includes("# next"))
  assert.ok(removeEntry(text, path, a).includes("# next"))
})

test("a broken file is reported, not changed", () => {
  assert.throws(() => entries("doctors:\n  - name: 'A\n", path), /mistake in this file/)
})

test("bad input is caught", () => {
  assert.ok(problems(fields, {}).name)
  assert.ok(problems(fields, { name: "A", links: [{ label: "x", url: "javascript:alert(1)" }] }).links)
  assert.ok(problems(fields, { name: "A", links: [{ label: "x" }] }).links)
})

test("renaming a callout changes one line of the list, and the pages that use it", () => {
  const text = read(DATABASES.find((db) => db.id === "notices"))
  for (const key of Object.keys(parse(text).toJS())) {
    const result = renameField(text, key, "new_name")
    assert.deepEqual(lines(result).filter((line, i) => line !== lines(text)[i]).map((l) => l.split(":")[0]), ["new_name"])
    assert.equal(renameField(result, "new_name", key), text)
  }
  assert.throws(() => renameField(text, "transcend", "community"), /already used/)
  const page = `{% include notice.html audience="transcend" %} {%- include notice.html class='a' audience='transcend' -%} {% include notice.html audience="transcend_2" %} audience="transcend"`
  assert.equal(renameInPage(page, "transcend", "x"), `{% include notice.html audience="x" %} {%- include notice.html class='a' audience='x' -%} {% include notice.html audience="transcend_2" %} audience="transcend"`)
})

test("a new callout goes at the end of the file", () => {
  const text = read(DATABASES.find((db) => db.id === "notices"))
  const result = updateFile(text, [{ key: "librarians", kind: "long" }], { librarians: "Hi" })
  assert.equal(result, text.replace(/\n*$/, "\n") + "librarians: |-\n  Hi\n" + text.match(/\n*$/)[0].slice(1))
})
