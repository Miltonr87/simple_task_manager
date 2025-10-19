import './style.css'
import kaboom, { type KaboomCtx, type Color, type GameObj, type Vec2, type Key } from 'kaboom'

// Boot Kaboom with a fixed canvas; CSS scales it to viewport
const k: KaboomCtx = kaboom({
  canvas: document.querySelector<HTMLCanvasElement>('#game')!,
  width: 960,
  height: 540,
  background: [10, 15, 30],
})

type LoadedAssets = {
  sprites: Record<string, boolean>
  sounds: Record<string, boolean>
}

const TILE = 32
const MOVE_SPEED = 220
const JUMP_FORCE = 520
const PUNCH_DURATION_MS = 110

function hexColor(code: string): Color {
  const hex = code.replace('#', '')
  const to255 = (s: string) => parseInt(s, 16)
  let r = 0, g = 0, b = 0
  if (hex.length === 3) {
    r = to255(hex[0] + hex[0])
    g = to255(hex[1] + hex[1])
    b = to255(hex[2] + hex[2])
  } else {
    r = to255(hex.slice(0, 2))
    g = to255(hex.slice(2, 4))
    b = to255(hex.slice(4, 6))
  }
  return k.rgb(r, g, b)
}

async function tryLoadSprite(name: string, url: string): Promise<boolean> {
  try {
    await k.loadSprite(name, url)
    return true
  } catch {
    console.warn(`[assets] sprite missing: ${url}`)
    return false
  }
}

async function tryLoadSound(name: string, url: string): Promise<boolean> {
  try {
    await k.loadSound(name, url)
    return true
  } catch {
    console.warn(`[assets] sound missing: ${url}`)
    return false
  }
}

async function loadAssets(): Promise<LoadedAssets> {
  const sprites: Record<string, boolean> = {}
  const sounds: Record<string, boolean> = {}

  // Attempt to load common futuristic sprite names so you can drop files in public/assets
  sprites.player =
    (await tryLoadSprite('player', '/assets/sprites/player.png')) ||
    (await tryLoadSprite('player', '/assets/sprites/hero.png')) ||
    (await tryLoadSprite('player', '/assets/sprites/android.png')) ||
    false

  sprites.enemy =
    (await tryLoadSprite('enemy', '/assets/sprites/enemy.png')) ||
    (await tryLoadSprite('enemy', '/assets/sprites/drone.png')) ||
    (await tryLoadSprite('enemy', '/assets/sprites/bot.png')) ||
    false

  sprites.tiles =
    (await tryLoadSprite('tiles', '/assets/sprites/tiles.png')) ||
    (await tryLoadSprite('tiles', '/assets/sprites/tileset.png')) ||
    false

  // Optional background
  sprites.bg =
    (await tryLoadSprite('bg', '/assets/sprites/bg.png')) ||
    (await tryLoadSprite('bg', '/assets/sprites/city_bg.png')) ||
    false

  sounds.jump =
    (await tryLoadSound('jump', '/assets/sounds/jump.wav')) ||
    (await tryLoadSound('jump', '/assets/sounds/jump.ogg')) ||
    false
  sounds.punch =
    (await tryLoadSound('punch', '/assets/sounds/punch.wav')) ||
    (await tryLoadSound('punch', '/assets/sounds/punch.ogg')) ||
    false
  sounds.hit =
    (await tryLoadSound('hit', '/assets/sounds/hit.wav')) ||
    (await tryLoadSound('hit', '/assets/sounds/hit.ogg')) ||
    false

  return { sprites, sounds }
}

type PlayerState = {
  isAttacking: boolean
  isInvincible: boolean
  face: 1 | -1
  hp: number
  score: number
}

const assets = await loadAssets()

// Scenes
k.scene('menu', () => {
  addCyberBackdrop()

  k.add([
    k.text('MANIFEST 404', { size: 64, width: k.width() - 40 }),
    k.pos(k.width() / 2, k.height() / 2 - 60),
    k.anchor('center'),
    k.color(hexColor('#29ffff')),
    k.outline(8, hexColor('#0a0f1e')),
    k.z(10),
  ])

  k.add([
    k.text('Press Enter', { size: 24 }),
    k.pos(k.width() / 2, k.height() / 2 + 20),
    k.anchor('center'),
    k.color(hexColor('#ff2bd6')),
    k.z(10),
  ])

  k.onKeyPress('enter', () => k.go('game'))
})

k.scene('game', () => {
  addCyberBackdrop()

  k.setGravity(1600)

  const levelPlan = [
    '                                                                 ',
    '                                                                 ',
    '                         E                                       ',
    '                 ===                                             ',
    '                                                                 ',
    '         ===                                                     ',
    '                                                                 ',
    '   @                                                             ',
    '======================    ==============================   =======',
    '||||||||||||||||||||||    |||||||||||||||||||||||||||||   |||||||',
  ]

  const level = k.addLevel(levelPlan, {
    tileWidth: TILE,
    tileHeight: TILE,
    pos: k.vec2(0, 0),
    tiles: {
      '=': () => [
        k.rect(TILE, TILE),
        k.area(),
        k.body({ isStatic: true }),
        k.color(hexColor('#0bd3d3')),
        k.outline(2, hexColor('#29ffff')),
        'platform',
      ],
      '|': () => [
        k.rect(TILE, TILE),
        k.area(),
        k.opacity(0),
        k.body({ isStatic: true }),
        'turner',
      ],
      'E': () => createEnemy(),
      '@': () => [k.rect(2, 2), k.area(), k.opacity(0), 'spawn'],
    },
  })

  const spawnTile = level.get('spawn')[0]
  const spawn = spawnTile ? (spawnTile.worldPos().add(k.vec2(0, -TILE * 2)) as Vec2) : k.vec2(64, 0)

  type PlayerObj = GameObj<PlayerState> & {
    pos: Vec2
    move: (x: number, y: number) => void
    isGrounded: () => boolean
    jump: (force?: number) => void
    onCollide: (tag: string, cb: (o: GameObj<any>) => void) => void
  }

  const player = createPlayer(spawn) as PlayerObj

  // Camera
  k.camScale(k.vec2(1, 1))
  k.onUpdate(() => {
    k.camPos(player.pos)
  })

  // HUD
  const hpText = k.add([
    k.text('HP: 3  SCORE: 0', { size: 18 }),
    k.pos(16, 12),
    k.fixed(),
    k.color(hexColor('#29ffff')),
    k.z(1000),
  ])

  function refreshHUD() {
    const s = (player as GameObj<PlayerState>).score
    const h = (player as GameObj<PlayerState>).hp
    hpText.text = `HP: ${h}  SCORE: ${s}`
  }

  // Controls
  function onKeysDown(keys: Key[], fn: () => void) {
    keys.forEach((kk) => k.onKeyDown(kk, fn))
  }
  function onKeysPress(keys: Key[], fn: () => void) {
    keys.forEach((kk) => k.onKeyPress(kk, fn))
  }

  onKeysDown(['left', 'a'], () => {
    player.move(-MOVE_SPEED, 0)
    ;(player as GameObj<PlayerState>).face = -1
  })
  onKeysDown(['right', 'd'], () => {
    player.move(MOVE_SPEED, 0)
    ;(player as GameObj<PlayerState>).face = 1
  })
  onKeysPress(['space', 'up', 'w'], () => {
    if (player.isGrounded()) {
      player.jump(JUMP_FORCE)
      if (assets.sounds.jump) k.play('jump', { volume: 0.5 })
    }
  })

  onKeysPress(['z', 'x', 'k', 'f'], () => {
    const st = player as GameObj<PlayerState>
    if (st.isAttacking) return
    st.isAttacking = true
    spawnPunchHitbox(player)
    if (assets.sounds.punch) k.play('punch', { volume: 0.6 })
    k.wait(PUNCH_DURATION_MS / 1000, () => {
      st.isAttacking = false
    })
  })

  // Player hurt on contact (no stomping)
  player.onCollide('enemy', () => {
    const st = player as GameObj<PlayerState>
    if (st.isInvincible) return
    st.hp -= 1
    refreshHUD()
    if (assets.sounds.hit) k.play('hit', { volume: 0.6 })
    st.isInvincible = true
    k.wait(0.9, () => (st.isInvincible = false))
    if (st.hp <= 0) k.go('gameover', st.score)
  })

  // Punch damages enemies
  k.onCollide('punch', 'enemy', (_p, e: any) => {
    const enemyObj = e as GameObj<any> & { hp: number; alive: boolean; move: (x: number, y: number) => void }
    if (!enemyObj.alive) return
    enemyObj.hp -= 1
    enemyObj.move(((player as GameObj<PlayerState>).face || 1) * 200, -80)
    if (enemyObj.hp <= 0) {
      enemyObj.alive = false
      enemyObj.destroy()
      ;(player as GameObj<PlayerState>).score += 100
      refreshHUD()
    }
  })

  refreshHUD()
})

k.scene('gameover', (score: number = 0) => {
  addCyberBackdrop()
  k.add([
    k.text('SYSTEM FAILURE', { size: 48 }),
    k.pos(k.width() / 2, k.height() / 2 - 60),
    k.anchor('center'),
    k.color(hexColor('#ff2bd6')),
    k.outline(8, hexColor('#0a0f1e')),
  ])
  k.add([
    k.text(`SCORE: ${Math.floor(score)}`, { size: 28 }),
    k.pos(k.width() / 2, k.height() / 2),
    k.anchor('center'),
    k.color(hexColor('#29ffff')),
  ])
  k.add([
    k.text('Press Enter to reboot', { size: 20 }),
    k.pos(k.width() / 2, k.height() / 2 + 60),
    k.anchor('center'),
    k.color(hexColor('#ffffff')),
  ])
  k.onKeyPress('enter', () => k.go('game'))
})

// Helpers
function addCyberBackdrop() {
  // background fill
  k.add([k.rect(k.width(), k.height()), k.color(hexColor('#0a0f1e')), k.z(-100), k.fixed()])
  // scanlines
  for (let y = 0; y < k.height(); y += 8) {
    k.add([
      k.rect(k.width(), 1),
      k.pos(0, y),
      k.color(hexColor('#18233a')),
      k.opacity(0.25),
      k.z(-90),
      k.fixed(),
    ])
  }
  // neon city silhouettes (simple bars)
  for (let i = 0; i < 14; i++) {
    const w = 40 + Math.random() * 120
    const h = 60 + Math.random() * 160
    const x = Math.random() * k.width()
    const c = i % 2 === 0 ? '#29ffff' : '#ff2bd6'
    k.add([
      k.rect(w, h),
      k.pos(x, k.height() - h),
      k.color(hexColor(c)),
      k.opacity(0.06),
      k.z(-80),
      k.fixed(),
    ])
  }
}

function createPlayer(spawn: { x: number; y: number }) {
  const hasSprite = assets.sprites.player
  const base = hasSprite
    ? [k.sprite('player')]
    : [k.rect(20, 28), k.color(hexColor('#29ffff')), k.outline(3, hexColor('#0bd3d3'))]

  const player = k.add([
    ...base,
    k.area(),
    k.body(),
    k.pos(spawn.x, spawn.y),
    k.anchor('center'),
    k.z(5),
    'player',
    { isAttacking: false, isInvincible: false, face: 1, hp: 3, score: 0 } as PlayerState,
  ]) as GameObj<PlayerState>

  return player
}

function createEnemy() {
  const hasSprite = assets.sprites.enemy
  const base = hasSprite
    ? [k.sprite('enemy')]
    : [k.rect(24, 18), k.color(hexColor('#ff2bd6')), k.outline(2, hexColor('#a10086'))]

  const enemy = [
    ...base,
    k.area(),
    k.body(),
    k.anchor('center'),
    k.z(4),
    'enemy',
    {
      speed: 80,
      dir: -1 as -1 | 1,
      hp: 1,
      alive: true,
      add(this: GameObj<any>) {
        this.onCollide('turner', () => {
          ;(this as any).dir *= -1
        })
      },
      update(this: GameObj<any>) {
        this.pos.x += (((this as any).dir || -1) * ((this as any).speed || 80)) * k.dt()
      },
    },
  ]

  return enemy
}

function spawnPunchHitbox(player: GameObj<PlayerState> & { pos: Vec2 }) {
  const w = 26
  const h = 16
  const dir = player.face || 1
  const offset = k.vec2(dir * 18, -6)
  const punch = k.add([
    k.rect(w, h),
    k.area(),
    k.pos(player.pos.add(offset)),
    k.anchor('center'),
    k.color(hexColor('#29ffff')),
    k.opacity(0.25),
    k.lifespan(PUNCH_DURATION_MS / 1000, { fade: 0.1 }),
    k.z(20),
    'punch',
  ])
  punch.onUpdate(() => {
    punch.pos = player.pos.add(offset)
  })
}

// Boot
k.go('menu')
