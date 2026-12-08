import Foundation
import Vision
import AppKit
for path in CommandLine.arguments.dropFirst() {
 let request = VNDetectBarcodesRequest()
 request.symbologies = [.qr]
 do {
  try VNImageRequestHandler(url:URL(fileURLWithPath:path)).perform([request])
  print(URL(fileURLWithPath:path).lastPathComponent,request.results?.compactMap(\.payloadStringValue) ?? [])
 } catch { print(error) }
}
