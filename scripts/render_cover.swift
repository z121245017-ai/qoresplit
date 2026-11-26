import AppKit
import CoreGraphics
import Foundation

let width = 1920
let height = 1080
let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "docs/cover-1920x1080.png"

let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
    data: nil,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: width * 4,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
    fatalError("Failed to create CGContext")
}

func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1.0) -> CGColor {
    CGColor(colorSpace: colorSpace, components: [r / 255.0, g / 255.0, b / 255.0, a])!
}

// Background deep navy gradient
let bgColors = [rgba(7, 11, 20), rgba(11, 20, 38), rgba(7, 13, 25)] as CFArray
let bgGrad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 0.55, 1.0])!
ctx.drawLinearGradient(bgGrad, start: CGPoint(x: 0, y: CGFloat(height)), end: CGPoint(x: CGFloat(width), y: 0), options: [])

// Subtle quantum radial glows
func drawGlow(cx: CGFloat, cy: CGFloat, radius: CGFloat, color: CGColor) {
    let transparent = CGColor(colorSpace: colorSpace, components: [0, 0, 0, 0])!
    let grad = CGGradient(colorsSpace: colorSpace, colors: [color, transparent] as CFArray, locations: [0.0, 1.0])!
    ctx.drawRadialGradient(grad, startCenter: CGPoint(x: cx, y: cy), startRadius: 0, endCenter: CGPoint(x: cx, y: cy), endRadius: radius, options: [])
}
drawGlow(cx: 340, cy: 840, radius: 560, color: rgba(45, 212, 191, 0.19))
drawGlow(cx: 1580, cy: 260, radius: 580, color: rgba(56, 189, 248, 0.18))
drawGlow(cx: 1180, cy: 780, radius: 420, color: rgba(129, 140, 248, 0.12))

// Subtle architectural grid lines
ctx.setStrokeColor(rgba(148, 163, 184, 0.06))
ctx.setLineWidth(1)
for x in stride(from: 80, to: width, by: 80) {
    ctx.move(to: CGPoint(x: x, y: 0))
    ctx.addLine(to: CGPoint(x: x, y: height))
}
for y in stride(from: 80, to: height, by: 80) {
    ctx.move(to: CGPoint(x: 0, y: y))
    ctx.addLine(to: CGPoint(x: width, y: y))
}
ctx.strokePath()

func roundedRectPath(_ rect: CGRect, radius: CGFloat) -> CGPath {
    CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
}

func fillAndStrokeCard(_ rect: CGRect, radius: CGFloat, fill: CGColor, stroke: CGColor, lineWidth: CGFloat = 1.5) {
    let path = roundedRectPath(rect, radius: radius)
    ctx.addPath(path)
    ctx.setFillColor(fill)
    ctx.fillPath()
    ctx.addPath(path)
    ctx.setStrokeColor(stroke)
    ctx.setLineWidth(lineWidth)
    ctx.strokePath()
}

// Helper for drawing crisp text via NSGraphicsContext (flipped = false, standard AppKit coords)
let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: false)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = nsCtx

func drawText(_ text: String, x: CGFloat, y: CGFloat, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor, mono: Bool = false) {
    let font: NSFont = mono
        ? NSFont.monospacedSystemFont(ofSize: size, weight: weight)
        : NSFont.systemFont(ofSize: size, weight: weight)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
    ]
    (text as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: attrs)
}

let cText = NSColor(srgbRed: 241/255, green: 245/255, blue: 249/255, alpha: 1)
let cMuted = NSColor(srgbRed: 148/255, green: 163/255, blue: 184/255, alpha: 1)
let cTeal = NSColor(srgbRed: 45/255, green: 212/255, blue: 191/255, alpha: 1)
let cCyan = NSColor(srgbRed: 56/255, green: 189/255, blue: 248/255, alpha: 1)
let cEmerald = NSColor(srgbRed: 16/255, green: 185/255, blue: 129/255, alpha: 1)
let cAmber = NSColor(srgbRed: 245/255, green: 158/255, blue: 11/255, alpha: 1)

// Left column: Brand Emblem + Title + Copy + Feature Pills
let emblemRect = CGRect(x: 110, y: 842, width: 84, height: 84)
fillAndStrokeCard(emblemRect, radius: 22, fill: rgba(16, 42, 62, 0.9), stroke: rgba(45, 212, 191, 0.55), lineWidth: 2)

// Geometric prism mark inside emblem
ctx.saveGState()
ctx.beginPath()
ctx.move(to: CGPoint(x: 130, y: 904))
ctx.addLine(to: CGPoint(x: 174, y: 904))
ctx.addLine(to: CGPoint(x: 158, y: 884))
ctx.addLine(to: CGPoint(x: 174, y: 864))
ctx.addLine(to: CGPoint(x: 130, y: 864))
ctx.addLine(to: CGPoint(x: 146, y: 884))
ctx.closePath()
ctx.setFillColor(rgba(45, 212, 191, 0.25))
ctx.fillPath()
ctx.beginPath()
ctx.move(to: CGPoint(x: 130, y: 904))
ctx.addLine(to: CGPoint(x: 174, y: 904))
ctx.addLine(to: CGPoint(x: 158, y: 884))
ctx.addLine(to: CGPoint(x: 174, y: 864))
ctx.addLine(to: CGPoint(x: 130, y: 864))
ctx.addLine(to: CGPoint(x: 146, y: 884))
ctx.closePath()
ctx.setStrokeColor(rgba(45, 212, 191, 0.95))
ctx.setLineWidth(3.5)
ctx.setLineJoin(.round)
ctx.strokePath()
ctx.restoreGState()

// Top pill
fillAndStrokeCard(CGRect(x: 214, y: 864, width: 468, height: 42), radius: 21, fill: rgba(16, 185, 129, 0.14), stroke: rgba(16, 185, 129, 0.42), lineWidth: 1.5)
drawText("QORECHAIN DEVELOPER FEST  ·  QUANTUM PASS", x: 238, y: 877, size: 14.5, weight: .semibold, color: cTeal, mono: true)

// Main Headline
drawText("QoreSplit", x: 110, y: 695, size: 108, weight: .bold, color: cText)
drawText("Post-Quantum Group Bill Split &", x: 110, y: 615, size: 38, weight: .semibold, color: cCyan)
drawText("Hybrid-Signed Settlement on Diana", x: 110, y: 565, size: 38, weight: .semibold, color: cText)

drawText("Collapse multi-party group expenses into exact minimal", x: 110, y: 486, size: 24, weight: .regular, color: cMuted)
drawText("ML-DSA-87 + secp256k1 hybrid transfers with zero rounding drift,", x: 110, y: 452, size: 24, weight: .regular, color: cMuted)
drawText("live 0x...0a02 PQC verification, and deterministic SHA-256 receipts.", x: 110, y: 418, size: 24, weight: .regular, color: cMuted)

// Three highlight pills at bottom-left
let badges: [(String, String, CGColor, NSColor)] = [
    ("HYBRID SIGNING", "ML-DSA-87 + secp256k1", rgba(16, 185, 129, 0.35), cEmerald),
    ("EXACT ENGINE", "Integer Micro-Units (Σ = 0)", rgba(56, 189, 248, 0.35), cCyan),
    ("EVM PRECOMPILE", "SplitLedger.sol · 0x...0a02", rgba(129, 140, 248, 0.4), cTeal),
]
for (idx, item) in badges.enumerated() {
    let bx = 110 + CGFloat(idx) * 282
    let rect = CGRect(x: bx, y: 246, width: 264, height: 102)
    fillAndStrokeCard(rect, radius: 16, fill: rgba(15, 23, 42, 0.85), stroke: item.2, lineWidth: 1.5)
    drawText(item.0, x: bx + 20, y: 312, size: 13, weight: .bold, color: item.3, mono: true)
    drawText(item.1, x: bx + 20, y: 274, size: 17, weight: .semibold, color: cText)
}

// Footer line left
drawText("Built with create-qorechain-dapp@0.14.0 · @qorechain/sdk · @qorechain/evm · @qorechain/qoresign", x: 110, y: 120, size: 16, weight: .medium, color: cMuted, mono: true)
drawText("qorechain-diana (Native)  +  EVM Chain ID 9800  ·  MIT License", x: 110, y: 88, size: 16, weight: .medium, color: cTeal, mono: true)

// Right side: Mockup Quantum Settlement Card
let panelRect = CGRect(x: 1030, y: 155, width: 780, height: 775)
fillAndStrokeCard(panelRect, radius: 26, fill: rgba(13, 20, 36, 0.92), stroke: rgba(148, 163, 184, 0.25), lineWidth: 2)

// Card Header
drawText("Minimum Cash-Flow Settlement Plan", x: 1072, y: 868, size: 26, weight: .bold, color: cText)
fillAndStrokeCard(CGRect(x: 1545, y: 862, width: 224, height: 38), radius: 19, fill: rgba(56, 189, 248, 0.16), stroke: rgba(56, 189, 248, 0.45), lineWidth: 1.5)
drawText("6 EXPENSES  →  3 TXS", x: 1564, y: 873, size: 15, weight: .bold, color: cCyan, mono: true)
drawText("billHash: 7f92a4c1e8b305d2...  ·  Σ netMicro = 0", x: 1072, y: 834, size: 15, weight: .medium, color: cMuted, mono: true)

// 3 Transfer leg cards
let legs: [(String, String, String, String, NSColor)] = [
    ("Leg #0", "You (Host)  →  Maya (PQC Eng)", "13.50 QOR", "qoresplit:v1:7f92a4c1e8b305d2:0 · ML-DSA-87", cTeal),
    ("Leg #1", "Sora (Design)  →  Maya (PQC Eng)", "22.50 QOR", "qoresplit:v1:7f92a4c1e8b305d2:1 · ML-DSA-87", cTeal),
    ("Leg #2", "Liam (EVM Dev)  →  Maya (PQC Eng)", "11.50 QOR", "qoresplit:v1:7f92a4c1e8b305d2:2 · ML-DSA-87", cTeal),
]

for (idx, leg) in legs.enumerated() {
    let ly = 668 - CGFloat(idx) * 140
    let lr = CGRect(x: 1072, y: ly, width: 696, height: 118)
    fillAndStrokeCard(lr, radius: 16, fill: rgba(7, 11, 20, 0.8), stroke: rgba(45, 212, 191, 0.34), lineWidth: 1.5)
    drawText(leg.0, x: 1096, y: ly + 82, size: 14, weight: .bold, color: cCyan, mono: true)
    drawText(leg.1, x: 1170, y: ly + 79, size: 21, weight: .semibold, color: cText)
    drawText(leg.2, x: 1620, y: ly + 79, size: 22, weight: .bold, color: leg.4, mono: true)
    drawText(leg.3, x: 1096, y: ly + 42, size: 14, weight: .medium, color: cMuted, mono: true)
    drawText("Fee: 40,000 uqor / 400k gas (0.10/gas) · window.qorex.native.signAndBroadcast", x: 1096, y: ly + 17, size: 12.5, weight: .regular, color: cMuted, mono: true)
}

// Bottom PQC Verification Strip inside card
let verRect = CGRect(x: 1072, y: 196, width: 696, height: 166)
fillAndStrokeCard(verRect, radius: 16, fill: rgba(16, 185, 129, 0.08), stroke: rgba(16, 185, 129, 0.4), lineWidth: 1.5)
drawText("LIVE DIANA TESTNET POST-QUANTUM ATTESTATION", x: 1096, y: 326, size: 14, weight: .bold, color: cEmerald, mono: true)
drawText("✓  PQCHybridSignature · algorithm_id = 1 (ML-DSA-87 / Dilithium5 · 4,627 B)", x: 1096, y: 288, size: 14.5, weight: .semibold, color: cText)
drawText("✓  On-Chain Events: pqc_verify (algorithm_active) + pqc_hybrid_verify (verified)", x: 1096, y: 256, size: 14.5, weight: .medium, color: cMuted)
drawText("✓  EVM Precompile 0x...0a02: pqcKeyStatus → possessionProven && algorithmId == 1", x: 1096, y: 224, size: 14.5, weight: .medium, color: cAmber)

NSGraphicsContext.restoreGraphicsState()

guard let cgImage = ctx.makeImage() else {
    fatalError("Failed to create CGImage")
}
let rep = NSBitmapImageRep(cgImage: cgImage)
guard let pngData = rep.representation(using: .png, properties: [:]) else {
    fatalError("Failed to encode PNG")
}
try pngData.write(to: URL(fileURLWithPath: outPath))
print("Rendered \(width)x\(height) cover image -> \(outPath) (\(pngData.count) bytes)")
