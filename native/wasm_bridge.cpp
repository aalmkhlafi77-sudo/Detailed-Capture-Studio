// WebAssembly Emscripten bridge for the Detailed Capture C++17 core.
// Mirrors the JSON command dispatcher in core/src/api.cpp without Android/JNI assumptions.
#include "dc/project.h"
#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
#include <emscripten/val.h>
#endif
#include <atomic>
#include <memory>
#include <string>

namespace {
std::shared_ptr<std::atomic<bool>> g_cancelFlag = std::make_shared<std::atomic<bool>>(false);
}

#ifdef __EMSCRIPTEN__
std::string wasmApiCall(const std::string& cmd, const std::string& argsJson, int threads, int memoryBudgetMB, emscripten::val progressCb) {
    g_cancelFlag->store(false);
    dc::Ctx ctx;
    ctx.threads = threads > 0 ? threads : 1;
    ctx.memoryBudgetMB = memoryBudgetMB > 0 ? memoryBudgetMB : 512;
    ctx.cancel = g_cancelFlag;
    if (!progressCb.isNull() && !progressCb.isUndefined()) {
        ctx.progress = [&progressCb](const std::string& stage, double fraction, const std::string& detail) {
            progressCb(stage, fraction, detail);
        };
    }
    return dc::apiCall(cmd, argsJson, ctx);
}

void wasmCancelCurrent() {
    g_cancelFlag->store(true);
}

void wasmDropCaches(const std::string& dir) {
    dc::dropSessionCaches(dir);
}

EMSCRIPTEN_BINDINGS(detailed_capture_wasm) {
    emscripten::function("apiCall", &wasmApiCall);
    emscripten::function("cancelCurrent", &wasmCancelCurrent);
    emscripten::function("dropCaches", &wasmDropCaches);
}
#endif
