#include "Shell.h"
#include "WebCallback.h"
#include <QApplication>
#include <QDir>
#include <QElapsedTimer>
#include <QFile>
#include <QJsonDocument>
#include <QPointer>
#include <QTimer>
#include <shlwapi.h>
#include <algorithm>
#include <cmath>

namespace {
const QStringList pages = {"overview", "profiles", "proxies", "connections", "rules", "logs", "appearance", "settings"};
}

// Smoke runs use a unique data directory, the installed WebView2 runtime and
// the same web bundle as production. Capture only the test window.
void Shell::checkPage() {
    const auto script = LR"js((() => {
        const shell = document.querySelector('.app-shell')
        const title = document.querySelector('#app-route-heading')
        let renderer = ''
        if (!location.hash) {
            const gl = document.createElement('canvas').getContext('webgl2')
            const info = gl?.getExtension('WEBGL_debug_renderer_info')
            if (info) renderer = gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
            gl?.getExtension('WEBGL_lose_context')?.loseContext()
        }
        return {
            origin: location.origin,
            native: !!window.chrome?.webview,
            visibility: document.visibilityState,
            fonts: document.fonts.status,
            motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
            platform: shell?.dataset.platform,
            mode: shell?.dataset.graphics,
            renderer,
            page: location.hash.slice(1) || 'overview',
            title: title?.textContent,
            splitText: !!title?.querySelector('.split-char'),
            glass: document.querySelectorAll('[data-glass-host]').length,
            online: !!document.querySelector('.state-online'),
            alert: document.querySelector('[role=alert]')?.textContent
        }
    })())js";
    web->ExecuteScript(script, HANDLER(ICoreWebView2ExecuteScriptCompletedHandler,
        [self = QPointer(this)](HRESULT hr, LPCWSTR data) {
            if (!self) return;
            const auto json = QString::fromWCharArray(data).toUtf8();
            const auto check = QJsonDocument::fromJson(json).object();
            if (self->pageIndex == 0 && (!self->receivedStatus || check["fonts"] == "loading" ||
                check["platform"] != "windows" || check["mode"] == "static") && ++self->attempts < 20) {
                QTimer::singleShot(600, self, &Shell::checkPage);
                return;
            }
            if (qApp->arguments().contains("--local-session") && !check["online"].toBool()) {
                if (!self->requestedConnection) {
                    self->requestedConnection = true;
                    self->send({{"event", "toggle"}});
                    QTimer::singleShot(3200, self, &Shell::checkPage);
                    return;
                }
                return self->fail("Local test session did not connect: " + QString::fromUtf8(json));
            }
            QFile log("report.jsonl");
            if (log.open(QIODevice::Append)) log.write(json + "\n");
            if (FAILED(hr) || !self->receivedStatus || check["platform"] != "windows" || check["title"].toString().isEmpty() ||
                check["page"] != pages.at(self->pageIndex) || !check["alert"].toString().isEmpty())
                return self->fail("Invalid page: " + QString::fromUtf8(json));
            if (self->pageIndex == 0 && qApp->arguments().contains("--graphics-test") && check["mode"] != "full")
                return self->fail("Hardware effects not enabled");
            self->capturePage();
        }));
}

void Shell::capturePage() {
    const auto path = QDir::toNativeSeparators(QDir::current().absoluteFilePath(pages.at(pageIndex) + ".png")).toStdWString();
    ComPtr<IStream> file;
    if (FAILED(SHCreateStreamOnFileEx(path.c_str(), STGM_CREATE | STGM_WRITE | STGM_SHARE_EXCLUSIVE,
                                      FILE_ATTRIBUTE_NORMAL, TRUE, nullptr, &file)))
        return fail("Cannot create capture file");
    web->CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, file.Get(),
        HANDLER(ICoreWebView2CapturePreviewCompletedHandler,
            [self = QPointer(this), file](HRESULT result) {
                if (!self) return;
                if (FAILED(result)) return self->fail("WebView2 capture failed");
                if (FAILED(file->Commit(STGC_DEFAULT))) return self->fail("Cannot flush capture file");
                if (qApp->arguments().contains("--graphics-test")) return self->runGraphicsProbe();
                if (++self->pageIndex == pages.size()) {
                    QTimer::singleShot(0, self, &Shell::quit);
                    return;
                }
                const auto script = QString("location.hash='%1'").arg(pages.at(self->pageIndex));
                self->web->ExecuteScript(script.toStdWString().c_str(), nullptr);
                QTimer::singleShot(1150, self, &Shell::checkPage);
            }));
}

// Run in a fresh test workspace. Time navigation through the next paint opportunity
// after React selects the destination. These are browser timings, not display FPS.
void Shell::runGraphicsProbe() {
    attempts = 0;
    web->ExecuteScript(LR"js((async () => {
        const results = window.__graphicsProbe = { frames: [], menus: [] };
        const inspector = document.querySelector('[data-gpu-usage]');
        results.gpu = inspector?.dataset.gpuUsage;
        if (inspector) document.querySelector('[data-performance-toggle]').click();
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const start = performance.now();
        let last = await frame();
        while (performance.now() - start < 3000) {
            const next = await frame();
            results.frames.push(next - last);
            last = next;
        }
        const bg = document.querySelector('.apple-wallpaper canvas');
        results.pixels = bg ? bg.width * bg.height : 0;
        results.focused = document.hasFocus();
        for (const page of ['proxies', 'connections', 'rules', 'settings', 'logs', 'overview',
                            'profiles', 'proxies', 'rules', 'connections', 'logs', 'overview']) {
            const link = document.querySelector('.shell-nav-link[href="#' + page + '"]');
            const clicked = performance.now();
            link.click();
            while (!link.matches('[aria-current="page"]')) await frame();
            await frame();
            results.menus.push(performance.now() - clicked);
            await new Promise(resolve => setTimeout(resolve, 240));
        }
        const p95 = list => list.slice().sort((a,b) => a-b)[Math.ceil(list.length * .95)-1];
        results.p95FrameMs = p95(results.frames);
        results.p95MenuMs = p95(results.menus);
        const sorted = results.menus.slice().sort((a,b) => a-b);
        results.medianMenuMs = (sorted[5] + sorted[6]) / 2;
        results.samples = results.frames.length;
        results.elapsedMs = performance.now();
        results.dom = document.getElementsByTagName('*').length;
        results.canvases = document.getElementsByTagName('canvas').length;
        results.heap = performance.memory?.usedJSHeapSize;
        delete results.frames;
        results.done = true;
    })())js", nullptr);
    auto *poll = new QTimer(this);
    connect(poll, &QTimer::timeout, this, [this, poll] {
        web->ExecuteScript(L"window.__graphicsProbe?.done && window.__graphicsProbe",
            HANDLER(ICoreWebView2ExecuteScriptCompletedHandler, [self = QPointer(this), poll = QPointer(poll)](HRESULT hr, LPCWSTR data) {
                if (!self || !poll || !poll->isActive()) return;
                const auto json = QString::fromWCharArray(data).toUtf8();
                if (!QJsonDocument::fromJson(json).object()["done"].toBool()) {
                    if (SUCCEEDED(hr) && ++self->attempts < 110) return;
                    poll->stop();
                    return self->fail("Graphics test timed out");
                }
                poll->stop();
                poll->deleteLater();
                QFile log("graphics.json");
                if (!log.open(QIODevice::WriteOnly) || log.write(json) != json.size())
                    return self->fail("Cannot write graphics results");
                if (qApp->arguments().contains("--monitor") && !self->pageIndex &&
                    !QJsonDocument::fromJson(json).object().contains("gpu")) return self->fail("Monitor not displayed");
                const auto rounds = qApp->arguments().contains("--soak") ? 60
                    : qApp->arguments().contains("--idle-test") ? 2 : 1;
                if (rounds > 1) {
                    QFile series("soak.jsonl");
                    if (!series.open(QIODevice::Append) || series.write(json + '\n') != json.size() + 1)
                        return self->fail("Cannot append soak results");
                    if (++self->pageIndex < rounds) {
                        QTimer::singleShot(60000, self, &Shell::runGraphicsProbe);
                        return;
                    }
                }
                self->quit();
            }));
    });
    poll->start(300);
}

// This test moves only its own window. No desktop-wide input simulation.
void Shell::runResizeProbe() {
    const auto hwnd = reinterpret_cast<HWND>(winId());
    web->ExecuteScript(LR"js((() => {
      const t = window.__resizeProbe = {frames: [], layouts: 0, running: true};
      window.addEventListener("resize", () => t.layouts++);
      const frame = time => {
        t.frames.push(time)
        if (t.running) requestAnimationFrame(frame)
      };
      requestAnimationFrame(frame)
    })())js", nullptr);
    const auto timer = new QTimer(this);
    timer->setTimerType(Qt::PreciseTimer);
    const auto start = size();
    const auto scale = devicePixelRatioF();
    SendMessageW(hwnd, WM_ENTERSIZEMOVE, 0, 0);
    connect(timer, &QTimer::timeout, this, [this, timer, hwnd, start, scale, step = 0, costs = QList<double>()]() mutable {
        const int w = qRound((start.width() + 230 * sin(step * 0.088)) * scale);
        const int h = qRound((start.height() + 105 * cos(step * 0.097)) * scale);
        QElapsedTimer timing;
        timing.start();
        SetWindowPos(hwnd, nullptr, 0, 0, w, h, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
        costs.append(timing.nsecsElapsed() / 1e6);
        if (++step < 160) return;
        timer->stop();
        timer->deleteLater();
        std::sort(costs.begin(), costs.end());
        const auto script = QString("window.__resizeProbe.running=false;window.__resizeProbe.p95NativeMs=%1")
                                .arg(costs.at(151), 0, 'f', 3);
        web->ExecuteScript(script.toStdWString().c_str(), nullptr);
        SendMessageW(hwnd, WM_EXITSIZEMOVE, 0, 0);
        QTimer::singleShot(800, this, &Shell::finishResizeProbe);
    });
    timer->start(12);
}

void Shell::finishResizeProbe() {
    web->ExecuteScript(LR"js((() => {
        const t = window.__resizeProbe;
        const durations = t.frames.slice(1).map((end,i)=>end-t.frames[i]).sort((a,b)=>a-b);
        const fps = durations.length * 1000 / (t.frames.at(-1) - t.frames[0]);
        const area = document.querySelector('.app-shell').getBoundingClientRect();
        const max = document.querySelector('[data-command=maximize]').getBoundingClientRect();
        return { steps: 160, layouts: t.layouts, frames: t.frames.length, p95NativeMs: t.p95NativeMs,
            meanRafFps: Math.round(fps*10)/10, p95FrameMs: durations[Math.floor(durations.length*.95)],
            width: Math.round(area.width * devicePixelRatio), height: Math.round(area.height * devicePixelRatio),
            maxX: Math.round((max.x + max.width/2) * devicePixelRatio),
            maxY: Math.round((max.y + max.height/2) * devicePixelRatio) }
    })())js", HANDLER(ICoreWebView2ExecuteScriptCompletedHandler,
        [self = QPointer(this)](HRESULT hr, LPCWSTR json) {
            if (!self) return;
            if (FAILED(hr)) return self->fail("Could not probe WebView2");
            auto report = QJsonDocument::fromJson(QString::fromWCharArray(json).toUtf8()).object();
            const auto hwnd = reinterpret_cast<HWND>(self->winId());
            RECT client{}, frame{};
            GetClientRect(hwnd, &client);
            GetWindowRect(hwnd, &frame);
            report["directComposition"] = bool(self->composition);
            report["nativeCorners"] = self->nativeCorners;
            report["clientWidth"] = int(client.right);
            report["clientHeight"] = int(client.bottom);
            report["captionHeight"] = int(frame.bottom - frame.top - client.bottom);
            const auto hit = [hwnd](int x, int y) {
                POINT point{x,y};
                ClientToScreen(hwnd, &point);
                return int(SendMessageW(hwnd, WM_NCHITTEST, 0, MAKELPARAM(point.x, point.y)));
            };
            report["corner"] = hit(2, 2);
            report["drag"] = hit(client.right / 2, 18);
            auto click = [hwnd, report]() {
                RECT r{};
                GetClientRect(hwnd, &r);
                int x = r.right - (report["width"].toInt() - report["maxX"].toInt());
                LPARAM pt = MAKELPARAM(x, report["maxY"].toInt());
                SendMessageW(hwnd, WM_MOUSEMOVE, 0, pt);
                SendMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, pt);
                SendMessageW(hwnd, WM_LBUTTONUP, 0, pt);
            };
            if (self->composition) click();
            QTimer::singleShot(800, self, [self, click, report, hwnd]() mutable {
                if (!self) return;
                report["maximized"] = bool(IsZoomed(hwnd));
                if (IsZoomed(hwnd)) click();
                QTimer::singleShot(750, self, [self, report, hwnd]() mutable {
                    if (!self) return;
                    report["restored"] = !IsZoomed(hwnd);
                    QFile log("resize.json");
                    if (log.open(QIODevice::WriteOnly))
                        log.write(QJsonDocument(report).toJson(QJsonDocument::Compact));
                    if (std::abs(report["width"].toInt()-report["clientWidth"].toInt()) > 1 ||
                        std::abs(report["height"].toInt()-report["clientHeight"].toInt()) > 1 ||
                        report["captionHeight"].toInt() != 0 || report["corner"].toInt() != HTTOPLEFT ||
                        report["drag"].toInt() != HTCAPTION ||
                        (self->composition && (!report["maximized"].toBool() || !report["restored"].toBool())))
                        return self->fail("Window validation failed");
                    if (self->composition) self->checkTextInput();
                    else self->quit();
                });
            });
        }));
}

void Shell::checkTextInput() {
    // Verify focus after maximize/restore and delivery of Unicode text to
    // Chromium. Never inject system-wide keyboard events or change the IME.
    const auto script = LR"js((() => {
      const input = document.createElement("input");
      input.id = 'smoke-input';
      input.style.cssText = "position:fixed;left:40px;top:120px;width:220px;height:48px;z-index:99999";
      document.body.appendChild(input);
      input.focus();
      return document.activeElement === input
    })())js";
    web->ExecuteScript(script, HANDLER(ICoreWebView2ExecuteScriptCompletedHandler,
        [self = QPointer(this)](HRESULT hr, LPCWSTR value) {
            if (!self) return;
            if (FAILED(hr) || QString::fromWCharArray(value) != "true")
                return self->fail("Input focus failed");
            self->controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            QTimer::singleShot(300, self, [self] {
                if (!self) return;
                auto hwnd = reinterpret_cast<HWND>(self->winId());
                const auto focus = GetFocus();
                if (!focus || (hwnd != focus && !IsChild(hwnd, focus)))
                    return self->fail("No focused browser target");
                for (wchar_t ch : std::wstring(L"中文ABC"))
                    PostMessageW(focus, WM_CHAR, ch, 1);
                QTimer::singleShot(400, self, [self] {
                    if (!self) return;
                    self->web->ExecuteScript(L"document.getElementById('smoke-input').value",
                        HANDLER(ICoreWebView2ExecuteScriptCompletedHandler,
                            [self](HRESULT hr, LPCWSTR value) {
                                if (!self) return;
                                const auto text = QString::fromWCharArray(value);
                                if (FAILED(hr) || text != "\"中文ABC\"")
                                    return self->fail("Unicode input failed: " + text);
                                QTimer::singleShot(0, self, &Shell::quit);
                            }));
                });
            });
        }));
}
