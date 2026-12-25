// Draws a mesh with the color of each vertex, unlit.

// `Object` is the uniform `pulse.object_bytes` writes; Pulse adds its declaration (`pulse.SHADER_PRELUDE`).
@group(0) @binding(0) var<uniform> object: Object;

struct Corner {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
}

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) uv: vec2<f32>, @location(3) color: vec3<f32>) -> Corner {
    var corner: Corner;
    corner.position = object.clip_from_local * vec4(position, 1.0);
    corner.color = color;
    return corner;
}

@fragment
fn fs_main(corner: Corner) -> @location(0) vec4<f32> {
    return vec4(corner.color, 1.0);
}
