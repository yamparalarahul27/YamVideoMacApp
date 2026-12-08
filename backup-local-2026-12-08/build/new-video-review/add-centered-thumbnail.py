from pathlib import Path
p=Path('Sources/Thumbnail.swift');s=p.read_text().replace('case frame, clear\n','case frame, clear, center\n',1).replace('var label: String { self == .frame ? "As recorded" : "Clear" }','var label: String { self == .frame ? "As recorded" : self == .center ? "Centre + icons" : "Clear" }',1)
s=s.replace('    var image: URL?\n','    var image: URL?\n    /// App icons arranged around a centred speaker.\n    var icons: [URL] = []\n',1)
s=s.replace('imageSize, vivid, accentFont\n','imageSize, vivid, accentFont, icons\n',1)
s=s.replace('        cutout = try c.decodeIfPresent(Bool.self', '        icons = try c.decodeIfPresent([String].self, forKey: .icons)?.map { URL(fileURLWithPath: ($0 as NSString).expandingTildeInPath) } ?? []\n        cutout = try c.decodeIfPresent(Bool.self',1)
s=s.replace('        try c.encode(cutout, forKey:', '        if !icons.isEmpty { try c.encode(icons.map(\\.path), forKey: .icons) }\n        try c.encode(cutout, forKey:',1)
s=s.replace('        if let image, !image.isFileURL', '        guard icons.count <= 6, icons.allSatisfy({ $0.isFileURL }) else { return "Choose up to six local app icons." }\n        if let image, !image.isFileURL',1)
needle='        let root: JSONValue = .object([\n'
pos=s.index(needle,s.index('static func pageData'))
s=s[:pos]+'''        let iconFiles: [JSONValue] = try design.icons.map { url in
            let bytes = try Data(contentsOf: url)
            let name = "\\(ColorCube.sha256(bytes).prefix(12)).\\(url.pathExtension.lowercased())"
            let target = folder.appendingPathComponent("media/" + name)
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            if !FileManager.default.fileExists(atPath: target.path) { try bytes.write(to: target) }
            return .string("media/" + name)
        }
'''+s[pos:]
s=s.replace('            "image": image, "outline":', '            "icons": .array(iconFiles), "image": image, "outline":',1);p.write_text(s)
p=Path('Sources/ThumbnailView.swift');s=p.read_text();pos=s.index('            InspectorSection("Picture")');s=s[:pos]+'''            if design.place == .center {
                InspectorSection("Surrounding icons") {
                    HStack {
                        Text("\\(design.icons.count) of 6 icons").font(.caption)
                        Spacer()
                        Button("Choose…") { chooseIcons() }.controlSize(.small)
                        if !design.icons.isEmpty { Button("Clear") { design.icons = [] }.controlSize(.small) }
                    }
                    Text("Large text behind you, app icons around you. Keep the face clear and use depth, soft shadows and a blurred background.")
                        .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
'''+s[pos:];pos=s.index('    private func chooseImage()');s=s[:pos]+'''    private func chooseIcons() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.png, .jpeg, .heic, .tiff]
        panel.allowsMultipleSelection = true
        panel.message = "Choose up to six app icons to place around the speaker."
        if panel.runModal() == .OK { design.icons = Array(panel.urls.prefix(6)) }
    }

'''+s[pos:];p.write_text(s)
p=Path('Resources/Graphics/graphics.js');s=p.read_text();s=s.replace('    const pictures = [];\n    const picture =', '    if (d.place === "center") root.classList.add("yg-thumb-center");\n    const pictures = [];\n    const picture =',1)
needle='    append(root, column);\n    append(document.getElementById("stage")';s=s.replace(needle,'''    append(root, column);
    if (d.place === "center" && Array.isArray(d.icons)) {
      const spots = [[180, 390, -12, 210], [1480, 380, 12, 230], [90, 760, -8, 170], [1620, 790, 9, 180], [430, 850, 7, 140], [1370, 850, -7, 145]];
      d.icons.slice(0, 6).forEach((src, i) => {
        const icon = picture(src, "yg-thumb-orbit-icon");
        const spot = spots[i];
        Object.assign(icon.style, { left: spot[0] + "px", top: spot[1] + "px", width: spot[3] + "px", height: spot[3] + "px", transform: "rotate(" + spot[2] + "deg)" });
        append(root, icon);
      });
    }
    append(document.getElementById("stage")''',1)
needle='      const size = fitTitle(title, column);';s=s.replace(needle,'''      const size = d.place === "center" ? 270 : fitTitle(title, column);
      if (d.place === "center") title.style.fontSize = size + "px";''',1)
needle='      if (d.place === "clear" && cut) {';s=s.replace(needle,'''      if (d.place === "center" && cut) {
        const box = d.head || d.speaker || {x: 610, y: 100, w: 700, h: 600};
        const zoom = Math.max(1, Math.min(1.6, num(d.zoom, 1)));
        const scale = Math.min(1.7, 530 / Math.max(1, box.h)) * zoom;
        const x = 960 - (box.x + box.w / 2) * scale;
        const y = 330 - box.y * scale;
        cut.style.transformOrigin = "0 0";
        cut.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
      }
      if (d.place === "clear" && cut) {''',1);p.write_text(s)
p=Path('Resources/Graphics/graphics.css');s=p.read_text()+'''
/* Centred creator cover: title behind the head, app icons around the portrait. */
.yg-thumb-center .yg-thumb-bg { filter:blur(20px) brightness(.45) saturate(.75); transform:scale(1.08); }
.yg-thumb-center .yg-thumb-scrim { inset:0; width:100%; background:radial-gradient(ellipse at 50% 45%,transparent,#091a1270)!important; }
.yg-thumb-center .yg-thumb-cut { z-index:3; filter:drop-shadow(0 20px 45px #0008); }
.yg-thumb-center .yg-thumb-text { z-index:2; left:70px!important; right:70px!important; top:100px; bottom:auto; width:auto; align-items:center; text-align:center; }
.yg-thumb-center .yg-thumb-title { font-size:270px; line-height:.95; letter-spacing:-12px; font-weight:900; white-space:nowrap; text-shadow:0 8px 25px #0005; }
.yg-thumb-center .yg-thumb-image { display:none; }
.yg-thumb-orbit-icon { position:absolute; z-index:4; object-fit:contain; border-radius:38px; filter:drop-shadow(0 20px 22px #0007); }
''';p.write_text(s)
for name in ['Sources/AgentCatalog.swift','Resources/AgentsManual.md']:
 p=Path(name);s=p.read_text().replace('place (frame:', 'place (center: centred speaker, big background title and up to six surrounding icons; frame:').replace('imageSize (the image', 'icons (up to six local app-icon image paths for place center), imageSize (the image');p.write_text(s)
p=Path('Tests/ChecksThumbnail.swift');s=p.read_text();pos=s.index('    // A frame with a clear subject');s=s[:pos]+'''    let centered = try JSONDecoder().decode(ThumbnailDesign.self, from: Data(#"{"title":"THIS WEEK","place":"center","icons":["/tmp/app.png"]}"#.utf8))
    let centeredRoundTrip = try JSONDecoder().decode(ThumbnailDesign.self, from: JSONEncoder().encode(centered))
    check(centered.place == .center && centeredRoundTrip == centered && centered.icons.count == 1,
          "centred composition and surrounding icons survive saving")
    var crowded = centered; crowded.icons = Array(repeating: URL(fileURLWithPath: "/tmp/app.png"), count: 7)
    check(crowded.problem != nil, "surrounding icons are limited to six")

'''+s[pos:];p.write_text(s)
