# Telemetry Studio

A local video overlay editor for flight footage and CSV telemetry. Python serves the app and streams media; the browser handles playback, calculations, and overlay rendering. FFmpeg composites and encodes exports locally; no accounts or cloud uploads are required.

## Run

Requires Python 3.10+, a modern browser, and FFmpeg/FFprobe with libx265 and libx264 for export.

```sh
python3 server.py
```

Open **http://localhost:8000**. Use `--port 8080` to choose another port. The server listens only on the local machine.

Choose **Load included flight demo**, or import your own video and CSV. Use the **Import video** and **Import CSV** buttons to choose files; the asset panel has no server-local file dropdowns. Local media files are excluded from Git.

The supplied footage uses HEVC. If your browser cannot play it, create H.264 preview copies with the optional FFmpeg helper:

```sh
python3 prepare_media.py
# Or convert a particular file:
python3 prepare_media.py path/to/video.mp4
```

These `.browser.mp4` copies preserve audio and approximate clip timing, with 30 fps and dimensions bounded by 720 × 1280. The editor automatically uses an available `.browser.mp4` copy for preview, whether you select the original or the proxy. Export remains linked to the original. Originals are preserved. Refresh the app after preparing new copies.

## Edit an overlay

1. Add a metric card, text label, progress gauge, or signal trace.
2. Select its CSV field or calculation output in the Element inspector.
3. Change labels, units, precision, colors, opacity, position, and size. Position and size are percentages of the video frame, so projects work across resolutions.
4. Drag an element directly on the preview to move it. Duplicate, hide, delete, and reorder layers in the GUI; the last layer appears in front.
5. Scrub the timeline or use Space to play/pause and arrow keys to step by 1/60 second. Shift + arrow steps one second. Playback speed changes preview speed independently of data synchronization.

In **Element → Appearance**, enable **Transparent background**, or set **Background opacity** between 0 and 1 for a translucent panel. This affects only the panel fill; text, chart lines, and gauges retain their own layer opacity. The setting applies in preview and export and is saved in the project. Older projects retain their opaque backgrounds.

## Signal trace

Choose **Add overlay → Signal trace** and select a CSV field or numeric calculation. A fixed **NOW** line marks the current synchronized CSV time while the data scrolls beneath it. The NOW line stays at the center of the plot, including for existing projects. A 10-second window shows 5 seconds of history and 5 seconds ahead. Adjust the visible time span, marker color, units, and vertical scale in the inspector. The time axis shows seconds relative to NOW. Seeking and slow-motion synchronization use the same CSV time mapping as other overlays.

Signal trace uses a centered current-time line, labeled with the current CSV time. A dashed horizontal line explicitly marks value zero. Automatic vertical scaling uses one cached range for the entire recording, including zero, so the axes and baseline stay still during playback and seeking. Calculated fields use their inputs’ recorded timestamps to determine the range. Chart samples are anchored to the CSV clock so the trace scrolls without being resampled differently every frame; a fixed minimum and maximum keep the scale steady. If a fixed range has maximum ≤ minimum, the chart falls back to automatic scaling. Missing and nonnumeric samples create gaps, while the NOW marker remains visible. Combine the chart with a transparent background to draw directly over the footage.

Saved projects containing the retired Scrolling chart overlay automatically load those layers as Signal traces, preserving their data sources, appearance, position, size, and scale settings.

## Synchronize data

In **Data & sync**, select the timestamp column, unit (seconds, milliseconds, microseconds, or ISO date/time), and sample mode. Timestamp detection is a convenience; check the unit for your file.

CSV timestamps are sorted and normalized to the earliest valid timestamp. Each nonempty channel is indexed independently, so sparse rows do not erase other channels. Linear mode interpolates numeric channels between samples. Hold mode keeps the previous value and is useful for discrete status channels; strings always use hold mode. No future values are shown before a field's first sample. After its final sample, a field holds until the end of the entire CSV range. Outside the CSV range, raw data outputs are unavailable (`—`). Invalid timestamp rows are ignored, with the valid row count shown in the assets panel.

The synchronization equation is:

```text
CSV time = (video time − video anchor) × rate + CSV anchor
```

Find an identifiable event in the video and CSV, set both anchor times, and adjust the rate if necessary. **Use current playhead** captures the video anchor. A positive CSV anchor starts further into the data; a positive video anchor delays the data start.

For the included `DEMO4_fast.mp4`, use rate `1`. For `DEMO4_slowmo.mp4`, start with `0.125`, since the footage is approximately eight times longer. Anchors still need to be aligned to the event; importing files does not identify launch automatically.

## Launch height

In **Data & sync → Launch height**, choose a numeric altitude field and either enter launch altitude or capture it at the playhead. Use matching units and altitude references. The built-in **Height above ground** node subtracts that launch-site ground reference from the configured altitude field:

```text
height above launch = selected field − launch height
```

The node is calculation-only and does not create a visible video element. Its output appears as **ƒ Height above ground** in every overlay source selector and can feed other calculation nodes. Signal traces have a **Use height above ground** button. Set the graph unit to match your altitude data. Changing the altitude field or launch height updates the shared output and the graph range.

This supports both barometric and GPS altitude, including negative heights below the launch-site ground reference. The calculation uses this fixed ground reference, not a terrain map. The separate per-overlay height-reference control has been removed. Older projects migrate those settings to calculation nodes, preserving each overlay’s original altitude source and displayed values. The launch height also remains available as a live parameter for custom calculations.

## Calculation nodes

Open **Nodes** and add a calculation. Each input can be a CSV channel, another node output, a constant, or the project's launch height. Outputs are available as `ƒ Node name` in every data overlay, including signal traces. Values are calculated using the same synchronized CSV time as the video preview and export.

Supported operations: add, subtract, multiply, divide, minimum, maximum, average, two-input vector magnitude, power, absolute value, and square root. Chain nodes for more complex calculations. Examples:

| Calculation | Operation | Input A | Input B |
| --- | --- | --- | --- |
| Height above launch | Subtract | CSV `baro_height` | Project launch height |
| Ground speed in km/h | Multiply | CSV `gps_gnd_speed` | Constant `3.6` |
| Acceleration XY | Magnitude | CSV `acc_x` | CSV `acc_y` |
| Acceleration XYZ | Magnitude | Node Acceleration XY | CSV `acc_z` |

Circular dependencies are rejected. A node used by another node must be disconnected before deletion. Missing inputs, nonnumeric fields, division by zero, and nonfinite results produce `—` and propagate through dependent nodes. Calculations use predefined operators, without evaluating user-entered JavaScript. Pure constant calculations can produce values outside the CSV time range.

### Enum values to text

Add a node, select **Enum → text**, and choose the state field as **Input A**. Enter one mapping per line:

```text
0 = Idle
1 = Armed
2 = Flying
3 = Landed
```

Set **Text for unmapped values** to a fallback such as `Unknown`. Select the node output in a metric card, clear its unit to display the state text. String keys are also supported. Numeric keys such as `1` and `1.0` are treated as the same value; duplicate mappings are rejected. A missing input stays unavailable (`—`), and an empty mapped label is allowed.

Enum nodes hold the last CSV sample even when the project uses linear interpolation, including through intermediate calculation nodes. Other numeric overlays keep their configured interpolation. Mapping text and fallback labels are saved with the node graph. Enum outputs can feed another enum node; numeric arithmetic does not accept their text output.

**Mission time (s)** is available directly in overlay field selectors and as a calculation input. It is scaled elapsed time relative to the video anchor: `(video time − video anchor) × sync rate`. At the video anchor it is zero; before the anchor it is negative. The CSV anchor does not offset this clock. For example, at the slow-motion sync rate of ⅛, eight video seconds advance mission time by one second. It follows seeks and uses the exact output frame time during offline export.

## Save and export

The editor **autosaves in this browser** after edits and once per second for playhead changes, and restores the project on refresh. The header shows **Saved in browser** when settings are stored. Layers, calculations, sync/launch settings, playhead, selection, guides, playback speed, mute state, and loaded plugin source are retained. Workspace media reconnects by path; imported videos and CSV files are stored locally in IndexedDB, using one slot for each media type. Wait for **Saved in browser** after importing a large file before refreshing. Storage failures are reported, and affected files must be reimported. This keeps the latest project for this browser and site address; clearing site data removes it. **Save project** remains available for portable backups. When first updating from a version without autosave, save your existing project before refreshing, then reopen it once.

**Save project** downloads a JSON project containing layers, calculations, synchronization, timestamp mapping, and launch height. **Open project** restores those settings. Workspace media is relinked automatically by filename; files imported using a file picker must be reimported. Load custom plugins before opening projects that use them. The project file stores configuration and references, not copies of video, CSV, or plugin code.

**Export video** first opens a settings dialog. Choose source/HEVC/H.264 codec, target video bitrate (0.1–200 Mbps or match source), source or preset frame rate, automatic GPU-preferred or CPU-only encoding, and whether to include audio. Resolution remains native. The estimated MP4 size updates from original duration × selected video/audio bitrates, with 1% container overhead; variable-rate encoding means the final size can differ. Confirm **Start export** to begin. Choices are included in browser autosave and saved project files.

The exporter renders every overlay frame offline at the original video's native dimensions, then composites it onto the original with FFmpeg. Preview remains capped at a 1280-pixel longest edge and can use a small `.browser.mp4` proxy. Export never uses that proxy. It downloads an MP4: By default, HEVC sources produce HEVC (`hvc1`) and other sources produce H.264; the dialog can override the codec. By default, the nominal source frame rate is kept as an exact fraction (for example, `30000/1001`), with no 60 fps cap. Variable-rate sources are normalized to that constant cadence. Overlays use CSV time mapped from each output frame's timestamp.

Export retains source dimensions and BT.709 color metadata where present, targets the selected video bitrate, and copies source audio without re-encoding when included. Pixel format is yuv420p. Actual bitrate and file size vary with the encoded content; this is a re-encode, not a byte-identical copy. Audio must be compatible with MP4, such as AAC in the supplied footage.

Imported originals are uploaded only to the local Python server for encoding. Workspace originals are read directly. Transparent PNG overlays are streamed with backpressure, with one frame rendered ahead of the active upload. This overlaps browser rendering and encoding while keeping memory bounded and frames in order. Export first tests GPU encoding at the requested dimensions, frame rate, and bitrate: VAAPI on available Linux render devices, then NVIDIA NVENC. A successful encoder is selected automatically and shown in the progress panel. If neither works, export falls back to CPU encoding with the veryfast preset and up to eight HEVC worker threads. Encoder selection preserves the HEVC/H.264 codec family and target bitrate, though compression quality can differ between encoders. GPU acceleration applies to video encoding; overlay drawing and composition remain on the browser/CPU. The server needs access to the GPU device and installed drivers. Probe results are cached until the server restarts. Composition uses the output’s YUV 4:2:0 format directly. The progress panel shows completed frames and throughput in fps. A slow computer takes longer instead of dropping frames. Keep the editor open until completion. **Cancel export** discards the unfinished video. Completed exports and diagnostic logs are in `.export-cache/`; downloads stream from disk rather than buffering the finished video in browser memory.

## Overlay plugin interface

Built-in overlays use the same interface as custom plugins. A plugin is a self-contained ES module with a default export:

```js
export default {
  type: 'custom-speed',              // unique lowercase identifier
  label: 'Custom speed',
  description: 'Speed readout',
  defaults: {field: 'gps_gnd_speed', prefix: 'SPEED'},
  controls: [
    {key: 'field', label: 'Source', type: 'field'},
    {key: 'prefix', label: 'Prefix', type: 'text'},
    {key: 'multiplier', label: 'Multiplier', type: 'number', min: 0, step: 0.1},
  ],
  render(ctx, {width, height, props, value, time, videoTime, sample, launchHeight}) {
    ctx.fillStyle = props.color;
    ctx.font = `${height * 0.3}px system-ui`;
    const result = typeof value === 'number' ? value * (props.multiplier ?? 1) : null;
    ctx.fillText(`${props.prefix} ${result?.toFixed(1) ?? '—'}`, 10, height * 0.6, width - 20);
  }
};
```

Load it using **Add overlay → Load overlay plugin (.js)**. Try [the included compass plugin](web/plugins/compass.example.js). Plugin imports must be self-contained; relative imports from a file-picker Blob URL are not supported. Plugins execute JavaScript in the editor; use trusted code.

`controls` supports `field`, `text`, `number`, `color`, and `select`. Select controls supply `options: [{value: 'x', label: 'X'}]`. Number controls accept `min`, `max`, and `step`. Field selectors include CSV channels and calculation outputs.

The host supplies position, dimensions, visibility, opacity, background, and accent color controls. Each renderer receives a translated, clipped Canvas 2D context and local pixel dimensions. `value` is the selected field or calculation output. Select the Height above ground node when a relative altitude is needed. `sample(source, csvTime)` returns a raw channel or calculation at a specific time; calculated source IDs use `node:<id>`. `series` exposes the raw indexed telemetry while the playhead is inside the data range. All drawing should be synchronous. The same renderer runs in preview and export. Render errors are reported and isolated from other overlays.

## Verification

Preview paints on decoded video-frame callbacks where supported, using the frame's media timestamp for telemetry. Older browsers fall back to animation callbacks. Unchanged paused previews do not repaint, and timeline/inspector readouts update at 10 Hz during playback. Signal-trace samples, node evaluators, and fitted Metric-card fonts are cached; changing telemetry or calculation settings refreshes the calculation caches. Export uses offline frame-by-frame rendering and the full-resolution original. Integration tests deliberately supply frames slower than playback and verify the resulting frame count, timestamps, overlay order, dimensions, HEVC codec, and AAC audio.

Node 22+ runs the data, launch-height, plugin registry, and calculation graph tests:

```sh
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
```

The Python tests verify HTTP serving, media inventory, byte-range seeking, and path traversal protection. Tests using the included media skip if those local files are absent. Browser preview, file import/download dialogs, audio, and recorder behavior also need a browser smoke test; automated core tests do not verify media decoding or visual layout.
