# Rover's-eye timelapses

`timelapse.html` shows short clips built from the navigation-camera frames a rover took on one sol, in the order they were taken. Everything comes from NASA's free public raw-image feeds (the same two the rest of Mars Diary reads). No API key, no paid service.

## What a clip is
- **Curiosity:** while driving, the rover takes a numbered series of small "downsampled" traverse (`TRAV`) navigation-camera images. A Curiosity clip is that series, so it shows the drive itself.
- **Perseverance:** the public raw feed has no frame-by-frame drive images. Its navigation-camera frames are taken at stops (panoramas, look-aheads, arm and deck views). A Perseverance clip shows one camera's frames from the sol in time order; the caption says how many distinct stops (rover positions) they cover. It is not continuous motion.
- Frames are unprocessed raw images, credited **NASA/JPL-Caltech**.

## Frame selection (`scripts/make_timelapse.py`)
1. Fetch every raw-image record for the rover + sol, de-duplicated by image id, thumbnails dropped.
2. Keep one camera: by default the navigation cameras, picking the camera / frame-kind / size group with the most frames. If a Curiosity camera has at least 8 traverse frames, only those compete (panoramas taken after the drive are ignored).
3. Order by capture time.
4. Download the frames and keep one consistent frame size. Perseverance sizes like 1280x960 and 1296x976 are the same view with different crop margins, so sizes within one 64 px step count as one family and are scaled to the commonest exact size.
5. Render with ffmpeg: H.264 MP4 (yuv420p, faststart, no audio, CRF 29), a poster JPEG, and a small animated WebP fallback. The frame rate is chosen to give about 6 s of footage (3 to 12 fps), plus a 1.2 s hold on the last frame.
6. Add the clip and its facts (frame count, UTC time span, drive counter range, site, number of positions, straight-line change in the feed's `xyz` position within one site) to `assets/timelapse/manifest.json`. The caption is generated from those facts. If the archive already holds a real Grok description of one of the frames (never the demo samples), it is quoted and labelled.

Each file is well under 5 MB (typical MP4: 0.5 to 2 MB), so the clips are committed to `assets/timelapse/`. If you generate many more, keep them out of git and host them elsewhere.

## Regenerate / add clips
Needs `ffmpeg` (libx264 and libwebp) and Pillow (`pip install Pillow`).

```bash
python3 scripts/make_timelapse.py curiosity 5093
python3 scripts/make_timelapse.py perseverance 1980 --camera NAVCAM_RIGHT
python3 scripts/make_timelapse.py --rank curiosity --from-sol 5000 --to-sol 5094   # list drive sols
python3 scripts/make_timelapse.py --auto --lookback 10   # newest drive sol per rover not yet in the manifest
```
Options: `--fps`, `--width` (default 720; never upscaled more than 2x), `--crf`, `--max-frames`, `--min-frames`. To remove a clip, delete its three files and its entry in `manifest.json`.

## Daily pipeline (optional)
`scripts/daily_batch.sh` has a flag that builds the newest drive sol's timelapse and publishes it:

```bash
TIMELAPSE=1 scripts/daily_batch.sh merge     # normal merge, then --auto timelapse, commit, pull --rebase, push
scripts/daily_batch.sh timelapse             # just the timelapse step (honours NO_PUSH=1, TIMELAPSE_LOOKBACK=10)
```
It is off by default. As with every other change, a push does not update the live site: redeploy to Vercel afterwards (see [grok-bot-routine.md](grok-bot-routine.md)) and include `timelapse.html`, `assets/` (which holds the clips) in the deploy.
