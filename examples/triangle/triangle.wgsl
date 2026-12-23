// A triangle whose corners are red (top), green (bottom left) and blue (bottom right), in linear light.

struct Corner {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
}

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> Corner {
    // Counter-clockwise, in clip space: y points up.
    var positions = array<vec2<f32>, 3>(vec2(0.0, 0.8), vec2(-0.8, -0.8), vec2(0.8, -0.8));
    var colors = array<vec3<f32>, 3>(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0));
    var corner: Corner;
    corner.position = vec4(positions[index], 0.0, 1.0);
    corner.color = colors[index];
    return corner;
}

@fragment
fn fs_main(corner: Corner) -> @location(0) vec4<f32> {
    return vec4(corner.color, 1.0);
}
