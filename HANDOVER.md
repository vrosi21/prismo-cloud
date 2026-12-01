# UI/UX overhaul: handover log

A running log of the web UI overhaul (`apps/web`). It is updated and pushed
after every step, so if a session stops part way through, a new one can read
this file and carry on from the first unchecked step.

Branch: `claude/quirky-rubin-wjvtim`

## What was asked

- Better UI/UX overall.
- **Keyboard control.** The owner browses with Vimium, so letter keys belong
  to Vimium. Use **arrow keys**, **Enter** and **Space** for everything
  (Escape/Backspace only as extras, never the only way to do something).
- Sprites may change: **higher resolution, still pixelated**.
- Panels ("divs") look ugly: restyle them.
- **Multiverse theme:** the Time Room (a yellow cube with a square hole in
  every face) floating **in the middle** of a blue void with a purple swirl,
  floating purple rocks and sparkly stars (reference: a still from the show,
  the cube seen a little from below).
- Time Room theme: Prismo's flat legs on the floor, folding up the back wall
  (already done in earlier commits on this branch).

## How to run and look at it

```bash
cd apps/web && pnpm install --frozen-lockfile
node apps/web/mock/server.mjs   # from the repo root: mock API on :8099
node apps/web/mock/dev.mjs      # from the repo root: Vite on :5173
```

The boot animation takes about 4 s. The mock may already be signed in; if
not, click "development sign-in". Theme is in localStorage `prismo.theme`
(`timeroom`, `multiverse`, `bmo`). Check with `pnpm typecheck` and
`pnpm build` in `apps/web`.

## Plan and status

1. [x] Keyboard navigation: arrows move focus spatially (by position on
       screen) across the whole app; dialogs trap it; the gallery moves by
       grid index and scrolls its virtual list; Enter opens, Space selects
       or activates; focus returns to the tile after the viewer closes;
       visible focus ring; key hints in the status bar.
2. [x] Pixel cube renderer: a ray-cast Time Room cube (holes in every face,
       see-through) drawn to a sprite sheet; replaces the CSS 3D loader.
3. [x] Multiverse backdrop: blue void, purple swirl, rocks, sparkles, the
       Time Room big in the middle; palette moved towards the reference.
4. [x] Restyle panels, tiles, buttons, fields, sidebar, status bar.
5. [x] Higher-resolution sprites (Prismo, folder, etc.).
6. [x] Final polish, screenshots, this file brought up to date.

Second round (asked for: all three "ideas for next time"):

7. [x] Pixel art for the folder tree's +/- and the arrow on dropdowns.
8. [x] Sample pictures in the mock API (screenshots, photos, phone
       captures, stickers with see-through backgrounds, animated gifs,
       video stills) in mixed sizes, some at the top level, so the file
       cards can be judged with real-looking pictures.
9. [x] A short key guide in Settings, next to the theme picker.

Third round (asked for: turn four ways in the room, each wall its own thing,
by keyboard; one wall is the files, the others placeholders with ideas):

10. [x] The room: four walls (files in front; time, wishes and lookout as
        placeholders listing ideas), Ctrl+arrow faces that wall with a
        stepped 3D turn, a D-pad in the header, Backspace turns back to the
        files, focus follows the turn, key guide and hints updated.

Correction (step 10 read the request wrong): what turns is the backdrop,
not the page. The Time Room turns round you and so does the Multiverse sky,
with the cube in view in one direction only; BMO has no backdrop and does
not change. The page itself cuts straight to the other wall, like an old
screen switching camera feeds: no swing, at most a moment of static.

11. [x] Turning rebuilt that way: instant cut of the page with a short
        feed-switch glitch, Time Room and Multiverse backdrops drawn for the
        wall faced.

## Log

- Start of the overhaul. Plan written.
- Step 1 done. `apps/web/src/lib/spatial.ts` (mounted by `useKeyboardNav()`
  in `App.tsx`) moves focus by screen position on arrows, inside the top
  `[aria-modal]` dialog if one is open. Opt out with `tabindex="-1"`, opt in
  without Tab with `data-nav`. `[data-nav-item]` marks files and folders (the
  start point, and they lift on focus). Space clicks links and `role=button`;
  Backspace closes the top dialog or goes back. The gallery (`Gallery.tsx`)
  moves by grid index, scrolls its virtual list, and fetches more on Down
  at the end; `focus` prop puts focus back on a tile (used when the viewer
  closes). The viewer (`AssetModal.tsx`) focuses its picture: Left/Right
  step files, Up/Down go to its buttons. Tested with Playwright key presses.
- Steps 2 and 3 done. `lib/pixelcube.ts` ray-casts the holed cube into a
  sprite sheet of a quarter turn (cached by size and colours); `Cube` in
  `sprites.tsx` shows it with a CSS `steps()` animation (`.pcube`), in the
  theme's `--cube-*` colours. `components/Multiverse.tsx` is the new void:
  a dithered swirl painted on a canvas at 4 px per pixel (repainted on
  resize), sparkles, ten procedurally drawn rocks (`ROCKS`), and the Time
  Room cube (`TIME_ROOM` colours, 24 frames) in the middle. `lib/size.ts`
  holds the shared `useSize` hook. Multiverse tokens in `theme.css` are now
  blue/indigo to match.
- Step 4 done (`theme.css`). New tokens `--hi`/`--lo` per theme (lit and
  shaded inner edges). `.panel.px`/`.panel.px-raised` are windows with a
  bevel and a stepped shadow; `.btn` has a bevel and presses down; `.field`
  is sunken; files are `.card` (picture + `.card-name` bar, `data-selected`
  turns it the accent colour) with a pixel tick (`Check`) and a page icon
  (`FileIcon`) for files without a picture; sidebar titles are
  `.section-title` with a dotted rule; the current row is accent coloured;
  folder tiles lift and show counts in a badge. The gallery sits on a
  `.screen-door` dither so backdrop bits between tiles read as background.
- Steps 5 and 6 done. `lib/raster.ts` turns shapes (ellipse, stick,
  polygon) into pixel runs; `Prismo` in `sprites.tsx` is now a 32x56
  drawing made with it (bumpy head, cyan eye, nose, splayed toes), and the
  folder icon is 16x13. The header cube is 32 px. The `.screen-door` dither
  moved from the gallery to `<main>` in `Shell.tsx`, so every page mutes the
  backdrop behind its panels. The sign-in box sits low on the screen so the
  Time Room (Multiverse) and the feet on the wall (Time Room) stay in view.
- Second round started: steps 7 to 9 added to the plan.
- Step 7 done. `Twist` in `sprites.tsx` (9x10: a raised box with a plus,
  pressed in with a minus when open; `--twist-face`/`--twist-sign` recolour
  it on hover) replaces the text +/- in the folder tree (`Shell.tsx`).
  In `theme.css`: `select.field` draws a pixel triangle with three gradient
  rows; checkboxes are sunken squares that turn accent with the pixel tick
  (a `clip-path` of the `Check` sprite); sliders are a sunken groove with a
  raised block. Checked in all three themes.
- Step 8 done. `apps/web/mock/pictures.mjs` draws seeded SVGs: landscape
  photos (5 skies, wide and tall), desktop screenshots (a browser with a blog
  post, light or dark), code editor screenshots, phone chat screenshots,
  stickers (7 cartoons with a white border on a see-through background) and
  animated gifs (SMIL; `?variant=thumb` gives the still first frame). Videos
  are real mp4 clips made by ffmpeg in the background on the first start
  (about 3 s) and kept in the temp folder (`prismo-mock-clips-2`); without
  ffmpeg they show a still only. In `server.mjs` the 150 samples repeat in
  runs of seven (photo, desktop, phone, gif, recording, sticker, zip) with
  real sizes and names; photos, recordings and zips are at the top level,
  the rest in their folders (some screenshots in `2026`).
- Step 9 done. Settings has a "keys" section right under "look"
  (`Keys`/`KEY_GUIDE` in `pages/Settings.tsx`): pixel key caps (`.key` in
  `theme.css`, arrows drawn by the new `Arrow` sprite) and what each key does,
  in groups (everywhere, looking at a file, with files selected, anywhere).
  It lists only keys the code handles: arrows, Enter, Space, Shift+Space,
  Backspace, Esc, Ctrl+A, Delete, Ctrl+K. Two columns on wide screens.
- Step 10 done. `lib/room.ts` holds the walls (`WALLS`: files in front,
  then clockwise time, wishes, lookout, each with a blurb and ideas) and the
  `facing` store (`turnTo`, `settle`). `components/Room.tsx` renders all four
  walls in one place (`.room`/`.wall` in `theme.css`); the walls not faced
  are hidden and `inert` but stay mounted, so the files keep their folder,
  scroll and focused tile. Ctrl+arrow faces that wall (skipped while typing,
  where it is a word jump, and while a dialog is open); Backspace on another
  wall turns back to the files; following any link or command turns back to
  the files too. A turn is a stepped 3D swing (420 ms, `steps(7)`, off with
  reduced motion). `Compass` in the header is a D-pad of the four walls. An
  empty wall (`EmptyWall`) shows its ideas and buttons to turn to the others;
  keyboard focus lands on "files". To fill a wall, replace `EmptyWall` for
  that wall in `Room`. Key guide (Settings) and status bar hint updated;
  `KeyCap` moved to `components/KeyCap.tsx`.

- Step 11 done. `lib/room.ts`: `facing` is just `{ wall, n }`; `turnTo` is
  instant (no `settle`, no `TURN_MS`); `Room.tsx` has only faced and away
  walls, and the 3D swing is gone from `theme.css`.
  `components/FeedCut.tsx` (mounted in `App.tsx`) is the cut: three frames
  of 55 ms on a 4 px grid (full snow, torn bands with a white line, a dark
  bar rolling through) while `[data-cut="on"]` jolts `#root` sideways and
  drains its colour (`feed-jolt`); nothing at all with reduced motion.
  Time Room (`Backdrop.tsx`): `spot()` maps a point of the screen to a
  point in the room (2x2x2, x east, z north = the files' wall) for the wall
  faced; `paint()` uses it, so the same room works every way round. The
  legs run along the floor and up the files' wall: ahead when facing the
  files, on the left wall facing time, on the right facing lookout, out of
  sight facing wishes. The lookout (west) wall is one big window onto the
  void (`DOOR`), seen on a side wall facing files or wishes; facing it, the
  page covers most of it. Multiverse (`Multiverse.tsx`): `VIEWS` gives each
  wall its part of the sky (the cube's swirl ahead, at the left or right
  edge after a quarter turn, a far galaxy behind), `rocksFor` shuffles the
  rocks, the cube shows facing the files only; skies are painted once per
  wall and size and kept (`skies`), so a turn is instant. Checked all four
  ways in Time Room, Multiverse and BMO with the mock.

- Step 12 (2026-11-12, asked for by the user: "my own tasks and calendar",
  "when i turn around i should see his face, and on side view you only see
  his legs cut off at wall", "an idle animation in the background").
  The time wall (Ctrl + right) is `components/TimeWall.tsx`: a month grid
  (Monday first, six weeks, a pip per task) beside the picked day's tasks,
  and "someday" for tasks without a date. One kind of thing: a task, with
  an optional day and an optional time (a time needs a day). Stored on the
  server: migration `0006_tasks.sql`, `store/tasks.go`, `api/tasks.go`
  (`GET /v1/tasks?from&to` gives that range plus the undated ones, undated
  done ones drop out after 14 days; `POST`, `PATCH` with `date: null` /
  `time: null` to clear, `DELETE`); members only, an upload token cannot
  read them. Mock server has the same, seeded around today.
  Prismo (`Backdrop.tsx`) is no longer seen through his own eyes: he lies
  painted on the strip of room from the wishes wall to the files wall,
  unrolled as one sheet (`unroll`): head and face up the wishes wall,
  body and arms on the floor, legs up the files wall. His shapes come from
  the sprite in `sprites.tsx`. Idle, each on its own clock in `theme.css`:
  chest rises (`prismo-breathe`), pupil looks about inside the eye
  (`prismo-look`, clipped), blink (`prismo-blink`), foot tap
  (`prismo-tap`); all off with reduced motion. An empty wall's sign now
  sits in the bottom-left corner instead of over the middle, so his face
  shows facing wishes.

- Step 13 (2026-11-16, asked for by the user). Five things:
  1. "i shared a video and on pc its just the video, not playable": the
     viewer's "copy link" handed out the raw `/i/` link. Now `publicFile`
     answers a browser tab (`Sec-Fetch-Dest: document`) with the share page
     and everything else with the bytes (`Vary: Sec-Fetch-Dest`); `?raw=1` is
     the direct link ("copy direct link", ShareX `direct_url`). Raw media
     lost the CSP `sandbox` (some browsers will not play a video in a
     sandboxed tab; downloads keep it). The worker probes codec and pixel
     format and makes the H.264 copy for anything not web-safe; migration
     0007 queues existing MP4/WebM videos without one.
  2. Filters in the library (`FilterBar.tsx`, `readAssetFilters` in
     `api/assets.go`): several kinds, size, added from/to (the web app sends
     its own midnights as instants), visibility, sort. Sorts page by
     `(key, id)` with the cursor's key read back by the database, so the
     cursor stays a plain id; index for size (0008).
  3. One model for tasks, events, notebooks and boards: `items` (0009, the
     old `tasks` copied over with the same ids and dropped), `item_links`.
     `api/items.go`: `apply` is the one place the rules live (task needs a
     status, event a day, a time needs a day, ticking off a repeating task
     moves it on, ...), unit-tested in `items_test.go`. `version` counts
     body/canvas changes only; a stale save gets 409 with the current item.
     Trash like files, emptied with them; a deleted folder takes its items
     the same way as its files.
  4. Time wall rewritten: `TimeWall.tsx` (frame, keys, mini month, tasks),
     `CalendarViews.tsx` (time grid with drag to make / move / resize,
     month, quick create), repeats expanded in `lib/days.ts`. Any item opens
     in the side panel `ItemPanel.tsx` (every part, links, notes).
  5. Lookout wall (`LookoutWall.tsx`): notebooks (`NotebookEditor.tsx`,
     Tiptap 3.32.2 + its Markdown and Mathematics extensions, KaTeX 0.19.1,
     both lazy-loaded) and boards (`Board.tsx`, JSON Canvas 1.0, cards are
     file nodes `item/<id>`, colours "1".."6" painted per theme as
     `--c1..--c6`). Saving through `lib/saver.ts`. `ItemTiles.tsx` shows
     notebooks and boards in library folders, searches and the trash.
  Smoke test: 187 passed (items replace the tasks checks). Checked in the
  mock in all three themes.

- Step 14 (2026-11-17, asked for by the user: a Prismo roadmap board "to see
  some content before i write my own", a DSAI board with a card per course
  and its labs, tests, exams..., calendar filters by category with course
  and type inside). Migration 0010: `items.tags` (text[], GIN) and
  `repeat_until`. Tags are the categories: a plain tag is one, `key:value`
  a facet inside it (`lib/categories.ts`); the time wall lists them with
  on/off, "only", and facet chips, remembered in localStorage. Ticking off
  the last repeat before `repeat_until` leaves it done in place. Bundles
  (`lib/bundle.ts`, "import" on the lookout): items with local refs,
  links, boards whose file nodes say `ref:<ref>`. Bundles written:
  `docs/boards/prismo-roadmap.json` (committed) and `local/dsai.json`
  (git-ignored: 7 course notebooks with grading, labs as weekly events at
  17:00 for 90 min, lab reports as weekly tasks due the day before the
  next lab at 23:00, tests, midterms on the dates given, undated items for
  what is not known yet; colour by type). Both imported in the mock and
  checked. `server.sh` finds itself after its `cd` (the deploy ended with
  "No such file or directory" and skipped `prismo front`). Not run: the
  smoke test for 0010 (Docker Desktop's engine answered 500 all session).

- Step 15 (2026-11-17, the user imported the roadmap into their "dsai"
  folder by mistake and found no way to move it, make a folder, or delete
  the board: those were only in "details"). The lookout page header has a
  folder picker and "trash"; every folder picker (`FolderPick`) can make a
  new folder. `useWholeItem` (lib/items.ts): a board moves, goes to the
  trash and comes back with its own cards (cards in the same folder as the
  board). The library's trash lists tasks and events too; before, a
  trashed task could not be got back. Checked in the mock.

- Step 16 (2026-11-17, the user's list after trying the boards: view-only
  boards by default, the DSAI board as a tree, colours with a legend, pins
  on a quick-view board, a folder tree with subfolders on the lookout,
  different colours for notebook and board tags, and Google-style changes
  to one appearance of a repeat; the DSAI facts: RF lab 2 + lab 1 defense
  on 18 Nov, LUGD lab 4 on 19 Nov, RL lab 2 defense on 20 Nov, a project
  for every course but MAI3, 2 more LUGD tests). Migration 0011:
  `items.exceptions` (jsonb, by original day: date, time, minutes, title,
  skip; only with a repeat). A late tick of a repeating task goes on to
  the first day not past and drops older exceptions. Web: `lib/repeats.ts`
  (only this one = exception; this and later = the earlier ones become a
  copy ending the day before, the item carries on; all = shift),
  `nextOf` in `lib/days.ts` for cards and pins, `components/Appearance.tsx`
  (the calendar's choice after a drag, the panel's "this one" row),
  `lib/pins.ts` (`pin:<section>` tags, kept out of calendar filters),
  `Pinned.tsx`, `LookoutTree.tsx`; boards open in view mode ("edit" per
  board in localStorage), same-side arrows draw as tight brackets. The DSAI
  bundle is regenerated as a tree with pins and per-lab titles. Smoke test
  194/194 with 0010 and 0011. Checked in the mock; the browser pane was
  hidden, so the tree layout was checked from a drawing of the bundle.

- Step 17 (2026-11-17): "prompt" on the lookout shows
  `apps/web/src/bundle-prompt.md`, the instructions a Claude session needs
  to write a bundle (the user asked for it before anything else; the same
  file was sent to them). Small checkboxes got room for their outside
  border (lists that scroll and board cards cut it off). Desktop helper:
  captures go to `screenshots/{year}/{month}` (`watch.FolderFor`), and the
  link trick is off by default (`-link`; it put the capture on the
  clipboard twice next to the link, "2 images and 1 link"). ShareX was
  already only copying and saving. The helper on the user's PC was
  rebuilt, swapped and restarted with the new shortcut arguments.

- Step 18 (2026-11-17, user: "do devops for this", Claude sessions writing
  to Prismo, a secretary session, a ledger, a global /prismo skill, folder
  delete in the side panel, right-click menus; plan in
  ~/.claude/plans/unified-sleeping-forest.md). Done:
  - right-click menus (`components/Menus.tsx`, `lib/menu.ts`) and the
    folder strip shared as `components/FolderPanel.tsx` (48f071a);
  - CI (`.github/workflows/ci.yml`, green on GitHub): Go, web, whole stack;
    deploy jobs gated by `DEPLOY_ENABLED`; `prismo ci` on the server (forced
    command, backup, load, up, roll back); `deploy/setup-ci.sh` (9bcff93);
  - planner token scope + ledger (migration 0012, `api/ledger.go`,
    `components/Ledger.tsx`), smoke 209/209 (41bb843);
  - `/prismo` skill (`tools/prismo-skill`, `scripts/install-skill.ps1`),
    installed on the user's PC without a token; secretary instructions in
    `C:\Projects\prismo-secretary\CLAUDE.md`.
  2026-11-17 late: the user ran `deploy/deploy.sh` (bb11ac6: 0011 + 0012
  live) and `setup-ci.sh` (secrets set, DEPLOY_ENABLED on; its self-test
  warned, but the server line is `restrict,command=".../prismo ci"`).
  Waiting on the user: a plan token in Settings + `install-skill.ps1`, then
  starting the secretary session.

- Step 19 (2026-11-22, user: "make the phone ui/ux better", "migrate from
  Google tasks and calendar", the Apps Script and BMO off, a look switch in
  the footer; plan in ~/.claude/plans/unified-sleeping-forest.md). Done,
  committed, not pushed:
  - installable app: manifest, pixel icons (`scripts/make-icons.mjs`),
    service worker for the app shell (cae3187);
  - phone shell: wall tabs, opens on the last wall, touch sizes, the item
    page full screen with a "..." menu, bottom-sheet menus (e20140b);
  - calendar: agenda and tasks views, quick add sheet, touch that scrolls,
    swipe (bc3847a);
  - calendars with colours and groups (migration 0013, `/v1/calendars`),
    import from Google (`lib/gimport.ts`, `components/GoogleImport.tsx`)
    (ef467fd);
  - looks 8-bit / 16-bit / smooth (e243d69); boards pinch, notebook and
    files on touch (e85509b).
  BMO switched off on the server (8 trigger workflows of the n8n project
  inactive, n8n restarted, nothing deleted; DSAI Vault only logs that BMO
  did not answer). Not run: Go tests and the smoke test (Docker Desktop
  stuck on its leftover-socket error; CI runs both on push). Waiting on the
  user: the Apps Script's triggers deleted, a Google Takeout, push.

- Step 20 (2026-12-01, user: cards look weird, types they make, undo,
  view/edit window, cut-out, notes per ticket; plan in
  ~/.claude/plans/unified-sleeping-forest.md). Done, not pushed:
  - types (migration 0015, `/v1/types`, `components/TypesSheet.tsx`,
    `lib/types.ts`), a ticket's own card style as the hidden tag `style:`;
  - one card `components/Ticket.tsx` (grip-only drag, own tick box, the
    calendar tag, fade and "more", day popover); smooth look off;
  - view/edit window (`components/ItemRead.tsx`, `ItemDrawer`), `openItemAs`;
  - undo/redo `lib/history.ts`, `components/HistoryButtons.tsx`;
  - notes per ticket `lib/notes.ts`, `components/TicketNotes.tsx`, chapter
    bars and strip in `NotebookEditor.tsx`;
  - cut-out view in `TimeWall.tsx`.
  Data: the thursday "lugd lab" is the lugd consultation; aai consultation
  added (mon 12-17). Smoke 242/242.

## Ideas for next time

- **Work planner** (user, 2026-12-01, "don't plan yet"): availability,
  focus blocks with few context switches, break reminders with a sound.

- **Reminders and notifications** (next round, user 2026-11-22): desktop
  and phone, the server keeps the schedule (worker job), web push to the
  installed app. BMO's Telegram reminders are off until then.

- Settings, restructured: its own side panel to the right of the main one,
  sections in it (tokens, sign-in, look, helper) instead of one long page
  (user, 2026-11-17).

- **Mail on the wishes wall** (the user's plan, 2026-11-16): a mail
  service whose sent letters fly out of the window on the right side of the
  wishes wall. Not started; questions for the user are open (which
  account/provider, read mail too or only send, what the letters look like).

- (The three earlier ideas are steps 7 to 9 above.)
