// A chat agent can create the same local batch as the Library, without opening the sheet.
import Foundation

do {
    let args = Array(CommandLine.arguments.dropFirst())
    if args.first == "--select", args.count == 4 {
        let folder = try MosaicKit.select(batch: URL(fileURLWithPath: args[1]), format: args[2], piece: args[3], home: DailyProduction.home)
        print(folder.path)
        exit(0)
    }
    if args.first == "--import-theme", args.count == 2 {
        try MosaicKit.install(URL(fileURLWithPath: args[1]), home: DailyProduction.home)
        print("Theme saved for future batches.")
        exit(0)
    }
    if args.contains("--help") {
        print("yamvideo-daily YYYY-MM-DD [source file or folder ...] < evening-report.txt\nyamvideo-daily --select BATCH FORMAT PIECE-SLUG\nyamvideo-daily --import-theme FILE")
        exit(0)
    }
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd"
    guard let value = args.first, let day = format.date(from: value), format.string(from: day) == value else {
        throw CocoaError(.formatting, userInfo: [NSLocalizedDescriptionKey: "Give the preparation date as YYYY-MM-DD."])
    }
    let sources = args.dropFirst().map { URL(fileURLWithPath: $0).standardizedFileURL }
    for source in sources where !FileManager.default.fileExists(atPath: source.path) {
        throw CocoaError(.fileNoSuchFile, userInfo: [NSFilePathErrorKey: source.path])
    }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let report = String(data: input, encoding: .utf8),
          !report.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !sources.isEmpty else {
        throw CocoaError(.formatting, userInfo: [NSLocalizedDescriptionKey: "Provide an evening report on stdin or a source path."])
    }
    let library = ProcessInfo.processInfo.environment["YAMVIDEO_LIBRARY_PATH"].map { URL(fileURLWithPath: $0) }
        ?? DailyProduction.home.deletingLastPathComponent().appendingPathComponent("Library")
    let styleURL = library.appendingPathComponent("Style.md")
    let style = FileManager.default.fileExists(atPath: styleURL.path) ? try String(contentsOf: styleURL, encoding: .utf8) : "# Style\nUse the creator profile and confirmed owner directions."
    let batch = try DailyProduction.create(in: DailyProduction.home, report: report, sources: sources, day: day, style: style)
    print(batch.path)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
