//! The C functions through which Pulse calls Rapier. A world is a handle, a body is its number in the order it was
//! added, and everything else is plain numbers, so the Blood side needs no layout of any Rapier type.
//!
//! Nothing Blood passes in is trusted: a handle is looked up in a table and carries a generation, so a closed, stale or
//! invented one is refused instead of dereferenced, and every number is checked before it reaches Rapier. The only
//! `unsafe` left is reading the `(pointer, length)` slices Blood's ABI hands over.

use rapier3d::prelude::*;
use std::sync::Mutex;

pub struct World {
    inner: PhysicsWorld,
    /// By body number; `None` for a body whose numbers were refused, which stays at the origin.
    bodies: Vec<Option<RigidBodyHandle>>,
}

/// A slot of the world table. Its generation goes up each time its world is freed, so old handles stop matching.
struct Slot {
    generation: u32,
    world: Option<World>,
}

static WORLDS: Mutex<Vec<Slot>> = Mutex::new(Vec::new());

/// How many numbers `pulse_physics_add` reads: half extents or radius (3), position (3), rotation as x, y, z, w (4),
/// restitution, friction, density, velocity (3).
const BODY_PARAMS: usize = 16;
/// How many numbers `pulse_physics_poses` writes for a body: position (3), rotation as x, y, z, w (4).
const POSE_FLOATS: usize = 7;
/// What `pulse_physics_add` gives for wrong arguments.
const REFUSED: u64 = u64::MAX;

fn slots() -> std::sync::MutexGuard<'static, Vec<Slot>> {
    WORLDS.lock().unwrap_or_else(|e| e.into_inner())
}

/// The slot index (low 32 bits, plus one, so 0 is never a handle) and its generation (high 32 bits).
fn handle_of(index: usize, generation: u32) -> u64 {
    (u64::from(generation) << 32) | (index as u64 + 1)
}

fn find(slots: &mut [Slot], handle: u64) -> Option<&mut Slot> {
    let index = ((handle & 0xffff_ffff) as usize).checked_sub(1)?;
    let slot = slots.get_mut(index)?;
    (slot.generation == (handle >> 32) as u32 && slot.world.is_some()).then_some(slot)
}

fn with_world<R>(handle: u64, f: impl FnOnce(&mut World) -> R) -> Option<R> {
    find(&mut slots(), handle).and_then(|s| s.world.as_mut()).map(f)
}

/// A world with a gravity and a fixed length of a step, in seconds. Gives 0, which no call accepts, when a number is
/// not finite or `dt` is not positive. Free it with `pulse_physics_free`.
#[no_mangle]
pub extern "C" fn pulse_physics_new(gx: f32, gy: f32, gz: f32, dt: f32) -> u64 {
    if ![gx, gy, gz, dt].iter().all(|v| v.is_finite()) || dt <= 0.0 {
        return 0;
    }
    let mut inner = PhysicsWorld::new();
    inner.gravity = Vector::new(gx, gy, gz);
    inner.integration_parameters.dt = dt;
    let world = Some(World { inner, bodies: Vec::new() });
    let mut slots = slots();
    if let Some(index) = slots.iter().position(|s| s.world.is_none()) {
        slots[index].world = world;
        return handle_of(index, slots[index].generation);
    }
    slots.push(Slot { generation: 0, world });
    handle_of(slots.len() - 1, 0)
}

/// Frees a world. A handle that is already freed, stale or made up does nothing.
#[no_mangle]
pub extern "C" fn pulse_physics_free(world: u64) {
    if let Some(slot) = find(&mut slots(), world) {
        slot.world = None;
        slot.generation = slot.generation.wrapping_add(1);
    }
}

/// Whether Rapier can take these body numbers: all finite, sizes positive, a rotation that is not zero, and no
/// negative restitution, friction or density.
fn body_ok(shape: u32, p: &[f32]) -> bool {
    let sizes = if shape == 0 { &p[0..3] } else { &p[0..1] };
    let turn = p[6] * p[6] + p[7] * p[7] + p[8] * p[8] + p[9] * p[9];
    p.iter().all(|v| v.is_finite()) && sizes.iter().all(|&s| s > 0.0) && turn.is_finite() && turn > 1e-12 && p[10..13].iter().all(|&v| v >= 0.0)
}

/// Adds a body with one collider and gives its number. `shape` is 0 for a box and 1 for a ball (the first of the
/// three sizes is its radius); `dynamic` is 0 for a body that never moves. Gives `u64::MAX` for a world that is not
/// open, a wrong shape or length; a body whose numbers [`body_ok`] refuses still gets its number, so the ones after it
/// keep theirs, but is left out of the simulation, stays at the origin, and also gives `u64::MAX`.
///
/// # Safety
/// `params` is null or points to `len` floats.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_add(world: u64, shape: u32, dynamic: u32, params: *const f32, len: usize) -> u64 {
    if params.is_null() || len != BODY_PARAMS || shape > 1 {
        return REFUSED;
    }
    let p = core::slice::from_raw_parts(params, len);
    with_world(world, |w| {
        if !body_ok(shape, p) {
            w.bodies.push(None);
            return REFUSED;
        }
        let pose = Pose::from_parts(Vector::new(p[3], p[4], p[5]), Rotation::from_xyzw(p[6], p[7], p[8], p[9]).normalize());
        let body = if dynamic != 0 { RigidBodyBuilder::dynamic() } else { RigidBodyBuilder::fixed() }.pose(pose).linvel(Vector::new(p[13], p[14], p[15]));
        let collider = if shape == 0 { ColliderBuilder::cuboid(p[0], p[1], p[2]) } else { ColliderBuilder::ball(p[0]) };
        let (handle, _) = w.inner.insert(body, collider.restitution(p[10]).friction(p[11]).density(p[12]));
        w.bodies.push(Some(handle));
        (w.bodies.len() - 1) as u64
    })
    .unwrap_or(REFUSED)
}

/// Advances the world by one step. A world that is not open does nothing.
#[no_mangle]
pub extern "C" fn pulse_physics_step(world: u64) {
    with_world(world, |w| w.inner.step());
}

/// Writes where every body is, seven floats each in the order of their numbers, and gives how many bodies were
/// written: as many as fit in `len` floats, none for a world that is not open.
///
/// # Safety
/// `out` is null or points to room for `len` floats.
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_poses(world: u64, out: *mut f32, len: usize) -> u64 {
    if out.is_null() {
        return 0;
    }
    let out = core::slice::from_raw_parts_mut(out, len);
    with_world(world, |w| {
        let mut written = 0;
        for (handle, slot) in w.bodies.iter().zip(out.as_chunks_mut::<POSE_FLOATS>().0) {
            let pose = match handle.and_then(|h| w.inner.bodies.get(h)) {
                Some(b) => {
                    let (t, r) = (b.translation(), b.rotation());
                    [t.x, t.y, t.z, r.x, r.y, r.z, r.w]
                }
                None => [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0],
            };
            *slot = pose;
            written += 1;
        }
        written
    })
    .unwrap_or(0)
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
///
/// # Safety
/// `p` and `len` came from one call of [`pulse_physics_alloc`], which was not given back yet.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn pulse_physics_dealloc(p: *mut f32, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crate_params() -> [f32; BODY_PARAMS] {
        [0.5, 0.5, 0.5, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.5, 1.0, 0.0, 0.0, 0.0]
    }

    fn add(world: u64, p: &[f32]) -> u64 {
        unsafe { pulse_physics_add(world, 0, 1, p.as_ptr(), p.len()) }
    }

    fn poses(world: u64, out: &mut [f32]) -> u64 {
        unsafe { pulse_physics_poses(world, out.as_mut_ptr(), out.len()) }
    }

    #[test]
    fn a_freed_stale_or_invented_handle_is_refused() {
        let w = pulse_physics_new(0.0, -9.81, 0.0, 1.0 / 60.0);
        assert_eq!(add(w, &crate_params()), 0);
        pulse_physics_free(w);
        pulse_physics_free(w);
        assert_eq!(add(w, &crate_params()), REFUSED);
        pulse_physics_step(w);
        assert_eq!(poses(w, &mut [0.0; 7]), 0);
        // The slot is used again, under another generation: the old handle still does not reach it.
        let again = pulse_physics_new(0.0, -9.81, 0.0, 1.0 / 60.0);
        assert_ne!(again, w);
        assert_eq!(add(again, &crate_params()), 0);
        pulse_physics_free(w);
        assert_eq!(poses(again, &mut [0.0; 7]), 1);
        for made_up in [0, 1, 42, u64::MAX, again ^ (1 << 32)] {
            pulse_physics_step(made_up);
            pulse_physics_free(made_up);
            assert_eq!(add(made_up, &crate_params()), REFUSED);
        }
        assert_eq!(poses(again, &mut [0.0; 7]), 1);
        pulse_physics_free(again);
    }

    #[test]
    fn numbers_rapier_cannot_take_are_refused() {
        assert_eq!(pulse_physics_new(f32::NAN, 0.0, 0.0, 0.1), 0);
        assert_eq!(pulse_physics_new(0.0, f32::INFINITY, 0.0, 0.1), 0);
        assert_eq!(pulse_physics_new(0.0, -9.81, 0.0, 0.0), 0);
        let w = pulse_physics_new(0.0, -9.81, 0.0, 1.0 / 60.0);
        let mut bad = Vec::new();
        for (at, value) in [(0, -1.0), (1, 0.0), (4, f32::NAN), (13, f32::INFINITY), (12, -1.0)] {
            let mut p = crate_params();
            p[at] = value;
            bad.push(p);
        }
        let mut still = crate_params();
        still[6..10].copy_from_slice(&[0.0; 4]);
        bad.push(still);
        for p in &bad {
            assert_eq!(add(w, p), REFUSED);
        }
        assert_eq!(add(w, &crate_params()[..15]), REFUSED);
        assert_eq!(unsafe { pulse_physics_add(w, 2, 1, crate_params().as_ptr(), BODY_PARAMS) }, REFUSED);
        // The refused bodies keep their numbers and stay at the origin; the good one after them still falls.
        assert_eq!(add(w, &crate_params()), bad.len() as u64);
        for _ in 0..30 {
            pulse_physics_step(w);
        }
        let mut out = vec![0.0; (bad.len() + 1) * POSE_FLOATS];
        assert_eq!(poses(w, &mut out), bad.len() as u64 + 1);
        assert_eq!(&out[..POSE_FLOATS], &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
        assert!(out[bad.len() * POSE_FLOATS + 1] < 2.0);
        pulse_physics_free(w);
    }
}
