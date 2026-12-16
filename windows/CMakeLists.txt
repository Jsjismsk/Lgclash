cmake_minimum_required(VERSION 3.24)
project(Lgclash VERSION 0.1.44 LANGUAGES CXX)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/web/package.json" WEB_PACKAGE)
string(JSON APP_VERSION GET "${WEB_PACKAGE}" version)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS web/package.json)
if(NOT WIN32)
    message(FATAL_ERROR "This port targets Windows")
endif()
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(MSVC)
    add_compile_options(/utf-8 /permissive- /Zc:__cplusplus)
endif()
find_package(Qt6 6.9 REQUIRED COMPONENTS Widgets Network Concurrent)
qt_standard_project_setup(REQUIRES 6.9)

include(FetchContent)
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)
set(YAML_CPP_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(YAML_CPP_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(YAML_CPP_INSTALL OFF CACHE BOOL "" FORCE)
FetchContent_Declare(yaml-cpp
    URL https://codeload.github.com/jbeder/yaml-cpp/tar.gz/refs/tags/0.8.0
    URL_HASH SHA256=fbe74bbdcee21d656715688706da3c8becfd946d92cd44705cc6098bb23b3a16)
FetchContent_MakeAvailable(yaml-cpp)
configure_file("${yaml-cpp_SOURCE_DIR}/LICENSE" yaml-cpp.txt COPYONLY)
set(WEBVIEW2_ARCHIVE "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg"
    CACHE STRING "WebView2 SDK archive path or URL")
if(EXISTS "${WEBVIEW2_ARCHIVE}")
    file(TO_CMAKE_PATH "${WEBVIEW2_ARCHIVE}" WEBVIEW2_ARCHIVE)
endif()
FetchContent_Declare(webview2
    URL "${WEBVIEW2_ARCHIVE}"
    TIMEOUT 90
    URL_HASH SHA256=ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b
    DOWNLOAD_NAME webview2.zip)
FetchContent_MakeAvailable(webview2)
set(websdk "${webview2_SOURCE_DIR}/build/native")
configure_file("${websdk}/x64/WebView2Loader.dll" WebView2Loader.dll COPYONLY)
configure_file("${webview2_SOURCE_DIR}/LICENSE.txt" webview2.txt COPYONLY)

qt_add_library(clientcore STATIC
    src/TunService.cpp src/TunService.h
    src/UpdateBridge.cpp src/UpdateBridge.h
    src/EngineBridge.cpp src/EngineBridge.h src/ProfileBridge.cpp src/ProfileBridge.h
    src/Engine.cpp src/Engine.h src/SystemProxy.cpp src/SystemProxy.h
    src/Profiles.cpp src/Profiles.h src/ProfileConfig.cpp src/ProfileConfig.h)
target_link_libraries(clientcore PUBLIC Qt6::Network Qt6::Concurrent
    PRIVATE yaml-cpp::yaml-cpp wininet advapi32 iphlpapi crypt32 shell32 ole32)
target_include_directories(clientcore PUBLIC src)
target_compile_definitions(clientcore PUBLIC WIN32_LEAN_AND_MEAN NOMINMAX)
qt_add_executable(Lgclash WIN32 src/main.cpp src/Shell.cpp src/Shell.h src/WindowFrame.cpp
    src/GpuSampler.cpp src/GpuSampler.h tests/Smoke.cpp app.rc)
target_include_directories(Lgclash SYSTEM PRIVATE "${websdk}/include")
target_link_libraries(Lgclash PRIVATE clientcore Qt6::Widgets dwmapi dcomp ole32 shlwapi pdh)
target_compile_definitions(Lgclash PRIVATE APP_VERSION="${APP_VERSION}")
qt_add_resources(Lgclash branding PREFIX "/" BASE "../src/assets" FILES "../src/assets/icon.webp")
if(MINGW)
    target_link_options(Lgclash PRIVATE $<$<CONFIG:Release>:-s>)
endif()

option(LGCLASH_TESTS "Build isolated loopback tests" OFF)
if(LGCLASH_TESTS)
    enable_testing()
    find_package(Qt6 REQUIRED COMPONENTS Test)
    qt_add_executable(network_tests tests/network.cpp)
    target_link_libraries(network_tests PRIVATE clientcore Qt6::Test)
    qt_add_executable(profiles_tests tests/profiles.cpp)
    target_link_libraries(profiles_tests PRIVATE clientcore Qt6::Test)
    add_test(NAME profiles COMMAND profiles_tests)
    qt_add_executable(update_tests tests/updates.cpp)
    target_link_libraries(update_tests PRIVATE clientcore Qt6::Test)
    add_test(NAME updates COMMAND update_tests)
    add_test(NAME network COMMAND network_tests)
    set_tests_properties(network PROPERTIES TIMEOUT 90)
endif()
add_subdirectory(service)
