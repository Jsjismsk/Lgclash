// Finder renders the two real, draggable icons over this artwork. Coordinates
// are in points from the top left, matching the icon centres in installer.py.
import AppKit

let destination = URL(fileURLWithPath: CommandLine.arguments[1])
let version = CommandLine.arguments[2]
let width = 680, height = 420

func color(_ rgb: Int, _ opacity: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
            blue: CGFloat(rgb & 255) / 255, alpha: opacity)
}

func draw(in ctx: CGContext) {
    func glow(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ rgb: Int, _ opacity: CGFloat) {
        let shades = [color(rgb, opacity), color(rgb, opacity * 0.47), color(rgb, 0)]
        NSGradient(colors: shades)!.draw(fromCenter: CGPoint(x: x, y: y), radius: 0,
                                         toCenter: CGPoint(x: x, y: y), radius: radius, options: [])
    }
    func label(_ text: String, y: CGFloat, size: CGFloat, weight: NSFont.Weight,
               tracking: CGFloat = 0, ink: NSColor) {
        let value = NSAttributedString(string: text, attributes: [
            .font: NSFont.systemFont(ofSize: size, weight: weight),
            .kern: tracking, .foregroundColor: ink,
        ])
        let size = value.size()
        value.draw(at: CGPoint(x: (CGFloat(width) - size.width) / 2, y: y - size.height / 2))
    }

    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    NSGradient(colors: [color(0x17192F), color(0x10152C), color(0x101127)])!.draw(in: bounds, angle: 90)
    glow(42, 0, 320, 0xC66375, 0.6)
    glow(7, 238, 260, 0x505CEF, 0.48)
    glow(690, 234, 275, 0x196CE9, 0.7)
    glow(530, 472, 282, 0x6756CF, 0.62)
    glow(224, 500, 230, 0x357AB4, 0.26)

    // Two fans of spectral lines echo the folded edges of the app mark.
    for reflected in [false, true] {
        ctx.saveGState()
        if reflected {
            ctx.translateBy(x: CGFloat(width), y: CGFloat(height))
            ctx.scaleBy(x: -1, y: -1)
        }
        let hues = reflected ? [0x404CC4, 0x38BFFA, 0xEEF7FF, 0x968CFF, 0x337AD8]
                             : [0xE15B70, 0xFFA086, 0xFFF7DA, 0xA9B4FF, 0x6995FE]
        let ramp = NSGradient(colors: hues.map { color($0) })!
        ctx.setBlendMode(.screen)
        for i in 0...180 {
            let t = CGFloat(i) / 180
            let path = NSBezierPath()
            path.move(to: CGPoint(x: -40, y: 265 - 273 * t))
            path.curve(to: CGPoint(x: 270 - 215 * t, y: -60),
                       controlPoint1: CGPoint(x: 28 + 96 * t, y: 63 + 107 * t),
                       controlPoint2: CGPoint(x: 121 - 151 * t, y: 206 - 225 * t))
            let alpha = 0.1 + 0.56 * exp(-pow((t - 0.51) * 19, 2)) + (i % 18 == 0 ? 0.3 : 0)
            ramp.interpolatedColor(atLocation: t).withAlphaComponent(alpha).setStroke()
            path.lineWidth = 0.8
            path.stroke()
        }
        ctx.restoreGState()
    }

    // The glass tray leaves room for either localized name below the icon.
    let tray = NSBezierPath(roundedRect: NSRect(x: 66, y: 120, width: 548, height: 172),
                            xRadius: 44, yRadius: 44)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: 12), blur: 30, color: color(0x030415, 0.35).cgColor)
    color(0x151C3C, 0.58).setFill()
    tray.fill()
    ctx.restoreGState()
    ctx.saveGState()
    tray.addClip()
    NSGradient(colors: [color(0xEBF1FF, 0.19), color(0xA7AEFF, 0.08), color(0xB5DAFF, 0.14)])!
        .draw(in: tray.bounds, angle: 90)
    glow(79, 82, 245, 0xFFBED2, 0.28)
    glow(630, 267, 165, 0x5BBEFF, 0.4)
    glow(350, 180, 150, 0x77A2FF, 0.12)
    ctx.restoreGState()
    ctx.saveGState()
    ctx.addPath(CGPath(roundedRect: tray.bounds, cornerWidth: 44, cornerHeight: 44, transform: nil))
    ctx.setLineWidth(1.25)
    ctx.replacePathWithStrokedPath()
    ctx.clip()
    NSGradient(colors: [color(0xFFECDB, 0.85), color(0xDCE2FF, 0.13), color(0xDDFCFF, 0.72)])!
        .draw(in: tray.bounds, angle: 20)
    ctx.restoreGState()

    // Finder draws dark filenames over custom image backgrounds even when
    // the window chrome is dark. Keep the names themselves native.
    for x: CGFloat in [182, 498] {
        let caption = NSBezierPath(roundedRect: NSRect(x: x - 70, y: 249, width: 140, height: 28),
                                   xRadius: 14, yRadius: 14)
        NSGradient(colors: [color(0xF7F4FF, 0.86), color(0xB9DAFF, 0.72)])!
            .draw(in: caption, angle: 100)
        color(0xF1F7FF, 0.7).setStroke()
        caption.lineWidth = 0.75
        caption.stroke()
    }

    // One directional cue, with a fine strand of light trailing the arrow.
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: 12, color: color(0x7CBEFF, 0.84).cgColor)
    let arrow = NSBezierPath()
    arrow.move(to: CGPoint(x: 366, y: 176))
    arrow.line(to: CGPoint(x: 383, y: 193))
    arrow.line(to: CGPoint(x: 366, y: 210))
    arrow.lineWidth = 5
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    color(0xF1FCFF).setStroke()
    arrow.stroke()
    let shaft = NSBezierPath(roundedRect: CGRect(x: 289, y: 190.5, width: 94, height: 5), xRadius: 2.5, yRadius: 2.5)
    NSGradient(colors: [color(0xC4B7FF, 0.12), color(0xB5D8FF), color(0xF1FCFF)])!
        .draw(in: shaft, angle: 0)
    ctx.restoreGState()

    label("Lgclash", y: 51, size: 38, weight: .bold, tracking: -1, ink: .white)
    label("macOS  ·  \(version)", y: 89, size: 14, weight: .medium, tracking: 0.3, ink: color(0xC3C9E7))
    label("将 Lgclash 拖到右侧的「应用程序」文件夹", y: 338, size: 18, weight: .semibold, ink: .white)
    label("Drag Lgclash to Applications to install.", y: 368, size: 14, weight: .regular, ink: color(0xCCD4F2))
}

// dmgbuild combines both scales into a multi-resolution TIFF for Finder.
for scale in [1, 2] {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width * scale, pixelsHigh: height * scale,
                                  bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                  colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!.cgContext
    context.translateBy(x: 0, y: CGFloat(height * scale))
    context.scaleBy(x: CGFloat(scale), y: -CGFloat(scale))
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: true)
    draw(in: context)
    let filename = scale == 1 ? "installer.png" : "installer@2x.png"
    try bitmap.representation(using: .png, properties: [:])!.write(to: destination.appendingPathComponent(filename))
}
