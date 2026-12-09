import SwiftUI
import AppKit

@MainActor
private final class ProductionRunner: ObservableObject {
    static let shared = ProductionRunner()
    @Published var active: URL?
    @Published var results: [URL: String] = [:]

    func run(_ batch: URL) throws {
        guard active == nil else { return }
        let user = FileManager.default.homeDirectoryForCurrentUser.path
        let candidates = ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", user + "/.local/bin/codex",
                          "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
                          "/Applications/Codex.app/Contents/Resources/codex"]
        guard let binary = candidates.first(where: FileManager.default.isExecutableFile(atPath:)) else {
            throw NSError(domain: "Daily production", code: 1, userInfo: [NSLocalizedDescriptionKey:
                "Codex CLI was not found. Use Copy agent task in your connected coding agent."])
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: binary)
        process.currentDirectoryURL = batch
        process.arguments = ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write",
                             "Read Brief.md in the current batch and carry out the production task."]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        if let tools = AgentSetup.paths {
            let directory = URL(fileURLWithPath: tools.ctl).deletingLastPathComponent().path
            env["PATH"] = directory + ":" + (env["PATH"] ?? "")
        }
        let helpers = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers").path
        env["PATH"] = helpers + ":" + (env["PATH"] ?? "")
        process.environment = env
        process.standardInput = FileHandle.nullDevice
        let logURL = batch.appendingPathComponent("Agent-" + UUID().uuidString.prefix(8) + ".log")
        try Data().write(to: logURL)
        let log = try FileHandle(forWritingTo: logURL)
        process.standardError = log
        process.standardOutput = log
        process.terminationHandler = { job in
            let code = job.terminationStatus
            try? log.close()
            Task { @MainActor in
                self.active = nil
                self.results[batch] = code == 0 ? "Run finished. Check the plan and drafts." :
                    "Agent exited with code \(code). Open \(logURL.lastPathComponent) in the batch for details."
            }
        }
        try process.run()
        results[batch] = nil
        active = batch
    }
}

struct DailyProductionView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var runner = ProductionRunner.shared
    @State private var report = ""
    @State private var sources: [URL] = []
    @State private var day = Calendar.current.date(byAdding: .day, value: 1, to: Date()) ?? Date()
    @State private var batches: [URL] = []
    @State private var selected: URL?
    @State private var drafts: [URL] = []
    @State private var message = ""
    @State private var confirmingRun = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Daily production").font(.title2.bold())
                Spacer()
                Menu("Mosaic") {
                    Button("Open brand editor") {
                        perform { NSWorkspace.shared.open(try MosaicKit.resources().appendingPathComponent("Brand guide.html")) }
                    }
                    Button("Import theme…") {
                        let panel = NSOpenPanel()
                        panel.allowedContentTypes = [.json]
                        if panel.runModal() == .OK, let url = panel.url {
                            perform {
                                try MosaicKit.install(url, home: DailyProduction.home)
                                message = "Mosaic theme saved for new batches."
                            }
                        }
                    }
                }.fixedSize()
                Button("Creator profile") { perform { NSWorkspace.shared.open(try DailyProduction.profile(in: DailyProduction.home)) } }
                Button("Done") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            HSplitView {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Evening report").font(.headline)
                    Text("What did you make, learn or change today? Include the example that proves it.").foregroundStyle(.secondary)
                    TextEditor(text: $report).font(.body).border(.secondary.opacity(0.3))
                    Button("Add footage, folders or documents…") {
                        let panel = NSOpenPanel()
                        panel.canChooseDirectories = true
                        panel.allowsMultipleSelection = true
                        if panel.runModal() == .OK {
                            for url in panel.urls where !sources.contains(url) { sources.append(url) }
                        }
                    }
                    if !sources.isEmpty {
                        ScrollView {
                            ForEach(sources, id: \.self) { url in
                                HStack {
                                    Text(url.lastPathComponent).lineLimit(1).help(url.path)
                                    Spacer()
                                    Button { sources.removeAll { $0 == url } } label: { Image(systemName: "minus.circle") }
                                }
                            }
                        }.frame(maxHeight: 90)
                    }
                    DatePicker("Prepare for", selection: $day, displayedComponents: .date)
                    Button("Create batch") {
                        perform {
                            selected = try DailyProduction.create(in: DailyProduction.home, report: report, sources: sources, day: day, style: model.library.style)
                            report = ""
                            sources = []
                            try refresh()
                        }
                    }.buttonStyle(.borderedProminent)
                        .disabled(report.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && sources.isEmpty)
                }.padding(.trailing, 12).frame(minWidth: 260)
                VStack(alignment: .leading, spacing: 10) {
                    Picker("Batch", selection: $selected) {
                        Text("Choose a batch").tag(nil as URL?)
                        ForEach(batches, id: \.self) { Text($0.lastPathComponent).tag(Optional($0)) }
                    }
                    if let selected {
                        HStack {
                            Button("Generate drafts…") { confirmingRun = true }.disabled(runner.active != nil)
                            Button("Copy agent task") {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString("Work in \(selected.path). Read Brief.md and carry out the production task.", forType: .string)
                            }
                        }
                        if runner.active == selected { ProgressView("Generating drafts…").controlSize(.small) }
                        if let result = runner.results[selected] { Text(result).font(.caption) }
                        Button("Open batch in Finder") { NSWorkspace.shared.open(selected) }
                        Divider()
                        HStack {
                            Text("Review drafts").font(.headline)
                            Spacer()
                            Button("Refresh") { perform { try refresh() } }
                        }
                        Text("Open each draft to check its copy and assets. Send approved pieces to the publisher’s Handoff folder.").foregroundStyle(.secondary)
                        ScrollView {
                            ForEach(drafts, id: \.self) { draft in
                                HStack {
                                    Button(draft.lastPathComponent) { NSWorkspace.shared.open(draft) }.lineLimit(1)
                                    Spacer()
                                    Button("Approve") {
                                        perform {
                                            try DailyProduction.approve(draft, in: selected)
                                            try refresh()
                                        }
                                    }.disabled(runner.active == selected)
                                }
                            }
                        }
                        Button("Open publisher handoff") { NSWorkspace.shared.open(selected.appendingPathComponent("Handoff")) }
                    }
                    Spacer(minLength: 0)
                }.padding(.leading, 12).frame(minWidth: 340)
            }
            if !message.isEmpty { Text(message).foregroundStyle(.secondary).textSelection(.enabled) }
        }.padding(20).frame(width: 800, height: 530)
        .onAppear { perform { try refresh() } }
        .onChange(of: selected) { _, _ in perform { try refresh() } }
        .onChange(of: runner.active) { _, _ in perform { try refresh() } }
        .alert("Generate with your configured Codex provider?", isPresented: $confirmingRun) {
            Button("Generate") { if let selected { perform { try runner.run(selected) } } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("The agent can read the report, creator profile and selected source material. Files it creates are saved in this local batch.") }
    }

    private func refresh() throws {
        _ = try DailyProduction.profile(in: DailyProduction.home)
        batches = try DailyProduction.folders(DailyProduction.home)
        if selected == nil { selected = batches.first }
        drafts = try selected.map { try DailyProduction.folders($0.appendingPathComponent("Drafts")) } ?? []
    }

    private func perform(_ action: () throws -> Void) {
        do { message = ""; try action() }
        catch { message = error.localizedDescription }
    }
}
