# LaunchStudio

Turn CSV telemetry into configurable video overlays. LaunchStudio is a local browser-based editor for flight footage, experiments, and other recordings with time-series data. Synchronize your data with a video, build overlays visually, and export an MP4 at the original resolution.

**Written by AI:** The application code and this README were generated with OpenAI Codex, with features and revisions directed by a human. This is an evolving project; automated tests cover core behavior, but browser compatibility and visual output still need real-world testing.

## Features

- Metric cards, text labels, progress gauges, and scrolling signal traces.
- GUI controls for data sources, layout, labels, units, colors, and transparency.
- Video/CSV synchronization with anchors and a configurable rate for slow-motion footage.
- Calculation nodes for arithmetic, unit conversion, and enum-to-text mapping.
- Mission time with configurable T₀ and a shared height-above-ground calculation.
- Drag-only alignment guides, gentle snapping, and undo/redo for editor changes.
- Browser autosave, imported-media retention, and portable project files with embedded media.
- Offline MP4 export with codec, bitrate, frame-rate, audio, and encoder settings, plus an estimated file size.
- Automatic GPU encoding when supported, with CPU fallback if hardware probing fails.
- A JavaScript plugin interface for additional overlay types.

## Requirements

- **Python 3.10 or newer.** The server uses the Python standard library; no pip installation is required.
- **FFmpeg and FFprobe** available on your `PATH`. CPU export requires the `libx264` and/or `libx265` encoder for the chosen codec.
- **A modern desktop browser** with Canvas 2D, IndexedDB, and support for your input video's codec.
- Enough free disk and browser storage for your media and exports.

Node.js is only needed to run the JavaScript tests. There is no frontend build step or npm dependency installation.

Development and hardware-export checks have primarily used Linux with an Intel GPU. Other browser, operating-system, and driver combinations may behave differently.

## Quick start

Download or clone the repository, open a terminal in its directory, then run:

```sh
python3 server.py
```

Open **http://localhost:8000** in your browser. Keep the terminal running while using the editor. Press **Ctrl+C** to stop the server.

To use another port:

```sh
python3 server.py --port 8080
```

The server binds to localhost. It is intended for local use, not deployment as a public, multi-user service.

### Make your first overlay

1. Click **Import video** and choose a playable video.
2. Click **Import CSV** and choose your telemetry file.
3. Open **Data & sync** and check the timestamp column and unit.
4. Align an identifiable event in the video and data using the sync anchors.
5. Click **Add overlay**, choose **Metric card**, and select a CSV field.
6. Adjust its label, unit, size, and position in the **Element** inspector. Drag the card on the preview to reposition it.
7. Click **Export video**, review the settings and size estimate, then select **Start export**.

Video and telemetry files are not distributed with the repository. The optional flight-demo button only works when suitable demo files are present locally.

## CSV format

Include a header row, a timestamp column, and one or more data columns. For example, save this as `telemetry.csv`:

```csv
time_s,altitude_m,speed_mps,state
0.0,120.0,0.0,0
0.5,121.5,3.0,1
1.0,126.0,9.0,2
1.5,132.0,12.0,2
```

For this example, select `time_s` as the timestamp column and **Seconds** as the unit. Column names are yours to choose; flight-specific names are not required.

Comma-, semicolon-, and tab-separated files are supported, including quoted fields. Timestamps can be seconds, milliseconds, microseconds, or ISO date/time strings. ISO date/time values are detected from the column contents, including under generic `time` or `timestamp` headers. Database-style timestamps such as `2026-10-17 15:07:50.000266+00` are supported, including fractional seconds and short timezone offsets. Numeric units are inferred from header suffixes such as `_ms` and `_us`. Automatic detection is a convenience—check the selected column and unit before editing.

Timestamps are sorted and normalized so the earliest valid timestamp becomes CSV time zero. Rows with invalid timestamps are ignored. Sparse fields are indexed independently, so an empty cell does not erase the preceding value in another channel.

- **Linear interpolation** interpolates numeric samples.
- **Hold previous value** is useful for discrete states. Text values always use hold mode.
- A channel is unavailable before its first sample. After its last sample, it holds until the end of the CSV recording.
- Outside the CSV recording, raw data displays as `—`.

## Synchronization and mission time

In **Data & sync**, identify the same event in the video and CSV:

- Set **Video anchor** to its position in the video. **Use current playhead** copies that position.
- Set **CSV anchor** to its position in the normalized CSV timeline.
- Set **Data seconds / video second** to the appropriate rate.

```text
CSV time = (video time − video anchor) × rate + CSV anchor
```

Use rate `1` for real-time footage. For footage stretched to eight times its real duration, use `0.125`.

**Mission time (s)** is available as an overlay source and a calculation input:

```text
Mission time = (video time − T₀) × rate
```

Set **Mission T₀ (video seconds)** in **Data & sync**, or use **Set T₀ to current playhead**. Leave it blank to follow the video anchor (the default). Mission time is zero at T₀, negative before it, and follows slow-motion scaling. The CSV anchor does not offset mission time. At rate `0.125`, eight video seconds advance mission time by one second.

The preview's playback-speed selector changes how quickly you watch the sequence; it does not change the saved synchronization mapping.

## Editing overlays

Select a layer to edit its source, appearance, and geometry. Positions and dimensions are relative to the video frame. Layers can be duplicated, hidden, reordered, or deleted; the last layer is drawn in front.

| Overlay | Use |
| --- | --- |
| Metric card | Display a numeric value or calculated state text with a label and unit. Long content reduces its font size to fit. |
| Text label | Add a title, annotation, or watermark. |
| Progress gauge | Show a value within a configurable minimum and maximum. |
| Signal trace | Show a scrolling numeric signal with a fixed center time marker. |

**Transparent background** removes the panel fill while keeping the content visible. **Background opacity** controls the fill independently of overall layer opacity. This does not create an alpha-channel video export; overlays are composited onto the footage.

### Overlay timing

Each overlay has a bar below the video and data tracks in the timeline. Select its name or bar, then drag either end handle to set when it appears and disappears. Use **Show from** and **Hide at** for exact video seconds, or **Start here** and **End here** to use the playhead. **Full video** resets the interval; a blank end follows the video end.

The start is inclusive and the end is exclusive. These times use the video timeline, independently of CSV anchors and mission T₀. The layer’s visibility toggle still overrides its interval. Timing applies to preview and export, is saved with the project, and supports undo/redo. Existing projects default to full-video visibility. To show the same content in separate intervals, duplicate the overlay and assign each copy its own interval.

### Signal traces

The data scrolls beneath a vertical line fixed at the center of the graph. The horizontal axis is relative to the current CSV time: a 10-second window shows five seconds before and five seconds after it. There is no “NOW + timestamp” text label.

A dashed horizontal line marks zero when it is within the visible Y-range. Automatic scaling uses a fixed range for the recording so the graph does not jump as new peaks enter the window. Choose **Fixed range** and set a minimum and maximum if automatic scaling makes small variations difficult to see. Invalid fixed ranges fall back to automatic scaling.

Trace strokes have rounded joins and a contrast outline, and labels fit by changing font size rather than horizontal compression. Missing or nonnumeric samples create gaps.

### Alignment guides

With guides enabled, drag an overlay to snap its edges or center to the canvas edges, center, 2% margins, or other visible overlays. Cyan alignment lines show the active snap. Snapping engages within 6 displayed pixels and holds until you move 10 pixels away. Hold **Alt** while dragging to bypass snapping. Turn guides off for free placement. Guides are editor-only and never appear in exports.

While dragging, faint guides mark each visible overlay’s left and right edges and the 2% inset from each video border. Guides disappear when you release the overlay.

### Undo and redo

**Ctrl+Z** undoes edits; **Ctrl+Y** or **Ctrl+Shift+Z** redoes them (Cmd works on macOS). Overlay drags count as one edit. History covers overlays, calculation nodes, synchronization, and data mapping, and resets when loading media or a project. Text fields retain native text undo. Undo history is session-only and is not saved in project files.

### Controls

- **Space:** play or pause.
- **Left / Right arrow:** step by 1/60 second.
- **Shift + arrow:** step by one second.
- **Timeline slider:** seek through the video.
- **Drag an overlay:** change its position with alignment guides and snapping.
- **Alt + drag:** bypass snapping.
- **Ctrl+Z:** undo; **Ctrl+Y** or **Ctrl+Shift+Z:** redo. Use Cmd on macOS.

The 1/60-second step is a time increment, not source-frame stepping for every frame rate.

## Calculation nodes

Open **Nodes** to connect CSV fields, constants, other node outputs, mission time, or the launch-height parameter. Choose the resulting `ƒ Node name` as an overlay source.

Available operations include addition, subtraction, multiplication, division, minimum, maximum, average, two-input magnitude, power, absolute value, square root, and enum-to-text mapping.

Examples:

| Result | Calculation |
| --- | --- |
| Speed in km/h | Speed in m/s × `3.6` |
| Acceleration magnitude | Magnitude of X and Y; feed that result and Z into a second magnitude node |
| Offset clock | Mission time − a constant offset |

Circular dependencies are rejected. Missing or nonnumeric arithmetic inputs, division by zero, and nonfinite results produce `—`. Calculations use predefined operations, not user-entered JavaScript.

### Height above ground

In **Data & sync → Launch height**, select an altitude field and enter the launch altitude, or capture it at the current playhead.

```text
Height above ground = selected altitude − launch height
```

This built-in node is invisible until used by an overlay. Select **ƒ Height above ground** as a source, or use **Use height above ground** in a signal trace. Use matching units and altitude references.

This is height relative to a fixed launch-site reference. It does not account for changing terrain elevation.

### Enum values to text

Add an **Enum → text** node, select a state field, and enter one mapping per line:

```text
0 = Idle
1 = Armed
2 = Flying
3 = Landed
```

Set a fallback for unmapped values, then select the node in a metric card. Clear the card's unit for a text-only state readout.

String keys are also supported. Numeric keys such as `1` and `1.0` are equivalent. Enum nodes hold discrete input values even when other numeric overlays use interpolation.

## Autosave and project files

The editor automatically saves changes in the browser and restores the latest project after refresh. Wait for **Saved in browser** after importing a large file.

Browser storage retains overlay and calculation settings, synchronization, export preferences, playhead position, selection, playback settings, and loaded plugin source. Imported video and CSV files are stored in IndexedDB when browser storage permits it. Browser storage keeps one video slot and one CSV slot. Importing identical bytes again (including from a project bundle) reuses the stored asset; replacing media overwrites its slot. Autosave stores references rather than another copy of the media. Byte comparisons use bounded chunks to avoid loading an entire video into memory. Downloaded project bundles and server export-cache files are separate files and are not deduplicated against browser storage.

Autosave is specific to the browser profile and site address. Changing between `localhost` and `127.0.0.1`, changing the port, clearing site data, or browser storage eviction can make the saved project unavailable. Storage failures are reported; affected files must be reimported. Use one editor tab per project to avoid competing autosaves.

**Save config** downloads a small `flight.config.json` containing overlay layouts and visibility intervals, calculation nodes, CSV mapping, synchronization, mission T₀, launch height, and export settings. It contains no video, CSV data, or plugin code. Restore it with **Open project**, then import the matching video and CSV and load any required plugins.

For a portable backup including media, click **Save project** to download a `.telemetry` file containing your video, CSV, configuration, and export preferences. **Open project** restores it without reimporting media. The video is stored without re-encoding, so the project file will be roughly as large as the original media. Custom plugin code is not included; load required plugins before opening the project. Older JSON project files still open, but their media may need to be reimported.

### What is a `.telemetry` file?

It is a binary project bundle, not a playable video or a ZIP archive. Use **Open project** to edit it and **Export video** to create a playable MP4. The bundle stores:

1. The format identifier `TELEMETRY-PROJECT-1` followed by a newline.
2. A four-byte, big-endian length for the JSON manifest.
3. The JSON manifest containing project settings and asset names, MIME types, and byte sizes.
4. The original video bytes, followed by the CSV bytes when present.

Video bytes are preserved without Base64 conversion or re-encoding. CSV values are serialized as quoted, comma-separated text, so the original delimiter and formatting may change. Saving a project does not require a cloud upload. Existing browser autosaves and `.telemetry` files remain compatible with the LaunchStudio rename.

## Exporting video

Click **Export video** to review:

| Setting | Options |
| --- | --- |
| Codec | Match source, HEVC/H.265, or H.264 |
| Video bitrate | Match source, or enter `0.1–200 Mbps` directly; typing switches to a custom bitrate |
| Frame rate | Match source, or 24, 25, 29.97, 30, 50, 59.94, or 60 fps |
| Encoder | GPU-preferred automatic selection or CPU only |
| Audio | Include original audio or omit it |

The dialog estimates size from duration and selected video/audio bitrates, with a small allowance for container overhead. Actual size varies with the encoded content; the estimate is not a file-size limit.

Export produces an **MP4 at the original video dimensions**. The preview canvas is limited to a 1280-pixel longest edge, but exported overlays are rendered at full output resolution. Lowering bitrate does not reduce resolution.

Frames are rendered offline and composited with FFmpeg. A slow export takes longer instead of relying on real-time screen recording. The progress panel shows frame count, rendering speed, and the chosen encoder; final MP4 encoding may continue after all overlay frames have been submitted. Keep the editor open until completion. **Cancel export** discards the unfinished export when the current operation finishes.

Source frame rate is the default, including fractional rates such as `30000/1001`. Variable-rate footage is normalized to a constant output cadence. Choosing a higher frame rate does not generate new motion detail. Video is re-encoded to 8-bit YUV 4:2:0; this is not a lossless export or an HDR-preserving workflow. Included audio is copied, so its codec must be compatible with MP4, such as AAC.

### Hardware acceleration

Automatic mode attempts a real encoding test at the requested dimensions, frame rate, and bitrate before selecting hardware:

1. **VAAPI** on available Linux GPU render devices.
2. **NVIDIA NVENC**, when available.
3. **CPU encoding** using `libx265` or `libx264` if the hardware checks fail.

The server needs the appropriate drivers, FFmpeg support, and access to the GPU device. The progress panel identifies the active encoder. Probe results are cached until the server restarts. A failure during an already-running export is reported rather than silently restarting it on CPU.

Hardware acceleration applies to video encoding. Overlay drawing and composition remain in the browser/CPU pipeline. Encoding speed and compression quality vary by GPU, driver, source, and selected bitrate.

## Local files and privacy

The editor runs locally without an account or cloud service. Imported footage is sent to the local Python server for export preparation and encoding.

- Browser project data and imported media live in local browser storage.
- Temporary uploads, completed exports, and encoding logs use `.export-cache/` in the project directory.
- Completed exports remain on disk after download. With the server stopped and any wanted outputs backed up, the cache directory can be removed to reclaim space; it will be recreated as needed.
- Media and the export cache are excluded from Git.

Custom plugins execute JavaScript in the editor and can access browser capabilities, including networking. Only load plugins you trust.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Video will not play | Browser codec support. HEVC support varies; try a full-resolution H.264 copy. |
| Overlay shows `—` | Selected field, timestamp unit, sync anchors, and whether the playhead is inside the CSV range. |
| Trace looks nearly flat | Set a tighter fixed Y-range; automatic scaling includes the recording's full range and zero. |
| Export is slow | Check the encoder shown in the progress panel. GPU selection requires working drivers and device access. |
| Export fails | Check that FFmpeg/FFprobe are on `PATH`, disk space is available, and audio is MP4-compatible. Look in `.export-cache/` for encoder logs. |
| Autosave cannot restore media | Browser storage may be unavailable, full, or cleared. Reimport the file and wait for the save indicator. |
| Changes to the application do not appear | Refresh for frontend changes. Restart `server.py` after Python changes; there is no automatic server reload. |

To make a full-resolution H.264 compatibility copy, then import that copy:

```sh
ffmpeg -i original.mp4 -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart compatible.mp4
```

The original is left intact. This conversion re-encodes the video; it is not a lossless copy.

## Custom overlay plugins

A plugin is a self-contained JavaScript ES module with a default export. Load it through **Add overlay → Load overlay plugin (.js)**. See the [compass example](web/plugins/compass.example.js) for a complete example.

```js
export default {
  type: 'custom-readout',
  label: 'Custom readout',
  description: 'A simple telemetry value',
  defaults: {field: 'speed_mps'},
  controls: [{key: 'field', label: 'Source', type: 'field'}],
  render(ctx, {width, height, props, value}) {
    const text = typeof value === 'number' ? value.toFixed(1) : '—';
    ctx.fillStyle = props.color;
    ctx.font = `600 ${Math.min(height * 0.3, width * 0.08)}px system-ui`;
    ctx.fillText(text, width * 0.08, height * 0.6);
  }
};
```

`type` must be a unique lowercase identifier using letters, digits, or hyphens, starting with a letter. Controls support `field`, `text`, `number`, `color`, and `select`; select controls use `options: [{value, label}]`.

The host handles position, size, clipping, background, opacity, and accent color. Renderers receive local pixel dimensions, the selected `value`, CSV `time`, `videoTime`, the indexed `series`, `launchHeight`, and `sample(source, csvTime)` for additional values. Calculated sources use `node:<id>`; mission time uses `parameter:missionTime`.

Render synchronously. The same renderer runs in preview and export. Relative module imports from file-picker plugins are not supported, so keep plugins self-contained.

## Development and tests

The frontend is plain JavaScript and Canvas 2D; the backend is Python plus FFmpeg. No bundler is required.

Use Node.js 24+ for the JavaScript test command:

```sh
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
```

Python integration tests need FFmpeg/FFprobe, CPU encoders, and permission to open local test-server sockets. Some media-specific tests skip when local fixtures are absent. Tests cover data parsing, synchronization, nodes, rendering behavior, storage serialization, portable project round-trips, undo/redo, alignment snapping, export frame timing, encoder selection, and HTTP serving. They do not replace checking actual browser interaction and visual output.

Useful starting points:

- [`web/app.js`](web/app.js): editor UI and project lifecycle.
- [`web/plugins.js`](web/plugins.js): built-in overlays and plugin registry.
- [`web/nodes.js`](web/nodes.js): calculation graph.
- [`web/project-file.js`](web/project-file.js): portable video/CSV project bundles.
- [`web/project-storage.js`](web/project-storage.js): browser autosave and media storage.
- [`web/history.js`](web/history.js): bounded undo/redo history.
- [`web/guides.js`](web/guides.js): alignment guides and snapping.
- [`offline_export.py`](offline_export.py): offline composition and encoding.
- [`hardware_encode.py`](hardware_encode.py): GPU probes and CPU fallback.
- [`server.py`](server.py): local HTTP server.

## License

This repository does not currently include a `LICENSE` file.
