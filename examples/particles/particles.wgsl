// Draws each instance as a round dot on a square that faces the camera. The colors are added to the picture.

struct Sprites {
    clip_from_world: mat4x4<f32>,
    // The directions that are right and up in the picture, in the world.
    camera_right: vec4<f32>,
    camera_up: vec4<f32>,
}
@group(0) @binding(0) var<uniform> sprites: Sprites;

struct Corner {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    // From -1 to 1 across the square.
    @location(1) offset: vec2<f32>,
}

@vertex
fn vs_main(@builtin(vertex_index) index: u32, @location(0) middle_and_size: vec4<f32>, @location(1) color: vec4<f32>) -> Corner {
    var offsets = array<vec2<f32>, 6>(vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));
    let offset = offsets[index];
    let half = middle_and_size.w * 0.5;
    let world = middle_and_size.xyz + (sprites.camera_right.xyz * offset.x + sprites.camera_up.xyz * offset.y) * half;
    var corner: Corner;
    corner.position = sprites.clip_from_world * vec4(world, 1.0);
    corner.color = color;
    corner.offset = offset;
    return corner;
}

@fragment
fn fs_main(corner: Corner) -> @location(0) vec4<f32> {
    // A solid dot with a short smooth rim, full in the middle and nothing outside the circle that fits the square.
    let dot = 1.0 - smoothstep(0.6, 1.0, length(corner.offset));
    return vec4(corner.color.rgb * dot, 0.0);
}
