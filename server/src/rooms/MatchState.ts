import { MapSchema, Schema, type } from '@colyseus/schema';

export type Team = 'attack' | 'defense';

export class PlayerState extends Schema {
  @type('string') name = '';
  /** 'attack' | 'defense' */
  @type('string') team: Team = 'attack';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
}

export class MatchState extends Schema {
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}
