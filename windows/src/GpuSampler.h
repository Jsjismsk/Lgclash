#pragma once

#include <qt_windows.h>
#include <pdh.h>
#include <optional>

// The PDH query is only collected on demand. Access is serialized by Shell.
class GpuSampler {
public:
    GpuSampler() = default;
    GpuSampler(const GpuSampler &) = delete;
    GpuSampler &operator=(const GpuSampler &) = delete;
    ~GpuSampler();

    std::optional<double> sample(DWORD gpuProcess);

private:
    PDH_HQUERY query = nullptr;
    PDH_HCOUNTER engines = nullptr;
    DWORD process = 0;
    ULONGLONG previous = 0;
};
