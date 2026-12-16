#pragma once
#include <atomic>
#include <functional>
#include <wrl/client.h>
#include <WebView2.h>

using Microsoft::WRL::ComPtr;
// MinGW and MSVC both expose WebView2's public COM interfaces. Bind the exact
// Invoke signature and IID from the SDK without a dependency on ATL.
template<class T, const IID &id, class... Args>
class Callback final : public T {
    std::atomic<ULONG> refs{1};
    std::function<void(Args...)> fn;
public:
    explicit Callback(std::function<void(Args...)> f) : fn(std::move(f)) {}
    ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
    ULONG STDMETHODCALLTYPE Release() override {
        auto remaining = --refs;
        if (!remaining) delete this;
        return remaining;
    }
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (riid != IID_IUnknown && riid != id) return E_NOINTERFACE;
        *out = static_cast<T *>(this);
        AddRef();
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override {
        fn(args...);
        return S_OK;
    }
};

template<class T, const IID &id, class F, class... Args>
ComPtr<T> callback(F fn, HRESULT (STDMETHODCALLTYPE T::*)(Args...)) {
    ComPtr<T> result;
    result.Attach(new Callback<T, id, Args...>(std::move(fn)));
    return result;
}
#define HANDLER(Type, ...) callback<Type, IID_##Type>(__VA_ARGS__, &Type::Invoke).Get()
