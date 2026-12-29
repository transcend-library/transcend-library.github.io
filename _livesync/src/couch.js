// Everything this page asks the database server (CouchDB) to do.
const PREFIX = "library-"
const ROLE = "library-team"
const ADMIN_ONLY = { admins: { names: [], roles: ["_admin"] }, members: { names: [], roles: ["_admin"] } }
const TEAM = { admins: { names: [], roles: ["_admin"] }, members: { names: [], roles: [ROLE] } }
const ORIGINS = ["app://obsidian.md", "capacitor://localhost", "http://localhost"]
// Team logins all start with this. The public address only accepts these logins
// (see server/library-notes.conf), so admin accounts can't be tried from outside.
export const LOGIN = "lib-"
const USER_ID = "org.couchdb.user:" + LOGIN

export class Couch {
  constructor(server, username, password) {
    this.server = server.trim().replace(/\/+$/, "")
    this.username = username
    this.password = password
    const bytes = new TextEncoder().encode(`${username}:${password}`)
    this.auth = "Basic " + btoa(String.fromCharCode(...bytes))
  }

  async call(method, path, body, allow = []) {
    let response
    try {
      response = await fetch(this.server + path, {
        method,
        credentials: "omit",
        cache: "no-store",
        headers: { Authorization: this.auth, "Content-Type": "application/json", Accept: "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new Error("Couldn't reach the server. Check your internet connection and that the server is running.")
    }
    const data = await response.json().catch(() => ({}))
    if (response.ok || allow.includes(response.status)) return { status: response.status, data }
    if (response.status === 401) throw new Error("The server didn't accept that username and password.")
    if (response.status === 403) throw new Error("This account isn't an administrator of the server.")
    throw new Error(`The server refused a step (${method} ${path}, ${response.status}): ${data.reason || "no reason given"}`)
  }

  async signIn() {
    const { data } = await this.call("GET", "/_session")
    if (!data.userCtx?.name) throw new Error("The server didn't accept that username and password.")
    if (!data.userCtx.roles?.includes("_admin")) throw new Error("This account isn't an administrator of the server.")
  }

  async databases() {
    const { data } = await this.call("GET", "/_all_dbs")
    return data.filter((n) => /^library-\d{8}-\d{6}$/.test(n)).sort().reverse()
  }

  async isOpen(db) {
    const { data } = await this.call("GET", `/${db}/_security`)
    return Boolean(data.members?.roles?.includes(ROLE))
  }

  // LiveSync writes this record at the end of a first upload.
  async isUploaded(db) {
    const { status } = await this.call("GET", `/${db}/_local/obsydian_livesync_milestone`, undefined, [404])
    if (status === 404) return false
    const { data } = await this.call("GET", `/${db}`)
    return data.doc_count > 1
  }

  async status() {
    const [current, ...old] = await this.databases()
    return {
      current,
      old,
      open: current ? await this.isOpen(current) : false,
      uploaded: current ? await this.isUploaded(current) : false,
      people: await this.people(),
    }
  }

  async createDatabase() {
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14)
    const name = `${PREFIX}${stamp.slice(0, 8)}-${stamp.slice(8)}`
    await this.call("PUT", `/${name}`)
    await this.call("PUT", `/${name}/_security`, ADMIN_ONLY)
    return name
  }

  lock(db) {
    return this.call("PUT", `/${db}/_security`, ADMIN_ONLY)
  }
  open(db) {
    return this.call("PUT", `/${db}/_security`, TEAM)
  }
  deleteDatabase(db) {
    return this.call("DELETE", `/${db}`)
  }

  async people() {
    const { status, data } = await this.call("GET", "/_users/_all_docs?include_docs=true", undefined, [404])
    if (status === 404) return []
    return data.rows
      .map((row) => row.doc)
      .filter((doc) => doc?.roles?.includes(ROLE) && doc.name.startsWith(LOGIN))
      .map((doc) => doc.name.slice(LOGIN.length))
      .sort()
  }

  async savePerson(name, password) {
    await this.call("PUT", "/_users", undefined, [412]) // may not exist on a new server
    const path = "/_users/" + encodeURIComponent(USER_ID + name)
    const { status, data } = await this.call("GET", path, undefined, [404])
    if (status !== 404 && !data.roles?.includes(ROLE)) {
      throw new Error(`“${name}” is already used by something else on this server. Pick another name.`)
    }
    const doc = { _id: USER_ID + name, name: LOGIN + name, password, roles: [ROLE], type: "user" }
    if (status !== 404) doc._rev = data._rev
    await this.call("PUT", path, doc)
  }

  async removePerson(name) {
    const path = "/_users/" + encodeURIComponent(USER_ID + name)
    const { status, data } = await this.call("GET", path, undefined, [404])
    if (status === 404) return
    if (!data.roles?.includes(ROLE)) throw new Error(`“${name}” isn't a library account.`)
    await this.call("DELETE", `${path}?rev=${encodeURIComponent(data._rev)}`)
  }

  // The server settings LiveSync needs (from its couchdb-init script).
  async checkServer() {
    const { data } = await this.call("GET", "/_node/_local/_config")
    const get = (section, key) => data[section]?.[key]
    const listed = (get("cors", "origins") || "").split(",").map((o) => o.trim()).filter(Boolean)
    const missing = listed.includes("*") ? [] : ORIGINS.filter((o) => !listed.includes(o))
    const { data: about } = await this.call("GET", "/")
    const items = [
      ["The database server is CouchDB 3 or newer", "", "", parseInt(about.version, 10) >= 3],
      ["Visitors must sign in", "chttpd/require_valid_user", "true", get("chttpd", "require_valid_user") === "true"],
      ["Obsidian is allowed to connect", "chttpd/enable_cors", "true", get("chttpd", "enable_cors") === "true"],
      ["Obsidian is allowed to sign in", "cors/credentials", "true", get("cors", "credentials") === "true"],
      ["Obsidian's apps are on the allowed list", "cors/origins", [...listed, ...missing].join(","), !missing.length],
      ["Large uploads are allowed", "chttpd/max_http_request_size", "4294967296",
        Number(get("chttpd", "max_http_request_size") ?? 4294967296) >= 4294967296],
      ["Large files are allowed", "couchdb/max_document_size", "50000000",
        Number(get("couchdb", "max_document_size") ?? 8000000) >= 50000000],
    ]
    return items.map(([label, setting, value, ok]) => ({ label, setting, value, ok }))
  }
  fixServer({ setting, value }) {
    return this.call("PUT", `/_node/_local/_config/${setting}`, value)
  }
}
