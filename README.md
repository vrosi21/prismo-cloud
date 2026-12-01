# Prismo Cloud

Self-hosted media cloud. Capture on your PC, it lands on your server, sorted into
folders, with links that preview inline in chats. Drawn like BMO's screen, set in
Prismo's Time Room.

## Layout

```
apps/api      Go. One binary: `prismo serve` (HTTP API) and `prismo work` (ffmpeg jobs).
              cmd/prismo-helper is the desktop helper for Windows, cmd/prismo-watch
              the plain folder watcher.
apps/web      React + Vite single-page app.
infra         Caddy and Garage configuration for running locally.
compose.yaml  The whole stack on your own machine: Caddy, API, worker, Postgres, Garage.
deploy        How it runs for real: server stack, deploy and Cloudflare scripts.
scripts       smoke.mjs, an end-to-end test of a running stack; building and
              installing the desktop helper.
```

How a file travels:

1. Client asks the API for an upload slot and gets a short-lived URL.
2. Client sends the bytes straight to object storage (never through the API).
3. Worker verifies the bytes, stores them under their SHA-256, makes a
   thumbnail, and a GIF for short recordings or an MP4 for GIFs. An animated
   WebP, which is what most sites save a "GIF" as, counts as a GIF and gets a
   real one made from it: ffmpeg cannot read that format, so the worker plays
   it itself ([webpanim.go](apps/api/internal/worker/webpanim.go)).
4. Asset turns `ready`. `/i/<slug>` serves it, `/s/<slug>` is the preview page.

ShareX cannot do step 1 and 2 separately, so `POST /v1/upload` takes a plain
multipart upload as well.

## Run it locally

Needs Docker.

```bash
cp .env.example .env    # then set the secrets inside
docker compose up --build
```

Open http://localhost:8080 and press **development sign-in**. That button exists only
while `DEV_LOGIN=1` and the address is localhost; the server refuses to start with it
anywhere else.

Check a running stack end to end (needs an empty database):

```bash
docker compose down -v && docker compose up -d --build
node scripts/smoke.mjs
```

## Sign-in

There are no passwords. People sign in with Google. Members, the accounts listed in
`ALLOWED_EMAILS`, have a library. Anyone else gets in only as a guest, while something is
shared with their account (see Sharing).

The server sends the browser to Google; Google posts back a signed statement of who
signed in; the server checks the signature against Google's public keys
([googleid.go](apps/api/internal/googleid/googleid.go)). Because nothing but public keys
is needed for that check, the server holds **no client secret**: only the client id.

In Google Cloud Console, the OAuth client (type "Web application") must list this under
"Authorised redirect URIs", exactly:

```
https://<your public address>/v1/auth/google/callback
```

## Folders

Files live in folders, and folders can sit inside folders. The sidebar shows the tree;
the main view shows one folder at a time: its subfolders, then the files directly in it.
"By type" in the sidebar is the other way to look: every picture, GIF, recording or sticker
across all folders.

- Drag files onto a folder (in the tree, on a tile, or on a step of the path) to move them.
- Ctrl+click picks single files, Shift+click a range, Ctrl+A everything in view,
  Delete moves the selection to the trash, Escape lets go of it.
- Deleting a folder takes its subfolders with it. Its files are either moved to the trash
  or kept and moved up one level; the app asks which.
- A picture put into a folder called "stickers" becomes a sticker.
- Whether a file is a picture, a GIF or a sticker is worked out from the file itself,
  not from its name or folder. Where that is wrong, "listed as" in the file's view changes it.
- A capture program can name a folder by path (`screenshots/2026`); missing folders are made.
- Search looks in titles, file names and tags.

## The room

The app is a room with four walls; `Ctrl` and an arrow faces one, `Backspace` turns
back to the files. Up is the files, right is time (calendar and tasks), left is the
lookout (notebooks and boards), down is wishes (Prismo's face; empty for now).
The tabs in the top bar (on a phone, along the bottom) face them too, and the app
opens on the wall it was left on. Settings lists every key.

**On a phone**: install it from Chrome's menu ("Install app"): it opens full screen with
its own icon and starts without a connection (`public/manifest.webmanifest`,
`public/sw.js`, which keeps the app itself and never the files or items). Up to 640px
wide the layout is the phone one: an item opens as a whole page with a "..." menu,
long-press menus come up from the bottom, the calendar opens on the agenda with a "+"
for quick add, boards pinch to zoom. `pnpm build`, then `node apps/web/mock/preview.mjs`
serves the built app against the mock, to try the installed app and the service worker.

**Looks**: 8-bit (big pixels), 16-bit (finer pixels, Pixelify Sans and Silkscreen) or
smooth (no pixels, the system font); the chip in the footer switches, any look goes
with any theme.

**Files**: folders and files. "filters" narrows what is shown by type, size, the day it
was added and who can open it, and orders it (newest, oldest, biggest, smallest, by
name). Inside a folder the filters narrow that folder; at the top they look through
every folder. It all lives in the URL, so a filtered view can be bookmarked.

**Time**: a calendar like Google's. Views: agenda (the days ahead as one list), tasks
(late, today, the days ahead, no day, done, like Google Tasks), day, 3 days, week, month,
and months (2 or 3 side by side, or 4 in a square); keys `a` `l` `d` `x` `w` `m` `g`,
`t` for today, `j`/`k` to step, `c` for new.
With a finger, a chip is picked up by holding it still for a moment (held without
moving, it opens its menu), a tap on an empty hour makes an event there, and a sideways
swipe steps the days. Drag on the hours to make an event, drag one to move it, drag its
bottom edge to make it longer; in a month, drag a day to another day. Beside it the
tasks: what is late, what has no day, what was done lately. A repeating task ticked off
moves to its next day that is not past; a repeat can have a last day ("until").

**One of a repeat** can differ from the rest, as in Google Calendar: moving one (drag it,
or "this one" in its panel) asks "only this one / this and later ones / all of them";
one can have its own title ("rf lab 2 + lab 1 defense") or be skipped. Cards and pins
show the *next* appearance: a weekly lab that went by shows next week's.

**Tickets** (tasks and events on the calendar) have a **type**: deadline, call, exam,
lab call, consultation... made and changed under "types" (the calendar's panel, or
Settings): a colour, a card style (bar, fill, outline, underline, dot) and the notebook
chapter its notes go under. A ticket can set its own colour and card. A ticket is moved
by its 6-dot grip; a press opens it to read, "edit" changes it. ↶ ↷ in the top bar (and
Ctrl+Z / Ctrl+Y) undo and redo changes. "cut out" picks days to see only those. A
ticket's notes go into a notebook (its course's, or one made with the first words), a
chapter per type and an entry per appearance.

**Calendars** come from tags, with nothing to set up: a plain tag (`dsai`) is a
calendar, a `key:value` tag (`course:mai3`, `type:exam`) a filter inside it. The
calendar lists them like Google's: switch one off, show one "only", or open it to switch
off a course or a type. "edit" gives one a name, a colour, a group (me, study, work,
projects) and colours by tag; "tag colours" sets the ones every calendar shares. A
chip's colour is the item's own, else its tag's (`type:exam` red), else its calendar's
(`/v1/calendars`, migration 0013). The projects group (calendars whose items live under
the `projects` folder) starts switched off, so projects do not mix into the main view.

**Import from Google** (Settings, or the calendar's side panel) brings Google Calendar
(.ics) and Google Tasks (Takeout's Tasks.json, or the whole Takeout .zip) over. A
preview shows each Google calendar and list and where it would go; calendars that only
copy tasks, and Google's doubles, stay out, and so does anything already in Prismo, so
importing twice adds nothing ([apps/web/src/lib/gimport.ts](apps/web/src/lib/gimport.ts)
says what is matched how).

**Lookout**: notebooks and boards. A notebook types like a normal editor and is
Markdown underneath (the "md" button shows it): `# ` is a heading, `- [ ] ` a checkbox,
`$$x^2$$` turns into a formula (saved as `$x^2$`; a block is `$$ ... $$`), `/` at the
start of a line lists the blocks. A board is an endless canvas: notes, text, frames,
cards for tasks and notebooks, arrows between them (drag a dot on a card's side).
A board opens to look at: a press selects a card, and only a selected card can be
dragged; "edit" turns on adding, arrows, resizing and deleting. A card takes its item's
colour; "legend" lists what each colour stands for on that board. Hovering a card lights
up everything that leads to it. Boards are saved as
[JSON Canvas](https://jsoncanvas.org) and can be downloaded as a `.canvas` file, or a
`.canvas` file added to a board.

**Import** (lookout) adds a *bundle*: one JSON file of items, links between them and
boards whose cards point at them (`lib/bundle.ts` describes the format). It is how a
board starts with real content; [docs/boards/prismo-roadmap.json](docs/boards/prismo-roadmap.json)
is Prismo's own roadmap. Personal bundles go in `local/`, which git ignores.
"prompt", next to import, shows the instructions a Claude session needs to write one
([apps/web/src/bundle-prompt.md](apps/web/src/bundle-prompt.md)): copy them under what
you ask for, save the JSON that comes back, import it.

The list on the left is a folder tree, the library's folders (those holding only files
stay out of it): "+ folder", or "+" on a folder for one inside it; pressing a folder
makes it where new ones and imports go. With nothing open, the lookout shows the
**pinned board**: items pinned in the details panel ("pinned", in a section of your
choice), by category and section, each at its next appearance; done and past ones drop
off. A pin is a tag, `pin:<section>`, so bundles can carry pins.

A page's header says which folder it is in and moves it (or makes a new folder); "trash"
is next to it. A board takes its own cards along, the ones in the same folder as the
board, when it moves, goes to the trash or comes back from it.

**One kind of thing underneath.** Tasks, events, notebooks and boards are all *items*
with the same parts: a title, a text, a folder, a colour, links to other items, and
optionally a day (then it is on the calendar), a status (then it is a task) or a canvas
(a board). A card on a board points at an item, so ticking it off on the board ticks it
off on the calendar too; any item can have a notebook linked to it ("+ notebook for
it"). Notebooks and boards sit in folders like files and show in the library above the
files. Text and canvases are saved as you go; if the same one was saved from another
tab meanwhile, nothing is overwritten and you choose which to keep.

## Stickers

Open a picture and press **make sticker**. The original is never changed; the result is
saved as a new, private file in "stickers".

- **crop**: drag a box, press "crop to box".
- **erase colour**: click a colour and it is erased as far as it reaches from there;
  "erase background" does that from the edges inward, for a picture on a plain background.
  The blended pixels along the edge are taken apart too, so no pale rim is left.
- **rub out**: by hand, for what is left.
- **smart cut-out**: finds the subject by itself, for photos. A small neural network
  (U2-Net p, 4.4 MB, [notice](apps/web/public/models/NOTICE.txt)) does it in the browser:
  the picture is sent nowhere, and both the network and its runtime are served by the
  site itself, fetched only when somebody asks for a cut-out.

Give the sticker a name: that is what you type to find it again, here and in the picker.

## Sharing

Two different things, on purpose:

| | By link | With a person |
|---|---|---|
| Who gets in | anyone holding the link | one Google account |
| Set where | item -> "anyone with link": unlisted or public | folder -> "share", or file -> "share with a person" |
| Can do | look and download, nothing else, ever | **view**: look and download. **edit**: also add files to a shared folder, rename, tag, move to trash |
| Take it back | set the item to private | revoke in the same dialog; works at once |

A link can be forwarded, so a link never allows changing anything. Whoever is to edit
has to sign in.

A file link (`/i/<name>.png`) works two ways. Opened in a browser tab, it shows the
Prismo page around the file: the picture or a player, a download button and a direct
link. Pasted into a chat app, or used in an `<img>` or `<video>`, it is the file itself,
so previews keep working. The **direct link** (same link with `?raw=1`, "copy direct
link" in the viewer) is the bare file even in a tab. A video that not every browser can
play (HEVC from a phone, 10-bit) also gets an H.264 copy, which the page plays.

Sharing a folder shares everything in it, subfolders included. Sharing with a person makes
them a **guest**: they can sign in with that Google account
although they are not in `ALLOWED_EMAILS`, see only what was shared with them, and have
no library of their own. Files a guest adds to a shared folder belong to the folder's owner and
start private. Only the owner can delete for good, change who has the link, or share
further. The dialog gives an invitation link to send; opening it shows which account was
invited, and no other account gets in.

While the Google project behind `GOOGLE_CLIENT_ID` is in "Testing" mode, Google itself
only lets listed test users through: a guest then also has to be added in Google Cloud
Console (Google Auth Platform -> Audience -> Test users), or the app published.

## The live site

Addresses of the server are deliberately not written in this repository. `<server>`
stands for the SSH address (`user@host`).

```
 visitor ─► https://<project>.pages.dev         Cloudflare Pages
              │  web app files are served right there
              │  /v1/ /i/ /s/ are passed on, with a secret header     apps/web/public/_worker.js
              ▼
            the server's main Caddy (HTTPS)
              ▼
            api  ──► postgres, garage          deploy/compose.yaml
            worker (ffmpeg jobs)

 browser uploads ─► https://<storage name> ─► main Caddy ─► garage   (signed URLs, no API in between)
```

- The server already had a Caddy on ports 80 and 443, so the stack joins that Caddy's
  Docker network instead of competing for the ports.
- The API ignores every request that does not carry the shared secret, so it cannot be
  reached around Cloudflare.
- Everything runs in Docker as an ordinary user. Nothing needs root.

**Deploying is GitHub Actions' job** ([.github/workflows/ci.yml](.github/workflows/ci.yml)):
every push and pull request is tested (Go, the web app, and the whole stack end to end
with `scripts/smoke.mjs`); a push to `main` that passes is deployed, the server first
(a database backup, the new image, back to the old one if it does not come up), then
the web app. Switch it on once, with a Cloudflare API token that may edit Pages at hand:

```bash
bash deploy/setup-ci.sh <server> <owner/repo>
```

The CI's SSH key can only run `prismo ci`, which accepts one request: "deploy this
image". So changes to `deploy/compose.yaml` or `deploy/server.sh` still go by hand, and
so does the very first deploy:

```bash
bash deploy/deploy.sh <server>
```

First time, and after changing the web app:

```bash
bash deploy/setup-cloudflare.sh <server> <pages-project> <origin-url> <storage-url>
```

Then the two sign-in settings, once:

```bash
echo "<client id>.apps.googleusercontent.com" | ssh <server> prismo-cloud/bin/prismo setenv GOOGLE_CLIENT_ID
echo "you@gmail.com"                          | ssh <server> prismo-cloud/bin/prismo setenv ALLOWED_EMAILS
ssh <server> prismo-cloud/bin/prismo up
```

On the server, `~/prismo-cloud/bin/prismo` does the rest: `status`, `logs`, `backup`, `front`.

**The site shows error 525, or uploads fail, while `status` says every container runs.**
The front door is shut. The Caddy on ports 80 and 443 belongs to another project on the
server; Prismo is two blocks in that Caddy's file. When that project is deployed with a
file that does not have them, Prismo keeps running and nobody can reach it.
`prismo status` says so ("Front door: CLOSED"), and this puts the blocks back without
touching anything else in the file:

```bash
ssh <server> prismo-cloud/bin/prismo front
```

Every `deploy.sh` run does the same check. To stop it from happening at all, the other
project's own Caddyfile has to carry the two blocks.
`backup` dumps the database to `~/prismo-cloud/backups/` and keeps the newest fourteen.
Uploaded files are in the Docker volume `prismo_garage-data` and are **not** in that dump.

Limit worth knowing: uploads through the public address (ShareX, the folder watcher)
pass through Cloudflare, which caps a request at 100 MB on the free plan. Uploads from
the web app go straight to the storage name and are only capped by `MAX_UPLOAD_MB`.

## Claude sessions: the /prismo skill

Claude Code sessions on this PC can read and change the planner (tasks, events,
notebooks, boards, folders, pins) through a **plan token**: Settings -> new token ->
"plan: for claude sessions". It reaches the planner and the ledger and nothing else: no
files, no uploads, no other tokens, no deleting for good. Settings shows the line that
installs the skill with it:

```
powershell -ExecutionPolicy Bypass -File scripts\install-skill.ps1 -Url https://<your site> -Token prismo_...
```

It copies [tools/prismo-skill](tools/prismo-skill) to `~/.claude/skills/prismo` and keeps
the token in your Windows user's environment. Then, in any session: `/prismo write a
roadmap for this project in folder projects/x`. The skill uses `prismo.mjs` (`list`,
`create`, `patch`, `import <bundle> --folder a/b`, `log`, ...; no dependencies). Run the
script again after pulling a newer skill.

**The ledger** (lookout wall, under "pinned") lists what sessions changed: the server
writes a line for every change made through a token, named after the session
(`X-Prismo-Session`), and a session adds one note per batch saying what it did.

**The secretary** is a session of its own, in `C:\Projects\prismo-secretary` (its
`CLAUDE.md` says what it does): it keeps Prismo tidy from what you tell it, and other
sessions hand it work by name ("prismo secretary").

## Capture

Settings -> programs that upload for you -> create a token. A token may:

| | add files | look | change, delete |
|---|---|---|---|
| **add files** | yes | | |
| **add files and look** | yes | yes | |
| **do everything** | yes | yes | yes |

A leaked "add files" token cannot read anything. "New files" on a token decides what
happens to what it sends: private (the default), or openable by whoever has the link.

### Desktop helper (Windows)

One small program in the background, [cmd/prismo-helper](apps/api/cmd/prismo-helper).
Its token has to be one that may add files and look.

```
powershell -ExecutionPolicy Bypass -File scripts\build-helper.ps1
powershell -ExecutionPolicy Bypass -File scripts\install-helper.ps1 -Url https://<your site> -Token prismo_...
```

The web app hands you the second line ready to paste, right after creating the token.
Building needs Docker, nothing else. What the helper does:

- **Uploads every capture.** It watches the folder Windows saves screenshots to and the
  one ShareX saves to, subfolders included, and files each capture by its month:
  `screenshots/2026/11` (`-Folder screenshots` puts them all in one; `{year}` and
  `{month}` work in any folder name). Nothing is lost while the PC is offline: it carries
  on from where it stopped. The clipboard keeps just the capture.
- **The link, if you want it.** With `-Link`, after the upload the clipboard history
  (Win+V) has the capture's link one step back, Ctrl+V still pasting the picture; for
  that the picture goes on the clipboard a second time. If you copied something else
  in the meantime, the clipboard is left alone.
- **Picker.** Press Win+Shift+G anywhere: type a few letters, Enter, and the sticker or
  GIF is pasted into the window you were in. Tab goes through stickers, GIFs, pictures,
  everything; Esc closes. A picture is pasted as a picture (with its see-through parts),
  a GIF as a file, because that is the only way it keeps moving. `-Hotkey ctrl+f9`
  picks another key, `-Hotkey off` none.

With the helper uploading, ShareX should only capture: in its "After capture tasks"
leave "Copy image to clipboard" and "Save image to file" on, and switch "Upload image to
host" off. Otherwise both upload (the cloud keeps one copy, but ShareX then puts its
link on the clipboard instead of the picture).

`scripts\install-helper.ps1 -Remove` takes it off the PC again.

### ShareX alone

Download the config offered right after creating a token and double-click it. Every
capture uploads; what lands on the clipboard afterwards is ShareX's choice ("After
upload tasks": "Copy URL to clipboard" on or off). Make one config per folder and bind
each to its own hotkey. A token that may only add files is enough.

### Folder watcher

Uploads whatever appears in a folder and does nothing else. It has no window and runs
on any system; on Windows the helper does the same and more.

```bash
cd apps/api && go build -o prismo-watch ./cmd/prismo-watch
./prismo-watch -url https://cloud.example.com -token prismo_... -dir ~/Pictures/Screenshots
```

## Work on the UI without the backend

```bash
cd apps/web
pnpm install
node mock/server.mjs     # fake API with sample data, port 8099
node mock/dev.mjs        # Vite dev server wired to it, port 5173
```

Press **development sign-in** on the mock.

## Growing past one server

| Limit hit        | Move                                                              |
| ---------------- | ----------------------------------------------------------------- |
| Disk full        | Point `S3_ENDPOINT` at an external bucket, or add Garage nodes    |
| Processing slow  | Run more `prismo work` containers, on any machine                 |
| Media traffic    | Put a CDN in front of `/i/`                                       |
| API load         | Run more `prismo serve` containers behind the proxy               |
| Database load    | Move Postgres to its own machine, add read replicas               |

None of these need code changes: the API keeps no state of its own, files are
addressed by hash, and workers pull jobs from a shared queue.
