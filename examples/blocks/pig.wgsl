// Draws a pig (`blocks.pig_mesh`) lit as the blocks are (blocks.wgsl): the same fixed sun and fog. Its legs swing about
// the hip: a vertex's uv.x is the way its leg swings (0 off the legs), uv.y where along the pig the leg stands, and
// object.base_color.w how far the legs are swung, in radians.

// `Object` is the uniform `pulse.object_bytes` writes; Pulse adds its declaration (`pulse.SHADER_PRELUDE`).
@group(0) @binding(0) var<uniform> object: Object;

struct Seen {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
    // How far the sky covers it, from 0 to 1.
    @location(1) fog: f32,
}

// As in blocks.wgsl.
const SKY = vec3(0.38, 0.62, 0.95);
const FOG_NEAR = 90.0;
const FOG_FAR = 150.0;
// The height of the pig's hips (`blocks.PIG_HIP`).
const HIP = 0.34;

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) uv: vec2<f32>, @location(3) color: vec3<f32>) -> Seen {
    let a = uv.x * object.base_color.w;
    let turn = mat2x2<f32>(cos(a), sin(a), -sin(a), cos(a));
    let hip = vec2(HIP, uv.y);
    let local = vec3(position.x, turn * (position.yz - hip) + hip);
    let n = normalize((object.normal_from_local * vec4(normal.x, turn * normal.yz, 0.0)).xyz);
    let sun = normalize(vec3(0.45, 0.85, 0.3));
    var seen: Seen;
    seen.position = object.clip_from_local * vec4(local, 1.0);
    seen.color = color * (0.38 + 0.62 * max(dot(n, sun), 0.0));
    // In a perspective picture, w is the distance in front of the eye.
    seen.fog = smoothstep(FOG_NEAR, FOG_FAR, seen.position.w);
    return seen;
}

@fragment
fn fs_main(seen: Seen) -> @location(0) vec4<f32> {
    return vec4(mix(seen.color, SKY, seen.fog), 1.0);
}
