// Draws the bulb of a lamp in its own light: the base color, which may be brighter than 1, without shading, so that
// bloom spreads it.

// `Object` is the uniform `pulse.object_bytes` writes; Pulse adds its declaration (`pulse.SHADER_PRELUDE`).
@group(0) @binding(0) var<uniform> object: Object;

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) uv: vec2<f32>, @location(3) color: vec3<f32>) -> @builtin(position) vec4<f32> {
    return object.clip_from_local * vec4(position, 1.0);
}

@fragment
fn fs_main() -> @location(0) vec4<f32> {
    return object.base_color;
}
