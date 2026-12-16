#pragma once

#include "ProfileConfig.h"
#include <QObject>
#include <QTimer>
#include <atomic>
#include <functional>
#include <memory>

class TunService final : public QObject {
    Q_OBJECT
public:
    using Completion = std::function<void(QString error)>;

    TunService();
    ~TunService() override;
    static QString state();
    static ProfileConfig::TunOptions network(QString *error);
    bool managing() const { return m_managing; }
    void manage(bool remove, Completion done);
    void start(quint32 pid, int mixedPort, const ProfileConfig::TunOptions &options, Completion done);
    void stop();

signals:
    void interrupted();

private:
    QTimer m_watch;
    void *m_pipe = nullptr;
    std::shared_ptr<std::atomic_bool> m_cancel;
    bool m_managing = false;
};
