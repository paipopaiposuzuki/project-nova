/**
 * 自分の動かし方。
 * - オンライン:入力をサーバーへ送り、Colyseus の予測(Reconciler)で自分の動きをすぐ反映する。
 *   サーバーの答えが届くと巻き戻して入力を再計算する。他プレイヤーは約100ms遅らせて補間する。
 * - オフライン(サーバーにつながらないとき):同じ計算を手元だけで回す(練習場)。
 */
import { Client, Callbacks, CloseCode, ErrorCode, type Room } from '@colyseus/sdk';
import { Predict, type Reconciler } from '@colyseus/sdk/predict';
import {
  INTERP_DELAY_MS,
  MOVE_DT,
  ROOM_NAME,
  SHOP,
  applyTuning,
  equipWeapon,
  resetTuning,
  stepOptionsFor,
  stepPlayer,
  toBotLevel,
  type BotLevel,
  type HelloMsg,
  type DeathMsg,
  type HitMsg,
  type HurtMsg,
  type MarkMsg,
  type NadeMsg,
  type DefuseMsg,
  type TerminalMsg,
  type StepMsg,
  type SwingMsg,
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
import { G, player, self, world, type DeviceView, type DropView, type RoundView } from './state.ts';
import {
  addDrop,
  addGrenade,
  clearDrops,
  clearGrenades,
  removeDrop,
  removeGrenade,
  updateGrenades,
  type GrenadeView,
} from './props.ts';
import { practiceBought, practiceStep, startPractice, stopPractice, updatePractice } from './practice.ts';
import { setMessage } from './screens.ts';
import { SEAT_BEAT, dropSeat, keepSeat } from './seat.ts';
import { serverHttpUrl } from './server.ts';
import { entryBotLevel } from './settingsPanel.ts';
import { S, at } from './audio.ts';
import { clearMarks, showDeath, showHurt, showMark, showScan } from './hud.ts';
import { $ } from './util.ts';
import {
  onHitConfirm,
  onKillMsg,
  presentLocalStep,
  presentNade,
  presentRemoteShot,
  presentRemoteSwing,
  remoteShotCount,
} from './weapon.ts';

/** 予測で照合するフィールド(shared の PlayerSimState と同じ) */
const SIM_FIELDS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'ground', 'cr',
  'w1', 'w2', 'cur', 'last', 'ammo1', 'ammo2', 'fireCd', 'reloading', 'rStage', 'swapT', 'scoped',
  'recP', 'recY', 'spray', 'sprayIdle', 'shots', 'latch', 'nSmoke', 'nFlash',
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
    blind: number;
  };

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
        const c = buildCommand();
        const ev = stepPlayer(s, c, MOVE_DT, this.seed);
        presentLocalStep(ev, s);
        practiceStep(ev, c, s, MOVE_DT);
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
/** 最後に状態が届いた時刻(ms) */
let lastPatch = 0;
/** 届いた足音と、解除を始めた音の数、最後の端末の知らせ(自動テスト用) */
const stepCount = { n: 0, defuse: 0, scan: null as TerminalMsg | null };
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
  // 試合中は毎秒30回届くので、4秒とだえたら切れたとみなす(無線が切れると、ブラウザはすぐには気づかない)
  const fighting = world.round && world.round.phase !== 'lobby' && world.round.phase !== 'waiting';
  if (!world.reconnecting && fighting && performance.now() - lastPatch > 4000) {
    lastPatch = performance.now();
    room.connection.close(CloseCode.MAY_TRY_RECONNECT);
  }
  if (world.reconnecting) return;
  // 状態は接続後に届くので、毎フレーム読み直す
  const rs = room.state as unknown as {
    round?: RoundView;
    device?: DeviceView;
    botLevel?: string;
    lobby?: boolean;
    scores?: typeof world.scores;
  };
  world.botLevel = toBotLevel(rs.botLevel);
  world.round = rs.round ?? null;
  world.scores = rs.scores ?? null;
  world.lobby = !!rs.lobby;
  world.device = rs.device ?? null;
  const num = world.round?.num ?? 0;
  if (num !== lastRoundNum) {
    lastRoundNum = num;
    clearMarks();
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
    self.blind = p.blind;
    world.group = p.group;
    if (self.team !== p.team) {
      self.team = p.team as 'attack' | 'defense';
      repaintAll();
    }
    self.view = { x: me.value('x'), y: me.value('y'), z: me.value('z'), cr: me.value('cr') };
  }
  $('rtt').textContent = String(Math.round(room.clock.smoothedRtt()));
}

/** 入り方:部屋を作る(友達と遊ぶ。待合室で集まってから始める)/ URL の部屋に入る / すぐ遊ぶ(Bot と、空いている部屋へ) */
export type ConnectMode =
  | { create: { size: 2 | 3; botLevel: BotLevel } }
  | { join: string; /** 席の合鍵(ページを開き直したとき) */ seat?: string | null }
  | { quick: { size: 2 | 3; botLevel: BotLevel } };

/** connect の結果:つながった / 部屋が満員 / つながらない(眠っているなど) */
export type ConnectResult = 'ok' | 'full' | 'failed';

/** 招待 URL の部屋に入る。部屋が消えていたら(サーバーが眠ったなど)、同じ番号で作り直す */
async function joinInvited(client: Client, roomId: string, name: string): Promise<Room> {
  try {
    return await client.joinById(roomId, { name });
  } catch (e) {
    if ((e as { code?: number }).code !== ErrorCode.MATCHMAKE_INVALID_ROOM_ID) throw e;
  }
  try {
    return await client.create(ROOM_NAME, {
      name,
      size: 3,
      botLevel: entryBotLevel(),
      private: true,
      roomId,
    });
  } catch {
    // 満員か、ほかの人が先に作り直した
    return client.joinById(roomId, { name });
  }
}

/** 自分の席が残っていればそこへ戻り、なければ新しく入る */
async function returnOrJoin(client: Client, mode: { join: string; seat?: string | null }, name: string) {
  if (mode.seat) {
    try {
      return await client.reconnect(mode.seat);
    } catch (e) {
      // サーバーが「席がない」と答えたときだけ、新しく入る。通信の失敗なら、合鍵を持ったままやり直す
      if (!GONE.has((e as { code?: number }).code ?? 0)) throw e;
    }
    mode.seat = null;
  }
  return joinInvited(client, mode.join, name);
}
const GONE = new Set<number>([ErrorCode.MATCHMAKE_INVALID_ROOM_ID, ErrorCode.MATCHMAKE_EXPIRED]);

/** 失敗したらオフラインのまま */
export async function connect(name: string, mode: ConnectMode): Promise<ConnectResult> {
  try {
    const client = new Client(serverHttpUrl());
    const r =
      'create' in mode
        ? await client.create(ROOM_NAME, { name, ...mode.create, private: true })
        : 'join' in mode
          ? await returnOrJoin(client, mode, name)
          : await client.joinOrCreate(ROOM_NAME, { name, ...mode.quick });
    stopPractice();
    room = r;
    // 切れたら SDK が自動でつなぎ直す。席が残っている60秒の間、2秒おきに試す
    Object.assign(r.reconnection, { minUptime: 0, maxDelay: 2000, maxRetries: 40 });
    world.reconnecting = false;
    lastPatch = performance.now();
    r.onStateChange(() => (lastPatch = performance.now()));
    r.onDrop(() => (world.reconnecting = true));
    r.onReconnect(() => {
      // 状態が届いてから、いない間に Bot が向けた方向に合わせて、操作を戻す
      r.onStateChange.once(() => {
        if (selfState) {
          player.yaw = selfState.yaw;
          player.pitch = selfState.pitch;
        }
        world.reconnecting = false;
      });
    });
    lastRoundNum = -1;
    predict = Predict.get(r, { mode: 'lerp', delay: INTERP_DELAY_MS });
    predict.attachAll('players', { fields: ['x', 'y', 'z', 'cr'], mode: 'lerp', snap: 3 });
    predict.attachAll('players', { fields: ['yaw', 'pitch'], mode: 'lerp', angle: true });
    predict.attachAll('grenades', { fields: ['x', 'y', 'z'], mode: 'lerp', snap: 4 });
    input = r.input({ mode: 'reliable' });
    $('rttRow').hidden = false;
    history.replaceState(null, '', `?room=${r.roomId}`);
    const cb = Callbacks.get(r);
    cb.onAdd('players', (p: unknown, id: unknown) => {
      if (id === r.sessionId) setupSelf(p as ServerPlayer, input!);
      else addRemote(id as string, p as RemoteState);
    });
    cb.onRemove('players', (_p: unknown, id: unknown) => {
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
    cb.onAdd('grenades', (g: unknown, id: unknown) => addGrenade(id as string, g as GrenadeView));
    cb.onRemove('grenades', (_g: unknown, id: unknown) => removeGrenade(id as string));
    r.onMessage('shot', (m: ShotMsg) => presentRemoteShot(m));
    r.onMessage('hit', (m: HitMsg) => onHitConfirm(m));
    r.onMessage('hurt', (m: HurtMsg) => showHurt(m));
    r.onMessage('death', (m: DeathMsg) => showDeath(m));
    r.onMessage('mark', (m: MarkMsg) => showMark(m));
    r.onMessage('kill', (m: KillMsg) => onKillMsg(m, r.sessionId));
    r.onMessage('nade', (m: NadeMsg) => presentNade(m));
    r.onMessage('swing', (m: SwingMsg) => presentRemoteSwing(m));
    r.onMessage('step', (m: StepMsg) => {
      stepCount.n++;
      at(m, 9, () => S.step());
    });
    r.onMessage('defuse', (m: DefuseMsg) => {
      stepCount.defuse++;
      at(m, 12, () => S.defuse());
    });
    r.onMessage('terminal', (m: TerminalMsg) => {
      stepCount.scan = m;
      showScan(m);
    });
    r.onMessage('hello', (m: HelloMsg) => Object.assign(world, { lan: m.lan ?? [], publicUrl: m.url ?? '' }));
    // サーバーと同じ数値で計算する(tuning.json)
    r.onMessage('tuning', (m: { t: unknown }) => applyTuning(m.t));
    r.onLeave((code) => {
      // 自分で出たとき(4000)は知らせない
      if (code !== CloseCode.CONSENTED) setMessage('切断されました');
      history.replaceState(null, '', location.pathname);
      dropSeat();
      if (G.locked) document.exitPointerLock();
      room = null;
      predict = null;
      input = null;
      me = null;
      selfState = null;
      clearRemotes();
      clearDrops();
      clearGrenades();
      clearMarks();
      resetTuning();
      world.online = false;
      world.reconnecting = false;
      world.round = null;
      world.scores = null;
      world.device = null;
      world.drops.clear();
      startPractice();
      $('rttRow').hidden = true;
    });
    return 'ok';
  } catch (e) {
    return (e as { code?: number }).code === ErrorCode.MATCHMAKE_INVALID_ROOM_ID ? 'full' : 'failed';
  }
}

// 60秒以内なら席に戻れるように、合鍵を書いておく(読み込み直し・閉じて開き直し・急な終了のどれでも)
const writeSeat = (closed: boolean) => {
  if (room) keepSeat(room.roomId, room.reconnectionToken, closed);
};
setInterval(() => writeSeat(false), SEAT_BEAT);
addEventListener('pagehide', () => writeSeat(true));
// ブラウザが閉じる前の画面をそのまま戻したときは、通信が切れているので読み込み直す
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

/** 待合室の表示に使う */
export function lobbyInfo() {
  if (!room) return null;
  const st = room.state as unknown as {
    host: string;
    lobby: boolean;
    botLevel: string;
    round: RoundView;
    players: Map<string, ServerPlayer & { isBot: boolean; group: number }>;
  };
  const players: { id: string; name: string; group: number; isBot: boolean }[] = [];
  st.players?.forEach((p, id) => players.push({ id, name: p.name, group: p.group, isBot: p.isBot }));
  return {
    roomId: room.roomId,
    me: room.sessionId,
    host: st.host,
    lobby: st.lobby,
    botLevel: toBotLevel(st.botLevel),
    phase: st.round?.phase ?? '',
    teamSize: st.round?.teamSize ?? 3,
    players,
  };
}
export const chooseTeam = (group: 0 | 1) => room?.send('team', { group });
export const chooseSize = (size: 2 | 3) => room?.send('size', { size });
/** 名前を変える(待合室の間だけ効く) */
export const rename = (name: string) => room?.send('name', { name });
/** 自分から部屋を出る */
export const leaveRoom = () => void room?.leave();
export const chooseBotLevel = (level: BotLevel) => room?.send('botLevel', { level });
/** 合図:押したことだけを送り、位置と種類はサーバーが決める */
export const sendMark = () => room?.send('mark');
/** おまかせで分ける(待合室で、部屋を作った人だけ) */
export const balance = () => room?.send('balance');
/** 試合のあと:もう1回 / チーム替え */
export const voteAgain = () => room?.send('again');
export const voteTeams = () => room?.send('teams');
export const myId = () => room?.sessionId ?? '';
export const startMatch = () => room?.send('start');

/** 毎フレーム:自分を進め、他プレイヤーを補間する */
export function updateSession(dt: number, time: number) {
  if (room && predict) {
    updateOnline();
    updateRemotes(dt, time, remoteValue);
    updateGrenades(dt, time, (g, f) => predict!.value(g, f));
  } else {
    offline.update(dt);
    updatePractice(dt, time);
  }
}

/** 買う。オンラインはサーバーが確かめる(購入フェーズ・お金)。オフラインの練習場は無料 */
export function buyItem(item: ShopItem) {
  if (room) room.send('buy', { weapon: item });
  else if (item === 'lightArmor' || item === 'fullArmor') self.armor = Math.max(self.armor, SHOP[item].armor);
  else equipWeapon(self.sim, item as WeaponId);
  if (!room) practiceBought();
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
  stepCount,
};
