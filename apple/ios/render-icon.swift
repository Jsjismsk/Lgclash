import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

guard CommandLine.arguments.count == 3 else { exit(2) }
let sourceURL = URL(fileURLWithPath: CommandLine.arguments[1])
let targetURL = URL(fileURLWithPath: CommandLine.arguments[2])
let size = 1024
let frame = CGRect(x: 0, y: 0, width: size, height: size)
guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { exit(1) }
context.setFillColor(red: 16.0 / 255, green: 25.0 / 255, blue: 39.0 / 255, alpha: 1)
context.fill(frame)
context.interpolationQuality = .high
context.draw(image, in: frame)
guard let icon = context.makeImage(),
      let output = CGImageDestinationCreateWithURL(targetURL as CFURL, UTType.png.identifier as CFString, 1, nil) else { exit(1) }
CGImageDestinationAddImage(output, icon, nil)
guard CGImageDestinationFinalize(output) else { exit(1) }
