#include "GpuSampler.h"
#include <pdhmsg.h>
#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

GpuSampler::~GpuSampler() {
    if (query) PdhCloseQuery(query);
}

std::optional<double> GpuSampler::sample(DWORD gpuProcess) {
    if (!gpuProcess) return {};
    if (!query) {
        if (PdhOpenQueryW(nullptr, 0, &query) != ERROR_SUCCESS) return {};
        if (PdhAddEnglishCounterW(query, L"\\GPU Engine(*)\\Utilization Percentage", 0, &engines) != ERROR_SUCCESS) {
            PdhCloseQuery(query);
            query = nullptr;
            return {};
        }
    }
    const auto now = GetTickCount64();
    if (PdhCollectQueryData(query) != ERROR_SUCCESS) {
        previous = 0;
        return {};
    }
    // Two readings are required for rate counters. Discard a stale interval
    // after closing the monitor, backgrounding or a WebView2 GPU restart.
    const bool warm = process == gpuProcess && previous && now - previous < 5000;
    previous = now;
    process = gpuProcess;
    if (!warm) return {};

    DWORD bytes = 0, count = 0;
    if (PdhGetFormattedCounterArrayW(engines, PDH_FMT_DOUBLE, &bytes, &count, nullptr)
            != static_cast<PDH_STATUS>(PDH_MORE_DATA) || !bytes || bytes > 16 * 1024 * 1024) return {};
    std::vector<BYTE> storage(bytes);
    auto *items = reinterpret_cast<PDH_FMT_COUNTERVALUE_ITEM_W *>(storage.data());
    if (PdhGetFormattedCounterArrayW(engines, PDH_FMT_DOUBLE, &bytes, &count, items) != ERROR_SUCCESS)
        return {};

    // Never display whole-machine load as app usage. On multiple adapters
    // show the busiest 3D engine for this WebView's GPU process.
    const auto prefix = L"pid_" + std::to_wstring(gpuProcess) + L"_";
    std::optional<double> peak;
    for (DWORD i = 0; i < count; ++i) {
        const auto &item = items[i];
        const auto &value = item.FmtValue;
        if (!item.szName || (value.CStatus != PDH_CSTATUS_VALID_DATA && value.CStatus != PDH_CSTATUS_NEW_DATA)
                || !std::isfinite(value.doubleValue)) continue;
        const std::wstring_view name(item.szName);
        if (name.starts_with(prefix) && name.ends_with(L"_engtype_3D"))
            peak = std::max(peak.value_or(0), std::clamp(value.doubleValue, 0.0, 100.0));
    }
    return peak;
}
