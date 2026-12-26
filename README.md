# Kagetsu Tohya — browser port

A small NScripter-compatible engine written in plain JavaScript. It runs the
game's **original script and assets** (unpacked from your own copy) in a
`<canvas>`; nothing was rewritten or re-encoded. The one addition is optional:
enlarged copies of the sprites and event CGs (see *HD pictures* below), made
from those files and shown in their place; the game's own files are untouched.

## Run it

It is deployed at <https://kagetsu.pages.dev/> (see Deployment below).

To run it locally, from this folder (the one with `index.html`):

```bash
python3 tools/serve.py 8765
```

Then open <http://localhost:8765/>. It has to be served over HTTP — opening
`index.html` from disk will not work (ES modules and `fetch`). `tools/serve.py`
is `python3 -m http.server` with one header more, telling the browser to ask
again before using its own copy of a file. Without it a browser keeps scripts
for hours by its own rule of thumb, and after an update can run new files
beside old ones, which breaks the page until a hard reload.

`data/` is already extracted. To rebuild it (or to point the player at the old
translation by swapping `nscript.dat` / `nscriptoriginal.dat` first):

```bash
python3 tools/extract.py "/path/to/Kagetsu Tohya/Game"
```

To add the Japanese script (from an original Japanese copy: its `nscript.dat`,
the folder holding it, or the disc image as `.bin`, `.cue` or `.iso`):

```bash
python3 tools/extract.py --ja "/path/to/Kagetsu Tohya.cue"
```

This writes `data/script-ja.txt` and lists it in the manifest; nothing else in
`data/` is touched. The pictures and sound are the ones already extracted.

To add the Portuguese translation (the Seven Nights patch: its game folder, the
one holding `nscript.dat` and `arc.nsa`):

```bash
python3 tools/extract.py --pt "/path/to/Kagetsu Tohya Patch Final/Kagetsu Tohya"
```

This writes `data/script-pt.txt` and puts every picture and sound of the
patch's archive that is not already in `data/arc/` with the same contents under
`data/pt/arc/` (132 files, about 18 MB: its translated menus, gallery pages,
credits and the like). While the story runs in Portuguese the player looks
there first. The patch writes the letters with accents as the codes of
half-width katakana, which its own `default.ttf` draws as those letters; the
script is written out with the letters themselves, so every story font shows
them and the game's own font is not needed.

The Spanish translation (Saki's patch, version 1.3: the folder holding its
`nscript.dat` and `arc.nsa`) is added the same way:

```bash
python3 tools/extract.py --es "/path/to/Kagetsu Tohya versión 1_3 FINAL"
```

It writes `data/script-es.txt` and `data/es/arc/` (154 files, about 35 MB,
among them the song of the ending, `mp3/end.mp3`). Its letters with accents
(and ¿, ¡, ñ) are hidden the same way and come out as themselves. The script
is also put right in a few places that are wrong in the Windows build too:

* eight characters typed in Windows-1252, which Shift-JIS reads as part of a
  kanji with the letter after them or as a code no font draws (“Escuela,
  crème, área, quién, a "¡" and two click waits), are read back as written;
* the daily message is picked again while it is one of the last three shown,
  by "skip"ping back to the line that draws it. The patch put two comments and
  a blank line in between, so the skip lands on the blank line and the game
  hangs as it starts, about one time in seventy. The skips are lengthened;
* `jump##SKIPPED`, an unknown command where the Portuguese patch has `jumpf`,
  which ran every daily message after the 57th into the 57th's text.

No line of the script moves. Three of the English patch's translator cards
that the Spanish credits still name are in neither archive, and are skipped.

The Italian translation (Riffour's patch, version 1.50: the folder holding its
`nscript.dat` and `arc1.nsa`) is added the same way:

```bash
python3 tools/extract.py --it "/path/to/Kagetsu-Tohya_Patch_Win_IT"
```

It writes `data/script-it.txt` and `data/it/arc/` (125 files, about 13 MB). Its
letters with accents are typed as signs that its own `default.ttf` draws as the
letters: `[` for è, `]` à, `{` é, `}` ù, `~` ò, `+` ì, `<` È, `>` É, `&` Ù and
the fullwidth `¶` À, `￠` Ì, `￢` Ò. Most of those signs are the script's own
too, so they are read back only where text is shown: between back-ticks, and in
the strings of the daily messages and the gallery's names. In the staff room's
extras, which the patch leaves in English, "[v1]", ">>2652633" and "official~nya"
stay as they are. Four slips are put right (`IT_REPAIRS`): two daily messages
with a word cut by the end of the line, a typing error in the first question the
game asks, and a line left as "Then" without its back-tick. No line of the script
moves. `node tools/italian-check.mjs` checks the letters, the daily messages and
the interface's words.

The Russian translation comes from a different kind of release: the Ren'Py
version of the game (`KagetsuTohya-1.0`, for Windows, macOS or Linux), which
keeps its Russian as translations of its English lines (`game/tl/russian/`).
Give it the release (its `.zip`, `.app` or folder) and the old English script
it was made from, the copy's `nscriptoriginal.dat`:

```bash
python3 tools/extract.py --ru "/path/to/KagetsuTohya-1.0-mac.zip" --ru-english "/path/to/Kagetsu Tohya/Game/nscriptoriginal.dat"
```

Nothing of the release is run: its compiled scripts and its archive's index are
Python pickles, read by a reader that gives back no callable of theirs
(`tools/renpy_read.py`). Each English line of the release is found in the old
English script by its words, and its Russian (by the identifier Ren'Py gives the
line) is written at the same line of this port's script, `data/script-ru.txt`;
choices, daily messages and the menus are found as strings the same way
(`tools/russian.py`). The two English scripts have the same lines in the same
places, only the words differ, so no label, command or skip moves; the walkthrough
plays through it for both endings as through the English. The release's 54
pictures with Russian words on them (the credits, the chapters' names, the
translators' cards, Imogirisou's title, the card Ciel holds up) are AVIF at
1920×1080; ffmpeg reads them, and each is made back into this port's own shape
and size under `data/ru/arc/`. What the English patch added and the release does
not have stays in English: the staff room's message and scene selectors, jukebox
and easter eggs, and the titles and artists of the gallery's guest and submitted
art.

### HD pictures

The sprites and event CGs can be shown enlarged (Settings, *HD pictures*). The
enlarged files are made outside this repository, then converted for the player:

```bash
python3 tools/hd.py "/path/to/upscaled"
```

The folder holds 4× PNGs under the paths the pictures have in `data/`, with
`.png` for `.jpg` (`arc/image/tachi/aki_t01a.png`,
`chs/arc/image/event/ren_h02.png`, …). The ones here are Real-ESRGAN's
`realesr-animevideov3` run over every standing picture (`image/tachi`), every
event CG (`image/event`) and the other sprites the scripts draw with a mask
(the daily message's `image/msg/ran_t*`, the extras of `image/add`), the
language patches' own copies included: 504 files. Backgrounds, menus and the
rest are left as they are. The tool writes `data/hd/`, WebP at quality 90
(about 103 MB), and `data/hd/index.json`, the list the player reads. A
sprite's mask is made its transparency as it is converted, so the player draws
it as it is. The list is kept apart from the manifest, so extracting the game
again keeps it; without it, or with HD off, the player shows the game's own
pictures exactly as before.

## Desktop program

The game as a program of its own, for Windows, macOS and Linux, with every file
inside it. It opens straight into the game: the site's opening page is not
shown there. Finished builds are on the
[releases page](https://github.com/waifwu/KageTStream/releases); the opening
page's **Download** tab links to the latest.

`desktop/` is a small Electron wrapper: one window, and the site's files served
to it from disk over a private scheme (`app://kagetsu/`), so modules, `fetch`
and `localStorage` work as they do on the site. `js/main.js` sees the scheme and starts the
game at once; nothing else in `js/` is different.

```bash
cd desktop
npm install
npm start            # run it from this folder
npm run dist         # build dist/: the Windows installer and zip, the macOS disk images and zips, the Linux AppImage,
                     # and latest.yml, latest-mac.yml, latest-linux.yml (what the updater reads)
```

All three can be built from a Mac. The builds are not code-signed (the macOS
one is signed ad hoc, which Apple silicon needs before it will run anything),
so Windows SmartScreen and macOS Gatekeeper each ask once. Linux gets one
x86-64 AppImage, which runs on most distributions once it is allowed to run as
a program (Ubuntu 22.04 and later also need `libfuse2`). Run as an AppImage it
starts without Chromium's sandbox, which an AppImage cannot set up on systems
that restrict user namespaces (Ubuntu 24.04 and others); the window only ever
shows the program's own files. Saves are kept in the
program's own profile, apart from any browser's; Settings has **Save data**
(export to a file, import from a file) to carry them across. `npm run icon` redraws `build/icon.png`, `build/icon-win.png` and the website's `../favicon.ico` from `tools/make-icon.js`.

### Updates

From 1.0.3 the program updates itself (`desktop/updater.js`). Five seconds
after it opens it asks the releases page for the latest version; if that is
newer it downloads it in the background, then says it is ready. **Later** (the
default, so a stray Enter or Space does nothing) puts it in when the game is
closed; **Restart now** puts it in at once and reopens the game. Saves are not
touched.

* **Windows, installed with the Setup program:** electron-updater runs the new
  Setup silently. After the first update it fetches only the changed parts.
* **Linux AppImage:** electron-updater replaces the AppImage file.
* **macOS:** electron-updater cannot be used here. It installs through Apple's
  Squirrel, which accepts only an update signed with the same Developer ID,
  and these builds are signed ad hoc. The program fetches the release's mac
  `.zip` instead and checks it against the sha512 in `latest-mac.yml`. Once the
  game has closed, a short shell script moves the new `.app` into the old
  one's place. If that move fails, the old one is put back.
* **The Windows zip, or a Mac copy opened from the disk image or not moved out
  of Downloads:** these cannot replace themselves. They say once per version
  that a new one is out and offer the download page.

What the updater did is in `updater.log` in the program's profile
(`%APPDATA%\Kagetsu Tohya`, `~/Library/Application Support/Kagetsu Tohya`,
`~/.config/Kagetsu Tohya`). Copies from 1.0.2 and before have no updater, so
their players have to download 1.0.3 by hand once.

### Releasing an update

1. Raise `version` in `desktop/package.json`, then `npm run dist`, and
   `android/build_apk.sh` (the APK takes its version from the same file).
2. Make a GitHub release tagged `desktop-v` plus the version (for example
   `desktop-v1.0.4`) that ends up published, not a draft or pre-release, so that it is
   **Latest**. The updaters (and the Android app) look only at the Latest release. Upload every
   file below, under these exact names, to a draft first, and publish it once all
   of them are there: a published release is Latest at once, and an updater that
   finds its `.yml` before the file it names fails until the next start.

   ```bash
   cd desktop/dist
   gh release create desktop-v1.0.4 --repo waifwu/KageTStream --target main --draft --title "Kagetsu Tohya 1.0.4 (desktop)" --notes "…" \
     latest.yml latest-mac.yml latest-linux.yml \
     Kagetsu-Tohya-Setup.exe Kagetsu-Tohya-Setup.exe.blockmap \
     Kagetsu-Tohya-mac-arm64.dmg Kagetsu-Tohya-mac-arm64.zip Kagetsu-Tohya-mac-arm64.zip.blockmap \
     Kagetsu-Tohya-mac-x64.dmg Kagetsu-Tohya-mac-x64.zip Kagetsu-Tohya-mac-x64.zip.blockmap \
     Kagetsu-Tohya-linux-x86_64.AppImage ../../android/out/Kagetsu-Tohya-android.apk
   gh release edit desktop-v1.0.4 --repo waifwu/KageTStream --draft=false --latest
   ```

   The mac `.zip` files are what the Mac updater downloads; people download the
   `.dmg`. The Windows zip is not published. A release missing a `latest*.yml`
   leaves that platform where it is (the
   updater logs that it found nothing). Each `.yml` names its files by size and
   sha512, so they must come from the same build as the files beside them.
3. To try a build before publishing it, put those files in a folder, serve it
   (`python3 -m http.server 8000`), and start an older packaged copy with
   `KAGETSU_UPDATE_URL=http://127.0.0.1:8000/`. That points the updater at the
   folder instead of GitHub.

## Android app

The same game as one Android APK (`android/`), with every file inside it, so it
plays with no connection. It is published with the desktop builds, and the
opening page's **Download** tab links to it. Like the desktop program it opens straight into the
game, on its side and on the whole screen.

```bash
android/build_apk.sh             # android/out/Kagetsu-Tohya-android.apk (about 400 MB)
android/build_apk.sh --debug     # the page can be inspected from chrome://inspect
android/build_apk.sh --install   # also installs it on the connected phone (adb install -r: saves are kept)
```

It needs the Android SDK (`ANDROID_HOME`, default `~/Library/Android/sdk`) with
platform android-36 and build-tools 35 or newer, and a JDK. It does not use
Gradle: the script calls `aapt2`, `javac`, `d8`, `zipalign` and `apksigner`
itself. With more than one device connected, set `ANDROID_SERIAL`. The version
is the desktop program's (`desktop/package.json`; 1.0.8 is version code 10008).

* `android/src/.../MainActivity.java` opens a WebView at
  `https://appassets.androidplatform.net/`, a name that never reaches the
  network. Every request to it is answered from `assets/www` inside the APK
  (`index.html`, `css/`, `js/`, `data/`, the files the desktop program carries),
  and the WebView is kept off the network. The address never changes, so the
  saves in `localStorage` are there at the next launch.
* The files are stored in the APK uncompressed, so any one can be read from any
  byte: the music player seeks with byte ranges. The WebView applies a `Range`
  itself (it skips into the stream it is given), so the app hands over the file
  from byte 0 up to the range's last byte.
* The page knows the app by the object it is given, `AndroidHost`
  (`js/main.js` `ANDROID`). There it starts at once, plays by touch on a tablet
  too, and has no Fullscreen (in Settings or on the quick bar, whose other eight
  stand in two rows). Settings' **Export to a file** goes to `AndroidHost.saveFile`,
  and the system asks where to put the file; **Import from a file** opens the
  system's document picker. Settings says "Kept on this device".
* The launcher icon is Len (the HD sprite `ren_t15`) over the desktop icon's
  twilight: `android/tools/make_icon.py` draws `res/mipmap-*/ic_launcher_fg.png`
  (it needs Pillow).
* Landscape only, full screen, screen kept on. The phone's font size setting is
  ignored. The system Back does what Esc does: the menu in the story, and back
  out of a page anywhere else. It never leaves the game.
* Going to the background calls `appSuspend()` (`js/main.js`): what has been read
  is written at once (Android can end the app without a `pagehide`), and the
  music and sound effects stop where they are (`audio.sleep()`). `appResume()`
  starts them again on return.
* Four seconds after it opens, the app asks GitHub for the Latest release
  (`desktop-v1.0.9` is read as 1.0.9). If that is newer and carries `Kagetsu-Tohya-android.apk`, it says so once for
  that version and offers the download, which the phone's browser fetches.
  Installed over the old one, it keeps the saves.

The signing key is made on the first build, in `android/keystore/kagetsu.jks`,
which is not in the repository. **Keep a copy of it.** An APK signed with any
other key cannot update the installed app: Android would have to remove it
first, and the saves would go with it. The package name,
`dev.pages.kagetsu.android`, must not change either, for the same reason.

To publish a build, add `android/out/Kagetsu-Tohya-android.apk` to the desktop
release (step 2 of Releasing an update), under that exact name. Installed apps
hear of it only from a release with a higher version: an APK swapped into the
release they already have reaches only those who download it again.

## The interface

Everything is drawn inside the picture and scales with it; there is no
browser-style toolbar. It follows the game's own menus: washed rose-and-lavender
paper, slate ink in a Palatino face, thin rules that run in from the edge of the
screen, a lower-case "back", and the twilight field behind anything shown over
the story.

* **Opening page** — five plates over the twilight field: About (with a link to
  the source on GitHub), Controls, Save data, Download (the desktop program and the Android app),
  Play. It opens with none chosen, so a stray click starts nothing. The Play
  page has the language and aspect-ratio switches (each its name over a row of
  its choices, joined, the one taken filled in; the two shapes drawn beside
  4:3 and 16:9), and "press any button" in the middle of the shaded space below
  them, set off by a rule. A click anywhere in that space, down
  to the panel's foot, starts the game (and is the click a browser needs before
  it will play sound); a click above it, among the switches, does not.
* **The game's own menus** — the title, Start game and each story's page are
  redrawn in the same style (`js/skins.js`). The script still shows each screen,
  offers only what is unlocked and decides what an entry does; only the drawing
  changed. The title keeps its picture uncovered: the labels painted along its
  foot are taken out of the painting, and four entries stand in their places —
  Start game, Resume game, Settings (straight to the Settings page) and Gallery.
* **Title sky** — The original sunset turns rose after the opening. Unlocking a
  dream brings twilight and a crescent moon. Each of the ten dreams adds one
  bright star when you finish it. The full moon rises after the epilogue, and
  dawn comes once the epilogue and all ten dreams are complete. The sky uses
  your saved progress even with *Unlock everything* on. The stars and fireflies
  stay still when your device requests reduced motion.
* **Gallery** (from the title) — *Graphics mode*: the game's four galleries as
  tabs of thumbnails, read from the script with its own unlock rules, and a
  full-size viewer. As in the game, the last card of *Submitted art* is the
  special story, *Drinking, Dreaming Moon* (its piece of the page's picture),
  open once any Summer Festival has been read; choosing it reads the story,
  credits and all, and then returns to the title. *Flowchart*. *Music player*: the seventeen tracks under the
  names the script gives them; one the story has not played yet shows as
  "? ? ?" and cannot be played. *Guide*, when the walkthrough is in `data/`
  (see Guide below).
* **Quick bar** — slides in along the top edge while the story waits for you
  (tap the small moon in the corner on a touch screen): Menu, Log, Skip, Auto,
  Save, Load, Hide, Settings, Full. It stays away on the game's own button
  screens.
* **Menu** (right-click / Esc / Backspace) — the script's own entries, with
  Flowchart, Guide (when the walkthrough is in `data/`) and Settings set in
  before its last one.
* **On a phone** — it is played with the phone on its side. The opening page
  is the one thing read upright: held so, the stage stands upright too
  (`shell.js` `fit`, 750 across and as tall as the screen's shape; the
  "upright" rules in `css/shell.css`). The title stands low on the picture with
  the five plates in a column under it, a plate's page fills the screen with
  **Back** at its foot, and the Play page names the languages by their short
  names (EN, JA, PT-BR, ES, 简中, RU). **Play** starts the game, takes the whole
  screen and asks for it to be kept on its side (Android; an iPhone's browser
  has no fullscreen, and gives the page the whole screen only when it is opened
  from the Home Screen; so it is offered neither Full on the quick bar nor
  Fullscreen in Settings). From then on, held upright, a notice asks for the
  phone to be turned; it stands outside the stage, at the screen's own size.
  With the opening page on its side, the first touch takes the whole screen as
  before. A finger drawn across the picture
  does what there are no buttons for: **down** brings the quick bar, **to the
  right** opens the menu, **up** opens the text history. The quick bar is three
  rows of three there, large enough for a finger; a tap beside it, or a swipe
  up or to the left, puts it away. In the pages, two fingers tapped together
  are "back", a swipe to the left closes the menu, the text history returns
  when it is drawn on past its end, and the flowchart is moved with one finger
  and zoomed with two (further in than with a mouse). There are no keys to set
  on a phone, so the Controls entry of Settings reads **Touch** there, and its
  **See controls** opens a page of what a finger does, in place of the page of
  keys. The pages themselves are the desktop's, scaled to the screen, so their
  lettering is small.
* **Save / Load** — twenty slots, each with a picture of the scene, the time and
  a line of the page.
* **Text history** — the last 200 pages read this session, as one scroll. A click
  or a tap on a page goes back to it: the story returns to where that page began
  (the game asks first; what was read after it is left behind unless it was saved).
* **Flowchart** — built from the script's own flow section
  (`js/flowchart-model.js`), in three tabs. *The day* remembers which of four
  views you used last. *Overview* groups decisions by place and time. Choose
  a branch to follow it or expand *Steps* to inspect the scenes and conditions
  along the way. *Explore* puts the selected scene between the steps leading
  into it and those leading out. Choose the center for its details, or use
  *How to get here* to follow possible routes backward with the destination
  pinned. *History* compares the current day with up to 40 completed days,
  starting with days played since this feature was added. Loading a new save
  or returning to an earlier page restores the route up to that point.
  *Full map* shows Morning across the top, School, Mansion and Street as
  columns, and Night along the foot. By default it draws scenes read and the
  next step from each. *Everything* draws all 279 blocks. Choosing a block
  lights the routes to it and on from it. *Hints* (off by default) put
  each branch's condition in plain words, naming the scenes that count towards
  it once you have read them, and say how to reach a scene not yet read.
  *Ten Nights of Dream* and *Summer Festivals* are the two side lists, each
  dream linked to the day scenes that open it; below the festivals stands
  *Drinking, Dreaming Moon*, which any one of them opens and which can be read
  from its card. The current scene shows its title immediately. Other unread titles stay hidden. “Read this scene again” replays
  one by itself. On the full map, drag to move and use the wheel to zoom.
* **Guide** (optional, off by default) — the walkthrough that came with the
  copy, followed a day at a time (`js/guide.js`; the text itself is read from
  `data/guide.txt`, not written into the code). With it on, the choice to take
  is marked with a small moon, on the story's page too; take another and it
  steps aside until the day is over and offers the same day again. The quiz's
  answers are marked on the day the walkthrough gives them. The Guide page in
  the Gallery lists the days, shows any day's steps, and sets which day the
  guide is on and which ending it leads to. On the flowchart the day's route is
  drawn in amber. `node tools/guide-check.mjs [normal|true]` plays the whole
  walkthrough through the real script and reports any step that does not match
  a choice the game offers (none, for either ending). Add `ja`, `pt`, `es`,
  `it`, `chs` or `ru` to play the Japanese, Portuguese, Spanish, Italian, Chinese or Russian script
  the same way.
* **Settings** — one page for everything: story font (a serif, the default; the
  game's own; or a sans), text speed, auto pace, the guide's marks, the game's own four
  switches (instant effects, skip parts already read, daily message, skip
  explicit content), music and effect volume, the aspect
  ratio (4:3 or 16:9), HD pictures, the glow around the picture, fullscreen, the language,
  Unlock everything, and save data to and from a file. The game's "Game
  settings" entry opens this page.
* **16:9** (Settings, *Aspect ratio*; off by default) — the game without the
  bare strips at its sides on a wide screen. The script still works in its own
  640×480, which stands in the middle of an 854×480 view (`js/gfx.js`):
  backgrounds are enlarged until they are as wide as the view, so an eighth of
  each is lost off the top and off the foot; standing pictures, sprites and the
  story's text keep their size and their places, and the shade behind the text
  runs the whole width. A picture whose sides are one flat colour (a line of
  words on black) is not enlarged but set on that colour, so none of it is cut.
  The title is not cropped either: its emblem is nearly as high as the picture,
  so the sky and ground at its sides are drawn out to the new edges instead
  (`js/skins.js`, `widenTitle`). Every page of the interface is laid out for the
  wider stage (`css/shell.css`, `#stage.wide`), and the gallery still shows a
  picture whole, over a soft copy of itself. It can be switched at any time
  (the opening page's Play tab has the same switch), and saves are the same in
  either shape. The glow around the picture is kept for each shape by itself:
  on at 4:3 (off on an iPhone until turned on), off at 16:9 until it is turned
  on there. An iPhone at 16:9 has no glow and Settings does not offer it there:
  the picture all but fills the screen, and the glow is the whole screen blurred
  several times a second.
* **HD pictures** (Settings; on by default, shown when `data/hd/` is there) —
  the sprites and event CGs drawn from their 4× files (`tools/hd.py`, above)
  in place of the game's own. Each takes exactly the room and the place the
  game's picture would (`js/gfx.js`: the loader marks an HD file with its
  scale, a sprite is drawn that many times as fine, a background at its own
  size in the game's pixels), so nothing else changes; backgrounds stay the
  game's. The picture is drawn at up to 3× (`js/main.js`), so on most screens
  the 4× files are scaled down as they are drawn. The file is chosen by the
  path the name resolves to, so a language's own copy of a picture has its
  own; an HD file that cannot be had falls back to the game's. The gallery's
  full-size viewer shows a CG's HD file; its thumbnails keep the game's.
  Switched during the story, what is on screen is fetched again in the other
  size where it stands, and turning it off drops the cached HD pictures from
  memory.
* **The waiting marks** — the triangle after a line and the sheet of paper at
  the end of a page are 24×24 bitmaps in the game's files. They are drawn
  instead (`js/gfx.js`, `MARKS`): the same shapes and the same three frames, at
  the resolution the picture is drawn at, so they stay as sharp as the text.
* **Language** (the opening page's Play tab, and Settings; shown when the data
  holds another language's script) — English, 日本語, Português, Español,
  Italiano, 简体中文 or Русский on the opening page, EN, JA, PT-BR, ES, IT, 简中 or RU in Settings
  (seven full names do not fit its column), each offered when its script is in `data/`. On a first
  visit the story and the interface are in the language the device or browser
  is set to: the first of the browser's languages (`navigator.languages`) that
  the story has, any Portuguese as the Brazilian translation and Chinese as the
  Simplified one (Traditional Chinese passes on to the reader's next language),
  or else English. A reader who has played here before without choosing keeps
  English, the language their saves are in. The language found is kept as a
  choice made by hand is, so it can be changed on the Play page or in Settings.
  The desktop program and the Android app follow the system's language the same
  way. On the opening page nothing is
  running yet, so the other script is simply loaded and the Play tab comes back.
  From Settings it asks first, then starts again from the opening page with the
  other script. What has been read, the gallery, the flowchart and the
  guide's place carry over, because the scripts keep the same scenes under
  the same labels; saved games are kept separately for each language.
  The interface follows the story's language (`js/i18n.js`). Where the game has
  words of its own they are the game's: the menu entries painted on its Japanese
  pictures (the title, Start game, the ten dreams, the summer festivals,
  Options, Game settings), the names its script gives saving, loading and the
  right-click menu, the name each scene gives itself, and each choice as the
  Japanese script writes it. "back", "op", "a day", "ep" and "help" stay as they
  are, because the Japanese game writes them that way too. The pages this port
  added are translated. The flowchart is still laid out from the English script,
  and with the guide on a Japanese choice is matched through the English choice
  that leads to the same place.
  Portuguese is the Seven Nights patch (see Run it, `--pt`). It is a
  translation of the English patch, with its own pictures for the menus, the
  gallery, the endings and the credits, and its own opening notice and daily
  messages. The interface is in Brazilian Portuguese, and its words for the
  game's own entries are the patch's: Iniciar Jogo, Carregar Jogo, Opções, the
  dreams as its pictures name them, Salvar Jogo and Carregar Jogo from its
  right-click menu, a save slot an "Arquivo". It keeps "op", "a day" and "ep",
  and writes "Voltar" and "Ajuda". The scenes carry the names the Portuguese
  script gives them (Essa cena é "Mansão - Manhã - …").
  Spanish is Saki's patch (see Run it, `--es`), also a translation of the
  English one, with its own pictures and daily messages. The interface is in
  Spanish, in the patch's words where it has them: Iniciar juego, Reanudar
  juego, Opciones, Ilustraciones, the dreams as its pictures name them, Guardar
  partida and Cargar partida from its right-click menu, a save slot a
  "Memoria". It translates more than the Portuguese patch: the story's name (El
  Crepúsculo de la Luna Herbal, Un Cuento de Hadas de la Princesa, set on two
  lines as on its picture), "un día", "Regresar" and "Ayuda"; only "op" and "ep"
  stay. Its scenes carry their own names too (Esta escena es "Mansión - …").
  Italian is Riffour's patch (see Run it, `--it`), a translation of the English
  one as well, with its own pictures and daily messages. The interface is in
  Italian (`js/i18n-it.js`), in the patch's words where it has them: Inizia
  Partita, Carica Partita, Opzioni, Galleria Immagini, Impostazioni, the story's
  name (Luna di Steli d'Erba al Tramonto, Principessa delle Fiabe), the dreams and
  the special story as its pictures name them, "prologo", "un giorno", "epilogo",
  "indietro" and "aiuto"; a save slot is a "Memoria". Its scenes carry their own
  names, which its script gives on the line above the question whether to skip
  them ("Scuola - Mattino: …").
  Simplified Chinese is the patch by KID制作组 (无限梦之吻, Kiss the Infinite
  Dream), 歌月十夜汉化版 beta Ver.0.8.4 (`tools/extract.py --chs`). Its credits
  name: planning and script, Dhty, Natdon and 骤风; translation, 9栋424, 骡子,
  仙堂麻寻 and Coko; editing, B-rabbit, 天降の⑨ and 某7; proofreading, Haxis,
  Xiayu and 诅咒之子.
  Russian is the translation of the Ren'Py release (see Run it, `--ru`). Its
  translators' cards in the credits name Kisska♥Sadistka, Samurai_jugg and
  MCreeper. The interface is in Russian, in the release's words where it has
  them: Старт, Загрузка, Настройки, Галерея from its title; the stories and the
  dreams as its menu pictures write them (Сумерки Луговой Луны. Сказочная
  принцесса, Десять ночей грёз, Удачи, Сиэль-сенсей, …), and the special story
  as its title picture does (Пьющая сновидящая луна); Оп, День, Еп and
  Помощь from its story page; Сохранить, Загрузить, История and Назад from its
  game menu; a save slot a "Слот". Counts are written without a noun that would
  have to agree with them ("Прочитано сцен: 3 из 229"). The release gives its
  scenes no names, so the flowchart keeps the English ones.
  The opening page's plates and the quick bar are set a little closer in
  Portuguese, Spanish, Italian and Russian, so their longer words fit.
* **Unlock everything** (Settings; off by default) — asks
  first, then opens every scene on the flowchart (each can be read on its own),
  every picture and track in the Gallery, every story on the Start game
  pages (Ep, Summer Festivals, all ten dreams), and the English patch's staff
  room (the word "FUN" at the top of the title: its door reads as open while
  the script checks it). It is a view laid over your own
  progress, not a change to it: nothing in the save data is altered, and the
  story goes on recording what you really read. Switching it off shows your own
  progress again, including anything read while it was on. The day's own
  branching is left alone, so the story still plays as your progress has it.
* **Loading** — the game's files arrive as they are needed. While the story
  waits for a click, the next pictures the script names are fetched ahead
  (`Engine.upcomingImages` in `js/engine.js`, `Loader.prefetch` in `js/gfx.js`):
  half a second into the wait, and not while the menu or the text history is
  open over the story,
  and a picture that fails to load is tried twice more before it is given up.
  Story music that loops streams at once and is swapped for a gapless loop
  once it has been decoded (`js/audio.js`). It is decoded only when it has
  played for four seconds: a decoded track is some 50 MB, and fast-forward
  passes a change of music every second or two.
* **A phone that is turned** — the picture is fitted to the window again at
  every sign that its size or visibility has changed, and the size is looked at
  again several times in the two seconds after one, and at each touch. An
  iPhone's Home Screen app can announce a turn while the window still has its
  old size and say nothing after: the picture then stayed small, in a corner.
  The size is read in both places a browser gives it (the window and its visual
  viewport); where the two disagree, the one that has changed is believed.
* **Nothing blurred on a phone** — the pages that lie over the picture (the
  menu, the text history, a question) blur it; on a phone they stand on a
  nearly solid ground instead, and the history has no entrance. On an iPhone,
  opening the blurred history ended the game and the plain one did not. There
  is no setting for it: a phone is plain, everything else is blurred. The
  history's pages do not rise into place one by one anywhere: with a long
  history that held the first frame up for a second or two on a phone.

## Controls

| Input | Action |
| --- | --- |
| Left click / tap / Enter / Space | Advance text, pick the highlighted item |
| Right click / two-finger tap / swipe right / Esc / Backspace | The menu |
| Mouse wheel up / swipe up / ↑ / PageUp | Text history |
| Click / tap on a page of the text history | Go back to that page |
| Pointer at the top edge / swipe down | The quick bar |
| Ctrl (hold) / a finger held on the picture | Fast-forward through text already read, while held |
| S | Toggle fast-forward (stops at the next choice, or on a click) |
| A | Toggle auto-advance |
| 1 / 2 / 3 | Text speed slow / normal / fast |
| M / F | Mute / fullscreen |

These are the keys it comes with. **Settings > Controls** lists every key and
what it does, and each can be changed there: choose one and press the key to
use instead (Del or a right-click empties a place; **Restore** brings them all
back). An action takes up to two keys and a key does one thing, so giving it to
another action takes it from the first. Save, Load, Hide the text and Settings
have no key until one is given. Inside the menus Enter, Esc and the arrows go on
working whatever is set, so no choice of keys can leave a page that cannot be
closed. The keys are kept with the settings (`js/keys.js`).

Saves live in the browser's `localStorage` for this address; the opening page's
**Save data** tab exports them to a file, imports them, or erases them, and
Settings has the export and import too.

## How it was taken apart

* `Kagetsu Tohya.exe` is **ONScripter-EN** (the binary still carries its C++
  symbols, e.g. `ONScripterLabel::…`), an open-source reimplementation of
  NScripter. The engine's behaviour was therefore taken from its public source
  rather than from disassembly.
* `nscript.dat` is the script, XOR-ed with `0x84`, in Shift-JIS: ~72,000 lines,
  2,453 labels, about 80 distinct commands.
* `arc.nsa` / `arc1.nsa` are NSA archives (big-endian index; members stored
  raw, LZSS- or SPB-compressed). 1,194 files: JPEG images, WAV effects, a few
  BMP icons.
* `CD/trackNN.ogg` are the music tracks the script asks for as `play "*NN"`.

## Layout

```
index.html              the stage: canvas plus the interface's layers; its two marked parts are written by tools/build-site.mjs
404.html                the site's answer to an unknown address
_headers                the site's cache rules (Cloudflare Pages)
_redirects              answers Google's file below under its full name (Cloudflare Pages)
favicon.ico             the site's icon, drawn by desktop/tools/make-icon.js
google0f2350a232909af9.html   Google Search Console's proof of who owns the site; without it the site drops out of there
css/shell.css           the interface's look
css/share.jpg           the picture a shared link shows, 1200 x 630: the opening page's, with its title
js/engine.js            script interpreter: parser, variables, control flow, every command
js/gfx.js               compositing, alpha-mask sprites, monochrome tint, transition effects
js/text.js              text window layout (word wrap, glyph positions), page history
js/ui.js                the story's own waits (click marks, picture buttons, choices), the menus' logic
js/shell.js             the interface: opening page, quick bar, menu, saves, history, flowchart, settings
js/flowchart-model.js   reads the day's flow out of the script and lays it out
js/flowchart-views.js   draws Overview, Explore and History
js/guide.js             the optional guide: reads the walkthrough, keeps its place, picks the choice to mark
js/skins.js             the game's own menu screens, redrawn: their entries and button numbers
js/title-sky.js         title colors and lights based on the story and dream flags
js/audio.js             music and sound effects
js/input.js             mouse / touch / keyboard
js/keys.js              which key does what: the keys it comes with, and the reader's own (Settings > Controls)
js/storage.js           saves and persistent ("global") variables
js/main.js              boot, and the opening page's words
js/i18n.js              the interface's words in Japanese, Portuguese, Spanish and Russian
js/i18n-it.js, js/i18n-chs.js   the same in Italian and Chinese
desktop/main.js         the desktop program: the window, and the files served to it
desktop/tools/make-icon.js  draws the program's icons and the site's favicon.ico
android/build_apk.sh    builds the Android app: the site's files inside one APK
android/src/            the Android app: the WebView, and the files served to it
tools/extract.py        unpacks a game folder into data/; --ja / --pt / --es / --it / --chs / --ru add another language
tools/russian.py        the Russian script and pictures, from the Ren'Py release (extract.py --ru)
tools/renpy_read.py     reads a Ren'Py release's scripts, translations and archive without running them
tools/dryrun.mjs        headless test: runs the interpreter over the whole script
tools/flowchart-check.mjs   checks the choice branches and day history
tools/title-preview.html   compare title skies at 4:3 and 16:9 without loading saves
tools/flowchart-preview.html   standalone preview with three simulated days and no save access
tools/guide-check.mjs   headless test: plays the walkthrough through the real script
tools/italian-check.mjs the Italian script's letters and daily messages, and the interface's words
tools/build-site.mjs    makes the site as published: a page for each language, robots.txt, sitemap.xml (see Search engines)
tools/serve.py          the local server for playing: http.server, telling the browser not to keep stale copies
tools/hd.py             converts enlarged PNGs of the sprites and CGs into data/hd/ (Settings > HD pictures)
data/                   extracted game data (generated); data/pt/, data/es/, data/it/, data/chs/, data/ru/ the translations' own pictures and sounds;
                        data/hd/ the HD pictures and their list
```

`node tools/dryrun.mjs 150` plays the script 150 times with random choices and
no display, and prints any script warnings. A fourth argument names another
script: `node tools/dryrun.mjs 30 400000 1 data/script-ja.txt` (or `data/script-pt.txt`).

## Known differences from the Windows build

* Transitions 2–14 (shutters, curtains, cross-fade, scrolls) and `quake` follow
  the engine's formulas. Mask and mosaic effects (15–18) fall back to a
  cross-fade; this script never uses them.
* Five lines of prose in the translation lost their leading back-tick. The
  Windows engine silently drops them; here they are shown as text.
* The Japanese, Portuguese, Spanish and Italian daily messages are string variables
  shown as lines of text (`$msgline0`). Their text is read as the script's own
  text is: "@" and "\" wait for a click, "_" is not drawn. The Portuguese and Italian ones
  are laid out for the Windows engine's grid of half-width cells, with "^" for
  each blank and a run of blanks to fill a line where the next word should start
  a new one. Here they wrap at their words: such a run becomes a new line, so
  does the end of a word that fills its line to the last cell, and any other
  blank a space (`variableText` in `js/engine.js`). The Spanish script
  asks for ONScripter-EN's English mode (`english`) and writes plain spaces, so
  its messages are typed as one-byte text, which keeps them. Where a line
  wraps, spaces at the start of the next one are not drawn (`js/text.js`).
* Where the script hides the click cursor (the daily messages, among others) it
  sets it to `icon\hollow.bmp`, a single sky-blue pixel, which the English patch
  asks for opaque (the original's transparent form crashed ONScripter-EN when
  scaled). Drawn, it is a dot after the text; here a one-pixel cursor is not
  drawn at all (`Engine.loadCursor`).
* The system menu, save/load, history and settings are this port's own pages
  (see The interface), and the flowchart is new. Saves are not compatible with
  the Windows build's.
* Text is rendered by the browser from the game's own `default.ttf`, at up to 3×
  resolution, so glyph edges are sharper than the original 640×480 output and
  line breaks can occasionally differ by a word.
* Story music starts streaming at once; meanwhile the track is fetched whole and
  decoded, and a Web Audio buffer that loops by itself takes over where the first
  pass ends (`js/audio.js`), so later loops have no gap. Without Web Audio, or if
  the track cannot be fetched, the stream loops by restarting as before. Safari
  older than 18.4 cannot play Ogg Vorbis.

## Deployment

The site is the Cloudflare Pages project `kagetsu`, connected to this
repository. Every push to `main` builds and publishes to
<https://kagetsu.pages.dev/>; there is no manual step.

* Build command: `node tools/build-site.mjs`
* Output directory: `dist`
* Both are set on the Pages project (dashboard: Workers & Pages → `kagetsu` →
  Settings → Build), not in this repository. A new file at the top level is
  published only once it is added to `tools/build-site.mjs`.
* Only `index.html`, `favicon.ico`, `404.html`, `_headers`, `_redirects`,
  Google's file, `css/`, `js/` and `data/` are published, with the pages, `robots.txt` and `sitemap.xml` that
  the build makes. `README.md` and `tools/` stay in the repository.
  (That is why the iPhone Home Screen icon, `css/apple-touch-icon.png`, is kept
  in `css/`: the Android app's icon, its middle three quarters at 180 x 180. An
  iPhone takes the icon when the page is added to the Home Screen, so one added
  before has to be added again to show it.)
* `_headers` lets browsers keep the game's own pictures, sounds, music and font
  (`data/arc/`, `data/cd/`, `data/default.ttf`, and the translation patches'
  `data/pt/arc/`, `data/es/arc/`, `data/chs/arc/` and `data/ru/arc/`) for a year without asking again; they
  never change. The HD pictures (`data/hd/arc/` and the patches' `data/hd/pt/`,
  `data/hd/es/`, `data/hd/chs/`) are kept for a year too: the game lets go of
  the ones it has not shown for a while to stay within a phone's memory, and
  one wanted again should not cost a trip to the server. Unlike the game's
  files they can be made again (`tools/hd.py`); a picture made again under the
  same name is not seen for a year by a browser that has the old one, whatever
  `_headers` says afterwards, so give it another name. The page, `css/`,
  `js/`, the scripts, manifest and guide, and the HD pictures' list
  (`data/hd/index.json`) keep Pages' default (`max-age=0, must-revalidate`),
  since a deploy changes them.
* `404.html` answers any unknown path with a 404 status and a link back to the
  game, so a missing asset is an error rather than the opening page.
* To check a deploy: a game file should carry the year-long cache and an
  unknown path should be a 404.

  ```bash
  curl -sI https://kagetsu.pages.dev/data/cd/track02.ogg | grep -i cache-control
  curl -sI https://kagetsu.pages.dev/data/hd/index.json | grep -i cache-control    # max-age=0: still checked
  curl -s -o /dev/null -w "%{http_code}\n" https://kagetsu.pages.dev/no-such-file
  ```
* Pages does not answer byte-range requests for these files, so a streamed
  track cannot be seeked and its length is a guess. The music player therefore
  fetches each track whole and plays it from memory (`js/audio.js`).
* Pages allows 25 MiB per file and 20,000 files per deployment. The largest
  file here is about 5 MiB. `data/hd/` adds 505 files and about 103 MB to the
  site and to every desktop build.

### Search engines

A search engine lists a page in one language, so each language has an address of
its own: `/` (English), `/ja/`, `/pt/`, `/es/`, `/it/`, `/zh/` and `/ru/`. They
are the same page and the same game, and share their saves. Each has its own title,
description and text, and names the others (`hreflang`). A language's page opens
in that language until something has been played; after that the reader's own
choice stands, wherever they come in.

`tools/build-site.mjs` holds those texts and makes the pages, `robots.txt` and
`sitemap.xml`. The English page's share is kept in `index.html` between the
`page:head` and `page:text` marks, so the page is whole when it is played from
this folder too. After changing a text there, or adding or removing a file in
`js/` (they are preloaded by name):

```bash
node tools/build-site.mjs --index            # writes the marked parts of index.html
node tools/build-site.mjs --out /tmp/site    # the whole site, into an empty folder, to look at
```

The build stops, and the site stays as it was, if `index.html` is behind.
The site is a property in Google Search Console, proved by the file
`google0f2350a232909af9.html`. Google asks for it again from time to time, so it
and its line in `_redirects` have to stay.

`_headers` keeps `data/` out of search results (`X-Robots-Tag: noindex`): the
pages are what should be found, not the script and pictures as bare files.

## Note

`data/` contains the commercial game's script, art and music. This repository
is public on GitHub, with `data/` in it, and the deployed site is open to
anyone with the address: both hand those files to whoever asks. Making the
repository private (Pages keeps building from a private repository) and
putting Cloudflare Access in front of the site would limit them to chosen
people; the opening page's Download links point at this repository's
releases, so they would then work only for people with access to it.
