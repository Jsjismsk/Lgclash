add_executable(LgclashTunService WIN32 Service.cpp Installer.cpp Win.h Protocol.h)
set_target_properties(LgclashTunService PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}"
    AUTOMOC OFF AUTOUIC OFF AUTORCC OFF
    MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
target_compile_definitions(LgclashTunService PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX)
target_link_libraries(LgclashTunService PRIVATE advapi32 bcrypt iphlpapi)
if(MINGW)
    target_link_options(LgclashTunService PRIVATE -municode -static -static-libgcc -static-libstdc++ -s)
endif()

set(pin "${CMAKE_CURRENT_BINARY_DIR}/HelperDigest.h")
add_custom_command(OUTPUT "${pin}"
    COMMAND "${CMAKE_COMMAND}" "-DINPUT=$<TARGET_FILE:LgclashTunService>" "-DOUTPUT=${pin}"
            -P "${CMAKE_CURRENT_SOURCE_DIR}/Digest.cmake"
    DEPENDS LgclashTunService Digest.cmake VERBATIM)
add_custom_target(tun_helper_digest DEPENDS "${pin}")
add_dependencies(clientcore tun_helper_digest)
target_include_directories(clientcore PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")

if(LGCLASH_TESTS)
    add_executable(tun_tests Tests.cpp Installer.cpp)
    set_target_properties(tun_tests PROPERTIES AUTOMOC OFF AUTOUIC OFF AUTORCC OFF)
    target_compile_definitions(tun_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
    target_link_libraries(tun_tests PRIVATE advapi32)
    add_test(NAME tun_contract COMMAND tun_tests)
    set_tests_properties(tun_contract PROPERTIES TIMEOUT 20)
endif()
