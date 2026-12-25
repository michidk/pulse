# Build and run environment for Pulse: Clang for Blood's native back end, the Vulkan loader,
# Mesa lavapipe (software Vulkan) and llvmpipe through EGL (software OpenGL), the Khronos validation layers and a
# virtual X display.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
      clang-18 lld-18 libc6-dev ca-certificates git \
      libvulkan1 mesa-vulkan-drivers vulkan-validationlayers vulkan-tools \
      libegl1 libgl1-mesa-dri \
      xvfb xauth libx11-6 libxcb1 libx11-xcb1 libwayland-client0 libxkbcommon0 \
 && ln -s /usr/bin/clang-18 /usr/local/bin/clang && ln -s /usr/bin/ld.lld-18 /usr/local/bin/ld.lld \
 && rm -rf /var/lib/apt/lists/*
