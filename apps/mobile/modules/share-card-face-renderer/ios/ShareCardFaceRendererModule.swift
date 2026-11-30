import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
#if DEBUG
import Vision
#endif

public final class ShareCardFaceRendererModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareCardFaceRenderer")
    AsyncFunction("render") { (original: String, rectangles: [Int], rgb: Int) in
      try renderFaceCovers(original, rectangles, rgb)
    }
    #if DEBUG
    AsyncFunction("renderWithMetrics") { (original: String, rectangles: [Int], rgb: Int) in
      try measureEncoder(original, rectangles, rgb)
    }
    AsyncFunction("probeFaceDetector") { (original: String) in
      try probeFaceDetector(original)
    }
    #endif
  }
}

private enum FaceRenderError: Error {
  case render
}

private let width = 1080
private let height = 1350
private let maxBytes = 3 * 1024 * 1024
private let photoLeft = 72
private let photoTop = 240
private let photoWidth = 936
private let photoHeight = 900

private func loadCard(_ original: String) throws -> CGImage {
  guard original.utf8.count <= 4 * ((maxBytes + 2) / 3),
    let input = Data(base64Encoded: original), input.count <= maxBytes,
    let source = CGImageSourceCreateWithData(input as CFData, nil),
    CGImageSourceGetType(source) as String? == "public.png",
    CGImageSourceGetCount(source) == 1,
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    properties[kCGImagePropertyPixelWidth] as? Int == width,
    properties[kCGImagePropertyPixelHeight] as? Int == height,
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { throw FaceRenderError.render }
  return image
}

private func renderFaceCovers(
  _ original: String, _ rectangles: [Int], _ rgb: Int, sample: (() -> Void)? = nil
) throws -> String {
  guard (4...128).contains(rectangles.count), rectangles.count.isMultiple(of: 4),
    (0...0xFFFFFF).contains(rgb) else { throw FaceRenderError.render }
  let image = try loadCard(original)
  sample?()
  guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
    let context = CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
      space: sRGB, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    ) else { throw FaceRenderError.render }

  context.setAllowsAntialiasing(false)
  context.interpolationQuality = .none
  context.setBlendMode(.copy)
  context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
  context.setFillColor(red: CGFloat(rgb >> 16) / 255,
    green: CGFloat((rgb >> 8) & 255) / 255, blue: CGFloat(rgb & 255) / 255, alpha: 1)
  for index in stride(from: 0, to: rectangles.count, by: 4) {
    let x = rectangles[index]
    let y = rectangles[index + 1]
    let coverWidth = rectangles[index + 2]
    let coverHeight = rectangles[index + 3]
    let right = photoLeft + photoWidth
    let bottom = photoTop + photoHeight
    guard (photoLeft..<right).contains(x), (photoTop..<bottom).contains(y),
      (1...(right - x)).contains(coverWidth), (1...(bottom - y)).contains(coverHeight)
    else { throw FaceRenderError.render }
    context.fill(CGRect(x: x, y: height - y - coverHeight, width: coverWidth, height: coverHeight))
  }

  let encoded = NSMutableData()
  guard let result = context.makeImage(),
    let destination = CGImageDestinationCreateWithData(encoded, "public.png" as CFString, 1, nil)
  else { throw FaceRenderError.render }
  sample?()
  CGImageDestinationAddImage(destination, result, nil)
  guard CGImageDestinationFinalize(destination), encoded.length <= maxBytes + 16 * 1024
  else { throw FaceRenderError.render }
  let resultBase64 = encoded.base64EncodedString()
  sample?()
  return resultBase64
}

#if DEBUG
private func requireOwnedEvidenceBuild() throws {
  guard Bundle.main.bundleIdentifier == "com.couturecast.story68"
  else { throw FaceRenderError.render }
}

private func footprintKiB() -> Int {
  var info = task_vm_info_data_t()
  var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
  let capacity = Int(count)
  let result = withUnsafeMutablePointer(to: &info) { pointer in
    pointer.withMemoryRebound(to: integer_t.self, capacity: capacity) {
      task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
    }
  }
  return result == KERN_SUCCESS ? Int(info.phys_footprint / 1024) : 0
}

private func measureEncoder(_ original: String, _ rectangles: [Int], _ rgb: Int) throws -> [String: Any] {
  try requireOwnedEvidenceBuild()
  let start = DispatchTime.now().uptimeNanoseconds
  let before = footprintKiB()
  var peak = before
  let pngBase64 = try renderFaceCovers(original, rectangles, rgb) {
    peak = max(peak, footprintKiB())
  }
  let elapsed = DispatchTime.now().uptimeNanoseconds - start
  return [
    "pngBase64": pngBase64,
    "metrics": ["elapsedMs": Int(elapsed / 1_000_000), "beforeKiB": before, "peakKiB": peak],
  ]
}

private func probeFaceDetector(_ original: String) throws -> [String: Any] {
  try requireOwnedEvidenceBuild()
  let start = DispatchTime.now().uptimeNanoseconds
  let image = try loadCard(original)
  guard let photo = image.cropping(to: CGRect(x: photoLeft, y: photoTop, width: photoWidth, height: photoHeight))
  else { throw FaceRenderError.render }
  let request = VNDetectFaceRectanglesRequest()
  try VNImageRequestHandler(cgImage: photo, options: [:]).perform([request])
  let bounds = CGRect(x: 0, y: 0, width: 1, height: 1)
  let boxes = (request.results ?? []).compactMap { face -> [String: Double]? in
    let box = face.boundingBox.intersection(bounds)
    guard !box.isEmpty else { return nil }
    return [
      "x": Double(photoLeft) + box.minX * Double(photoWidth),
      "y": Double(photoTop) + (1 - box.maxY) * Double(photoHeight),
      "width": box.width * Double(photoWidth), "height": box.height * Double(photoHeight),
    ]
  }
  let elapsed = DispatchTime.now().uptimeNanoseconds - start
  return ["elapsedMs": Int(elapsed / 1_000_000), "boxes": boxes]
}
#endif
