# Adanu's Guitar

A guitar practice app for iPad: tuner / note finder, note game, chord checker, 1‑minute chord changes, and a step‑by‑step lesson for "From the Start" (Good Kid's version, capo on fret 1).

## Put it on the iPad (about 5 minutes, free)

The iPad only lets a web app use the microphone when it's opened from a secure **https://** address, so the files need to live online once.

**GitHub Pages:**

1. On github.com, create a new **public** repository, e.g. `adanu-guitar`.
2. Click **Add file → Upload files** and drag in everything from this folder (including the `icons` folder). Commit.
3. Go to **Settings → Pages**, set *Source* to **Deploy from a branch**, branch **main**, folder **/ (root)**, then Save.
4. After a minute the site is live at `https://<your-username>.github.io/adanu-guitar/`.

**On Adanu's iPad:**

1. Open that link in **Safari**.
2. Tap **Share** (square with an arrow) → **Add to Home Screen** → Add.
3. Open it from the home screen icon. Tap **Start listening** and allow the microphone.

After the first visit it works offline too.

## Files

- `index.html`: the app shell and styles
- `app.js`: all the screens
- `engine.js`: listening engine (YIN pitch detection and chord matching), all on-device
- `data.js`: chords, song chart, strum patterns, note-game levels. Edit this to add chords or songs.
- `sw.js`, `manifest.webmanifest`, `icons/`: make it installable and offline

To push an update, re-upload the changed files and bump `VERSION` in `sw.js`.
