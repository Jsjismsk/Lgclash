#include "Shell.h"
#include "Profiles.h"
#include "Engine.h"

#include <QApplication>
#include <QCloseEvent>
#include <QDir>
#include <QFile>
#include <QFutureWatcher>
#include <QtConcurrentRun>
#include <QJsonDocument>
#include <QMenu>
#include <QMessageBox>
#include <QPointer>
#include <QStandardPaths>
#include <QTimer>
#include <QUrl>
#include <dwmapi.h>
#include "WebCallback.h"

using Microsoft::WRL::ComPtr;
namespace {
constexpr auto home = "https://lgclash.localhost/index.html";


QString take(LPWSTR value) {
    auto result = QString::fromWCharArray(value);
    CoTaskMemFree(value);
    return result;
}

bool trusted(LPWSTR source) {
    const auto url = QUrl(take(source));
    return url.adjusted(QUrl::RemoveFragment) == QUrl(home);
}

std::wstring native(const QString &path) {
    return QDir::toNativeSeparators(path).toStdWString();
}

DWORD graphicsProcess(ICoreWebView2Environment8 *env) {
    ComPtr<ICoreWebView2ProcessInfoCollection> processes;
    UINT32 count = 0;
    if (!env || FAILED(env->GetProcessInfos(&processes)) || !processes || FAILED(processes->get_Count(&count))) return 0;
    for (UINT32 i = 0; i < count; ++i) {
        ComPtr<ICoreWebView2ProcessInfo> info;
        COREWEBVIEW2_PROCESS_KIND kind;
        INT32 pid = 0;
        if (SUCCEEDED(processes->GetValueAtIndex(i, &info)) && info &&
            SUCCEEDED(info->get_Kind(&kind)) && kind == COREWEBVIEW2_PROCESS_KIND_GPU &&
            SUCCEEDED(info->get_ProcessId(&pid)) && pid > 0) return DWORD(pid);
    }
    return 0;
}
}

Shell::Shell(Profiles *profiles, Engine *engine, bool test)
    : loader(QCoreApplication::applicationDirPath() + "/WebView2Loader.dll"),
      network(engine, profiles), storage(profiles), updates(profiles), smoke(test) {
    setWindowTitle("Lgclash");
    setMinimumSize(820, 580);
    initFrame();
    connect(qApp, &QCoreApplication::aboutToQuit, this, &Shell::closeBrowser);
    if (!smoke && QSystemTrayIcon::isSystemTrayAvailable()) {
        auto menu = new QMenu(this);
        menu->setStyleSheet("QMenu { background-color:#272230; color:white; padding:5px }"
                            "QMenu::item { padding:7px 26px } QMenu::item:selected { background-color:#58416c }");
        menu->addAction("显示 Lgclash", this, &Shell::restore);
        menu->addAction("连接 / 断开", this, [this] {
            restore();
            send({{"event", "toggle"}});
        });
        menu->addSeparator();
        menu->addAction("退出", this, &Shell::quit);
        tray.setIcon(qApp->windowIcon());
        tray.setContextMenu(menu);
        connect(engine, &Engine::stateChanged, this, [this, engine] {
            tray.setToolTip(engine->running() ? "Lgclash · 已连接" : "Lgclash · 离线");
        });
        tray.setToolTip("Lgclash");
        connect(&tray, &QSystemTrayIcon::activated, this, [this](auto why) {
            if (why == QSystemTrayIcon::Trigger || why == QSystemTrayIcon::DoubleClick) restore();
        });
        tray.show();
    }
}

Shell::~Shell() {
    closeBrowser();
}

void Shell::quit() {
    hide();
    closeBrowser();
    // Give the WebView2 host time to retire its input target on this STA
    // before the Qt platform plugin and its message dispatcher are torn down.
    QTimer::singleShot(180, qApp, &QApplication::quit);
}

void Shell::closeBrowser() {
    if (!controller) return;
    ready = false;
    const auto hwnd = reinterpret_cast<HWND>(winId());
    if (IsChild(hwnd, GetFocus())) SetFocus(hwnd);
    controller->put_IsVisible(FALSE);
    if (composition) {
        composition->put_RootVisualTarget(nullptr);
        target->SetRoot(nullptr);
        device->Commit();
    }
    regions.Reset();
    controller->Close();
    web.Reset();
    composition.Reset();
    controller.Reset();
    environment.Reset();
    root.Reset();
    target.Reset();
    device.Reset();
}

void Shell::start() {
    if (!QFile::exists(QCoreApplication::applicationDirPath() + "/web/index.html"))
        return fail("缺少 web 目录。请完整解压 Lgclash 后启动。");
    const auto create = reinterpret_cast<decltype(&CreateCoreWebView2EnvironmentWithOptions)>(
        loader.resolve("CreateCoreWebView2EnvironmentWithOptions"));
    if (!create) return fail("无法加载 WebView2Loader.dll。请检查安装目录。");
    const auto folder = native(QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation) + "/WebView2");
    const auto result = create(nullptr, folder.c_str(), nullptr,
        HANDLER(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
        [self = QPointer(this)](HRESULT hr, ICoreWebView2Environment *env) {
            if (!self) return;
            if (FAILED(hr) || !env) return self->fail("请安装 Microsoft Edge WebView2 运行时后重试。");
            self->createBrowser(env);
        }));
    if (FAILED(result)) fail("请安装 Microsoft Edge WebView2 运行时后重试。");
    if (smoke) {
        const auto args = qApp->arguments();
        const bool graphics = args.contains("--graphics-test");
        const int timeout = graphics && args.contains("--soak") ? 90 * 60000
            : graphics && args.contains("--idle-test") ? 150000 : 50000;
        QTimer::singleShot(timeout, this, [this] { fail("UI test timeout"); });
    }
}

void Shell::createWindowed(ICoreWebView2Environment *env) {
    device.Reset();
    root.Reset();
    target.Reset();
    const auto hr = env->CreateCoreWebView2Controller(reinterpret_cast<HWND>(winId()),
        HANDLER(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,
        [self = QPointer(this)](HRESULT status, ICoreWebView2Controller *value) {
            if (!self) return;
            if (FAILED(status) || !value) return self->fail("无法创建 WebView2 窗口。");
            self->init(value);
        }));
    if (FAILED(hr)) fail("无法初始化 WebView2 控制器。");
}

void Shell::createBrowser(ICoreWebView2Environment *env) {
    env->QueryInterface(IID_ICoreWebView2Environment8, reinterpret_cast<void **>(environment.GetAddressOf()));
    ComPtr<ICoreWebView2Environment3> env3;
    const HWND hwnd = reinterpret_cast<HWND>(winId());
    if ((smoke && qApp->arguments().contains("--windowed")) ||
        FAILED(env->QueryInterface(IID_ICoreWebView2Environment3, reinterpret_cast<void **>(env3.GetAddressOf()))) ||
        FAILED(DCompositionCreateDevice(nullptr, IID_PPV_ARGS(&device))) ||
        FAILED(device->CreateTargetForHwnd(hwnd, TRUE, &target)) ||
        FAILED(device->CreateVisual(&root)) || FAILED(target->SetRoot(root.Get()))) {
        return createWindowed(env);
    }
    const auto hr = env3->CreateCoreWebView2CompositionController(hwnd,
        HANDLER(ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler,
        [self = QPointer(this), env = ComPtr<ICoreWebView2Environment>(env)](HRESULT status, ICoreWebView2CompositionController *surface) {
            if (!self) return;
            ComPtr<ICoreWebView2Controller> host;
            if (FAILED(status) || !surface ||
                FAILED(surface->QueryInterface(IID_ICoreWebView2Controller, reinterpret_cast<void **>(host.GetAddressOf()))) ||
                FAILED(surface->put_RootVisualTarget(self->root.Get())) || FAILED(self->device->Commit())) {
                if (host) host->Close();
                return self->createWindowed(env.Get());
            }
            self->composition = surface;
            EventRegistrationToken token{};
            surface->add_CursorChanged(HANDLER(ICoreWebView2CursorChangedEventHandler,
                [self](ICoreWebView2CompositionController *from, IUnknown *) {
                    HCURSOR cursor{};
                    if (self && self->trackingMouse && SUCCEEDED(from->get_Cursor(&cursor))) SetCursor(cursor);
                }), &token);
            self->init(host.Get());
        }));
    if (FAILED(hr)) createWindowed(env);
}

void Shell::init(ICoreWebView2Controller *value) {
    controller = value;
    applyTheme(darkTheme);
    if (FAILED(controller->get_CoreWebView2(&web))) return fail("无法连接 WebView2。");
    ComPtr<ICoreWebView2_3> resources;
    const auto dir = native(QCoreApplication::applicationDirPath() + "/web");
    if (FAILED(web->QueryInterface(IID_ICoreWebView2_3, reinterpret_cast<void **>(resources.GetAddressOf()))) ||
        FAILED(resources->SetVirtualHostNameToFolderMapping(L"lgclash.localhost", dir.c_str(),
                                                            COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY)))
        return fail("无法加载本地界面，请更新 WebView2 运行时。");

    ComPtr<ICoreWebView2Settings> settings;
    if (SUCCEEDED(web->get_Settings(&settings))) {
        settings->put_IsStatusBarEnabled(FALSE);
        settings->put_AreDevToolsEnabled(FALSE);
        settings->put_AreHostObjectsAllowed(FALSE);
        settings->put_IsWebMessageEnabled(TRUE);
        settings->put_IsZoomControlEnabled(FALSE);
        ComPtr<ICoreWebView2Settings9> appRegions;
        if (SUCCEEDED(settings->QueryInterface(IID_ICoreWebView2Settings9, reinterpret_cast<void **>(appRegions.GetAddressOf()))) &&
            SUCCEEDED(appRegions->put_IsNonClientRegionSupportEnabled(TRUE)) && composition)
            composition->QueryInterface(IID_ICoreWebView2CompositionController4,
                reinterpret_cast<void **>(regions.GetAddressOf()));
    }
    EventRegistrationToken token{};
    web->add_NavigationStarting(HANDLER(ICoreWebView2NavigationStartingEventHandler,
        [](auto *, auto *event) {
            LPWSTR url = nullptr;
            event->get_Uri(&url);
            if (!trusted(url)) event->put_Cancel(TRUE);
        }), &token);
    web->add_NewWindowRequested(HANDLER(ICoreWebView2NewWindowRequestedEventHandler,
        [](auto *, auto *event) { event->put_Handled(TRUE); }), &token);
    web->add_PermissionRequested(HANDLER(ICoreWebView2PermissionRequestedEventHandler,
        [](auto *, auto *event) { event->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY); }), &token);
    web->add_WebMessageReceived(HANDLER(ICoreWebView2WebMessageReceivedEventHandler,
        [self = QPointer(this)](auto *, auto *args) {
            if (self) self->message(args);
        }), &token);
    web->add_NavigationCompleted(HANDLER(ICoreWebView2NavigationCompletedEventHandler,
        [self = QPointer(this)](auto *, auto *args) {
            if (!self) return;
            BOOL success = FALSE;
            args->get_IsSuccess(&success);
            if (!success) return self->fail("本地页面加载失败。请检查 web 目录。");
            self->ready = true;
            self->reportWindow();
            if (self->smoke && qApp->arguments().contains("--resize-test"))
                QTimer::singleShot(3400, self, &Shell::runResizeProbe);
            else if (self->smoke && self->pageIndex == 0) {
                if (qApp->arguments().contains("--monitor"))
                    QTimer::singleShot(3000, self, [self] {
                        self->web->ExecuteScript(L"document.querySelector('[data-performance-toggle]')?.click()", nullptr);
                    });
                QTimer::singleShot(qApp->arguments().contains("--graphics-test") ? 9000 : 3800, self, &Shell::checkPage);
            }
        }), &token);
    updateBounds();
    controller->put_IsVisible(TRUE);
    web->Navigate(QString(home).toStdWString().c_str());
}

void Shell::message(ICoreWebView2WebMessageReceivedEventArgs *args) {
    LPWSTR source = nullptr;
    args->get_Source(&source);
    if (!trusted(source)) return;
    LPWSTR json = nullptr;
    if (FAILED(args->get_WebMessageAsJson(&json))) return;
    const auto obj = QJsonDocument::fromJson(take(json).toUtf8()).object();
    const auto id = obj["id"].toInteger();
    if (id <= 0) return;
    auto payload = obj["message"].toObject();
    const auto action = payload.take("action").toString();
    if (smoke && action == "status") receivedStatus = true;
    const auto prefs = payload["data"].toObject()["preferences"].toObject();
    const auto reply = [self = QPointer(this), id, action, prefs](QJsonValue value, QString error) {
        if (!self) return;
        if (error.isEmpty()) {
            if (action == "saveData") self->setPreferences(prefs);
            if (action == "loadData") self->setPreferences(value.toObject()["preferences"].toObject());
        }
        self->send({{"id", id}, {"value", value}, {"error", error}});
    };
    if (action == "windowState") {
        reportWindow();
        return reply(isMaximized(), {});
    }
    if (action == "graphicsSample") {
        if (sampling || isMinimized() || !isVisible()) return reply({}, {});
        const DWORD pid = graphicsProcess(environment.Get());
        if (!pid) return reply({}, {});
        sampling = true;
        if (!gpuSampler) gpuSampler = std::make_shared<GpuSampler>();
        auto *watcher = new QFutureWatcher<std::optional<double>>(this);
        connect(watcher, &QFutureWatcherBase::finished, this, [this, watcher, reply] {
            const auto usage = watcher->result();
            sampling = false;
            watcher->deleteLater();
            reply(usage ? QJsonValue(*usage) : QJsonValue(QJsonValue::Null), {});
        });
        watcher->setFuture(QtConcurrent::run([sampler = gpuSampler, pid] { return sampler->sample(pid); }));
        return;
    }
    if (action == "windowCommand") {
        const auto command = payload["command"].toString();
        const auto hwnd = reinterpret_cast<HWND>(winId());
        if (command == "minimize") PostMessageW(hwnd, WM_SYSCOMMAND, SC_MINIMIZE, 0);
        else if (command == "maximize") PostMessageW(hwnd, WM_SYSCOMMAND, IsZoomed(hwnd) ? SC_RESTORE : SC_MAXIMIZE, 0);
        else if (command == "close") PostMessageW(hwnd, WM_CLOSE, 0, 0);
        else if (command == "resize" && !composition && !IsZoomed(hwnd)) {
            // A windowed WebView2 child receives edge hits before its parent.
            POINT cursor{};
            GetCursorPos(&cursor);
            const int hit = hitTest(cursor);
            if (hit >= HTLEFT && hit <= HTBOTTOMRIGHT && GetAsyncKeyState(VK_LBUTTON) < 0)
                PostMessageW(hwnd, WM_NCLBUTTONDOWN, hit, MAKELPARAM(cursor.x, cursor.y));
        }
        else return reply({}, "未知的窗口操作。");
        return reply(true, {});
    }
    if (!network.dispatch(action, payload, reply) && !storage.dispatch(action, payload, reply)
        && !updates.dispatch(action, payload, reply))
        reply({}, "此功能暂不适用于 Windows。");
}

void Shell::setPreferences(const QJsonObject &prefs) {
    minimizeToTray = prefs["minimizeToTray"].toBool();
    const auto theme = prefs["appearance"].toString("system");
    const BOOL dark = theme == "dark" || (theme == "system" && qApp->palette().window().color().lightness() < 128);
    applyTheme(dark);
}

void Shell::send(const QJsonObject &obj) {
    if (!web) return;
    const auto json = QString::fromUtf8(QJsonDocument(obj).toJson(QJsonDocument::Compact));
    web->PostWebMessageAsJson(reinterpret_cast<LPCWSTR>(json.utf16()));
}

void Shell::restore() {
    if (isMinimized()) showNormal();
    else show();
    raise();
    activateWindow();
    if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}

void Shell::resizeEvent(QResizeEvent *) { updateBounds(); }
void Shell::moveEvent(QMoveEvent *) {
    if (controller) controller->NotifyParentWindowPositionChanged();
}
void Shell::showEvent(QShowEvent *) {
    updateBounds();
    if (controller) controller->put_IsVisible(TRUE);
}
void Shell::hideEvent(QHideEvent *) {
    if (controller) controller->put_IsVisible(FALSE);
}
void Shell::changeEvent(QEvent *e) {
    QWidget::changeEvent(e);
    if (controller && e->type() == QEvent::WindowStateChange) {
        controller->put_IsVisible(!isMinimized() && isVisible());
        reportWindow();
    }
}
void Shell::closeEvent(QCloseEvent *e) {
    if (minimizeToTray && tray.isVisible()) {
        hide();
        e->ignore();
    } else {
        e->ignore();
        QTimer::singleShot(0, this, &Shell::quit);
    }
}

void Shell::fail(const QString &error) {
    QTimer::singleShot(0, this, [this, error] {
        if (smoke) {
            QFile log("smoke-error.txt");
            if (log.open(QIODevice::WriteOnly)) log.write(error.toUtf8());
        } else {
            QMessageBox::critical(this, "Lgclash", error);
        }
        qApp->exit(3);
    });
}
