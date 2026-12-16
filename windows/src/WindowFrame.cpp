#include "Shell.h"

#include <QApplication>
#include <QSettings>
#include <QTimer>
#include <dwmapi.h>
#include <windowsx.h>
#include <algorithm>

using Microsoft::WRL::ComPtr;

namespace {
constexpr UINT_PTR settleTimer = 0x4c47;
constexpr COLORREF lightBackground = RGB(246, 244, 248);
constexpr COLORREF darkBackground = RGB(21, 19, 27);

UINT dpi(HWND hwnd) {
    return GetDpiForWindow(hwnd);
}

void scaleSurface(IDCompositionVisual *root, IDCompositionDevice *device, float sx, float sy) {
    const D2D_MATRIX_3X2_F transform{sx, 0, 0, sy, 0, 0};
    root->SetTransform(transform);
    device->Commit();
}
}

void Shell::initFrame() {
    setWindowFlags(Qt::Window | Qt::FramelessWindowHint | Qt::WindowSystemMenuHint |
                   Qt::WindowMinMaxButtonsHint | Qt::WindowCloseButtonHint);
    // The compositor paints the content. Don't allocate a QWidget backing
    // bitmap the size of the entire monitor for each resizing step.
    setAttribute(Qt::WA_PaintOnScreen);
    setAttribute(Qt::WA_NoSystemBackground);
    const auto hwnd = reinterpret_cast<HWND>(winId());
    const auto style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    SetWindowLongPtrW(hwnd, GWL_STYLE, (style & ~WS_POPUP) | WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN);
    // Keep native shadow, Snap and keyboard sizing, with no caption or painted border.
    const COLORREF border = 0xfffffffe; // DWMWA_COLOR_NONE
    DwmSetWindowAttribute(hwnd, 34, &border, sizeof(border));
    const DWORD round = 2; // DWMWA_WINDOW_CORNER_PREFERENCE / DWMWCP_ROUND
    nativeCorners = SUCCEEDED(DwmSetWindowAttribute(hwnd, 33, &round, sizeof(round)));
    const auto dark = QSettings().value("window/dark", qApp->palette().window().color().lightness() < 128).toBool();
    applyTheme(dark);
    qputenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", dark ? "FF15131B" : "FFF6F4F8");
    SetWindowPos(hwnd, nullptr, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE |
                 SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
    updateCorners();
}

void Shell::updateCorners() {
    if (nativeCorners) return;
    // Windows 10 lacks the DWM corner preference. Windows owns the region
    // after a successful SetWindowRgn, including when replacing a prior one.
    const auto hwnd = reinterpret_cast<HWND>(winId());
    if (IsIconic(hwnd)) return;
    RECT bounds{};
    GetWindowRect(hwnd, &bounds);
    const SIZE size{bounds.right - bounds.left, bounds.bottom - bounds.top};
    const bool maximized = IsZoomed(hwnd);
    if (size.cx == regionSize.cx && size.cy == regionSize.cy && maximized == regionMaximized) return;
    regionSize = size;
    regionMaximized = maximized;
    const int diameter = MulDiv(20, dpi(hwnd), 96);
    HRGN region = maximized ? nullptr : CreateRoundRectRgn(0, 0, size.cx+1, size.cy+1, diameter, diameter);
    if (!SetWindowRgn(hwnd, region, TRUE) && region) DeleteObject(region);
}

void Shell::applyTheme(bool dark) {
    const auto hwnd = reinterpret_cast<HWND>(winId());
    if (dark != darkTheme) {
        darkTheme = dark;
        QSettings().setValue("window/dark", dark);
        InvalidateRect(hwnd, nullptr, FALSE);
    }
    const BOOL useDark = dark;
    DwmSetWindowAttribute(hwnd, 20, &useDark, sizeof(useDark));
    ComPtr<ICoreWebView2Controller2> background;
    if (controller && SUCCEEDED(controller->QueryInterface(IID_ICoreWebView2Controller2,
            reinterpret_cast<void **>(background.GetAddressOf())))) {
        const auto color = dark ? darkBackground : lightBackground;
        background->put_DefaultBackgroundColor({255, GetRValue(color), GetGValue(color), GetBValue(color)});
    }
}

void Shell::reportWindow() {
    if (ready)
        send({{"event", "frame"}, {"maximized", bool(IsZoomed(reinterpret_cast<HWND>(winId())))},
              {"composited", bool(composition)}});
}

void Shell::updateBounds() {
    if (!controller) return;
    const auto hwnd = reinterpret_cast<HWND>(winId());
    RECT rect{};
    if (IsIconic(hwnd) || !GetClientRect(hwnd, &rect) || !rect.right || !rect.bottom) return;
    if (surface.cx == rect.right && surface.cy == rect.bottom) return;
    surface = {rect.right, rect.bottom};
    if (inSizeMove && !resizing) {
        resizing = true;
        send({{"event", "sizing"}, {"active", true}});
    }
    if (composition && resizing && viewport.cx && viewport.cy) {
        // Present the last complete web surface at the latest physical size.
        // A live drag never waits on Chromium layout, WebGL allocation or JS.
        scaleSurface(root.Get(), device.Get(), float(surface.cx) / viewport.cx,
                     float(surface.cy) / viewport.cy);
        SetTimer(hwnd, settleTimer, 110, nullptr);
        return;
    }
    controller->put_Bounds(rect);
    viewport = surface;
}

void Shell::endResize() {
    if (!resizing) return;
    KillTimer(reinterpret_cast<HWND>(winId()), settleTimer);
    resizing = false;
    if (composition && controller) {
        controller->put_Bounds({0, 0, surface.cx, surface.cy});
        viewport = surface;
        scaleSurface(root.Get(), device.Get(), 1, 1);
    }
    send({{"event", "sizing"}, {"active", false}});
}

int Shell::hitTest(POINT point) {
    const auto hwnd = reinterpret_cast<HWND>(winId());
    ScreenToClient(hwnd, &point);
    RECT rect{};
    GetClientRect(hwnd, &rect);
    const UINT scale = dpi(hwnd);
    if (!IsZoomed(hwnd)) {
        const int border = MulDiv(6, scale, 96);
        const bool left = point.x < border, right = point.x >= rect.right - border;
        if (point.y < border) return left ? HTTOPLEFT : right ? HTTOPRIGHT : HTTOP;
        if (point.y >= rect.bottom - border) return left ? HTBOTTOMLEFT : right ? HTBOTTOMRIGHT : HTBOTTOM;
        if (left) return HTLEFT;
        if (right) return HTRIGHT;
    }
    if (point.y < MulDiv(58, scale, 96)) {
        COREWEBVIEW2_NON_CLIENT_REGION_KIND kind{};
        if (regions && SUCCEEDED(regions->GetNonClientRegionAtPoint(point, &kind)))
            return kind == COREWEBVIEW2_NON_CLIENT_REGION_KIND_CAPTION ? HTCAPTION : HTCLIENT;
        if (point.x > MulDiv(185, scale, 96) && point.x < rect.right - MulDiv(320, scale, 96))
            return HTCAPTION;
    }
    return HTCLIENT;
}

bool Shell::routeMouse(const MSG &msg) {
    if (!composition) return false;
    const UINT kind = msg.message;
    const HWND hwnd = msg.hwnd;
    if (kind == WM_SETCURSOR && LOWORD(msg.lParam) == HTCLIENT) {
        HCURSOR cursor{};
        if (SUCCEEDED(composition->get_Cursor(&cursor))) {
            SetCursor(cursor);
            return true;
        }
    }
    if (kind == WM_MOUSELEAVE) {
        trackingMouse = false;
        composition->SendMouseInput(COREWEBVIEW2_MOUSE_EVENT_KIND_LEAVE,
            COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_NONE, 0, {});
        return true;
    }
    if (kind < WM_MOUSEFIRST || kind > WM_MOUSEHWHEEL) return false;
    POINT point{GET_X_LPARAM(msg.lParam), GET_Y_LPARAM(msg.lParam)};
    const auto flags = LOWORD(msg.wParam);
    UINT data = 0;
    if (kind == WM_MOUSEWHEEL || kind == WM_MOUSEHWHEEL) {
        ScreenToClient(hwnd, &point);
        data = UINT(GET_WHEEL_DELTA_WPARAM(msg.wParam));
    } else if (kind >= WM_XBUTTONDOWN && kind <= WM_XBUTTONDBLCLK) {
        data = GET_XBUTTON_WPARAM(msg.wParam);
    }
    if (kind == WM_MOUSEMOVE && !trackingMouse) {
        TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, hwnd, 0};
        trackingMouse = TrackMouseEvent(&track);
    }
    if (kind == WM_LBUTTONDOWN || kind == WM_RBUTTONDOWN || kind == WM_MBUTTONDOWN ||
        kind == WM_LBUTTONDBLCLK || kind == WM_RBUTTONDBLCLK || kind == WM_MBUTTONDBLCLK) {
        SetCapture(hwnd);
        controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    }
    if (resizing && surface.cx && surface.cy) {
        point.x = MulDiv(point.x, viewport.cx, surface.cx);
        point.y = MulDiv(point.y, viewport.cy, surface.cy);
    }
    const auto hr = composition->SendMouseInput(static_cast<COREWEBVIEW2_MOUSE_EVENT_KIND>(kind),
        static_cast<COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS>(flags), data, point);
    if ((kind == WM_LBUTTONUP || kind == WM_RBUTTONUP || kind == WM_MBUTTONUP) &&
        !(flags & (MK_LBUTTON | MK_RBUTTON | MK_MBUTTON)) && GetCapture() == hwnd) ReleaseCapture();
    return SUCCEEDED(hr);
}

bool Shell::nativeEvent(const QByteArray &type, void *message, qintptr *result) {
    const MSG &msg = *static_cast<MSG *>(message);
    *result = 0;
    switch (msg.message) {
    case WM_NCCALCSIZE:
        if (IsZoomed(msg.hwnd)) {
            // Both forms of WM_NCCALCSIZE start with the new window rect.
            auto &rect = *reinterpret_cast<RECT *>(msg.lParam);
            MONITORINFO monitor{sizeof(MONITORINFO)};
            if (GetMonitorInfoW(MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST), &monitor))
                rect = monitor.rcWork;
        }
        return true;
    case WM_NCHITTEST:
        *result = hitTest({GET_X_LPARAM(msg.lParam), GET_Y_LPARAM(msg.lParam)});
        return true;
    case WM_ERASEBKGND:
        *result = 1;
        return true;
    case WM_PAINT: {
        PAINTSTRUCT paint{};
        HDC dc = BeginPaint(msg.hwnd, &paint);
        SetDCBrushColor(dc, darkTheme ? darkBackground : lightBackground);
        FillRect(dc, &paint.rcPaint, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
        EndPaint(msg.hwnd, &paint);
        return true;
    }
    case WM_ENTERSIZEMOVE:
        inSizeMove = true;
        break;
    case WM_EXITSIZEMOVE:
        inSizeMove = false;
        endResize();
        updateBounds();
        break;
    case WM_TIMER:
        if (msg.wParam == settleTimer) {
            endResize();
            return true;
        }
        break;
    case WM_SIZE:
        updateCorners();
        updateBounds();
        break;
    case WM_DPICHANGED:
        endResize();
        QTimer::singleShot(0, this, &Shell::updateBounds);
        break;
    default:
        if (routeMouse(msg)) {
            *result = 1;
            return true;
        }
    }
    return QWidget::nativeEvent(type, message, result);
}
