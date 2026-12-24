// The demo page: tabs for the five examples, the same keys as `pulse run`, and dragging to turn the camera.
import { ASSETS, DEMOS, Demo, loadEngine, trapOf } from './engine.js'
import { Renderer, openGpu } from './render.js'

const INFO = {
  triangle: {
    title: 'Triangle', summary: 'One draw; the shader makes the three corners from the vertex index.',
    keys: 'Nothing to steer: it is the smallest thing the engine can draw.',
  },
  cube: {
    title: 'Rotating cube', summary: 'A mesh, a camera and a depth test. It turns by a fixed step each tick, so tick 60 looks the same everywhere.',
    keys: '<kbd>Space</kbd> pauses, <kbd>N</kbd> steps one tick, <kbd>R</kbd> resets.',
  },
  scene: {
    title: 'glTF scene', summary: 'A GLB file read by Pulse\'s own glTF reader: a tree of nodes, shared meshes, a checker texture and one far light.',
    keys: 'Drag or use the arrow keys to turn the camera; <kbd>J</kbd> <kbd>L</kbd> <kbd>I</kbd> <kbd>K</kbd> turn the light.',
  },
  particles: {
    title: 'Particles', summary: 'Particles simulated on the CPU (here, in WebAssembly), drawn in one instanced call and added as light. The pointer pulls them.',
    keys: 'Move the pointer over the picture to pull them; <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> choose 1,000, 10,000 or 100,000.',
    choices: ['1,000', '10,000', '100,000'],
  },
  crates: {
    title: 'Crates', summary: 'Rigid bodies stepped by Rapier, which runs here as a second WebAssembly module: a ball thrown at a wall of 20 crates.',
    keys: 'Drag or use the arrow keys to turn the camera; <kbd>R</kbd> throws the ball again.',
  },
}

const TICK_MS = 1000 / 60
const MAX_TICKS_PER_FRAME = 5
const ORBIT_PER_TICK = 0.03
const DRAG_RADIANS_PER_PIXEL = 0.008

const $ = (id) => document.getElementById(id)
const canvas = $('canvas')
const notice = $('notice')
const base = new URL('.', import.meta.url)
const fetchBytes = async (path) => {
  const r = await fetch(new URL(path, base))
  if (!r.ok) throw Error(`${path}: ${r.status} ${r.statusText}`)
  return new Uint8Array(await r.arrayBuffer())
}
const fetchText = async (path) => new TextDecoder().decode(await fetchBytes(path))

function show(html) {
  notice.innerHTML = html
  notice.hidden = !html
}

function escape(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

const state = {
  engine: null, renderer: null, demo: null, name: null, paused: false,
  held: new Set(), drag: null, dragTurn: [0, 0], pointer: null, choice: 0, chosen: 0, owed: 0, last: 0, failed: false,
}

function setPaused(paused) {
  state.paused = paused
  $('pause').textContent = paused ? 'Play' : 'Pause'
  $('pause').setAttribute('aria-pressed', String(paused))
}

function renderTabs() {
  const tabs = document.querySelector('.tabs')
  for (const name of DEMOS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.role = 'tab'
    b.textContent = INFO[name].title
    b.dataset.demo = name
    b.addEventListener('click', () => select(name))
    tabs.append(b)
  }
}

async function select(name) {
  if (state.name === name && state.demo) return
  history.replaceState(null, '', `#${name}`)
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.demo === name))
  const info = INFO[name]
  $('title').textContent = info.title
  $('summary').textContent = info.summary
  $('keys').innerHTML = info.keys
  const choices = $('choices')
  choices.replaceChildren(...(info.choices ?? []).map((label, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.setAttribute('aria-keyshortcuts', String(i + 1))
    b.addEventListener('click', () => choose(i + 1))
    return b
  }))
  state.demo?.close()
  state.demo = null
  state.name = name
  state.choice = state.chosen = 0
  setPaused(false)
  if (!state.engine) return
  try {
    const asset = ASSETS[name] ? await fetchBytes(ASSETS[name]) : undefined
    if (state.name !== name) return
    state.demo = new Demo(state.engine, DEMOS.indexOf(name), asset)
    state.renderer.upload(state.demo.assets())
    await state.renderer.prepare(state.demo.frame(1))
    state.failed = false
    show('')
  } catch (err) {
    fail(err)
  }
}

function choose(n) {
  state.choice = state.chosen = n
  markChoice()
}

function markChoice() {
  ;[...$('choices').children].forEach((b, i) => b.setAttribute('aria-pressed', String(state.chosen === i + 1)))
}

function fail(err) {
  state.failed = true
  const e = state.engine ? trapOf(state.engine.pulse, err) : err
  console.error(e)
  show(`<p>The demo stopped.</p><p class="error">${escape(e.message)}</p>`)
}

function input() {
  const pull = (more, less) => (state.held.has(more) ? ORBIT_PER_TICK : 0) - (state.held.has(less) ? ORBIT_PER_TICK : 0)
  const orbit = [pull('ArrowRight', 'ArrowLeft') + state.dragTurn[0], pull('ArrowUp', 'ArrowDown') + state.dragTurn[1]]
  state.dragTurn = [0, 0]
  return { orbit, light: [pull('KeyL', 'KeyJ'), pull('KeyI', 'KeyK')], choice: state.choice, pointer: state.pointer }
}

function resize() {
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(1, Math.round(canvas.clientWidth * scale))
  const h = Math.max(1, Math.round(canvas.clientHeight * scale))
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
}

function frame(now) {
  requestAnimationFrame(frame)
  const demo = state.demo
  if (!demo || state.failed) { state.last = now; return }
  try {
    // Whole ticks of 1/60 s, as many as the clock is owed, so the speed does not follow the display's rate.
    state.owed = Math.min(state.owed + now - (state.last || now), TICK_MS * MAX_TICKS_PER_FRAME)
    state.last = now
    if (state.paused) state.owed = 0
    while (state.owed >= TICK_MS) {
      demo.step(input())
      state.choice = 0
      state.owed -= TICK_MS
    }
    resize()
    state.renderer.draw(demo.frame(canvas.width / canvas.height))
    $('tick').textContent = `tick ${demo.tick()}`
  } catch (err) {
    fail(err)
  }
}

function wireInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const demo = state.demo
    if (e.code.startsWith('Arrow') || ['KeyJ', 'KeyL', 'KeyI', 'KeyK'].includes(e.code)) {
      state.held.add(e.code)
      e.preventDefault()
    } else if (e.code === 'Space') {
      setPaused(!state.paused)
      e.preventDefault()
    } else if (e.code === 'KeyN' && demo) {
      demo.step(input())
    } else if (e.code === 'KeyR' && demo) {
      demo.reset()
      state.choice = state.chosen
    } else if (/^Digit[1-9]$/.test(e.code)) {
      choose(Number(e.code.slice(5)))
    }
  })
  window.addEventListener('keyup', (e) => state.held.delete(e.code))
  window.addEventListener('blur', () => state.held.clear())
  $('pause').addEventListener('click', () => setPaused(!state.paused))
  $('step').addEventListener('click', () => state.demo?.step(input()))
  $('reset').addEventListener('click', () => { state.demo?.reset(); state.choice = state.chosen })

  canvas.addEventListener('pointerdown', (e) => {
    state.drag = [e.clientX, e.clientY]
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    state.pointer = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
    if (!state.drag) return
    state.dragTurn[0] -= (e.clientX - state.drag[0]) * DRAG_RADIANS_PER_PIXEL
    state.dragTurn[1] += (e.clientY - state.drag[1]) * DRAG_RADIANS_PER_PIXEL
    state.drag = [e.clientX, e.clientY]
  })
  const release = () => { state.drag = null }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', () => { if (!state.drag) state.pointer = null })
}

async function start() {
  renderTabs()
  wireInput()
  const first = DEMOS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scene'
  await select(first)
  const device = await openGpu().catch(() => null)
  if (!device) {
    show(`<img src="screenshots/${first}.png" alt="${escape(INFO[first].title)}, as the desktop build draws it">
      <p>This browser has no WebGPU, so the demos cannot run here. They need a recent Chrome, Edge or Safari, or Firefox
      with WebGPU turned on. Above is the same demo drawn by the desktop build.</p>`)
    for (const b of document.querySelectorAll('.tabs button')) {
      b.addEventListener('click', () => { notice.querySelector('img').src = `screenshots/${b.dataset.demo}.png` })
    }
    return
  }
  device.lost.then((info) => { if (info.reason !== 'destroyed') fail(Error(`the GPU was lost: ${info.message}`)) })
  device.addEventListener('uncapturederror', (e) => fail(Error(e.error.message)))
  try {
    state.engine = await loadEngine(fetchBytes)
    state.renderer = new Renderer(device, canvas, fetchText)
  } catch (err) {
    fail(err)
    return
  }
  const name = state.name
  state.name = null
  await select(name)
  markChoice()
  requestAnimationFrame(frame)
}

start()
