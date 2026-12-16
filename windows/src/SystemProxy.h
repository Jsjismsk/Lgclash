#pragma once

#include <QString>

// Only modifies the current user's default WinINet connection.
namespace SystemProxy {
QString enable(int port);
QString restore();
}
