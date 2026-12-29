// Makes the LiveSync "Setup URI" links and the team key.
// The settings mirror LiveSync's own generator (utils/setup/generate_setup_uri.ts).
import { encodeTimeBoundSetupURI } from "@vrtmrz/livesync-commonlib/setup-uri"
import { upsertRemoteConfigurationInPlace } from "@vrtmrz/livesync-commonlib/remote-configurations"
import { createNewVaultSettings, PREFERRED_SETTING_SELF_HOSTED } from "@vrtmrz/livesync-commonlib/settings"

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")

export const randomSecret = (bytes = 24) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)))

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")

// Everything needed to invite people later: database name, passphrase, ID key.
export const newTeamKey = (database) => ({ database, passphrase: randomSecret(32), idKey: randomHex() })

export const packTeamKey = (key) =>
  "library-key-" + toBase64Url(new TextEncoder().encode(JSON.stringify([key.database, key.passphrase, key.idKey])))

export function unpackTeamKey(text) {
  const match = /^library-key-([\w-]+)$/.exec(text.trim())
  try {
    const raw = atob(match[1].replaceAll("-", "+").replaceAll("_", "/"))
    const [database, passphrase, idKey] = JSON.parse(raw)
    if (!database || !passphrase || !/^[0-9a-f]{64}$/.test(idKey)) throw new Error()
    return { database, passphrase, idKey }
  } catch {
    throw new Error("That isn't a complete team key. It starts with “library-key-”; copy all of it.")
  }
}

export function foldersPattern(text) {
  const folders = text.split(",").map((f) => f.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean)
  if (!folders.length) throw new Error("Enter at least one folder to share.")
  const bad = folders.find((f) => !/^[\w-]+(\/[\w-]+)*$/.test(f))
  if (bad) throw new Error(`“${bad}” can't be used. Folder names can only have letters, numbers, - and _.`)
  return `^(${folders.join("|")})/`
}

export async function makeLink({ server, username, password, key, folders }) {
  const settings = createNewVaultSettings()
  Object.assign(settings, PREFERRED_SETTING_SELF_HOSTED, {
    couchDB_URI: server,
    couchDB_USER: username,
    couchDB_PASSWORD: password,
    couchDB_DBNAME: key.database,
    batchSave: true,
    periodicReplication: true,
    syncOnStart: true,
    syncOnFileOpen: true,
    syncAfterMerge: true,
    isConfigured: true,
    encrypt: true,
    passphrase: key.passphrase,
    usePathObfuscation: true,
    idDerivationVersion: 1,
    idDerivationKey: key.idKey,
    syncOnlyRegEx: foldersPattern(folders),
  })
  upsertRemoteConfigurationInPlace(settings, "couchdb", { activate: true })
  const linkPassword = randomSecret(12)
  const { uri, usableUntil } = await encodeTimeBoundSetupURI(settings, linkPassword, {
    mode: "ephemeral",
    removeProperties: ["pluginSyncExtendedSetting", "doNotUseFixedRevisionForChunks"],
    skipDefaultValue: true,
  })
  return { link: uri.trim(), linkPassword, usableUntil }
}
