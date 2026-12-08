import Foundation
import Vision
import AppKit
for path in CommandLine.arguments.dropFirst() {
 let u=URL(fileURLWithPath:path)
 do {let req=VNRecognizeTextRequest();req.recognitionLevel = .accurate;try VNImageRequestHandler(url:u).perform([req]);let t=(req.results ?? []).compactMap{$0.topCandidates(1).first?.string}.joined(separator:"\n");print("FILE: \(path)\n\(t)\nEND FILE") } catch { print("FAILED: \(path) \(error)") }
}
