//! The C functions through which Pulse calls Rapier. A world is an opaque pointer, a body is its number in the order
//! it was added, and everything else is plain numbers, so the Blood side needs no layout of any Rapier type.

use rapier3d::prelude::*;

pub struct World {
    inner: PhysicsWorld,
    /// By body number.
    bodies: Vec<RigidBodyHandle>,
}

/// How many numbers `pulse_physics_add` reads: half extents or radius (3), position (3), rotation as x, y, z, w (4),
/// restitution, friction, density, velocity (3).
const BODY_PARAMS: usize = 16;
/// How many numbers `pulse_physics_poses` writes for a body: position (3), rotation as x, y, z, w (4).
const POSE_FLOATS: usize = 7;

/// A world with a gravity and a fixed length of a step, in seconds. Free it with `pulse_physics_free`.
#[no_mangle]
pub extern "C" fn pulse_physics_new(gx: f32, gy: f32, gz: f32, dt: f32) -> *mut World {
    let mut inner = PhysicsWorld::new();
    inner.gravity = Vector::new(gx, gy, gz);
    inner.integration_parameters.dt = dt;
    Box::into_raw(Box::new(World { inner, bodies: Vec::new() }))
}

/// # Safety
/// `world` is null or came from `pulse_physics_new` and was not freed.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_free(world: *mut World) {
    if !world.is_null() {
        drop(Box::from_raw(world));
    }
}

/// Adds a body with one collider and gives its number. `shape` is 0 for a box and 1 for a ball (the first of the
/// three sizes is its radius); `dynamic` is 0 for a body that never moves. Gives `u64::MAX` for wrong arguments.
///
/// # Safety
/// `world` came from `pulse_physics_new`; `params` points to `len` floats.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_add(world: *mut World, shape: u32, dynamic: u32, params: *const f32, len: usize) -> u64 {
    if world.is_null() || params.is_null() || len != BODY_PARAMS || shape > 1 {
        return u64::MAX;
    }
    let w = &mut *world;
    let p = core::slice::from_raw_parts(params, len);
    let pose = Pose::from_parts(Vector::new(p[3], p[4], p[5]), Rotation::from_xyzw(p[6], p[7], p[8], p[9]).normalize());
    let body = if dynamic != 0 { RigidBodyBuilder::dynamic() } else { RigidBodyBuilder::fixed() }.pose(pose).linvel(Vector::new(p[13], p[14], p[15]));
    let collider = if shape == 0 { ColliderBuilder::cuboid(p[0], p[1], p[2]) } else { ColliderBuilder::ball(p[0]) };
    let (handle, _) = w.inner.insert(body, collider.restitution(p[10]).friction(p[11]).density(p[12]));
    w.bodies.push(handle);
    (w.bodies.len() - 1) as u64
}

/// Advances the world by one step.
///
/// # Safety
/// `world` came from `pulse_physics_new`.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_step(world: *mut World) {
    if !world.is_null() {
        (*world).inner.step();
    }
}

/// Writes where every body is, seven floats each in the order of their numbers, and gives how many bodies were
/// written: as many as fit in `len` floats.
///
/// # Safety
/// `world` came from `pulse_physics_new`; `out` points to room for `len` floats.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_poses(world: *const World, out: *mut f32, len: usize) -> u64 {
    if world.is_null() || out.is_null() {
        return 0;
    }
    let w = &*world;
    let out = core::slice::from_raw_parts_mut(out, len);
    let mut written = 0;
    for (handle, slot) in w.bodies.iter().zip(out.chunks_exact_mut(POSE_FLOATS)) {
        let Some(b) = w.inner.bodies.get(*handle) else { break };
        let (t, r) = (b.translation(), b.rotation());
        slot.copy_from_slice(&[t.x, t.y, t.z, r.x, r.y, r.z, r.w]);
        written += 1;
    }
    written
}

/// Room for `len` floats in this module's memory. On the web the engine is a WebAssembly module of its own, so the
/// page copies arrays from Pulse's memory into room made here, and back.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn pulse_physics_alloc(len: usize) -> *mut f32 {
    let mut room = vec![0f32; len].into_boxed_slice();
    let p = room.as_mut_ptr();
    std::mem::forget(room);
    p
}

/// Gives back room that [`pulse_physics_alloc`] made for `len` floats.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_dealloc(p: *mut f32, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)));
}
