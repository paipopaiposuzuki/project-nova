import { Room, type Client } from '@colyseus/core';
import { MATCH, TICK_RATE } from '@nova/shared';
import { MatchState, PlayerState, type Team } from './MatchState.ts';

export interface JoinOptions {
  name?: string;
}

/** 試合1つぶんのルーム。フェーズ0では入退室とチーム分けだけ。 */
export class MatchRoom extends Room<{ state: MatchState }> {
  override maxClients = MATCH.maxPlayersPerTeam * 2;
  override state = new MatchState();

  override onCreate() {
    this.patchRate = 1000 / TICK_RATE;
    this.setSimulationInterval(() => {
      // フェーズ1以降:入力の処理と移動計算
    }, 1000 / TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions) {
    const p = new PlayerState();
    p.name = (options?.name ?? '').slice(0, 16) || `Player ${this.clients.length}`;
    p.team = this.pickTeam();
    p.z = p.team === 'attack' ? 26 : -26;
    this.state.players.set(client.sessionId, p);
  }

  override onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
  }

  /** 人数の少ないほうへ入れる。同数なら攻撃側。 */
  private pickTeam(): Team {
    let attack = 0;
    let defense = 0;
    this.state.players.forEach((p) => (p.team === 'attack' ? attack++ : defense++));
    return defense < attack ? 'defense' : 'attack';
  }
}
