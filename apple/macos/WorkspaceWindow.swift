import AppKit

// WKWebView consumes the titlebar background. Retain the actual press until
// the local page identifies an empty hit, then let AppKit move the window.
@MainActor final class WorkspaceWindow: NSWindow {
    private var press: NSEvent?

    override func sendEvent(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown:
            press = event
        case .leftMouseUp, .rightMouseDown, .otherMouseDown, .keyDown:
            press = nil
        default: break
        }
        super.sendEvent(event)
    }

    static func acceptsPress(point: NSPoint, expected: NSPoint, age: TimeInterval,
                             buttons: Int, fullScreen: Bool) -> Bool {
        !fullScreen && buttons & 1 == 1 && age >= 0 && age < 0.75 &&
        abs(point.x - expected.x) <= 3 && abs(point.y - expected.y) <= 3
    }

    func dragFromWebContent(x: CGFloat, y: CGFloat) {
        guard let event = press, let view = contentView, isKeyWindow, isMovable,
              event.window === self, event.type == .leftMouseDown,
              !event.modifierFlags.contains(.control) else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        let webPoint = NSPoint(x: p.x, y: view.isFlipped ? p.y : view.bounds.height - p.y)
        guard Self.acceptsPress(point: webPoint, expected: NSPoint(x: x, y: y),
                                age: ProcessInfo.processInfo.systemUptime - event.timestamp,
                                buttons: NSEvent.pressedMouseButtons, fullScreen: styleMask.contains(.fullScreen))
        else { return }
        // AppKit may consume the release. Never keep a usable stale event.
        press = nil
        performDrag(with: event)
    }
}
