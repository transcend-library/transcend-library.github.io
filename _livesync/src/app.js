import { Couch, LOGIN } from "./couch.js"
import { foldersPattern, makeLink, newTeamKey, packTeamKey, randomSecret, unpackTeamKey } from "./links.js"

const $ = (id) => document.getElementById(id)
let couch = null
let state = null
let formerPeople = [] // names to suggest after a reset

function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

function say(text, kind = "") {
  $("message").textContent = text
  $("message").className = kind
  $("message").hidden = !text
  if (text) $("message").scrollIntoView({ block: "nearest" })
}

// Runs a button's action once at a time, and shows any error in plain words.
function on(id, event, action) {
  $(id).addEventListener(event, (e) => {
    e.preventDefault()
    run(action)
  })
}
let busy = false
async function run(action) {
  if (busy) return
  busy = true
  document.body.classList.add("busy")
  say("")
  try {
    await action()
  } catch (error) {
    say(error.message, "error")
  } finally {
    busy = false
    document.body.classList.remove("busy")
  }
}

function secret(label, value, hint) {
  const box = element("textarea", { readOnly: true, value, rows: value.length > 120 ? 3 : 1 })
  box.setAttribute("aria-label", label)
  const copy = element("button", { type: "button", textContent: "Copy" })
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value)
      copy.textContent = "Copied"
    } catch {
      box.select()
      copy.textContent = "Press Ctrl/Cmd+C"
    }
    setTimeout(() => (copy.textContent = "Copy"), 2500)
  })
  return element("div", { className: "secret" },
    element("strong", { textContent: label }), hint ? element("p", { textContent: hint }) : "", box, copy)
}

const until = (time) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

async function refresh() {
  state = await couch.status()
  const waiting = state.current && !state.open
  $("status").textContent = !state.current
    ? "Nothing is set up yet. Start with “Set up sharing” below."
    : waiting
      ? state.uploaded
        ? "Your notes are uploaded. The team is still locked out: do step 3 below."
        : "Waiting for you to upload your notes from Obsidian (step 2 below). The team is locked out until then."
      : `Sharing is on. ${state.people.length} ${state.people.length === 1 ? "person has" : "people have"} access.`
  $("reset-title").textContent = state.current ? "Reset the passphrase" : "Set up sharing"
  $("reset-button").textContent = state.current ? "Reset the passphrase" : "Set up sharing"
  $("reset-warning").hidden = !state.current
  $("finish").hidden = !waiting
  $("invite").hidden = !state.open

  $("people").replaceChildren(...state.people.map((name) => {
    const button = element("button", { type: "button", textContent: "Remove", className: "danger" })
    button.addEventListener("click", () => run(async () => {
      if (!confirm(`Remove ${name}? Their devices stop syncing straight away. Notes already on their devices stay there.`)) return
      await couch.removePerson(name)
      await refresh()
      say(`${name} can no longer sync.`, "good")
    }))
    return element("li", {}, element("span", { textContent: name }), button)
  }))
  $("nobody").hidden = state.people.length > 0

  $("old").hidden = !state.old.length || waiting
  $("old-list").replaceChildren(...state.old.map((name) => {
    const button = element("button", { type: "button", textContent: "Delete", className: "danger" })
    button.addEventListener("click", () => run(async () => {
      if (!confirm(`Permanently delete the old copy ${name}? This can't be undone.`)) return
      await couch.deleteDatabase(name)
      await refresh()
      say("Old copy deleted.", "good")
    }))
    return element("li", {}, element("span", { textContent: name }), button)
  }))
}

async function showServer() {
  let items
  try {
    items = await couch.checkServer()
  } catch {
    $("server-list").replaceChildren(element("li", { textContent: "This page couldn't read the server's settings." }))
    return
  }
  $("server-list").replaceChildren(...items.map((item) => {
    const row = element("li", {}, element("span", { textContent: `${item.ok ? "✓" : "✗"} ${item.label}` }))
    if (!item.ok && item.setting) {
      const button = element("button", { type: "button", textContent: "Fix" })
      button.addEventListener("click", () => run(async () => {
        if (!confirm(`Change the server setting ${item.setting} to “${item.value}”?\n\nThis affects everything that uses this database server, not just the library.`)) return
        await couch.fixServer(item)
        await showServer()
      }))
      row.append(button)
    }
    return row
  }))
  $("server").open = items.some((item) => !item.ok)
}

on("sign-in", "submit", async () => {
  const candidate = new Couch($("server-address").value, $("username").value.trim(), $("password").value)
  await candidate.signIn()
  couch = candidate
  $("password").value = ""
  await refresh()
  await showServer()
  $("sign-in").hidden = true
  $("main").hidden = false
})

on("sign-out", "click", () => location.reload())
on("check-again", "click", refresh)

on("reset-form", "submit", async () => {
  const folders = $("folders").value
  foldersPattern(folders) // stop on a bad folder name before changing anything
  if (state.current && !confirm("Lock everyone out now and start a new passphrase? They'll each need a new invite from you.")) return

  const people = await couch.people()
  const key = newTeamKey(await couch.createDatabase())
  // The first upload deletes and recreates the database, which needs an administrator.
  const mine = await makeLink({ server: couch.server, username: couch.username, password: couch.password, key, folders })
  for (const name of await couch.databases()) if (name !== key.database) await couch.lock(name)
  for (const name of people) await couch.removePerson(name)
  formerPeople = [...new Set([...formerPeople, ...people])]

  $("new-key").replaceChildren(
    secret("Team key", packTeamKey(key), "Save this in your password manager now. You need it to invite people, and it can't be shown again. Never send it to anyone."),
    secret("Your own setup link", mine.link, `For your device only, because it has your admin sign-in. It needs Tailscale to be on. Works until ${until(mine.usableUntil)}.`),
    secret("Password for your setup link", mine.linkPassword),
  )
  $("key").value = $("finish-key").value = packTeamKey(key)
  await refresh()
  say("New passphrase created. Save the team key first, then follow step 2.", "good")
})

function teamAddress() {
  const url = new URL($("team-address").value)
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("The team's address must start with https://")
  return url.href.replace(/\/+$/, "")
}

const readKey = (id) => {
  const key = unpackTeamKey($(id).value)
  if (key.database !== state.current) throw new Error("That team key is from before the last reset. Use the newest one.")
  return key
}

on("finish-form", "submit", async () => {
  readKey("finish-key") // make sure the key was saved before going on
  if (!(await couch.isUploaded(state.current))) {
    throw new Error("Your notes haven't finished uploading. Wait for Obsidian to finish, then try again.")
  }
  await couch.open(state.current)
  $("key").value = $("finish-key").value
  $("names").value = formerPeople.join("\n")
  $("new-key").replaceChildren()
  await refresh()
  say("The team can be invited now.", "good")
})

on("invite-form", "submit", async () => {
  const key = readKey("key")
  const folders = $("invite-folders").value
  const team = teamAddress()
  foldersPattern(folders)
  const names = [...new Set($("names").value.toLowerCase().split(/[\n,]/).map((n) => n.trim()).filter(Boolean))]
  if (!names.length) throw new Error("Enter at least one name.")
  const bad = names.find((n) => !/^[a-z][a-z0-9_-]*$/.test(n))
  if (bad) throw new Error(`“${bad}” can't be used. Names start with a letter and have only letters, numbers, - and _.`)
  const again = names.filter((n) => state.people.includes(n))
  if (again.length && !confirm(`${again.join(", ")} already has access. A new invite stops their current devices until they use it. Continue?`)) return

  $("invites").replaceChildren()
  for (const name of names) {
    const password = randomSecret()
    const { link, linkPassword, usableUntil } = await makeLink({ server: team, username: LOGIN + name, password, key, folders })
    await couch.savePerson(name, password)
    $("invites").append(element("section", { className: "invite" }, element("h3", { textContent: name }),
      secret("Setup link", link, `Works until ${until(usableUntil)}.`),
      secret("Link password", linkPassword, "Send this somewhere else, such as Signal, not in the same place as the link.")))
  }
  await refresh()
  say("Invites are ready below. They can't be shown again, so copy them before you leave this page.", "good")
})

$("server-address").value = location.origin
$("team-address").value = `https://${location.hostname}:10000`
if (!window.isSecureContext) say("This page needs an https:// address to work.", "error")
