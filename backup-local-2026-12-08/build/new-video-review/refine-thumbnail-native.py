from pathlib import Path
p=Path('Sources/Thumbnail.swift');s=p.read_text().replace('    var icons: [URL] = []','    var icons: [URL] = []\n    /// Optional transparent portrait, independent of the selected video frame.\n    var portrait: URL?',1).replace('accentFont, icons\n','accentFont, icons, portrait\n',1)
s=s.replace('        icons = try c.decodeIfPresent', '        portrait = try c.decodeIfPresent(String.self, forKey: .portrait).map { URL(fileURLWithPath: ($0 as NSString).expandingTildeInPath) }\n        icons = try c.decodeIfPresent',1)
s=s.replace('        if !icons.isEmpty { try c.encode', '        try c.encodeIfPresent(portrait?.path, forKey: .portrait)\n        if !icons.isEmpty { try c.encode',1)
s=s.replace('        guard icons.count <= 6,', '        if let portrait, !portrait.isFileURL { return "The portrait must be a local image." }\n        guard icons.count <= 6,',1)
start=s.index('        let scale = 1920 / media.width',s.index('static func pageData'));end=s.index('        let encoder = JSONEncoder()',start)
part=s[start:end].replace('media.', 'resolved.')
prefix='''        var resolved = media
        if design.cutout, let url = design.portrait {
            guard let image = NSImage(contentsOf: url)?.cgImage(forProposedRect: nil, context: nil, hints: nil),
                  let context = CGContext(data: nil, width: Int(media.width), height: Int(media.width * 9 / 16), bitsPerComponent: 8, bytesPerRow: 0,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
                throw FFmpegError(message: "The portrait could not be read. Choose a transparent PNG.")
            }
            let factor = min(media.width / Double(image.width), media.width * 9 / 16 / Double(image.height))
            let size = CGSize(width: Double(image.width) * factor, height: Double(image.height) * factor)
            context.draw(image, in: CGRect(x: (media.width - size.width) / 2, y: 0, width: size.width, height: size.height))
            guard let normalized = context.makeImage(), let box = SpeakerCutout.opaqueBox(normalized),
                  let png = NSBitmapImageRep(cgImage: normalized).representation(using: .png, properties: [:]) else {
                throw FFmpegError(message: "The portrait has no visible subject.")
            }
            let name = "\\(ColorCube.sha256(png).prefix(12))-portrait.png"
            let target = folder.appendingPathComponent("media/" + name)
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            if !FileManager.default.fileExists(atPath: target.path) { try png.write(to: target) }
            resolved.cutout = "media/" + name
            resolved.box = box
            resolved.head = SpeakerCutout.headBox(normalized, box: box)
            resolved.bands = SpeakerCutout.bands(normalized, box: box)
        }
'''
s=s[:start]+prefix+part+s[end:];p.write_text(s)
p=Path('Sources/ThumbnailView.swift');s=p.read_text().replace('            InspectorSection("Speaker") {','''            InspectorSection("Speaker") {
                HStack {
                    Text(design.portrait?.lastPathComponent ?? "Video frame").font(.caption).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Button("Portrait…") { choosePortrait() }.controlSize(.small)
                    if design.portrait != nil { Button("Use frame") { design.portrait = nil }.controlSize(.small) }
                }
''',1);pos=s.index('    private func chooseIcons()');s=s[:pos]+'''    private func choosePortrait() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.png]
        panel.message = "Choose a transparent head-and-shoulders portrait PNG."
        if panel.runModal() == .OK, let url = panel.url { design.portrait = url }
    }

'''+s[pos:];p.write_text(s)
p=Path('Resources/Graphics/graphics.js');s=p.read_text();s=s.replace('    accented(title, d.title || "");\n    append(column, title);','''    if (d.place === "center") {
      String(d.title || "").replace(/\\*/g, "").split(/\\s+/).filter(Boolean).forEach((word, i) => {
        const span = h("span", {class: "yg-thumb-depth-word " + (i % 2 ? "depth-right" : "depth-left"), text: word});
        append(title, span);
      });
    } else accented(title, d.title || "");
    append(column, title);''',1)
s=s.replace('transform: "rotate(" + spot[2] + "deg)"','transform: "perspective(900px) rotateY(" + (i % 2 ? -12 : 12) + "deg) rotateX(8deg) rotate(" + spot[2] + "deg)"');p.write_text(s)
p=Path('Resources/Graphics/graphics.css');s=p.read_text()+'''
/* The outer edges come forward; the neighbouring S and W recede toward the portrait. */
.yg-thumb-center .yg-thumb-title { display:flex; justify-content:center; gap:20px; perspective:1500px; font-family:Inter,"Arial Narrow",sans-serif; font-weight:900; letter-spacing:-13px; transform:scaleY(1.22); transform-origin:50% 20%; }
.yg-thumb-depth-word { display:inline-block; color:#fffdf4; text-shadow:0 3px 0 #b4b9b1,0 8px 0 #58695d,0 17px 26px #0008; }
.yg-thumb-depth-word.depth-left { transform:perspective(1000px) rotateY(18deg) rotateZ(-2deg); transform-origin:100% 50%; }
.yg-thumb-depth-word.depth-right { transform:perspective(1000px) rotateY(-18deg) rotateZ(2deg); transform-origin:0 50%; }
.yg-thumb-center .yg-thumb-orbit-icon { filter:drop-shadow(0 8px 2px #0003) drop-shadow(0 26px 32px #0008); }
''';p.write_text(s)
p=Path('Tests/ChecksThumbnail.swift');s=p.read_text().replace('"place":"center","icons":["/tmp/app.png"]','"place":"center","icons":["/tmp/app.png"],"portrait":"/tmp/portrait.png"',1).replace('centered.icons.count == 1','centered.icons.count == 1 && centered.portrait?.path == "/tmp/portrait.png"',1);p.write_text(s)
p=Path('Sources/AgentCatalog.swift');s=p.read_text().replace('icons (up to six local app-icon image paths for place center),','portrait (optional transparent portrait PNG path), icons (up to six local app-icon image paths for place center),');p.write_text(s)
