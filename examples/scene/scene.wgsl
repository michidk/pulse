// Draws a mesh with a base color texture, lit by one far light and by the light that comes from everywhere.
//
// The shading is simple on purpose: the base color times (ambient + light * how squarely the light hits). There are
// no highlights, no metal or roughness, no shadows and no tone mapping; a color brighter than 1 is cut off at 1.
// The texture is sRGB encoded and read in linear light, and the target encodes the result again.

struct Object {
    clip_from_local: mat4x4<f32>,
    world_from_local: mat4x4<f32>,
    normal_from_local: mat4x4<f32>,
    base_color: vec4<f32>,
    // Points from the surface to the far light.
    to_light: vec4<f32>,
    light_color: vec4<f32>,
    ambient: vec4<f32>,
}
@group(0) @binding(0) var<uniform> object: Object;
@group(0) @binding(1) var base_texture: texture_2d<f32>;
@group(0) @binding(2) var base_sampler: sampler;

struct Corner {
    @builtin(position) position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec3<f32>,
}

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) uv: vec2<f32>, @location(3) color: vec3<f32>) -> Corner {
    var corner: Corner;
    corner.position = object.clip_from_local * vec4(position, 1.0);
    corner.normal = (object.normal_from_local * vec4(normal, 0.0)).xyz;
    corner.uv = uv;
    corner.color = color;
    return corner;
}

@fragment
fn fs_main(corner: Corner) -> @location(0) vec4<f32> {
    let base = textureSample(base_texture, base_sampler, corner.uv).rgb * object.base_color.rgb * corner.color;
    let facing = max(dot(normalize(corner.normal), object.to_light.xyz), 0.0);
    return vec4(base * (object.ambient.rgb + object.light_color.rgb * facing), 1.0);
}
