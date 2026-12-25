// Draws each instance as a cube of blocks: 36 vertices make its six faces, so a whole world is one draw. The light is
// fixed: a sun from above and to the side, and some light from everywhere, so every face has its own shade. Far blocks
// fade into the sky, so the edge of the loaded world does not show.

// `Sprites` is the uniform `pulse.sprite_bytes` writes; Pulse adds its declaration (`pulse.SHADER_PRELUDE`).
@group(0) @binding(0) var<uniform> sprites: Sprites;

struct Corner {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    // From -1 to 1 across the face.
    @location(1) across: vec2<f32>,
    // How far the sky covers it, from 0 to 1.
    @location(2) fog: f32,
}

// The sky of the example (`blocks.SKY`), and where the fog starts and is whole, in meters from the eye.
const SKY = vec3(0.38, 0.62, 0.95);
const FOG_NEAR = 90.0;
const FOG_FAR = 150.0;

@vertex
fn vs_main(@builtin(vertex_index) index: u32, @location(0) middle_and_size: vec4<f32>, @location(1) color: vec4<f32>) -> Corner {
    // For each face its normal and two directions along it, u then v, with u x v the normal, so that the corners below
    // go counter-clockwise seen from outside.
    var normals = array<vec3<f32>, 6>(vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, -1.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 0.0, -1.0));
    var us = array<vec3<f32>, 6>(vec3(0.0, 0.0, -1.0), vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0));
    var vs = array<vec3<f32>, 6>(vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0));
    var corners = array<vec2<f32>, 6>(vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));
    let face = index / 6u;
    let c = corners[index % 6u];
    let n = normals[face];
    let half = middle_and_size.w * 0.5;
    let world = middle_and_size.xyz + (n + us[face] * c.x + vs[face] * c.y) * half;
    let sun = normalize(vec3(0.45, 0.85, 0.3));
    let shade = 0.38 + 0.62 * max(dot(n, sun), 0.0);
    var corner: Corner;
    corner.position = sprites.clip_from_world * vec4(world, 1.0);
    corner.color = vec4(color.rgb * shade, 1.0);
    corner.across = c;
    // In a perspective picture, w is the distance in front of the eye.
    corner.fog = smoothstep(FOG_NEAR, FOG_FAR, corner.position.w);
    return corner;
}

@fragment
fn fs_main(corner: Corner) -> @location(0) vec4<f32> {
    // A thin darker rim on each face, so neighbouring blocks of one kind still read as blocks.
    let edge = max(abs(corner.across.x), abs(corner.across.y));
    let lit = corner.color.rgb * (1.0 - 0.22 * smoothstep(0.88, 0.98, edge));
    return vec4(mix(lit, SKY, corner.fog), 1.0);
}
