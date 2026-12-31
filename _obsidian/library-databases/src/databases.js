// What each list in content/_data/ holds, and the form for it.
// To add a field to a form, add it here. If the site should show it too, also change the
// matching file in _includes/ (and _quartz/publish-notes.py for doctors and mental health).
import { same } from "./yaml-lists.js"

const SITE = "https://transcend-library.github.io"

const links = {
  key: "links", label: "Links", kind: "rows", style: "block", add: "Add a link",
  columns: [
    { key: "label", label: "Text", placeholder: "Website" },
    { key: "url", label: "Address", placeholder: "https://example.org/", check: "web", required: true },
  ],
}
const markdown = "You can use *italics*, **bold** and [links](https://example.org/)."

const doctor = [
  { key: "name", label: "Name", kind: "line", required: true, placeholder: "Name of the doctor or clinic" },
  { key: "type", label: "Type", kind: "labels" },
  { key: "provides", label: "What they provide", kind: "labels" },
  { key: "address", label: "Clinic address", kind: "long", rows: 3, placeholder: "1 Example Street #01-01, Singapore 123456", hint: "For more than one clinic, leave a blank line between them." },
  { key: "notes", label: "Notes", kind: "long", rows: 5, placeholder: "Insert community feedback" },
  links,
]

const support = (provides) => [
  { key: "name", label: "Name", kind: "line", required: true, placeholder: "Name of the person or organisation" },
  { key: "role", label: "Role", kind: "line", placeholder: "Professional counselling" },
  { key: "prices", label: "Prices and costs", kind: "long", rows: 2, placeholder: "$100 per session" },
  { key: "provides", label: provides, kind: "long", rows: 3 },
  { key: "remarks", label: "Remarks", kind: "long", rows: 3, hint: markdown },
  links,
]

const friend = [
  { key: "name", label: "Name", kind: "line", required: true },
  { key: "url", label: "Website", kind: "line", required: true, check: "web", placeholder: "https://example.org/" },
  { key: "wide", label: "Full-width card", kind: "switch", hint: "Good for longer entries." },
  { key: "description", label: "Description", kind: "long", rows: 4, required: true, hint: markdown },
  { key: "extra_title", label: "Second heading", kind: "line", with: "extra" },
  { key: "extra", label: "Text under the second heading", kind: "long", rows: 4, with: "extra_title" },
  { key: "members_title", label: "List heading", kind: "line", with: "members" },
  {
    key: "members", label: "List", kind: "rows", style: "pair", add: "Add to the list", with: "members_title",
    columns: [{ key: 0, label: "Name", required: true }, { key: 1, label: "Where", required: true }],
  },
]

const helpline = [
  { key: "name", label: "Name", kind: "line", required: true },
  { key: "url", label: "Website", kind: "line", check: "web", placeholder: "https://example.org/" },
  {
    key: "contacts", label: "Ways to reach them", kind: "rows", style: "inline", add: "Add a contact",
    hint: "“Opens” is what a tap does: tel:+6512345678, mailto:help@example.org or https://wa.me/6581234567.",
    columns: [
      { key: "label", label: "Kind", placeholder: "Hotline" },
      { key: "value", label: "Shown as", placeholder: "1234 5678", required: true },
      { key: "href", label: "Opens", placeholder: "tel:+6512345678", check: "contact" },
    ],
  },
]

const wording = [
  { key: "title", label: "Heading", kind: "line", required: true },
  { key: "intro", label: "Text before the list", kind: "long", rows: 3, hint: markdown },
  { key: "outro", label: "Text after the list", kind: "long", rows: 10, hint: markdown },
]

// Guides pick a callout by its short name, as in {% include notice.html audience="…" %}.
// `community` is the one used when a name doesn't match, so the site needs it to exist.
const FALLBACK = "community"
const shortName = (key) => ({
  key: "short-name", label: "Short name", kind: "line", required: true, placeholder: "librarians", locked: key === FALLBACK,
  hint: key === FALLBACK
    ? "This one can’t be renamed. The website uses it whenever a guide asks for a callout that doesn’t exist."
    : "Guides use this to pick the callout. Lowercase letters, numbers and _ only.",
})
const callout = (key) => ({ key, label: "Wording", kind: "long", rows: 8, required: true, hint: markdown })

// Each database has groups. A group is a list of entries, or (without a `path`) parts of
// the file itself: `records` is a function from the file's data to what can be edited.
export const DATABASES = [
  {
    id: "doctors", title: "Private doctors & GPs", file: "content/_data/doctors.yml", page: `${SITE}/guide/private-doctors/`,
    groups: () => [{ title: "Doctors and clinics", one: "doctor or clinic", path: ["doctors"], fields: doctor, subtitle: (e) => list(e.type).join(", ") }],
  },
  {
    id: "mental-health", title: "Mental health support", file: "content/_data/mental-health.yml",
    page: `${SITE}/guide/psychological-emotional-resources/`,
    groups: () => [
      { title: "Psychiatric assessments", one: "psychiatrist", path: ["psychiatrists"], fields: support("What can they provide?"), subtitle: (e) => e.role },
      { title: "Counselling and therapy", one: "counsellor or therapist", path: ["providers"], fields: support("What else can they provide?"), subtitle: (e) => e.role },
    ],
  },
  {
    id: "friends", title: "Friends of Transcend", file: "content/_data/friends.yml", page: `${SITE}/friends/`,
    groups: (data) => list(data).map((section, i) => ({
      title: section.section, one: "organisation", path: [i, "orgs"], fields: friend, subtitle: (e) => e.url,
    })),
  },
  {
    id: "helplines", title: "Crisis helplines", file: "content/_data/helplines.yml", page: `${SITE}/friends/`,
    groups: () => [
      { title: "Helplines", one: "helpline", path: ["lines"], fields: helpline, subtitle: (e) => list(e.contacts).map((c) => c.value).join(", ") },
      { title: "Heading and text", records: () => [{ name: "Heading and text around the list", fields: wording }] },
    ],
  },
  {
    id: "notices", title: "Callouts", file: "content/_data/notices.yml", page: null,
    note: "Changing a callout changes it on every guide that uses it. Callouts can’t be removed here, because guides may still be using them.",
    groups: () => [{
      title: "Callouts", one: "callout",
      records: (data) => Object.keys(data).map((key) => ({ name: key, key, fields: [shortName(key), callout(key)] })),
      newRecord: (key) => [shortName(), callout(key)],
    }],
  },
]

export const list = (value) => (Array.isArray(value) ? value : [])

// Characters that would break the file, or that Jekyll would treat as a new line.
const tidy = (value) =>
  String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0085\u2028\u2029]/g, " ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/g, "")
const oneLine = (value) => tidy(value).replace(/\s+/g, " ").trim()

/** A field's value as it should be saved, or undefined if there's nothing in it. */
export function clean(field, value) {
  if (field.kind === "switch") return value ? true : undefined
  if (field.kind === "long") return tidy(value).trim() || undefined
  if (field.kind === "labels") {
    const labels = [...new Set(list(value).map(oneLine).filter(Boolean))]
    return labels.length ? labels : undefined
  }
  if (field.kind === "rows") {
    const rows = list(value).map((row) => {
      if (field.style === "pair") {
        const cells = Array.from(row, oneLine)
        return cells.some(Boolean) ? cells : null
      }
      const cells = Object.entries(row).map(([k, v]) => [k, oneLine(v)]).filter(([, v]) => v)
      return cells.length ? Object.fromEntries(cells) : null
    }).filter(Boolean)
    return rows.length ? rows : undefined
  }
  return oneLine(value) || undefined
}

/** Points a page at a callout's new name. */
export const renameInPage = (text, from, to) =>
  text.replace(/\{%-?\s*include\s+notice\.html\b[^%]*%\}/g, (tag) =>
    tag.replace(/\baudience=(["'])(.*?)\1/, (all, quote, name) => (name === from ? `audience=${quote}${to}${quote}` : all)))

/** Only the fields that are different from what's in the file. */
export function changesBetween(fields, before, after) {
  const changes = {}
  for (const field of fields) {
    const value = clean(field, after[field.key])
    if (!same(value, clean(field, before[field.key]))) changes[field.key] = value
  }
  return changes
}

const SCHEMES = { web: ["https:", "http:"], contact: ["https:", "http:", "tel:", "mailto:", "sms:"] }

function badAddress(kind, value) {
  try {
    if (SCHEMES[kind].includes(new URL(value).protocol) && !/\s/.test(value)) return ""
  } catch { /* not an address */ }
  return kind === "web" ? "should be a full web address, starting with https://" : "should start with tel:, mailto: or https://"
}

/** Problems to fix before saving, as { key: message }. */
export function problems(fields, values) {
  const found = {}
  for (const field of fields) {
    const value = clean(field, values[field.key])
    if (value === undefined) {
      if (field.required) found[field.key] = `${field.label} is required.`
      else if (field.with) {
        const other = fields.find((f) => f.key === field.with)
        if (clean(other, values[other.key]) !== undefined) found[field.key] = `“${other.label}” needs this too.`
      }
      continue
    }
    if (field.check) {
      const problem = badAddress(field.check, value)
      if (problem) found[field.key] = `${field.label} ${problem}.`
    }
    if (field.kind === "rows") {
      value.forEach((row, i) => {
        for (const column of field.columns) {
          const cell = row[column.key]
          const problem = !cell ? column.required && "is required" : column.check && badAddress(column.check, cell)
          if (problem) found[field.key] ??= `Row ${i + 1}: ${column.label} ${problem}.`
        }
      })
    }
  }
  return found
}
