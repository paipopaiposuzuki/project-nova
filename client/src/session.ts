/**
 * 自分の動かし方。
 * - オンライン:入力をサーバーへ送り、Colyseus の予測(Reconciler)で自分の動きをすぐ反映する。
 *   サーバーの答えが届くと巻き戻して入力を再計算する。他プレイヤーは約100ms遅らせて補間する。
 * - オフライン(サーバーにつながらないとき):同じ計算を手元だけで回す(練習場)。
 */
import { Client, Callbacks, type Room } from '@colyseus/sdk';
import { Predict, type Reconciler } from '@colyseus/sdk/predict';
import {
  DEFAULT_SERVER_PORT,
  INTERP_DELAY_MS,
  MOVE_DT,
  ROOM_NAME,
  SHOP,
  equipWeapon,
  stepOptionsFor,
  stepPlayer,
  type HitMsg,
  type ShopItem,
  type KillMsg,
  type PlayerCommand,
  type PlayerSimState,
  type ShotMsg,
  type WeaponId,
} from '@nova/shared';
import {
  clearRemotes,
  addRemote,
  removeRemote,
  repaintAll,
  updateRemotes,
  type RemoteState,
  type ValueFn,
} from './others.ts';
import { G, newSim, player, self, world, type DeviceView, type DropView, type RoundView } from './state.ts';
import { addDrop, clearDrops, removeDrop } from './props.ts';
import { $ } from './util.ts';
import { onHitConfirm, onKillMsg, presentLocalStep, presentRemoteShot, remoteShotCount } from './weapon.ts';

/** 予測で照合するフィールド(shared の PlayerSimState と同じ) */
const SIM_FIELDS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'ground', 'cr',
  'w1', 'w2', 'cur', 'last', 'ammo1', 'ammo2', 'fireCd', 'reloading', 'rStage', 'swapT', 'scoped',
  'recP', 'recY', 'spray', 'sprayIdle', 'shots', 'latch',
] as const; // prettier-ignore

/** サーバーの PlayerState のクライアント側の写し */
type ServerPlayer = PlayerSimState &
  RemoteState & {
    seed: number;
    hp: number;
    armor: number;
    kills: number;
    yaw: number;
    pitch: number;
    money: number;
    hasDevice: boolean;
    act: number;
    actKind: number;
    group: number;
  };

export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** 自動テスト用:入力を作る直前に呼ぶ(照準を合わせるなど) */
export const hooks: { beforeCommand?: () => void } = {};

/** 今押されているキーと視点から、1刻みぶんの入力を作る。押した瞬間の操作はここで一度だけ使う */
function buildCommand(): PlayerCommand {
  hooks.beforeCommand?.();
  const k = G.keys;
  const c: PlayerCommand = {
    forward: (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0),
    strafe: (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0),
    jump: !!k.Space,
    crouch: !!k.KeyC,
    walk: !!(k.ShiftLeft || k.ShiftRight),
    fire: G.mouseDown || G.pend.fire,
    reload: G.pend.reload,
    scope: G.pend.scope,
    slot: G.pend.slot,
    use: !!k.KeyF,
    drop: G.pend.drop,
    pickup: G.pend.pickup,
    yaw: wrapAngle(player.yaw),
    pitch: player.pitch,
  };
  G.pend.fire = G.pend.reload = G.pend.scope = G.pend.drop = G.pend.pickup = false;
  G.pend.slot = 0;
  return c;
}

/* ---------- オフライン ---------- */
const offline = {
  acc: 0,
  prev: { x: 0, y: 0, z: 26 },
  seed: (Math.random() * 0xffffffff) >>> 0,
  update(dt: number) {
    const s = self.sim;
    if (G.locked) {
      this.acc += dt;
      while (this.acc >= MOVE_DT) {
        this.acc -= MOVE_DT;
        this.prev = { x: s.x, y: s.y, z: s.z };
        presentLocalStep(stepPlayer(s, buildCommand(), MOVE_DT, this.seed), s);
      }
    } else this.acc = 0;
    const k = this.acc / MOVE_DT;
    const p = this.prev;
    self.view = { x: p.x + (s.x - p.x) * k, y: p.y + (s.y - p.y) * k, z: p.z + (s.z - p.z) * k, cr: s.cr };
  },
};

/* ---------- オンライン ---------- */
export let room: Room | null = null;
let predict: Predict | null = null;
let me: Reconciler<PlayerSimState> | null = null;
let selfState: ServerPlayer | null = null;
let input: ReturnType<Room['input']> | null = null;
let lastRoundNum = -1;
const remoteValue: ValueFn = (st, f) => predict!.value(st as ServerPlayer, f);

function setupSelf(p: ServerPlayer, input: ReturnType<Room['input']>) {
  selfState = p;
  me = predict!.reconciler(p, {
    input,
    fields: SIM_FIELDS as unknown as (keyof ServerPlayer & string)[],
    snap: 3,
    step: (ctx, st, cmd) => {
      if (!p.alive) return;
      // 購入フェーズの範囲などは、サーバーと同じ条件で予測する
      const ev = stepPlayer(
        st as PlayerSimState,
        cmd as PlayerCommand,
        ctx.dt,
        p.seed,
        stepOptionsFor(world.round?.phase ?? '', p.team),
      );
      if (!ctx.isReplay) presentLocalStep(ev, st as PlayerSimState);
    },
  }) as unknown as Reconciler<PlayerSimState>;
  self.sim = me.state;
  self.team = p.team as 'attack' | 'defense';
  player.yaw = p.yaw;
  player.pitch = 0;
  repaintAll();
}

function updateOnline() {
  if (!room || !predict || !input) return;
  // 状態は接続後に届くので、毎フレーム読み直す
  const rs = room.state as unknown as { round?: RoundView; device?: DeviceView };
  world.round = rs.round ?? null;
  world.device = rs.device ?? null;
  const num = world.round?.num ?? 0;
  if (num !== lastRoundNum) {
    lastRoundNum = num;
    // 新しいラウンド:出現位置の向きにする
    if (selfState) {
      player.yaw = selfState.yaw;
      player.pitch = 0;
    }
  }
  const n = predict.tick(performance.now());
  for (let i = 0; i < n; i++) {
    Object.assign(input.data as object, buildCommand());
    input.send();
  }
  const p = selfState;
  if (p && me) {
    if (p.alive && !self.alive) {
      // 復活:出現位置の向きにする
      player.yaw = p.yaw;
      player.pitch = 0;
    }
    self.alive = p.alive;
    self.hp = p.hp;
    self.armor = p.armor;
    self.kills = p.kills;
    self.money = p.money;
    self.hasDevice = p.hasDevice;
    self.act = p.act;
    self.actKind = p.actKind;
    world.group = p.group;
    if (self.team !== p.team) {
      self.team = p.team as 'attack' | 'defense';
      repaintAll();
    }
    self.view = { x: me.value('x'), y: me.value('y'), z: me.value('z'), cr: me.value('cr') };
  }
  $('rtt').textContent = String(Math.round(room.clock.smoothedRtt()));
}

/** URL に ?room=ID があればそのルームへ、なければ空いているルームへ入る。つながらなければオフラインのまま */
export async function connect(name: string) {
  const status = $('net');
  try {
    const client = new Client(serverUrl());
    const roomId = new URLSearchParams(location.search).get('room');
    const r = roomId
      ? await client.joinById(roomId, { name })
      : await client.joinOrCreate(ROOM_NAME, { name });
    room = r;
    predict = Predict.get(r, { mode: 'lerp', delay: INTERP_DELAY_MS });
    predict.attachAll('players', { fields: ['x', 'y', 'z', 'cr'], mode: 'lerp', snap: 3 });
    predict.attachAll('players', { fields: ['yaw', 'pitch'], mode: 'lerp', angle: true });
    input = r.input({ mode: 'reliable' });
    status.textContent = '接続しました';
    $('room-id').textContent = r.roomId;
    $('pcw').hidden = false;
    $('modeL').textContent = '対戦';
    history.replaceState(null, '', `?room=${r.roomId}`);
    let count = 0;
    const cb = Callbacks.get(r);
    cb.onAdd('players', (p: unknown, id: unknown) => {
      $('pc').textContent = String(++count);
      if (id === r.sessionId) setupSelf(p as ServerPlayer, input!);
      else addRemote(id as string, p as RemoteState);
    });
    cb.onRemove('players', (_p: unknown, id: unknown) => {
      $('pc').textContent = String(--count);
      removeRemote(id as string);
    });
    world.online = true;
    cb.onAdd('drops', (d: unknown, id: unknown) => {
      world.drops.set(id as string, d as DropView);
      addDrop(id as string, d as DropView);
    });
    cb.onRemove('drops', (_d: unknown, id: unknown) => {
      world.drops.delete(id as string);
      removeDrop(id as string);
    });
    r.onMessage('shot', (m: ShotMsg) => presentRemoteShot(m));
    r.onMessage('hit', (m: HitMsg) => onHitConfirm(m));
    r.onMessage('kill', (m: KillMsg) => onKillMsg(m, r.sessionId));
    r.onLeave(() => {
      status.textContent = '切断されました';
      room = null;
      predict = null;
      input = null;
      me = null;
      selfState = null;
      clearRemotes();
      clearDrops();
      world.online = false;
      world.round = null;
      world.device = null;
      world.drops.clear();
      self.sim = newSim(self.view.x, self.view.z);
      self.alive = true;
      $('modeL').textContent = '練習場';
    });
  } catch {
    status.textContent = 'オフライン';
  }
}

/** 毎フレーム:自分を進め、他プレイヤーを補間する */
export function updateSession(dt: number, time: number) {
  if (room && predict) {
    updateOnline();
    updateRemotes(dt, time, remoteValue);
  } else offline.update(dt);
}

/** 買う。オンラインはサーバーが確かめる(購入フェーズ・お金)。オフラインの練習場は無料 */
export function buyItem(item: ShopItem) {
  if (room) room.send('buy', { weapon: item });
  else if (item === 'lightArmor' || item === 'fullArmor') self.armor = Math.max(self.armor, SHOP[item].armor);
  else equipWeapon(self.sim, item as WeaponId);
}

/** 自動テスト用 */
export const debug = {
  get room() {
    return room;
  },
  get predict() {
    return predict;
  },
  get selfState() {
    return selfState;
  },
  remoteValue,
  hooks,
  remoteShotCount,
};
