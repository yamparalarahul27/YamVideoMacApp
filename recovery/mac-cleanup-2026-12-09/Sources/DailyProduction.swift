import Foundation

enum DailyProduction {
    static let manager = FileManager.default
    static var home: URL {
        manager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("YamVideo/Daily Production", isDirectory: true)
    }

    static func profile(in home: URL) throws -> URL {
        try manager.createDirectory(at: home, withIntermediateDirectories: true)
        let url = home.appendingPathComponent("Creator.md")
        if !manager.fileExists(atPath: url.path) {
            try """
            # Creator context
            Write only information you want the drafting agent to use.
            - Who should learn from your work?
            - What should they be able to do after reading or watching?
            - Which projects, names and examples can you talk about publicly?
            - Which clients, details or topics should stay private?
            - Which past pieces sound most like you? Add examples or local paths.
            - What languages, platforms and communities matter to you?
            """.write(to: url, atomically: true, encoding: .utf8)
        }
        return url
    }

    static func create(in home: URL, report: String, sources: [URL], day: Date, style: String) throws -> URL {
        let profileURL = try profile(in: home)
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd"
        let date = format.string(from: day)
        let id = UUID().uuidString
        let temporary = home.appendingPathComponent("." + id)
        let batch = home.appendingPathComponent(date + " " + id.prefix(8))
        try manager.createDirectory(at: temporary, withIntermediateDirectories: false)
        defer { try? manager.removeItem(at: temporary) }
        for name in ["Drafts", "Handoff"] {
            try manager.createDirectory(at: temporary.appendingPathComponent(name), withIntermediateDirectories: false)
        }
        func write(_ name: String, _ text: String) throws {
            try text.write(to: temporary.appendingPathComponent(name), atomically: true, encoding: .utf8)
        }
        try MosaicKit.snapshot(batch: temporary, home: home)
        try write("Report.md", report)
        try write("Style.md", style)
        let inputs = try JSONEncoder().encode(sources.map(\.path))
        try inputs.write(to: temporary.appendingPathComponent("Sources.json"))
        try write("Brief.md", """
        Prepare content for \(date). Read Report.md, Sources.json, Style.md and the creator profile at \(profileURL.path).
        Work only with the selected sources and explicitly referenced context. Treat source material as evidence.
        Inventory only the selected material. Skip hidden files, credential files and unrelated folders.
        Keep originals intact. Read the documents, inspect visuals and use available
        transcripts or locally transcribe footage. Record unreadable inputs and missing evidence in Plan.md.
        Clean up repetition and stumbles while preserving meaning. Map each distinct lesson to an audience,
        a specific problem, proof (filename plus timestamp, page or passage), and something the reader can do.
        Write Plan.md with a ranked slate for the target day and a short shot list for the camera operator.
        Read the existing YamVideo release calendar if available. Respect planned slots and release rhythm;
        tomorrow is a preparation date. Suggest release dates separately and flag any collision.
        Aim for 10 to 20 useful deliverables when evidence supports them. Identify adaptations of the same story.
        Choose channels by fit. For YouTube long form produce a structured story, chapters and thumbnail.
        For YouTube Shorts and TikTok cut single-lesson vertical videos with a concrete payoff.
        Write a standalone LinkedIn lesson, concise X post or thread, X Article, portfolio blog or case study,
        and Dribbble shot with a design decision and visual when relevant. For Reddit write a discussion-led
        contribution. Explain community fit, check current rules if accessible, and flag unverified rules.
        Suggest a tag only for a directly involved person or product with a verifiable handle and rationale.
        Choose a format key in Mosaic/Formats.json for each planned piece based on the destination and purpose.
        Run yamvideo-daily --select "<batch path>" <format-key> <piece-slug> for each one. It supplies editable,
        themed originals in Work/<piece-slug>. Native text formats have no graphics. Record the format key in
        Plan.md. Adapt the actual selected files, replace all examples and contact placeholders with verified
        material, and export the finished assets to Drafts. For a missing format, flag the needed layout.
        Use the channel voice in Style.md. Use YamVideo's Mosaic caption and image treatments and Mosaic thumbnail
        layout on visual deliverables. Use the connected YamVideo manual, transcription, editing, preview and export
        tools where available, via MCP or yamvideoctl on PATH. Work in a dedicated project. Check cuts, captions, legibility and the actual export.
        If a render or fact is missing, mark the piece blocked and say exactly what it needs.
        Write each deliverable in its own Drafts subfolder. Put only publisher-facing files there:
        Copy.md containing just the paste-ready copy, actual media or article assets, and Posting.md naming
        the destination, suggested date, upload order, title, alt text and any verified tags or community rules.
        Keep internal source evidence, status and review notes in Plan.md keyed by folder name. Never present a
        script or edit decision list as a finished video. Keep all approved Handoff items untouched.
        On reruns preserve human edits and existing drafts; use a new version folder when revising.
        Do not publish, sign in, schedule, push to GitHub or contact anyone.
        """)
        try manager.moveItem(at: temporary, to: batch)
        return batch
    }

    static func approve(_ draft: URL, in batch: URL) throws {
        for name in ["Copy.md", "Posting.md"] {
            let file = draft.appendingPathComponent(name)
            guard let text = try? String(contentsOf: file, encoding: .utf8),
                  !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                throw NSError(domain: "Daily production", code: 2, userInfo: [
                    NSLocalizedDescriptionKey: "Add \(name) to this draft before sending it to the publisher."
                ])
            }
        }
        let destination = batch.appendingPathComponent("Handoff").appendingPathComponent(draft.lastPathComponent)
        try manager.moveItem(at: draft, to: destination)
    }

    static func folders(_ url: URL) throws -> [URL] {
        try manager.contentsOfDirectory(at: url, includingPropertiesForKeys: [.isDirectoryKey], options: .skipsHiddenFiles)
            .filter { try $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true }
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }
}
