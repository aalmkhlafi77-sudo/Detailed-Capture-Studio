cmake_minimum_required(VERSION 3.16)
project(detailed_capture_wasm CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Expects core/ from the original Detailed Capture repository or a local copy at ${DC_CORE_DIR}
set(DC_CORE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/core" CACHE PATH "Path to original core/ C++ directory")

find_package(OpenCV 4.12 REQUIRED COMPONENTS core imgproc imgcodecs features2d flann calib3d)
find_package(ZLIB REQUIRED)

set(CORE_SOURCES
  ${DC_CORE_DIR}/src/api.cpp
  ${DC_CORE_DIR}/src/ba.cpp
  ${DC_CORE_DIR}/src/compose.cpp
  ${DC_CORE_DIR}/src/export.cpp
  ${DC_CORE_DIR}/src/features.cpp
  ${DC_CORE_DIR}/src/geom.cpp
  ${DC_CORE_DIR}/src/imageio.cpp
  ${DC_CORE_DIR}/src/meta.cpp
  ${DC_CORE_DIR}/src/project.cpp
  ${DC_CORE_DIR}/src/registrar.cpp
  ${DC_CORE_DIR}/src/viewer_html.cpp
  ${CMAKE_CURRENT_SOURCE_DIR}/wasm_bridge.cpp
)

add_executable(detailed_capture ${CORE_SOURCES})
target_include_directories(detailed_capture PRIVATE ${DC_CORE_DIR}/include ${OpenCV_INCLUDE_DIRS})
target_link_libraries(detailed_capture PRIVATE ${OpenCV_LIBS} ZLIB::ZLIB)

if(EMSCRIPTEN)
  target_link_options(detailed_capture PRIVATE
    "--bind"
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"
    "-sEXPORT_NAME=createDetailedCaptureWasm"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sINITIAL_MEMORY=67108864"
    "-sMAXIMUM_MEMORY=2147483648"
    "-sFORCE_FILESYSTEM=1"
    "-sENVIRONMENT=web,worker"
    "-lidbfs.js"
    "-O3"
  )
endif()
