import Foundation

/// The format map and originals ship beside the editor. Each batch owns a frozen copy.
enum MosaicKit {
    static let files = FileManager.default
    static let colors = ["ink":"#203329", "paper":"#eee9da", "lime":"#d7ef63", "white":"#fffdf5", "sage":"#bbc8b2"]

    struct Layer: Codable {
        var text: String?
        var x: Double?
        var y: Double?
        var size: Double?
        var photo: String?
    }
    struct Theme: Codable {
        var version: Int
        var name: String
        var font: String
        var colors: [String:String]
        var layouts: [String:[String:Layer]]
    }

    static func error(_ message: String) -> NSError {
        NSError(domain: "YamVideo Mosaic", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
    static func resources() throws -> URL {
        let app = Bundle.main.resourceURL?.appendingPathComponent("Mosaic")
        let executable = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL.deletingLastPathComponent()
        let candidates = [app, executable.appendingPathComponent("../Resources/Mosaic"),
                          executable.appendingPathComponent("YamVideo.app/Contents/Resources/Mosaic")]
        for case let folder? in candidates where files.fileExists(atPath: folder.appendingPathComponent("Formats.json").path) {
            return folder.standardizedFileURL
        }
        throw error("The Mosaic resources are missing. Rebuild YamVideo and keep the CLI beside the app.")
    }

    static func themeURL(_ home: URL) -> URL { home.appendingPathComponent("Mosaic.theme.json") }

    static func render(_ original: URL, with theme: Theme) throws -> Data {
        let doc = try XMLDocument(contentsOf: original, options: [.nodePreserveWhitespace])
        guard let root = doc.rootElement() else { throw error("Invalid Mosaic template.") }
        let edits = theme.layouts[original.deletingPathExtension().lastPathComponent] ?? [:]
        let nodes = try root.nodes(forXPath: ".//*[local-name()='rect' or local-name()='text' or (local-name()='svg' and *[local-name()='image'])]")
        guard edits.keys.allSatisfy({ key in Int(key).map { nodes.indices.contains($0) && String($0) == key } ?? false }) else {
            throw error("The theme references an unknown layer in \(original.lastPathComponent).")
        }
        func attr(_ node: XMLElement, _ name: String, _ value: String) {
            if let a = node.attribute(forName: name) { a.stringValue = value }
            else { node.addAttribute(XMLNode.attribute(withName: name, stringValue: value) as! XMLNode) }
        }
        for (i, node) in nodes.enumerated() {
            guard let n = node as? XMLElement else { continue }
            if let fill = n.attribute(forName:"fill")?.stringValue?.lowercased(),
               let token = colors.first(where: { $0.value == fill })?.key, let color = theme.colors[token] {
                attr(n,"fill",color)
            }
            let edit = edits[String(i)]
            if n.localName == "text" {
                n.stringValue = edit?.text ?? (n.stringValue ?? "").replacingOccurrences(of:"Yamparala Rahul",with:theme.name)
                attr(n,"font-family",theme.font + (theme.font == "Georgia" ? ", serif" : ", Helvetica Neue,Arial,sans-serif"))
            }
            for (name, value) in [("x",edit?.x),("y",edit?.y),("font-size",edit?.size)] {
                if let value {
                    guard value.isFinite, abs(value) <= 12000, name != "font-size" || value >= 1 else { throw error("Invalid layer dimension.") }
                    attr(n,name,String(value))
                }
            }
            if let photo = edit?.photo {
                guard let image = (try n.nodes(forXPath:"./*[local-name()='image']")).first as? XMLElement,
                      photo.utf8.count < 2_100_000,
                      let comma = photo.firstIndex(of:","),
                      ["data:image/jpeg;base64","data:image/png;base64"].contains(String(photo[..<comma])),
                      Data(base64Encoded:String(photo[photo.index(after:comma)...])) != nil else { throw error("Invalid template photo.") }
                attr(image,"href",photo)
            }
        }
        return doc.xmlData
    }

    static func validated(_ data: Data, kit: URL) throws -> Theme {
        let theme = try JSONDecoder().decode(Theme.self, from:data)
        guard theme.version == 1, theme.name.count <= 100,
              ["Inter","Helvetica Neue","Georgia","Arial"].contains(theme.font),
              Set(theme.colors.keys) == Set(colors.keys),
              theme.colors.values.allSatisfy({ $0.range(of:"^#[0-9a-fA-F]{6}$", options:.regularExpression) != nil })
        else { throw error("Invalid Mosaic theme. Export a theme from the brand editor.") }
        let templates = try files.contentsOfDirectory(at:kit.appendingPathComponent("Templates"),includingPropertiesForKeys:nil)
        let ids = Set(templates.map { $0.deletingPathExtension().lastPathComponent })
        guard Set(theme.layouts.keys).isSubset(of:ids) else { throw error("Unknown template in theme.") }
        return theme
    }

    static func install(_ url: URL, home: URL) throws {
        let kit = try resources(), data = try Data(contentsOf:url), theme = try validated(data,kit:kit)
        for id in theme.layouts.keys {
            _ = try render(kit.appendingPathComponent("Templates/\(id).svg"),with:theme)
        }
        try files.createDirectory(at:home,withIntermediateDirectories:true)
        try data.write(to:themeURL(home),options:.atomic)
    }

    static func snapshot(batch: URL, home: URL) throws {
        let target = batch.appendingPathComponent("Mosaic")
        if files.fileExists(atPath:target.appendingPathComponent("Formats.json").path) { return }
        let kit = try resources()
        let staging = batch.appendingPathComponent(".mosaic-"+UUID().uuidString)
        try files.createDirectory(at:staging,withIntermediateDirectories:false)
        defer { try? files.removeItem(at:staging) }
        try files.copyItem(at:kit.appendingPathComponent("Formats.json"),to:staging.appendingPathComponent("Formats.json"))
        let src = kit.appendingPathComponent("Templates"), dest = staging.appendingPathComponent("Templates")
        try files.copyItem(at:src,to:dest)
        let preset = themeURL(home)
        if files.fileExists(atPath:preset.path) {
            let data = try Data(contentsOf:preset), theme = try validated(data,kit:kit)
            for url in try files.contentsOfDirectory(at:src,includingPropertiesForKeys:nil) where url.pathExtension == "svg" {
                try render(url,with:theme).write(to:dest.appendingPathComponent(url.lastPathComponent),options:.atomic)
            }
            try data.write(to:staging.appendingPathComponent("Theme.json"))
        }
        try files.moveItem(at:staging,to:target)
    }

    /// Resolve once for a piece. A retry returns the same working files, including human edits.
    static func select(batch: URL, format: String, piece: String, home: URL) throws -> URL {
        guard files.fileExists(atPath:batch.appendingPathComponent("Brief.md").path),
              piece.range(of:"^[a-z0-9][a-z0-9-]{0,79}$",options:.regularExpression) != nil
        else { throw error("Choose an existing batch and a lowercase, hyphenated piece name.") }
        try snapshot(batch:batch,home:home)
        let kit = batch.appendingPathComponent("Mosaic")
        let routes = try JSONDecoder().decode([String:[String]].self,from:Data(contentsOf:kit.appendingPathComponent("Formats.json")))
        guard let ids = routes[format] else { throw error("Unknown format. Choose from " + routes.keys.sorted().joined(separator:", ")) }
        let base = batch.appendingPathComponent("Work"), dest = base.appendingPathComponent(piece)
        try files.createDirectory(at:base,withIntermediateDirectories:true)
        if files.fileExists(atPath:dest.path) {
            guard (try? String(contentsOf:dest.appendingPathComponent("Format.txt"),encoding:.utf8)) == format else {
                throw error("This piece already has another format. Give the adaptation its own name.")
            }
            return dest
        }
        let stage = base.appendingPathComponent("."+UUID().uuidString)
        try files.createDirectory(at:stage,withIntermediateDirectories:false)
        defer { try? files.removeItem(at:stage) }
        for id in ids {
            let name = id+".svg"
            try files.copyItem(at:kit.appendingPathComponent("Templates/"+name),to:stage.appendingPathComponent(name))
        }
        try format.write(to:stage.appendingPathComponent("Format.txt"),atomically:true,encoding:.utf8)
        try files.moveItem(at:stage,to:dest)
        return dest
    }
}
