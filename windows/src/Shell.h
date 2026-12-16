#pragma once
#include "EngineBridge.h"
#include "GpuSampler.h"
#include <memory>
#include "ProfileBridge.h"
#include "UpdateBridge.h"

#include <QWidget>
#include <QLibrary>
#include <QSystemTrayIcon>
#include <qt_windows.h>
#include <wrl/client.h>
#include <WebView2.h>
#include <dcomp.h>

class Shell final : public QWidget {
public:
    Shell(Profiles *profiles, Engine *engine, bool smoke);
    ~Shell() override;
    void start();
    void restore();
    void quit();

protected:
    bool nativeEvent(const QByteArray &type, void *msg, qintptr *result) override;
    QPaintEngine *paintEngine() const override { return nullptr; }
    void resizeEvent(QResizeEvent *) override;
    void moveEvent(QMoveEvent *) override;
    void closeEvent(QCloseEvent *) override;
    void showEvent(QShowEvent *) override;
    void hideEvent(QHideEvent *) override;
    void changeEvent(QEvent *) override;

private:
    void initFrame();
    void closeBrowser();
    void updateCorners();
    void runResizeProbe();
    void runGraphicsProbe();
    void finishResizeProbe();
    void checkTextInput();
    void createBrowser(ICoreWebView2Environment *env);
    void createWindowed(ICoreWebView2Environment *env);
    bool routeMouse(const MSG &message);
    void applyTheme(bool dark);
    void endResize();
    void reportWindow();
    int hitTest(POINT point);
    void init(ICoreWebView2Controller *controller);
    void updateBounds();
    void message(ICoreWebView2WebMessageReceivedEventArgs *args);
    void send(const QJsonObject &object);
    void fail(const QString &error);
    void setPreferences(const QJsonObject &data);
    void checkPage();
    void capturePage();

    QLibrary loader;
    EngineBridge network;
    ProfileBridge storage;
    UpdateBridge updates;
    Microsoft::WRL::ComPtr<IDCompositionDevice> device;
    Microsoft::WRL::ComPtr<IDCompositionTarget> target;
    Microsoft::WRL::ComPtr<IDCompositionVisual> root;
    Microsoft::WRL::ComPtr<ICoreWebView2CompositionController> composition;
    Microsoft::WRL::ComPtr<ICoreWebView2CompositionController4> regions;
    SIZE viewport{};
    SIZE surface{};
    bool inSizeMove = false;
    bool resizing = false;
    bool trackingMouse = false;
    bool darkTheme = false;
    bool ready = false;
    bool nativeCorners = true;
    SIZE regionSize{};
    bool regionMaximized = false;
    Microsoft::WRL::ComPtr<ICoreWebView2Controller> controller;
    Microsoft::WRL::ComPtr<ICoreWebView2Environment8> environment;
    std::shared_ptr<GpuSampler> gpuSampler;
    bool sampling = false;
    Microsoft::WRL::ComPtr<ICoreWebView2> web;
    QSystemTrayIcon tray;
    bool minimizeToTray = false;
    const bool smoke;
    int pageIndex = 0;
    bool receivedStatus = false;
    bool requestedConnection = false;
    int attempts = 0;
};
