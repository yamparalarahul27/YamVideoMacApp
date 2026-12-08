import Foundation

struct FFmpegError: LocalizedError {
    var message: String
    var errorDescription: String? { message }
}

enum FFmpeg {
    // MARK: - Locating the binaries

    private static let overrideKey = "ffmpegFolderOverride"

    /// Folders searched for ffmpeg/ffprobe. A GUI app does not inherit the shell's PATH,
    /// so the usual install locations are probed explicitly.
    private static var searchFolders: [String] {
        var folders: [String] = []
        if let bundled = Bundle.main.resourceURL?.appendingPathComponent("bin").path {
            folders.append(bundled)
        }
        if let override = UserDefaults.standard.string(forKey: overrideKey) {
            folders.append(override)
        }
        // Homebrew's plain `ffmpeg` is now a slim build with no libwebp; the full one lives
        // in `ffmpeg-full`, which is keg-only and so never appears in bin. Prefer it when
        // it is installed — same ffmpeg, strictly more encoders — but never over an
        // explicit override.
        folders += ["/opt/homebrew/opt/ffmpeg-full/bin", "/usr/local/opt/ffmpeg-full/bin"]
        folders += ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin"]
        return folders
    }

    static func locate(_ tool: String) -> String? {
        for folder in searchFolders {
            let path = (folder as NSString).appendingPathComponent(tool)
            if FileManager.default.isExecutableFile(atPath: path) { return path }
        }
        return nil
    }

    static var ffmpegPath: String? { locate("ffmpeg") }
    static var ffprobePath: String? { locate("ffprobe") }
    static var isAvailable: Bool { ffmpegPath != nil && ffprobePath != nil }

    /// Remembers a user-chosen folder containing ffmpeg (used by the "Locate…" button).
    static func setOverrideFolder(_ url: URL) {
        UserDefaults.standard.set(url.path, forKey: overrideKey)
        encoderCache.clear()
        filterCache.clear()
    }

    static func version() async -> String? {
        guard let ffmpeg = ffmpegPath else { return nil }
        guard let result = try? await Shell.run(ffmpeg, ["-hide_banner", "-version"]) else { return nil }
        return result.stdoutText.split(separator: "\n").first.map(String.init)
    }

    // MARK: - Build capabilities

    /// Keeps the lock inside synchronous methods, the way Shell's boxes do — taking one
    /// directly in an async function is an error under the Swift 6 language mode.
    private final class NameCache: @unchecked Sendable {
        private let lock = NSLock()
        private var names: Set<String>?

        var value: Set<String>? {
            lock.lock(); defer { lock.unlock() }
            return names
        }
        func store(_ value: Set<String>) { lock.lock(); names = value; lock.unlock() }
        func clear() { lock.lock(); names = nil; lock.unlock() }
    }

    private static let encoderCache = NameCache()
    private static let filterCache = NameCache()

    /// Encoder names this ffmpeg was built with. Nothing can be assumed here: Homebrew's
    /// stock bottle has libwebp, but slimmed-down and hand-rolled builds often do not, and
    /// asking for a missing encoder only fails once the export is already under way.
    static func encoders() async -> Set<String> {
        if let cached = encoderCache.value { return cached }

        guard let ffmpeg = ffmpegPath,
              let result = try? await Shell.run(ffmpeg, ["-hide_banner", "-encoders"]),
              result.status == 0
        else { return [] }  // Not cached: a later lookup should get a second chance.

        // Rows read "  V....D gif   GIF (Graphics Interchange Format)"; the legend above
        // them uses the same shape but with "=" as the second field.
        var names: Set<String> = []
        for line in result.stdoutText.split(separator: "\n") {
            let fields = line.split(separator: " ", omittingEmptySubsequences: true)
            guard fields.count >= 2, fields[0].count == 6, fields[1] != "=" else { continue }
            names.insert(String(fields[1]))
        }

        encoderCache.store(names)
        return names
    }

    static func supports(_ encoder: String) async -> Bool {
        await encoders().contains(encoder)
    }

    /// Animated WebP needs libwebp, which is an optional ffmpeg build flag.
    static func supportsWebP() async -> Bool { await supports("libwebp") }

    /// Filter names this ffmpeg was built with. Same story as the encoders: `zscale`
    /// only exists when the build enabled libzimg, and there is no way to know but ask.
    static func filters() async -> Set<String> {
        if let cached = filterCache.value { return cached }

        guard let ffmpeg = ffmpegPath,
              let result = try? await Shell.run(ffmpeg, ["-hide_banner", "-filters"]),
              result.status == 0
        else { return [] }  // Not cached: a later lookup should get a second chance.

        let names = filterNames(in: result.stdoutText)
        filterCache.store(names)
        return names
    }

    /// Parses `ffmpeg -filters`. Rows read " .S zscale  V->V  Apply resizing…" — ffmpeg 9
    /// prints two flag columns where older builds printed three ("..C"), so accept either.
    /// The legend above them has "=" in the second field, and no "->" arrow in the third.
    static func filterNames(in listing: String) -> Set<String> {
        var names: Set<String> = []
        for line in listing.split(separator: "\n") {
            let fields = line.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
            guard fields.count >= 3, (2...3).contains(fields[0].count),
                  fields[1] != "=", fields[2].contains("->") else { continue }
            names.insert(fields[1])
        }
        return names
    }

    /// Tone mapping needs zimg for the colourspace conversions either side of it.
    /// Homebrew's stock ffmpeg usually has it; slim and hand-rolled builds often do not.
    static func supportsToneMapping() async -> Bool {
        let names = await filters()
        return names.contains("zscale") && names.contains("tonemap")
    }

    /// Burning subtitles in needs libass, which is another optional build flag.
    static func supportsSubtitles() async -> Bool {
        await filters().contains("subtitles")
    }

    // MARK: - Probing

    static func probe(url: URL) async throws -> MediaInfo {
        guard let ffprobe = ffprobePath else {
            throw FFmpegError(message: "ffprobe was not found.")
        }
        let result = try await Shell.run(ffprobe, [
            "-v", "error",
            "-print_format", "json",
            "-show_format", "-show_streams",
            url.path,
        ])
        guard result.status == 0 else {
            throw FFmpegError(message: result.stderrText.isEmpty
                ? "ffprobe could not read this file."
                : result.stderrText.trimmingCharacters(in: .whitespacesAndNewlines))
        }

        guard
            let root = try JSONSerialization.jsonObject(with: result.stdout) as? [String: Any],
            let streams = root["streams"] as? [[String: Any]]
        else {
            throw FFmpegError(message: "Unexpected ffprobe output.")
        }

        guard let video = streams.first(where: { $0["codec_type"] as? String == "video" }) else {
            throw FFmpegError(message: "This file has no video track.")
        }

        let codedWidth = (video["width"] as? Int) ?? 0
        let codedHeight = (video["height"] as? Int) ?? 0
        guard codedWidth > 0, codedHeight > 0 else {
            throw FFmpegError(message: "Could not determine the video dimensions.")
        }

        let rotation = rotationDegrees(from: video)
        let swapped = abs(rotation) == 90 || abs(rotation) == 270
        let audio = streams.first { $0["codec_type"] as? String == "audio" }

        var duration = doubleValue(video["duration"]) ?? 0
        if duration <= 0, let format = root["format"] as? [String: Any] {
            duration = doubleValue(format["duration"]) ?? 0
        }

        return MediaInfo(
            width: swapped ? codedHeight : codedWidth,
            height: swapped ? codedWidth : codedHeight,
            duration: duration,
            videoCodec: (video["codec_name"] as? String) ?? "unknown",
            audioCodec: audio?["codec_name"] as? String,
            fps: parseRate(frameRateExpression(video)) ?? 30,
            fpsExpression: frameRateExpression(video),
            rotation: rotation,
            colorTransfer: video["color_transfer"] as? String,
            colorSpace: video["color_space"] as? String,
            colorRange: video["color_range"] as? String,
            cameraMake: cameraMake(root)
        )
    }

    /// QuickTime and MP4 keep the maker under a few different keys.
    private static func cameraMake(_ root: [String: Any]) -> String? {
        let tags = ((root["format"] as? [String: Any])?["tags"] as? [String: Any]) ?? [:]
        for key in ["com.apple.quicktime.make", "make", "Make", "com.android.manufacturer"] {
            if let value = tags[key] as? String, !value.isEmpty { return value }
        }
        return nil
    }

    private static func rotationDegrees(from stream: [String: Any]) -> Int {
        if let sideData = stream["side_data_list"] as? [[String: Any]] {
            for entry in sideData {
                if let rotation = doubleValue(entry["rotation"]) {
                    return Int(rotation.rounded()) % 360
                }
            }
        }
        if let tags = stream["tags"] as? [String: Any], let rotation = doubleValue(tags["rotate"]) {
            return Int(rotation.rounded()) % 360
        }
        return 0
    }

    private static func doubleValue(_ any: Any?) -> Double? {
        if let d = any as? Double { return d }
        if let i = any as? Int { return Double(i) }
        if let s = any as? String { return Double(s) }
        return nil
    }

    /// The frame rate verbatim ("30000/1001"), so it can be handed back to ffmpeg exactly.
    private static func frameRateExpression(_ stream: [String: Any]) -> String {
        for key in ["avg_frame_rate", "r_frame_rate"] {
            if let text = stream[key] as? String, let rate = parseRate(text), rate > 0 {
                return text
            }
        }
        return "30"
    }

    private static func parseRate(_ any: Any?) -> Double? {
        guard let text = any as? String else { return nil }
        let parts = text.split(separator: "/")
        if parts.count == 2, let n = Double(parts[0]), let d = Double(parts[1]), d != 0 {
            return n / d
        }
        return Double(text)
    }

    // MARK: - Thumbnails

    /// Grabs a single frame as PNG data. Rotation metadata is applied, so the frame
    /// matches the coordinate space the crop rectangle is expressed in.
    static func thumbnail(
        url: URL,
        at seconds: Double,
        duration: Double = 0,
        regions: [CGRect] = [],
        style: BlurStyle = .blur,
        strength: Double = 24,
        toneMap: Bool = false,
        color: [String] = [],
        subtitles: URL? = nil,
        subtitleStyle: String = ExportSettings().subtitleForceStyle,
        maxWidth: Int = 1400
    ) async throws -> Data {
        guard let ffmpeg = ffmpegPath else {
            throw FFmpegError(message: "ffmpeg was not found.")
        }
        // Seeking to (or past) the last frame's timestamp decodes nothing, so keep
        // a little headroom when the scrubber is at the very end of the clip.
        var seek = max(0, seconds)
        if duration > 0 {
            seek = min(seek, max(0, duration - 0.25))
        }

        // The preview shows the whole frame (the crop is drawn as an overlay), but blur
        // regions, tone mapping and captions are baked in by the same graph builder the
        // export uses, in the same order, so the two cannot drift apart.
        var tail = ["scale='min(\(maxWidth),iw)':-2:flags=bilinear"]
        var captioned = false
        if let subtitles, let staged = try? stageSubtitles(subtitles) {
            tail.append(subtitlesFilter(staged: staged, forceStyle: subtitleStyle))
            captioned = true
        }

        let graph = filterGraph(
            head: (toneMap ? [toneMapChain] : []) + color,
            regions: regions.map { BlurBox(rect: $0) },
            style: style,
            strength: strength,
            tail: tail
        )

        func grab(_ time: Double) async throws -> Data {
            var args = ["-hide_banner", "-loglevel", "error"]
            // An input seek restarts timestamps at the seek point, so the subtitles filter
            // would time every preview frame as 0 and show the opening caption. Keep the
            // seek in the timestamps, measured from the clip's start as the export does.
            if captioned { args += ["-copyts", "-start_at_zero"] }
            args += [
                "-ss", String(format: "%.3f", time),
                "-i", url.path,
                "-frames:v", "1",
            ]
            if let graph {
                if graph.isComplex, let label = graph.outputLabel {
                    args += ["-filter_complex", graph.spec, "-map", "[\(label)]"]
                } else {
                    args += ["-vf", graph.spec]
                }
            }
            args += ["-f", "image2pipe", "-vcodec", "png", "-"]
            let result = try await Shell.run(ffmpeg, args)
            guard result.status == 0, !result.stdout.isEmpty else {
                throw FFmpegError(message: result.stderrText.isEmpty
                    ? "Could not read a frame at \(formatDuration(time))."
                    : result.stderrText.trimmingCharacters(in: .whitespacesAndNewlines))
            }
            return result.stdout
        }

        do {
            return try await grab(seek)
        } catch {
            // Broken or misreported durations: fall back to the first frame.
            guard seek > 0, !Task.isCancelled else { throw error }
            return try await grab(0)
        }
    }

    // MARK: - Filter graph

    /// A video filter chain, either simple (`-vf`) or a graph needing `-filter_complex`.
    struct FilterGraph {
        var spec: String
        var isComplex: Bool
        /// Output pad label when complex, so the caller can `-map` it.
        var outputLabel: String?
    }

    /// HLG or PQ down to Rec.709 SDR.
    ///
    /// Tone mapping is only meaningful in linear light, so the chain linearises, works in
    /// float RGB, maps, and converts back. The float RGB step is not decoration: doing this
    /// in subsampled YUV would resample chroma twice and shift colour.
    ///
    /// This runs at the *head* of the graph, before the blur regions, so every later stage
    /// — and the preview, which shares this builder — sees the same SDR frame the export
    /// writes.
    static let toneMapChain =
        "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
        + "tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"

    /// Filters that have to run before anything else: HDR tone mapping, then the colour
    /// stage (`ColorPipeline.ffmpegFilters`). Empty for an ordinary SDR clip.
    static func videoHead(info: MediaInfo, settings: ExportSettings, color: [String] = []) -> [String] {
        (info.isHDR && settings.toneMapHDR ? [toneMapChain] : []) + color
    }

    /// The filter that obscures one already-cropped region.
    private static func obscureFilter(style: BlurStyle, strength: Double, size: CGSize) -> String {
        switch style {
        case .blur:
            return "gblur=sigma=\(max(1, Int(strength.rounded())))"
        case .pixelate:
            // Downscale then nearest-neighbour back up: exact sizes are computed here so
            // ffmpeg never has to round a fractional block count.
            let block = max(2.0, strength / 2)
            let w = max(1, Int((size.width / block).rounded(.down)))
            let h = max(1, Int((size.height / block).rounded(.down)))
            return "scale=\(w):\(h),scale=\(Int(size.width)):\(Int(size.height)):flags=neighbor"
        case .black:
            return "drawbox=0:0:iw:ih:color=black:t=fill"
        }
    }

    /// Builds the video filter graph: obscured regions first (so their coordinates stay in
    /// full-frame space), then `tail` — the crop and zoom — then any whole-frame `effects`,
    /// the graphics' `move` aside, `delivery` (the scaling), the rendered graphics
    /// (`overlays`) and last the `captions`. Without any of the stages, everything simply
    /// runs in order, exactly as one chain always did.
    static func filterGraph(
        head: [String] = [],
        regions: [BlurBox],
        style: BlurStyle,
        strength: Double,
        tail: [String],
        effects: EffectStage? = nil,
        layout: EffectStage? = nil,
        delivery: [String] = [],
        move: EffectStage? = nil,
        overlays: EffectStage? = nil,
        captions: [String] = []
    ) -> FilterGraph? {
        enum Step { case filters([String]), stage(EffectStage, input: String, output: String) }
        var steps: [Step] = []
        if let effects { steps.append(.stage(effects, input: "fxin", output: "fxout")) }
        if let layout { steps.append(.stage(layout, input: "lyin", output: "lyout")) }
        if let move { steps.append(.stage(move, input: "mvin", output: "mvout")) }
        steps.append(.filters(delivery))
        if let overlays { steps.append(.stage(overlays, input: "gfin", output: "gfout")) }
        steps.append(.filters(captions))
        guard effects != nil || layout != nil || move != nil || overlays != nil else {
            return baseGraph(head: head, regions: regions, style: style, strength: strength, tail: tail + delivery + captions)
        }
        var parts: [String] = []
        var current: String
        if let base = baseGraph(head: head, regions: regions, style: style, strength: strength, tail: tail) {
            if base.isComplex, let label = base.outputLabel {
                parts.append(base.spec); current = label
            } else {
                parts.append("[0:v]\(base.spec)[fxpre]"); current = "fxpre"
            }
        } else { current = "0:v" }
        var pending: [String] = []
        for step in steps {
            switch step {
            case .filters(let filters):
                pending += filters
            case .stage(let stage, let input, let output):
                if !pending.isEmpty {
                    parts.append("[\(current)]" + pending.joined(separator: ",") + "[\(input)pre]")
                    current = "\(input)pre"; pending = []
                }
                parts += stage.parts.map { $0.replacingOccurrences(of: "[\(input)]", with: "[\(current)]") }
                current = output
            }
        }
        if pending.isEmpty {
            parts[parts.count - 1] = parts[parts.count - 1].replacingOccurrences(of: "[\(current)]", with: "[vfx]")
        } else {
            parts.append("[\(current)]" + pending.joined(separator: ",") + "[vfx]")
        }
        return FilterGraph(spec: parts.joined(separator: ";"), isComplex: true, outputLabel: "vfx")
    }

    private static func baseGraph(
        head: [String], regions: [BlurBox], style: BlurStyle, strength: Double, tail: [String]
    ) -> FilterGraph? {
        guard !regions.isEmpty else {
            let chain = head + tail
            return chain.isEmpty
                ? nil
                : FilterGraph(spec: chain.joined(separator: ","), isComplex: false, outputLabel: nil)
        }

        // A solid fill needs no second copy of the frame — drawbox paints in place.
        if style == .black {
            let boxes = regions.map {
                "drawbox=\(Int($0.rect.minX)):\(Int($0.rect.minY)):\(Int($0.rect.width)):\(Int($0.rect.height)):color=black:t=fill"
                    + enable($0.spans)
            }
            return FilterGraph(spec: (head + boxes + tail).joined(separator: ","),
                               isComplex: false, outputLabel: nil)
        }

        // Split the frame, blur a copy of each region, and composite them back on top.
        var parts: [String] = []
        let taps = regions.indices.map { "t\($0)" }
        // The head runs once, before the split, so every copy of the frame shares it.
        let headChain = head.isEmpty ? "" : head.joined(separator: ",") + ","
        parts.append("[0:v]\(headChain)split=\(regions.count + 1)[base]"
                     + taps.map { "[\($0)]" }.joined())

        for (index, box) in regions.enumerated() {
            let region = box.rect
            let crop = "crop=\(Int(region.width)):\(Int(region.height)):\(Int(region.minX)):\(Int(region.minY))"
            let obscure = obscureFilter(style: style, strength: strength, size: region.size)
            parts.append("[t\(index)]\(crop),\(obscure)[b\(index)]")
        }

        var current = "base"
        for (index, box) in regions.enumerated() {
            let isLast = index == regions.count - 1
            let label = isLast ? (tail.isEmpty ? "vout" : "ov") : "o\(index)"
            parts.append("[\(current)][b\(index)]overlay=\(Int(box.rect.minX)):\(Int(box.rect.minY))\(enable(box.spans))[\(label)]")
            current = label
        }

        if !tail.isEmpty {
            parts.append("[\(current)]" + tail.joined(separator: ",") + "[vout]")
        }

        return FilterGraph(spec: parts.joined(separator: ";"), isComplex: true, outputLabel: "vout")
    }

    /// The timeline option that limits a filter to `spans` of the graph's time (edited
    /// seconds); nothing when it is on all the time.
    static func enable(_ spans: [ClosedRange<Double>]?) -> String {
        guard let spans else { return "" }
        guard !spans.isEmpty else { return ":enable=0" }
        return ":enable='" + spans.map { "between(t,\(num($0.lowerBound)),\(num($0.upperBound)))" }.joined(separator: "+") + "'"
    }

    // MARK: - Zoom

    static func num(_ value: Double) -> String { String(format: "%.4f", value) }

    /// 0 before the shot, eased up to 1 across the ease-in, 1 through the hold, eased back
    /// down, 0 after. Smoothstep (3u² − 2u³) so the motion starts and stops gently.
    private static func rampExpression(_ shot: ZoomShot) -> String {
        let ease = ZoomShot.ease
        let t0 = shot.start
        let t1 = t0 + ease
        let t2 = t1 + shot.hold
        let t3 = t2 + ease
        // Times in brackets: a Short's zoom that began before the Short has a start below 0.
        let up = "(3*pow((in_time-(\(num(t0))))/\(num(ease)),2)-2*pow((in_time-(\(num(t0))))/\(num(ease)),3))"
        let down = "(3*pow(((\(num(t3)))-in_time)/\(num(ease)),2)-2*pow(((\(num(t3)))-in_time)/\(num(ease)),3))"
        return "if(lt(in_time,\(num(t0))),0,"
            + "if(lt(in_time,\(num(t1))),\(up),"
            + "if(lt(in_time,\(num(t2))),1,"
            + "if(lt(in_time,\(num(t3))),\(down),0))))"
    }

    /// Animated push-in built as a single zoompan filter.
    ///
    /// `frame` is the size *after* cropping and `cropOrigin` its offset, since shot targets
    /// are stored against the full frame. Output size stays equal to the input size so the
    /// window maths cannot be thrown off by a simultaneous rescale — the size limit is a
    /// separate scale step afterwards.
    static func zoomFilter(
        shots: [ZoomShot],
        frame: CGSize,
        cropOrigin: CGPoint,
        fpsExpression: String,
        output: CGSize? = nil
    ) -> String? {
        let active = shots.filter { $0.level > 1 && $0.hold >= 0 }
        guard !active.isEmpty, frame.width > 0, frame.height > 0 else { return nil }

        var zoomTerms = ["1"]
        var centreX = [num(frame.width / 2)]
        var centreY = [num(frame.height / 2)]

        for shot in active.sorted(by: { $0.start < $1.start }) {
            let ramp = rampExpression(shot)
            // Targets are stored in full-frame coordinates; convert to the cropped frame.
            let targetX = shot.target.x - cropOrigin.x
            let targetY = shot.target.y - cropOrigin.y
            zoomTerms.append("(\(num(shot.level - 1)))*(\(ramp))")
            centreX.append("(\(num(targetX - frame.width / 2)))*(\(ramp))")
            centreY.append("(\(num(targetY - frame.height / 2)))*(\(ramp))")
        }

        // Shots never overlap, so summing the ramps leaves exactly one active at a time.
        let z = zoomTerms.joined(separator: "+")
        let x = "max(0,min((\(centreX.joined(separator: "+")))-iw/(2*zoom),iw-iw/zoom))"
        let y = "max(0,min((\(centreY.joined(separator: "+")))-ih/(2*zoom),ih-ih/zoom))"

        let size = output ?? frame
        return "zoompan=z='\(z)':x='\(x)':y='\(y)':d=1"
            + ":s=\(Int(size.width))x\(Int(size.height)):fps=\(fpsExpression)"
    }

    // MARK: - Subtitles

    /// Subtitle files the `subtitles` filter can burn in as they are.
    static let subtitleExtensions = ["srt", "vtt", "ass", "ssa"]

    private static let safeNameCharacters = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    private static let safeExtensionCharacters = Set("abcdefghijklmnopqrstuvwxyz")

    /// A filter-safe path for a subtitle file.
    ///
    /// `subtitles=` takes its filename as a filter argument, and the parsers between here
    /// and libass treat `:` as an option separator, `,` and `;` as graph separators, and
    /// `'` and `\\` as quoting — every one of which is a legal character in a macOS
    /// filename. Escaping three parser levels by hand is a bug waiting to happen, so the
    /// file is copied to a name built only from characters none of them care about.
    ///
    /// The name is derived from the source path rather than random, so the command shown
    /// in the sidebar is the one that actually runs — the same reason `paletteURL` is.
    static func stagedSubtitlesURL(for url: URL) -> URL {
        // FNV-1a over the full path. Swift's own hashValue is seeded per process, so it
        // would give a different name every launch and let two different files collide
        // across runs; this does not.
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        for byte in url.path.utf8 {
            hash = (hash ^ UInt64(byte)) &* 0x0000_0100_0000_01B3
        }

        let stem = String(url.deletingPathExtension().lastPathComponent
            .filter { safeNameCharacters.contains($0) }
            .prefix(40))
        let ext = url.pathExtension.lowercased().filter { safeExtensionCharacters.contains($0) }

        var name = "yamvideo-subs-" + String(hash, radix: 16)
        if !stem.isEmpty { name += "-" + stem }
        return URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent(name)
            .appendingPathExtension(ext.isEmpty ? "srt" : ext)
    }

    /// Copies a subtitle file to its staged path, skipping the copy when it is current.
    ///
    /// The staged copy is deliberately not deleted afterwards: it is a few kilobytes, the
    /// preview re-reads it on every refresh, and the temporary directory is the system's
    /// to reclaim. The GIF palette is deleted because it is large and rebuilt every time.
    @discardableResult
    static func stageSubtitles(_ url: URL) throws -> URL {
        let manager = FileManager.default
        guard manager.fileExists(atPath: url.path) else {
            throw FFmpegError(message: "The subtitle file \(url.lastPathComponent) is no longer there. "
                + "Choose it again, or clear it in the Subtitles section.")
        }

        let staged = stagedSubtitlesURL(for: url)
        let modified = { (candidate: URL) -> Date? in
            try? candidate.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        }
        if let source = modified(url), let copy = modified(staged), copy >= source {
            return staged
        }

        try? manager.removeItem(at: staged)
        do {
            try manager.copyItem(at: url, to: staged)
        } catch {
            throw FFmpegError(message: "Could not read \(url.lastPathComponent): \(error.localizedDescription)")
        }
        return staged
    }

    /// The burn-in step, given an already-staged file.
    ///
    /// `force_style` is quoted because its fields are comma-separated, and an unquoted
    /// comma ends the filter rather than the style. The filename needs no quoting because
    /// staging already removed everything that would have needed it.
    static func subtitlesFilter(staged: URL, forceStyle: String) -> String {
        "subtitles=\(staged.path):force_style='\(forceStyle)'"
    }

    // MARK: - Export

    /// Everything applied after the blur regions: `geometry` (crop, frame rate, zoom),
    /// which whole-frame effects and the move aside follow; `delivery`, the downscale,
    /// which the rendered graphics follow; and `captions`, last of all. `rate` and
    /// `rateExpression` are the frame rate from the geometry on.
    private static func videoStages(
        info: MediaInfo,
        crop cropRect: CGRect,
        zoomShots: [ZoomShot],
        settings: ExportSettings,
        subtitles: URL? = nil,
        segments: [TimelineSegment]? = nil,
        canvas: CGSize? = nil,
        captionsASS: URL? = nil,
        stacked: Bool = false
    ) -> (geometry: [String], delivery: [String], captions: [String], rate: Double, rateExpression: String) {
        var tail: [String] = []

        if cropRect.integral != info.fullFrame.integral {
            tail.append("crop=\(Int(cropRect.width)):\(Int(cropRect.height)):\(Int(cropRect.minX)):\(Int(cropRect.minY))")
        }

        // Feed zoompan frames at its declared output rate. This preserves timing for
        // speed edits and avoids an EOF timestamp bug when fps follows zoompan.
        let animationRate = settings.format.isAnimation ? settings.frameRate.value : nil
        let outputRate = animationRate.map { min($0, info.fps) } ?? info.fps
        let outputExpression = outputRate < info.fps ? String(format: "%.8g", outputRate) : info.fpsExpression
        if !zoomShots.isEmpty || outputRate < info.fps { tail.append("fps=\(outputExpression)") }
        if let zoom = zoomFilter(shots: zoomShots, frame: cropRect.size,
                                 cropOrigin: cropRect.origin, fpsExpression: outputExpression) {
            tail.append(zoom)
        }

        var delivery: [String] = []
        if let canvas {
            // A Short is always delivered at its canvas size, whatever the size limit says.
            // Square pixels: a window a pixel off 9:16 would otherwise carry its own aspect.
            // With the screen on top, the layout stage draws the canvas itself.
            if !stacked, cropRect.size != canvas { delivery.append("scale=\(Int(canvas.width)):\(Int(canvas.height)):flags=lanczos,setsar=1") }
        } else if let scaled = scaledSize(for: cropRect.size, limit: settings.sizeLimit) {
            delivery.append("scale=\(Int(scaled.width)):\(Int(scaled.height)):flags=lanczos")
        }

        // Subtitles are burned last, on purpose. Ahead of the scale the text would be
        // resampled along with the picture; ahead of the zoom it would be magnified with
        // it; ahead of the blur areas it could be obscured by one; ahead of the graphics
        // a card could cover them. They are timed on the edited recording.
        var captions: [String] = []
        if let captionsASS {
            // Laid out by the app on the frame's own pixel grid (a Short's captions): sizes,
            // places and line breaks are all in the file.
            captions.append("subtitles=\(captionsASS.path)")
        } else if let subtitles {
            captions.append(subtitlesFilter(staged: burnedCaptions(subtitles, segments: segments),
                                            forceStyle: settings.subtitleForceStyle))
        }
        return (tail, delivery, captions, outputRate, outputExpression)
    }

    /// What a recording's graphics add to an export: the move aside, and the units to draw
    /// and lay over the picture. Empty when there are none or they are switched off.
    struct GraphicsPlan {
        var move: EffectStage?
        var jobs: [GraphicsRender.Job] = []
        var overlayFrame = CGSize.zero
        var matrix = "bt709"
        var tags = FrameTags.rec709

        func overlays(firstInput: Int) -> EffectStage? {
            graphicsStage(jobs, frame: overlayFrame, firstInput: firstInput, matrix: matrix, tags: tags)
        }
    }

    /// A Short's picture wider than 9:16 is zoomed out: it is drawn at the top of its
    /// taller stage (`zoomStage`) before the move aside, which then works on the stage.
    static func graphicsPlan(_ graphics: GraphicsTrack?, info: MediaInfo, crop cropRect: CGRect, segments: [TimelineSegment]?,
                             settings: ExportSettings, converted: Bool, canvas: CGSize? = nil) -> GraphicsPlan {
        let stage = canvas == nil ? nil : ShortFormat.stage(for: cropRect.size)
        let drawn = graphics.map { !$0.items.isEmpty } == true
        guard drawn || stage != nil || graphics?.style.recordingFrame != nil else { return GraphicsPlan() }
        let stages = videoStages(info: info, crop: cropRect, zoomShots: [], settings: settings)
        let duration = segments.map { ClipTimeline(segments: $0).duration } ?? info.duration
        let tags = FrameTags(info: info, converted: converted)
        let zoom = stage.map {
            zoomStage(picture: cropRect.size, stage: $0, fps: stages.rate, fpsExpression: stages.rateExpression, duration: duration, tags: tags)
        }
        guard let graphics, drawn || graphics.style.recordingFrame != nil else { return GraphicsPlan(move: zoom.map { EffectStage(parts: $0.parts + ["[zoout]null[mvout]"]) }) }
        let output = canvas ?? scaledSize(for: cropRect.size, limit: settings.sizeLimit) ?? cropRect.size
        let move = GraphicsMotion(graphics).flatMap {
            try? moveStage($0, frame: stage ?? cropRect.size, fps: stages.rate, fpsExpression: stages.rateExpression,
                           duration: duration, tags: tags)
        }
        let staged: EffectStage? = {
            guard let zoom else { return move }
            guard let move else { return EffectStage(parts: zoom.parts + ["[zoout]null[mvout]"]) }
            return EffectStage(parts: zoom.parts + move.parts.map { $0.replacingOccurrences(of: "[mvin]", with: "[zoout]") })
        }()
        return GraphicsPlan(
            move: staged,
            jobs: GraphicsRender.jobs(for: graphics, fps: stages.rateExpression, outputWidth: output.width),
            overlayFrame: output, matrix: converted ? "bt709" : info.yuvMatrix, tags: tags)
    }

    // MARK: - Whole-frame effects

    /// The whole-frame blur stage: graph parts reading `[fxin]` and writing `[fxout]`.
    struct EffectStage {
        let parts: [String]
    }

    /// Blurs and mixes in float RGB from the frames' own matrix and range, back to 10-bit
    /// BT.709, as Core Image does in the preview: no subsampled chroma blurred twice as
    /// far, and the same encoded values blurred in both renderers.
    ///
    /// The mix changes once per frame, not per pixel, so it is not an expression: an
    /// `all_expr` blend runs ffmpeg's interpreter for every sample and took 73 s for six
    /// seconds of 1080p. Instead `sendcmd` sets each frame's opacity, computed here with
    /// `VideoBlurEffect.weight`, the same function the preview uses. Each command is timed
    /// half a frame early, so rounding can never land it on the neighbouring frame.
    /// `name` keeps filter instances unique when several recordings share one graph.
    static func effectStage(_ effects: [VideoBlurEffect], frame: CGSize, fps: Double, matrix: String,
                            fullRange: Bool, name: String = "fx") throws -> EffectStage? {
        let visible = effects.filter(\.isVisible)
        guard !visible.isEmpty else { return nil }
        let rate = max(1, fps)
        var commands: [String] = []
        var parts: [String] = []
        for (index, effect) in visible.enumerated() {
            let target = "blend@\(name)\(index)"
            let gate = "enable='gte(t,\(num(effect.start)))*lt(t,\(num(effect.end)))'"
            parts.append("[fx\(index)]split=2[fx\(index)a][fx\(index)b]")
            parts.append("[fx\(index)b]gblur=sigma=\(num(effect.sigma(for: frame))):steps=3:\(gate)[fx\(index)c]")
            // Normal mode shows the first input at `all_opacity`: the original at 1 - weight.
            parts.append("[fx\(index)a][fx\(index)c]\(target)=all_mode=normal:all_opacity=1:\(gate)[fx\(index + 1)]")
            let first = Int((effect.start * rate).rounded(.down)), last = Int((effect.end * rate).rounded(.up))
            for frame in first...last {
                let opacity = 1 - effect.weight(at: Double(frame) / rate)
                commands.append(String(format: "%.6f %@ all_opacity %.6f;", max(0, (Double(frame) - 0.5) / rate), target, opacity))
            }
        }
        let script = Data((commands.joined(separator: "\n") + "\n").utf8)
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("YamVideo-effects", isDirectory: true)
        let file = folder.appendingPathComponent("\(ColorCube.sha256(script)).cmd")
        if (try? Data(contentsOf: file)) != script {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try script.write(to: file, options: .atomic)
        }
        parts.insert("[fxin]scale=in_color_matrix=\(matrix):in_range=\(fullRange ? "pc" : "tv"):out_range=pc"
                     + ":flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=gbrpf32le,sendcmd=f='\(file.path)'[fx0]", at: 0)
        parts.append("[fx\(visible.count)]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p10le[fxout]")
        return EffectStage(parts: parts)
    }

    /// Why a recording's effects cannot be exported as asked, if they cannot. The effect
    /// stage writes Rec.709; HDR kept as HDR would come out blurred and mislabelled.
    static func effectProblem(_ effects: [VideoBlurEffect], info: MediaInfo, settings: ExportSettings) -> String? {
        guard effects.contains(where: \.isVisible), info.isHDR, !settings.toneMapHDR else { return nil }
        return "Whole-frame effects work on standard colour. Turn on Convert HDR to SDR to export this \(info.hdrLabel ?? "HDR") recording with its effects."
    }

    /// The effect stage for one recording's export: frames reach it at the cropped size,
    /// in BT.709 limited range once anything converted them, otherwise as recorded.
    static func effectStage(_ effects: [VideoBlurEffect], info: MediaInfo, crop: CGRect, converted: Bool,
                            fps: Double? = nil, name: String = "fx") -> EffectStage? {
        try? effectStage(effects, frame: crop.size, fps: fps ?? info.fps,
                         matrix: converted ? "bt709" : info.yuvMatrix, fullRange: converted ? false : info.isFullRange, name: name)
    }

    /// Wraps `graph` in the input/output maps ffmpeg needs, honouring whether it turned out
    /// simple enough for `-vf`.
    private static func mapped(_ graph: FilterGraph?, audio: Bool, audioLabel: String = "0:a:0") -> [String] {
        guard let graph else { return [] }
        if graph.isComplex, let label = graph.outputLabel {
            // Explicit maps: -filter_complex disables ffmpeg's automatic stream selection.
            var args = ["-filter_complex", graph.spec, "-map", "[\(label)]"]
            if audio { args += ["-map", audioLabel] }
            return args
        }
        return ["-vf", graph.spec]
    }

    /// Assemble source ranges first so zoom times describe the edited timeline. Audio
    /// is cut with the exact same ranges, with silence padding for a short source track.
    ///
    /// With a `screen` (its stream on the speaker's frame grid, `ScreenLayer`), the screen
    /// rides under the speaker through the cuts, stacked in one frame, so both lose exactly
    /// the same frames; after the concat they part again and the screen goes on as `[scrv]`.
    static func editedFilterGraph(
        head: [String] = [],
        segments: [TimelineSegment]?, audio: Bool,
        regions: [BlurBox], style: BlurStyle, strength: Double, tail: [String], fpsExpression: String = "30",
        effects effectStage: EffectStage? = nil, screen: ScreenLayer? = nil, delivery: [String] = [],
        move: EffectStage? = nil, overlays: EffectStage? = nil, captions: [String] = []
    ) -> FilterGraph? {
        // With segments the head runs after the concat rather than before the split: tone
        // mapping is per-frame, so the result is identical and fewer frames pass through it.
        let effects = filterGraph(head: head, regions: regions, style: style, strength: strength, tail: tail,
                                  effects: effectStage, layout: screen?.stage, delivery: delivery, move: move, overlays: overlays, captions: captions)
        guard let segments, !segments.isEmpty else {
            guard let screen, let effects else { return effects }
            return FilterGraph(spec: (screen.head + ["[scrh]null[scrv]", effects.spec]).joined(separator: ";"), isComplex: true, outputLabel: effects.outputLabel)
        }
        var parts: [String] = []
        let count = segments.count
        if let screen {
            // One frame as wide as the wider of the two: a zoomed screen's stream can be wider
            // than the speaker.
            let width = max(Int(screen.sourceSize.width), Int(screen.size.width))
            let widen = width > Int(screen.sourceSize.width) ? ",pad=\(width):\(Int(screen.sourceSize.height)):0:0" : ""
            parts += screen.head
            parts.append("[0:v]format=yuv420p10le,setsar=1\(widen)[stks]")
            parts.append("[scrh]format=yuv420p10le,setsar=1,pad=\(width):\(Int(screen.size.height)):0:0[stkc]")
            parts.append("[stks][stkc]vstack=inputs=2:shortest=1,split=\(count)" + segments.indices.map { "[sv\($0)]" }.joined())
        } else {
            parts.append("[0:v]split=\(count)" + segments.indices.map { "[sv\($0)]" }.joined())
        }
        if audio {
            parts.append("[0:a:0]aresample=async=1:first_pts=0,apad,asplit=\(count)" + segments.indices.map { "[sa\($0)]" }.joined())
        }
        let cuts = sectionCuts(segments, fpsExpression: fpsExpression)
        let hasSpeedEdits = segments.contains { $0.speed != 1 }
        let rate = parseRate(fpsExpression) ?? 30
        for (i, segment) in segments.enumerated() {
            let cut = cuts[i]
            let frames = cut.frames, outputDuration = cut.outputDuration
            guard hasSpeedEdits else {
                // Each section is exactly its frames long, in picture and in sound: from its
                // first frame, `frames` frames, and the audio from that frame for as long.
                // Cut by time, the picture was rounded to whole frames and the sound was
                // not, so each cut left a gap of part of a frame in the picture; a layout
                // stage times frames by their number, and 152 cuts put the picture 0.3 s
                // ahead of the sound.
                parts.append("[sv\(i)]trim=start=\(num(max(0, cut.from - 0.25 / rate))),setpts=PTS-STARTPTS,"
                             + "tpad=stop_mode=clone:stop_duration=\(num(outputDuration + 1 / rate)),trim=end_frame=\(frames)[tv\(i)]")
                if audio { parts.append(sectionAudio(i, segments, cut, speedEdits: false)) }
                continue
            }
            let retime = "setpts=(PTS-STARTPTS)/\(num(segment.speed)),fps=\(fpsExpression),tpad=stop_mode=clone:stop_duration=\(num(outputDuration + 1 / rate)),trim=end_frame=\(frames),setpts=PTS-STARTPTS"
            parts.append("[sv\(i)]trim=start=\(num(segment.start)):end=\(num(segment.end)),\(retime)[tv\(i)]")
            if audio { parts.append(sectionAudio(i, segments, cut, speedEdits: true)) }
        }
        let inputs = segments.indices.map { audio ? "[tv\($0)][ta\($0)]" : "[tv\($0)]" }.joined()
        parts.append(inputs + "concat=n=\(count):v=1:a=\(audio ? 1 : 0)[\(screen == nil ? "timelinev" : "timelinestk")]" + (audio ? "[timelinea]" : ""))
        if let screen {
            let height = Int(screen.sourceSize.height)
            parts.append("[timelinestk]split=2[stka][stkb]")
            parts.append("[stka]crop=\(Int(screen.sourceSize.width)):\(height):0:0[timelinev]")
            parts.append("[stkb]crop=\(Int(screen.size.width)):\(Int(screen.size.height)):0:\(height)[scrv]")
        }
        let label: String
        if let effects {
            if effects.isComplex {
                parts.append(effects.spec.replacingOccurrences(of: "[0:v]", with: "[timelinev]"))
                label = effects.outputLabel!
            } else {
                parts.append("[timelinev]" + effects.spec + "[vout]")
                label = "vout"
            }
        } else { label = "timelinev" }
        return FilterGraph(spec: parts.joined(separator: ";"), isComplex: true, outputLabel: label)
    }

    /// Where each section's picture and sound start and how long they are, in whole frames:
    /// from its first frame, `frames` frames.
    struct SectionCut: Equatable {
        var frames: Int
        var outputDuration: Double
        /// The time of its first frame in the source.
        var from: Double
    }

    static func sectionCuts(_ segments: [TimelineSegment], fpsExpression: String) -> [SectionCut] {
        let rate = parseRate(fpsExpression) ?? 30
        var elapsed = 0.0
        var previousFrames = 0
        return segments.map { segment in
            // Round cumulative boundaries, not each duration independently. Otherwise
            // dozens of fractional-frame speed edits can accumulate noticeable drift.
            elapsed += segment.duration
            let endFrames = Int((elapsed * rate).rounded())
            let frames = max(1, endFrames - previousFrames)
            previousFrames += frames
            return SectionCut(frames: frames, outputDuration: Double(frames) / rate,
                              from: (segment.start * rate - 0.001).rounded(.up) / rate)
        }
    }

    /// One section's sound, `[sa{i}]` to `[ta{i}]`, with a short fade out and in where the
    /// sound is cut, so a joint never clicks.
    static func sectionAudio(_ i: Int, _ segments: [TimelineSegment], _ cut: SectionCut, speedEdits: Bool) -> String {
        let duration = cut.outputDuration
        var fades = ""
        if ClipTimeline.cut(before: i, in: segments) {
            fades += ",afade=t=in:d=\(num(min(segments[i].audioFade ?? ClipTimeline.jointFade, duration / 4, segments[i - 1].duration / 4)))"
        }
        if ClipTimeline.cut(before: i + 1, in: segments) {
            let fade = min(segments[i + 1].audioFade ?? ClipTimeline.jointFade, duration / 4, segments[i + 1].duration / 4)
            fades += ",afade=t=out:st=\(num(max(0, duration - fade))):d=\(num(fade))"
        }
        let segment = segments[i]
        guard speedEdits else {
            return "[sa\(i)]atrim=start=\(String(format: "%.6f", cut.from)):duration=\(String(format: "%.8f", duration)),asetpts=PTS-STARTPTS"
                + fades + "[ta\(i)]"
        }
        let tempo = "," + tempoFilters(segment.speed) + ",apad,atrim=duration=\(String(format: "%.8f", duration)),asetpts=PTS-STARTPTS"
        return "[sa\(i)]atrim=start=\(num(segment.start)):end=\(num(segment.end)),asetpts=PTS-STARTPTS\(tempo)" + fades + "[ta\(i)]"
    }

    /// The sound of the edited timeline alone, cut as the export cuts it, to `[timelinea]`.
    static func timelineAudioGraph(segments: [TimelineSegment], fpsExpression: String) -> [String] {
        let cuts = sectionCuts(segments, fpsExpression: fpsExpression)
        let speedEdits = segments.contains { $0.speed != 1 }
        var parts = ["[0:a:0]aresample=async=1:first_pts=0,apad,asplit=\(segments.count)" + segments.indices.map { "[sa\($0)]" }.joined()]
        parts += segments.indices.map { sectionAudio($0, segments, cuts[$0], speedEdits: speedEdits) }
        parts.append(segments.indices.map { "[ta\($0)]" }.joined() + "concat=n=\(segments.count):v=0:a=1[timelinea]")
        return parts
    }

    static func tempoFilters(_ speed: Double) -> String {
        var rate = speed, filters: [String] = []
        while rate > 2 { filters.append("atempo=2"); rate /= 2 }
        while rate < 0.5 { filters.append("atempo=0.5"); rate /= 0.5 }
        filters.append("atempo=\(num(rate))")
        return filters.joined(separator: ",")
    }

    /// Builds the ffmpeg argument list. Exposed so the UI can show the exact command.
    ///
    /// `palette` is the GIF second pass: the frames are mapped through the palette PNG
    /// written by `paletteArguments` instead of ffmpeg picking colours frame by frame.
    static func exportArguments(
        input: URL,
        output: URL,
        info: MediaInfo,
        crop: CGRect,
        regions: [BlurBox] = [],
        zoomShots: [ZoomShot] = [],
        segments: [TimelineSegment]? = nil,
        settings: ExportSettings,
        subtitles: URL? = nil,
        palette: URL? = nil,
        loudness: LoudnessMeasurement? = nil,
        color: [String] = [],
        tagRec709: Bool = false,
        effects: [VideoBlurEffect] = [],
        graphics: GraphicsTrack? = nil,
        canvas: CGSize? = nil,
        captionsASS: URL? = nil,
        screen: ScreenTrack? = nil,
        stack: CGRect? = nil,
        music: MusicMix? = nil
    ) -> [String] {
        let cropRect = crop.evenClamped(in: info.fullFrame)
        let withSound = info.hasAudio && settings.audio != .none && !settings.format.isAnimation
        let music = withSound ? music.flatMap { $0.isEmpty ? nil : $0 } : nil
        // The music mixes with the cut voice, so a recording with music always goes through
        // the cut graph, as one section when it has no cuts.
        let segments = segments ?? (music == nil ? nil : [TimelineSegment(start: 0, end: info.duration)])
        let head = videoHead(info: info, settings: settings, color: color)
        let stacked = canvas != nil && stack != nil && screen != nil
        let stages = videoStages(info: info, crop: cropRect, zoomShots: zoomShots,
                                 settings: settings, subtitles: subtitles, segments: segments, canvas: canvas, captionsASS: captionsASS,
                                 stacked: stacked)
        let effectStage = effectStage(effects, info: info, crop: cropRect, converted: !head.isEmpty, fps: stages.rate)
        // The screen recording comes after the palette, so the palette stays input 1.
        let screenInput = palette == nil ? 1 : 2
        let layer = canvas != nil && !stacked ? nil : screen.map {
            screenLayer($0, info: info, crop: cropRect, segments: segments, rate: stages.rate, rateExpression: stages.rateExpression,
                        input: screenInput, tags: FrameTags(info: info, converted: !head.isEmpty || effectStage != nil),
                        endScreen: graphics?.endScreen?.start, stack: stacked ? stack : nil)
        }
        let drawn = graphicsPlan(graphics, info: info, crop: stacked ? CGRect(origin: .zero, size: canvas!) : cropRect, segments: segments, settings: settings,
                                 converted: !head.isEmpty || effectStage != nil || layer != nil, canvas: canvas)

        var args = ["-hide_banner", "-nostdin", "-y", "-i", input.path]
        if let palette { args += ["-i", palette.path] }
        if let screen, let layer { args += layer.input(screen.url) }
        // The graphics come after the palette and the screen, and the music after them.
        args += graphicsInputs(drawn.jobs)
        let musicInput = args.filter { $0 == "-i" }.count
        if let music { args += musicInputs(music) }

        var graph = editedFilterGraph(
            head: head,
            segments: segments, audio: info.hasAudio && settings.audio != .none && !settings.format.isAnimation,
            regions: regions.map { $0.clamped(in: info.fullFrame) },
            style: settings.blurStyle,
            strength: settings.blurStrength,
            tail: stages.geometry, fpsExpression: info.fpsExpression,
            effects: effectStage, screen: layer, delivery: stages.delivery,
            move: drawn.move, overlays: drawn.overlays(firstInput: screenInput + (layer == nil ? 0 : 1)), captions: stages.captions
        )

        var loudnessFilter: String?
        if settings.format == .mp4, settings.audio == .normalised, info.hasAudio {
            loudnessFilter = "loudnorm=\(Loudness.filterTargets)" + (loudness.map { ":" + $0.filterArguments } ?? "")
        }
        // Cut audio leaves -filter_complex as [timelinea], and ffmpeg refuses -af on a
        // stream that a complex graph feeds. The loudness filter joins the graph instead.
        var audioLabel = segments == nil ? "0:a:0" : "[timelinea]"
        if let music, var edited = graph, edited.isComplex, edited.spec.contains("[timelinea]") {
            edited.spec += ";" + musicGraph(music, firstInput: musicInput, voice: "timelinea", output: "mixa").joined(separator: ";")
            graph = edited
            audioLabel = "[mixa]"
        }
        if let filter = loudnessFilter, var edited = graph, edited.isComplex, edited.spec.contains(audioLabel) {
            edited.spec += ";\(audioLabel)\(filter)[normala]"
            graph = edited
            audioLabel = "[normala]"
            loudnessFilter = nil
        }

        if palette != nil {
            // diff_mode=rectangle leaves untouched areas of the frame alone, which is
            // what makes a screen-recording GIF compress at all.
            let use = "paletteuse=dither=\(settings.gifDither.filterValue):diff_mode=rectangle"
            let spec: String
            if let graph, graph.isComplex, let label = graph.outputLabel {
                spec = "\(graph.spec);[\(label)][1:v]\(use)[gif]"
            } else if let graph {
                spec = "[0:v]\(graph.spec)[pre];[pre][1:v]\(use)[gif]"
            } else {
                spec = "[0:v][1:v]\(use)[gif]"
            }
            args += ["-filter_complex", spec, "-map", "[gif]"]
        } else {
            args += mapped(graph, audio: info.hasAudio && settings.audio != .none
                           && !settings.format.isAnimation, audioLabel: audioLabel)
        }

        switch settings.format {
        case .mp4:
            switch settings.encoder {
            case .x264:
                args += ["-c:v", "libx264", "-crf", String(settings.crf), "-preset", settings.preset]
            case .h264VT:
                args += ["-c:v", "h264_videotoolbox", "-q:v", String(settings.vtQuality)]
            case .hevcVT:
                args += ["-c:v", "hevc_videotoolbox", "-q:v", String(settings.vtQuality), "-tag:v", "hvc1"]
            }
            args += ["-pix_fmt", "yuv420p"]

            // The frames are Rec.709 now. Saying so matters: without these the muxer
            // copies the source's HDR tags onto SDR pixels and players stretch them back,
            // and a D-Log M file's own tags no longer describe the corrected picture.
            if !head.isEmpty || tagRec709 || effectStage != nil || layer != nil {
                args += ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]
            }

            switch settings.audio {
            case .aac:
                if info.hasAudio { args += ["-c:a", "aac", "-b:a", "192k"] } else { args += ["-an"] }
            case .normalised:
                if info.hasAudio {
                    // Nil here when the filter already sits in the cut graph above.
                    if let loudnessFilter { args += ["-af", loudnessFilter] }
                    // loudnorm resamples to 192 kHz internally and will happily hand that
                    // rate to the encoder, so the output rate is pinned back explicitly.
                    args += ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
                } else {
                    args += ["-an"]
                }
            case .copy:
                if info.hasAudio { args += segments == nil ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "192k"] } else { args += ["-an"] }
            case .none:
                args += ["-an"]
            }

            args += ["-movflags", "+faststart", "-map_metadata", "0"]

        case .gif:
            // The gif encoder comes from the extension; -loop is a muxer option.
            args += ["-an"]

        case .webp:
            // compression_level is libwebp's "method": 6 is the most effort it will spend
            // looking for a smaller file, which is the whole point of choosing WebP.
            args += ["-c:v", "libwebp", "-compression_level", "6",
                     "-quality", String(settings.webpQuality), "-an"]
            if settings.webpLossless {
                // Lossless works in RGB; handing it yuv420p would throw away the colour
                // detail first and then store the result exactly.
                args += ["-lossless", "1", "-pix_fmt", "bgra"]
            } else {
                args += ["-lossless", "0", "-pix_fmt", "yuv420p"]
            }
        }

        if let loop = settings.format.loopValue(forever: settings.loopForever) {
            args += ["-loop", loop]
        }

        args += ["-progress", "pipe:1", "-nostats"]
        args.append(output.path)
        return args
    }

    /// GIF first pass: study the whole clip and write one palette for it.
    ///
    /// Doing this in a single graph (`split` → `palettegen` → `paletteuse`) also works, but
    /// palettegen has to see every frame before paletteuse can emit one, so ffmpeg buffers
    /// the entire clip in memory. Two passes cost a decode and stay flat.
    static func paletteArguments(
        input: URL,
        palette: URL,
        info: MediaInfo,
        crop: CGRect,
        regions: [BlurBox] = [],
        zoomShots: [ZoomShot] = [],
        segments: [TimelineSegment]? = nil,
        settings: ExportSettings,
        subtitles: URL? = nil,
        color: [String] = [],
        effects: [VideoBlurEffect] = [],
        graphics: GraphicsTrack? = nil,
        canvas: CGSize? = nil,
        captionsASS: URL? = nil,
        screen: ScreenTrack? = nil,
        stack: CGRect? = nil
    ) -> [String] {
        let cropRect = crop.evenClamped(in: info.fullFrame)
        let head = videoHead(info: info, settings: settings, color: color)
        let stacked = canvas != nil && stack != nil && screen != nil
        // Both GIF passes must see exactly the same frames, captions, effects and graphics
        // included, or the palette is built for a picture the encode never renders.
        var stages = videoStages(info: info, crop: cropRect, zoomShots: zoomShots,
                                 settings: settings, subtitles: subtitles, segments: segments, canvas: canvas, captionsASS: captionsASS,
                                 stacked: stacked)
        // stats_mode=diff weights the palette towards whatever moves — the part anyone
        // actually looks at. A still background can afford to band a little.
        stages.captions.append("palettegen=max_colors=\(settings.gifColors.rawValue):stats_mode=diff")
        let effectStage = effectStage(effects, info: info, crop: cropRect, converted: !head.isEmpty, fps: stages.rate)
        let layer = canvas != nil && !stacked ? nil : screen.map {
            screenLayer($0, info: info, crop: cropRect, segments: segments, rate: stages.rate, rateExpression: stages.rateExpression,
                        input: 1, tags: FrameTags(info: info, converted: !head.isEmpty || effectStage != nil),
                        endScreen: graphics?.endScreen?.start, stack: stacked ? stack : nil)
        }
        let drawn = graphicsPlan(graphics, info: info, crop: stacked ? CGRect(origin: .zero, size: canvas!) : cropRect, segments: segments, settings: settings,
                                 converted: !head.isEmpty || effectStage != nil || layer != nil, canvas: canvas)

        var args = ["-hide_banner", "-nostdin", "-y", "-i", input.path]
        if let screen, let layer { args += layer.input(screen.url) }
        args += graphicsInputs(drawn.jobs)
        args += mapped(
            editedFilterGraph(
                head: head,
                segments: segments, audio: false,
                regions: regions.map { $0.clamped(in: info.fullFrame) },
                style: settings.blurStyle,
                strength: settings.blurStrength,
                tail: stages.geometry, fpsExpression: info.fpsExpression,
                effects: effectStage, screen: layer, delivery: stages.delivery,
                move: drawn.move, overlays: drawn.overlays(firstInput: layer == nil ? 1 : 2), captions: stages.captions
            ),
            audio: false
        )
        args += ["-an", "-progress", "pipe:1", "-nostats"]
        args.append(palette.path)
        return args
    }

    /// Whether this export needs a loudness analysis pass before the encode.
    static func needsLoudnessPass(info: MediaInfo, settings: ExportSettings) -> Bool {
        settings.format == .mp4 && settings.audio == .normalised && info.hasAudio
    }

    /// Loudness first pass: decode the audio, measure it, print the numbers, write nothing.
    ///
    /// One pass on its own would also "work", but `loudnorm` without measurements is a
    /// dynamic-range compressor — it moves quiet and loud parts relative to each other.
    /// Measuring first and feeding the numbers back makes the second pass a single gain
    /// change, which is what "normalise" ought to mean.
    static func loudnessArguments(input: URL) -> [String] {
        [
            "-hide_banner", "-nostdin", "-y", "-i", input.path,
            "-map", "0:a:0",
            "-af", "loudnorm=\(Loudness.filterTargets):print_format=json",
            "-vn", "-f", "null",
            "-progress", "pipe:1", "-nostats",
            "-",
        ]
    }

    /// Pulls the analysis pass's numbers out of ffmpeg's stderr.
    ///
    /// `loudnorm` prints a JSON object after everything else it has to say, so the last
    /// braces in the log are the measurement. Digitally silent audio measures as `-inf`,
    /// which ffmpeg will not accept back; that returns nil and the encode falls through to
    /// the unmeasured filter, which is harmless on silence.
    static func parseLoudness(_ stderr: String) -> LoudnessMeasurement? {
        guard let open = stderr.lastIndex(of: "{"),
              let close = stderr.lastIndex(of: "}"),
              open < close,
              let data = String(stderr[open...close]).data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data),
              let root = object as? [String: Any]
        else { return nil }

        func measured(_ key: String) -> String? {
            let text: String
            if let s = root[key] as? String { text = s }
            else if let d = root[key] as? Double { text = String(d) }
            else { return nil }
            // Reject -inf/nan rather than handing ffmpeg something it will reject louder.
            guard let value = Double(text), value.isFinite else { return nil }
            return text
        }

        guard let i = measured("input_i"), let tp = measured("input_tp"),
              let lra = measured("input_lra"), let thresh = measured("input_thresh"),
              let offset = measured("target_offset")
        else { return nil }

        return LoudnessMeasurement(inputI: i, inputTP: tp, inputLRA: lra,
                                   inputThresh: thresh, targetOffset: offset)
    }

    /// Where the GIF palette for `output` is staged. Derived from the output name rather
    /// than random, so the command shown in the sidebar is exactly the one that runs.
    static func paletteURL(for output: URL) -> URL {
        URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent("yamvideo-palette-" + output.deletingPathExtension().lastPathComponent)
            .appendingPathExtension("png")
    }

    /// Every ffmpeg invocation an export will make, in order. GIF needs two; everything
    /// else is a single command.
    static func exportCommands(
        input: URL,
        output: URL,
        info: MediaInfo,
        crop: CGRect,
        regions: [BlurBox] = [],
        zoomShots: [ZoomShot] = [],
        segments: [TimelineSegment]? = nil,
        settings: ExportSettings,
        subtitles: URL? = nil,
        color: [String] = [],
        effects: [VideoBlurEffect] = [],
        graphics: GraphicsTrack? = nil,
        canvas: CGSize? = nil,
        captionsASS: URL? = nil,
        screen: ScreenTrack? = nil,
        stack: CGRect? = nil,
        music: MusicMix? = nil
    ) -> [[String]] {
        let palette = settings.format == .gif ? paletteURL(for: output) : nil
        var commands: [[String]] = []
        if needsLoudnessPass(info: info, settings: settings) {
            if let music, !music.isEmpty {
                commands.append(loudnessArguments(input: input, segments: segments ?? [TimelineSegment(start: 0, end: info.duration)],
                                                  fpsExpression: info.fpsExpression, music: music))
            } else {
                commands.append(loudnessArguments(input: input))
            }
        }
        if let palette {
            commands.append(paletteArguments(input: input, palette: palette, info: info,
                                             crop: crop, regions: regions,
                                             zoomShots: zoomShots, segments: segments,
                                             settings: settings, subtitles: subtitles, color: color, effects: effects,
                                             graphics: graphics, canvas: canvas, captionsASS: captionsASS, screen: screen, stack: stack))
        }
        commands.append(exportArguments(input: input, output: output, info: info, crop: crop,
                                        regions: regions, zoomShots: zoomShots,
                                        segments: segments, settings: settings,
                                        subtitles: subtitles, palette: palette, color: color, effects: effects,
                                        graphics: graphics, canvas: canvas, captionsASS: captionsASS, screen: screen, stack: stack,
                                        music: music))
        return commands
    }

    /// A filter graph longer than this goes to a file. A screen layout's graph grows with
    /// each change of layout, and macOS limits a command's arguments to 1 MB in all.
    static let inlineGraphLimit = 120_000

    /// `args` with a long `-filter_complex` graph written to a file and read with
    /// `-/filter_complex` (ffmpeg 7 and later). The file is named by its contents, so the
    /// command is the same each time for the same graph.
    static func spilledGraph(_ args: [String]) throws -> [String] {
        let args = boundedScalerThreads(args)
        guard let index = args.firstIndex(of: "-filter_complex"), index + 1 < args.count,
              args[index + 1].utf8.count > inlineGraphLimit else { return args }
        let data = Data(args[index + 1].utf8)
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("YamVideo-graphs", isDirectory: true)
        let file = folder.appendingPathComponent("\(ColorCube.sha256(data)).txt")
        if (try? Data(contentsOf: file)) != data {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
        }
        var spilled = args
        spilled[index] = "-/filter_complex"
        spilled[index + 1] = file.path
        return spilled
    }

    /// `args` with a bound on the threads of its `-filter_complex` graph's scalers. A
    /// scaler starts about one thread per core and keeps them until ffmpeg ends. A graph
    /// with one chain per frame of a move has hundreds of scalers, and once the process
    /// reached macOS's limit of threads, new scalers could not start and ffmpeg dropped
    /// their frames without an error. So in a graph with more than `many` scalers, all but
    /// the first `keep` (the main chains, which see every frame) get one thread. A scaler
    /// that names its threads keeps them.
    static func boundedScalerThreads(_ args: [String], many: Int = 48, keep: Int = 16) -> [String] {
        guard let index = args.firstIndex(of: "-filter_complex"), index + 1 < args.count else { return args }
        var open = 0
        _ = rewritingScalers(args[index + 1]) { filter in
            if !filter.contains("threads=") { open += 1 }
            return filter
        }
        guard open > many else { return args }
        var bounded = args
        bounded[index + 1] = oneThreadScalers(args[index + 1], keep: keep)
        return bounded
    }

    /// `graph` with `threads=1` on each `scale` filter that names no threads, after the
    /// first `keep` of them.
    static func oneThreadScalers(_ graph: String, keep: Int = 0) -> String {
        var seen = 0
        return rewritingScalers(graph) { filter in
            guard !filter.contains("threads=") else { return filter }
            seen += 1
            guard seen > keep else { return filter }
            return filter + (filter.hasPrefix("scale=") ? ":threads=1" : "=threads=1")
        }
    }

    /// `graph` with each `scale` filter (its name and arguments) replaced by `transform`'s
    /// answer. Quoted text is skipped, so a comma inside quotes does not end a filter.
    static func rewritingScalers(_ graph: String, _ transform: (String) -> String) -> String {
        let characters = Array(graph)
        var out = ""
        out.reserveCapacity(characters.count + characters.count / 8)
        var index = 0, quoted = false, atFilterStart = true
        while index < characters.count {
            let character = characters[index]
            if !quoted, atFilterStart, character == "s", characters[index...].starts(with: Array("scale")) {
                let after = index + 5
                let next: Character? = after < characters.count ? characters[after] : nil
                if next == nil || next == "=" || next == "," || next == ";" || next == "[" {
                    // The filter's arguments end at the first unquoted , ; or [.
                    var end = after, inQuote = false
                    while end < characters.count {
                        let c = characters[end]
                        if c == "'" { inQuote.toggle() }
                        if !inQuote, c == "," || c == ";" || c == "[" { break }
                        end += 1
                    }
                    out += transform(String(characters[index..<end]))
                    index = end
                    atFilterStart = false
                    continue
                }
            }
            if character == "'" { quoted.toggle() }
            out.append(character)
            if !quoted { atFilterStart = character == "," || character == ";" || character == "]" }
            index += 1
        }
        return out
    }

    /// Seconds of video in `url` (its first video stream), or nil when ffprobe cannot say.
    static func videoDuration(_ url: URL) async -> Double? {
        guard let ffprobe = ffprobePath,
              let result = try? await Shell.run(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries",
                                                          "stream=duration:format=duration", "-of", "default=noprint_wrappers=1", url.path]),
              result.status == 0 else { return nil }
        let values = result.stdoutText.split(separator: "\n").compactMap { line -> Double? in
            guard let value = line.split(separator: "=").last else { return nil }
            return Double(value)
        }
        // The stream's own duration comes first; a format without one has only the file's.
        return values.first
    }

    /// Why a finished export is wrong, or nil: its video must last as long as the edit.
    /// ffmpeg can end with success after it dropped frames, so the file is checked.
    static func lengthProblem(video seconds: Double?, expected: Double) -> String? {
        guard let seconds, expected > 1 else { return nil }
        let missing = expected - seconds
        guard missing > max(0.5, expected * 0.01) else { return nil }
        return String(format: "The export stopped early: its video is %@ of %@. Export again; if it stops again, tell the developer.",
                      PublishInfo.timestamp(seconds), PublishInfo.timestamp(expected))
    }

    /// Output size after applying the long-side limit. Nil when no rescale is needed.
    static func scaledSize(for size: CGSize, limit: SizeLimit) -> CGSize? {
        guard limit != .original else { return nil }
        let target = CGFloat(limit.rawValue)
        let longSide = max(size.width, size.height)
        guard longSide > target else { return nil }
        let scale = target / longSide
        func even(_ v: CGFloat) -> CGFloat { max(2, (v * 0.5).rounded() * 2) }
        return CGSize(width: even(size.width * scale), height: even(size.height * scale))
    }

    static func export(
        input: URL,
        output: URL,
        info: MediaInfo,
        crop: CGRect,
        regions: [BlurBox] = [],
        zoomShots: [ZoomShot] = [],
        segments: [TimelineSegment]? = nil,
        settings: ExportSettings,
        subtitles: URL? = nil,
        color: ColorStage = .none,
        effects: [VideoBlurEffect] = [],
        graphics: GraphicsTrack? = nil,
        canvas: CGSize? = nil,
        captionsASS: URL? = nil,
        screen: ScreenTrack? = nil,
        stack: CGRect? = nil,
        music: MusicMix? = nil,
        drawGraphics: ((GraphicsRender.Job, _ page: URL, _ frames: URL) async throws -> Void)? = nil,
        onProgress: @escaping @Sendable (Double) -> Void
    ) async throws {
        guard let ffmpeg = ffmpegPath else {
            throw FFmpegError(message: "ffmpeg was not found.")
        }
        // An uncorrected file reported as a success is worse than no file.
        if let problem = color.problem { throw FFmpegError(message: problem) }
        if let problem = effectProblem(effects, info: info, settings: settings) { throw FFmpegError(message: problem) }
        if let problem = graphicsProblem(graphics, info: info, settings: settings) { throw FFmpegError(message: problem) }
        if canvas == nil || stack != nil, let problem = screenProblem(screen, info: info, settings: settings) { throw FFmpegError(message: problem) }
        let color = try ColorPipeline.ffmpegFilters(color, info: info, toneMapped: info.isHDR && settings.toneMapHDR)
        // Fail with something actionable instead of ffmpeg's "Unknown encoder 'libwebp'"
        // four passes into the error log.
        if settings.format == .webp, await !supportsWebP() {
            throw FFmpegError(message: "This copy of ffmpeg was built without libwebp, so it "
                + "cannot write WebP. Homebrew's plain ffmpeg is a slim build — install "
                + "ffmpeg-full (brew install ffmpeg-full) and relaunch, or export a GIF instead.")
        }
        // Silently skipping the tone map would write a file that is wrong in a way the
        // user cannot see until they open it somewhere else, so refuse instead.
        if info.isHDR, settings.toneMapHDR, await !supportsToneMapping() {
            throw FFmpegError(message: "This clip is \(info.hdrLabel ?? "HDR") and this copy of "
                + "ffmpeg has no zscale filter, so it cannot tone-map to SDR. Install "
                + "ffmpeg-full (brew install ffmpeg-full) and relaunch, or turn off "
                + "Convert HDR to SDR to export the source colours unchanged.")
        }
        // Fail here, before the first pass, rather than letting ffmpeg complain about a
        // filename halfway through an encode.
        if captionsASS != nil, await !supportsSubtitles() {
            throw FFmpegError(message: "This copy of ffmpeg was built without libass, so it cannot burn captions in. "
                + "Install ffmpeg-full (brew install ffmpeg-full) and relaunch, or set captions to upload only.")
        }
        if let captionsASS, !FileManager.default.fileExists(atPath: captionsASS.path) {
            throw FFmpegError(message: "The Short's captions could not be written.")
        }
        if let subtitles, captionsASS == nil {
            if await !supportsSubtitles() {
                throw FFmpegError(message: "This copy of ffmpeg was built without libass, so it "
                    + "cannot burn subtitles in. Install ffmpeg-full (brew install ffmpeg-full) "
                    + "and relaunch, or clear the subtitle file in the Subtitles section.")
            }
            try stageSubtitles(subtitles)
        }

        defer {
            if settings.format == .gif {
                try? FileManager.default.removeItem(at: paletteURL(for: output))
            }
        }

        // Written now, so a failure to stage the effect's commands is an error rather than
        // an export that quietly leaves the effect out.
        if effects.contains(where: \.isVisible) {
            _ = try effectStage(effects, frame: crop.evenClamped(in: info.fullFrame).size, fps: info.fps, matrix: info.yuvMatrix,
                                fullRange: info.isFullRange)
        }
        // Graphics not drawn yet are drawn first, each to its own cached frames, and take
        // the first 40 % of the progress; the passes below share the rest.
        var drawingShare = 0.0
        if let graphics, !graphics.items.isEmpty {
            let jobs = graphicsPlan(graphics, info: info, crop: crop.evenClamped(in: info.fullFrame), segments: segments,
                                    settings: settings, converted: true, canvas: canvas).jobs
            if jobs.contains(where: { !$0.isRendered }) {
                drawingShare = 0.4
                let draw: (GraphicsRender.Job, URL, URL) async throws -> Void
                if let drawGraphics {
                    draw = drawGraphics
                } else {
                    guard await HyperFrames.status() == .ready else { throw FFmpegError(message: HyperFrames.missingMessage) }
                    let node = try await HyperFrames.findNode().get()
                    draw = { job, page, frames in
                        try await HyperFrames.render(page: page, to: frames, fps: job.fps, scale: job.scale, node: node)
                    }
                }
                try await GraphicsRender.render(jobs, progress: { onProgress($0 * 0.4) }, draw: draw)
            }
            for job in jobs { try GraphicsRender.normalizeFrames(in: job.folder) }
            GraphicsRender.touchAndPrune(jobs)
            // Written now, so a failure to stage the move's commands is an error rather than
            // an export that quietly leaves the picture in place under its panels.
            if GraphicsMotion(graphics) != nil,
               graphicsPlan(graphics, info: info, crop: crop.evenClamped(in: info.fullFrame), segments: segments,
                            settings: settings, converted: true, canvas: canvas).move == nil {
                throw FFmpegError(message: "Could not prepare the picture's move aside for the export.")
            }
        }

        let commands = exportCommands(input: input, output: output, info: info, crop: crop,
                                      regions: regions, zoomShots: zoomShots, segments: segments,
                                      settings: settings, subtitles: subtitles, color: color, effects: effects,
                                      graphics: graphics, canvas: canvas, captionsASS: captionsASS, screen: screen, stack: stack,
                                      music: music)
        let measuring = needsLoudnessPass(info: info, settings: settings)
        // Progress is reported against what the export actually writes, which is the
        // edited timeline rather than the whole source.
        let progressDuration = segments.map { ClipTimeline(segments: $0).duration } ?? info.duration

        // A preparatory pass only decodes, so it finishes well before the encode that
        // follows. The loudness pass reads audio alone and is quicker still. One boundary
        // per pass, whatever the combination turns out to be.
        var bounds: [Double] = [0]
        for index in 0..<max(0, commands.count - 1) {
            let share = (measuring && index == 0) ? 0.1 : 0.3
            bounds.append(min(0.9, bounds[bounds.count - 1] + share))
        }
        bounds.append(1)
        bounds = bounds.map { drawingShare + $0 * (1 - drawingShare) }

        var measurement: LoudnessMeasurement?

        for (index, command) in commands.enumerated() {
            let isEncode = index == commands.count - 1
            var args = command
            // The encode's loudnorm cannot be written until the pass above has measured,
            // so it is rebuilt here rather than reusing the placeholder from the list.
            if isEncode, measuring {
                args = exportArguments(
                    input: input, output: output, info: info, crop: crop,
                    regions: regions, zoomShots: zoomShots, segments: segments,
                    settings: settings,
                    subtitles: subtitles,
                    palette: settings.format == .gif ? paletteURL(for: output) : nil,
                    loudness: measurement, color: color, effects: effects, graphics: graphics,
                    canvas: canvas, captionsASS: captionsASS, screen: screen, stack: stack, music: music
                )
            }

            args = try spilledGraph(args)
            // Each command writes its last argument — except the measurement pass, whose
            // "-" is the null muxer and must not be treated as a file to clean up.
            let last = args[args.count - 1]
            let target = last == "-" ? nil : URL(fileURLWithPath: last)
            let result = try await runPass(ffmpeg, args, writing: target,
                                           duration: progressDuration,
                                           from: bounds[index], to: bounds[index + 1],
                                           onProgress: onProgress)
            if isEncode, settings.format != .gif, settings.format != .webp,
               let problem = lengthProblem(video: await videoDuration(output), expected: progressDuration) {
                try? FileManager.default.removeItem(at: output)
                throw FFmpegError(message: problem)
            }
            if measuring, index == 0 {
                measurement = parseLoudness(result.stderrText)
            }
        }
        onProgress(1)
    }

    /// Runs one ffmpeg pass, reporting its progress into the `from...to` slice of the whole
    /// job and cleaning up after itself if it fails or is cancelled.
    @discardableResult
    static func runPass(
        _ ffmpeg: String,
        _ args: [String],
        writing target: URL?,
        duration: Double,
        from: Double,
        to: Double,
        onProgress: @escaping @Sendable (Double) -> Void
    ) async throws -> ShellResult {
        let span = to - from

        let result = try await Shell.run(ffmpeg, args, onStdoutLine: { line in
            guard duration > 0 else { return }
            let parts = line.split(separator: "=", maxSplits: 1).map {
                $0.trimmingCharacters(in: .whitespaces)
            }
            guard parts.count == 2 else { return }
            if parts[0] == "out_time_us" || parts[0] == "out_time_ms" {
                // Both keys report microseconds in current ffmpeg builds.
                guard let micros = Double(parts[1]), micros >= 0 else { return }
                let fraction = min(1, micros / 1_000_000 / duration)
                onProgress(min(0.999, from + fraction * span))
            }
        })

        if Task.isCancelled {
            if let target { try? FileManager.default.removeItem(at: target) }
            throw CancellationError()
        }

        guard result.status == 0 else {
            if let target { try? FileManager.default.removeItem(at: target) }
            let stderr = result.stderrText.trimmingCharacters(in: .whitespacesAndNewlines)
            let tail = stderr.split(separator: "\n").suffix(4).joined(separator: "\n")
            throw FFmpegError(message: tail.isEmpty ? "ffmpeg exited with code \(result.status)." : tail)
        }
        return result
    }

    /// A non-colliding path for the given source file, in the chosen output format.
    static func outputURL(for input: URL, settings: ExportSettings) -> URL {
        let folder = settings.outputFolder ?? FootageLayout.editedFolder(for: input)
        let stem = input.deletingPathExtension().lastPathComponent
        let suffix = settings.suffix
        let ext = settings.format.fileExtension
        var candidate = folder.appendingPathComponent(stem + suffix).appendingPathExtension(ext)

        if candidate.path.compare(input.path, options: .caseInsensitive) != .orderedSame,
           !FileManager.default.fileExists(atPath: candidate.path) {
            return candidate
        }
        var counter = 2
        repeat {
            candidate = folder
                .appendingPathComponent("\(stem)\(suffix)-\(counter)")
                .appendingPathExtension(ext)
            counter += 1
        } while FileManager.default.fileExists(atPath: candidate.path) && counter < 1000
        return candidate
    }
}
