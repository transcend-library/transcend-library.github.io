# Sharing the notes: guide for the admin

This is for whoever runs the shared notes. You don't need to be technical, except for
part 1, which is done once.

**How it works:** everyone edits in Obsidian. A plugin called Self-hosted LiveSync encrypts
the notes on each person's device and passes them through your server. The server can't
read them.

**What's shared:** only the `content`, `notes` and `assets` folders.

## Words you'll see

| Word | What it is | Who has it |
|---|---|---|
| Admin sign-in | Username and password for the admin page | Only you |
| Team key | Long text starting with `library-key-`, which holds the encryption passphrase | Only you, in a password manager |
| Setup link | Text starting with `obsidian://` that sets up someone's Obsidian | One per person |
| Link password | Unlocks that person's setup link | That person |

Nobody has to type the passphrase itself. It travels inside the setup links.

---

## Part 1: prepare the server (once)

This part is technical, but it's only done once. It's written for a Linux server that already
has **CouchDB** (on port 5984), **Nginx** and **Tailscale**.

It gives you two addresses:

| Address | What it's for | Who can reach it |
|---|---|---|
| `https://YOUR-SERVER.ts.net:10000` | Your team's Obsidian | Anyone, but only team logins work |
| `https://YOUR-SERVER.ts.net:7443/library-admin/` | The admin page, and your own Obsidian | Only devices on your Tailscale |

Only the library's databases can be reached through the public address. Anything else in
CouchDB, its control panel and admin sign-ins are blocked there.

1. **Check that the two inside ports are free.** On the server, this should print nothing:

   ```bash
   sudo ss -tlnp | grep -E ':(5985|5986|7443|10000)\b'
   ```

2. **Copy the files to the server.** On your own computer, with your server's login and name:

   ```bash
   scp -r ~/tcd-library/_livesync/admin YOU@YOUR-SERVER.ts.net:library-admin
   ```

   ```bash
   scp -r ~/tcd-library/_livesync/server YOU@YOUR-SERVER.ts.net:library-server
   ```

3. **Put them in place.** On the server:

   ```bash
   sudo mkdir -p /srv/library-admin && sudo cp ~/library-admin/* /srv/library-admin/ && sudo chmod -R a+rX /srv/library-admin
   ```

   ```bash
   sudo cp ~/library-server/library-notes-proxy.conf /etc/nginx/ && sudo cp ~/library-server/library-notes.conf /etc/nginx/conf.d/
   ```

4. **Check, then switch it on.** The first command must say "syntax is ok" and "test is
   successful". If it doesn't, stop there: nothing has changed yet.

   ```bash
   sudo nginx -t
   ```

   ```bash
   sudo systemctl reload nginx
   ```

5. **Make the private address** (admin page):

   ```bash
   sudo tailscale serve --bg --https=7443 http://127.0.0.1:5986
   ```

6. **Make the public address** (team):

   ```bash
   sudo tailscale funnel --bg --https=10000 http://127.0.0.1:5985
   ```

7. **Make a separate admin sign-in.** Open `https://YOUR-SERVER.ts.net:7443/_utils/`, sign in
   with CouchDB's existing admin account, and look for **Create Server Admin** in the account
   section. Call it `library-admin`, with a long password from your password manager.

8. **Check it.** Open `https://YOUR-SERVER.ts.net:7443/library-admin/` and sign in as
   `library-admin`. Under **Server settings**, each line should have a ✓. If one has a ✗, the
   **Fix** button changes it for everything that uses this CouchDB, including any notes of
   your own, so back those up first.

**To undo it all,** which leaves everything else on the server alone:

```bash
sudo tailscale funnel --https=10000 off; sudo tailscale serve --https=7443 off; sudo rm /etc/nginx/conf.d/library-notes.conf /etc/nginx/library-notes-proxy.conf; sudo systemctl reload nginx
```

---

## Part 2: turn on sharing (first time)

Set aside about half an hour.

**Before you start:** turn on Tailscale, make a copy of your whole `tcd-library` folder, and turn off Obsidian
Sync or iCloud for it.

1. On the admin page, click **Set up sharing**.
2. Copy the **Team key** into your password manager. **It's never shown again.**
3. Keep the page open. In Obsidian, open the `tcd-library` folder, then go to
   **Settings → Community plugins → Browse**, and install and enable
   **Self-hosted LiveSync**.
4. Click the **Welcome to Self-hosted LiveSync** message, then choose:
   1. **I am setting this up for the first time**, and confirm
   2. **Use a Setup URI (Recommended)**
   3. Paste **your own setup link** and its password from the admin page, then
      **Test Settings and Continue**
   4. **Restart and Initialise Server**
   5. **I Understand, Overwrite Server** (this is right: the server is empty)
   6. If it says **No Synchronisation Settings Found**, choose **Use this device's settings**
5. Wait until the progress icons are gone. Keep Obsidian open.
6. In LiveSync's settings, open **Sync Settings → Synchronization Method** and set
   **Sync Mode** to **LiveSync**.
7. Back on the admin page, paste the team key and click **My upload is finished**.

Now invite people.

## Part 3: invite someone

1. On the admin page, under **Invite people**, paste the team key.
2. Type their name (letters and numbers, no spaces) and click **Make invites**.
3. Send them the **setup link** on its own in a private message.
4. Send the **link password** somewhere else, such as Signal.
5. Point them to the user guide you posted in Discord.

- **Never post a link in a channel.** It gives access to the notes.
- **Links run out.** The page shows when; it can be only a day or two away. If one runs out
  before it's used, make a new invite.
- **Add people one at a time.** Two people joining at the same moment can make one fail. If
  that happens, they just try again.
- **New phone or laptop?** They can use the same link while it works. After that, they can
  make one from a device that already syncs: open the command palette and run
  **Copy settings as a new setup URI**.

## Part 4: remove someone

Click **Remove** next to their name. Their devices stop syncing straight away.

They keep any notes already on their devices; nothing can take those back. Removing them is
enough in most cases. Also reset the passphrase if you think someone could get into
the server itself.

---

## Part 5: reset the passphrase

Do this if a link or the team key got out, or a device was lost. **Everyone is locked out
until you invite them again**, so pick a quiet time.

1. **Ask everyone** to open Obsidian, let it finish syncing, then stop editing.
2. Check that **your** Obsidian has their latest changes. Whatever is in yours becomes the
   new shared copy.
3. Make a copy of your `tcd-library` folder.
4. On the admin page, click **Reset the passphrase**. Save the new **team key** in your
   password manager, replacing the old one.
5. Copy your new **setup link**. In Obsidian, open the command palette
   (`Cmd+P`), run **Use the copied setup URI**, and enter the link's password.
6. Choose **Initialise or overwrite the remote**, and confirm that you want to overwrite
   the server. Wait until it finishes.
7. Check that **Sync Mode** is still **LiveSync** (part 2, step 6).
8. On the admin page, paste the new team key and click **My upload is finished**.
9. Send everyone a new invite (part 3). Their names are already filled in. They do the same
   as step 5, but choose **Join this device**.
10. When everyone is syncing again, delete the old copy under **Old copies**.

If you change the `library-admin` password, your own Obsidian stops syncing, because it uses
that sign-in. Do a reset afterwards to get a new link.

---

## Good to know

- **Back up `notes/` yourself.** Syncing isn't a backup: if someone deletes a note, it's
  deleted for everyone. Copy the folder somewhere safe every week or so.
- **Teammates can change `content/`.** Their changes appear in your folder, but the public
  website only changes when you commit and push. Look through them first.
- **Your computer holds the admin sign-in,** because the first upload needs it. Lock your
  computer, and never share its `.obsidian` folder. Git ignores the plugin's settings.
- **Your own Obsidian syncs through the private address,** so Tailscale has to be on. Your
  teammates don't need Tailscale.
- **Everyone shares one passphrase.** You can't give someone only some of the notes.

## If something goes wrong

| Problem | Try this |
|---|---|
| "The server didn't accept that username and password" | Use the `library-admin` sign-in, not your Obsidian or Discord one |
| "Couldn't reach the server", or the page won't open | Turn on Tailscale, then check that the server is running |
| "Your notes haven't finished uploading" | Keep Obsidian open until the progress icons are gone, then try again |
| "That team key is from before the last reset" | Use the newest key in your password manager |
| You lost the team key | Reset the passphrase. Your notes are safe on your computer |
| You closed the page before copying your setup link | Click **Reset the passphrase** again |
| A teammate stopped syncing | Send a new invite. They choose **Join this device** |

---

## For developers

The page is static and talks to CouchDB from the browser. The team key and links are made
in the browser and never sent to the server. Rebuild `admin/app.js` after editing `src/`:

```bash
cd _livesync && npm ci && npm run build
```

Links are made with the same library and settings as LiveSync's own generator
(`@vrtmrz/livesync-commonlib`, MIT). Each reset makes a new `library-…` database, because
LiveSync's first upload deletes and recreates the database it's given.
