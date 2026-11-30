import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO

public final class ShareCardFaceRendererModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareCardFaceRenderer")
    AsyncFunction("render") { (original: String, rectangles: [Int], rgb: Int) in
      try renderFaceCovers(original, rectangles, rgb)
    }
  }
}

private enum FaceRenderError: Error {
  case render
}

private let width = 1080
private let height = 1350
private let maxBytes = 3 * 1024 * 1024

private func renderFaceCovers(_ original: String, _ rectangles: [Int], _ rgb: Int) throws -> String {
  guard original.utf8.count <= 4 * ((maxBytes + 2) / 3),
    let input = Data(base64Encoded: original), input.count <= maxBytes,
    (4...128).contains(rectangles.count), rectangles.count.isMultiple(of: 4),
    (0...0xFFFFFF).contains(rgb),
    let source = CGImageSourceCreateWithData(input as CFData, nil),
    CGImageSourceGetType(source) as String? == "public.png",
    CGImageSourceGetCount(source) == 1,
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    properties[kCGImagePropertyPixelWidth] as? Int == width,
    properties[kCGImagePropertyPixelHeight] as? Int == height,
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
    let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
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
    guard (72..<1008).contains(x), (240..<1140).contains(y),
      (1...(1008 - x)).contains(coverWidth), (1...(1140 - y)).contains(coverHeight)
    else { throw FaceRenderError.render }
    context.fill(CGRect(x: x, y: height - y - coverHeight, width: coverWidth, height: coverHeight))
  }

  let encoded = NSMutableData()
  guard let result = context.makeImage(),
    let destination = CGImageDestinationCreateWithData(encoded, "public.png" as CFString, 1, nil)
  else { throw FaceRenderError.render }
  CGImageDestinationAddImage(destination, result, nil)
  guard CGImageDestinationFinalize(destination), encoded.length <= maxBytes + 16 * 1024
  else { throw FaceRenderError.render }
  return encoded.base64EncodedString()
}
