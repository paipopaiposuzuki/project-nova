/** 得点表(Tab を押している間)と、試合のあとの結果画面(個人成績・もう1回・チーム替え)。 */
import { lock } from './input.ts';
import { myId, voteAgain, voteTeams } from './session.ts';
import { G, world } from './state.ts';
import { $ } from './util.ts';

/** サーバーの ScoreState の写し */
export interface ScoreRow {
  name: string;
  group: number;
  isBot: boolean;
  kills: number;
  deaths: number;
  connected: boolean;
  again: boolean;
}

/** 味方を先に、倒した数の多い順(同じなら倒された数の少ない順) */
export function sortRows<T extends { id: string; row: ScoreRow }>(rows: T[], group: number): T[] {
  return rows
    .filter((r) => r.row.group === group)
    .sort((a, b) => b.row.kills - a.row.kills || a.row.deaths - b.row.deaths || (a.id < b.id ? -1 : 1));
}

function teamTable(title: string, cls: string, rows: { id: string; row: ScoreRow }[], me: string) {
  const t = document.createElement('table');
  t.className = cls;
  t.innerHTML = `<thead><tr><th scope="col">${title}</th><th scope="col">倒した</th><th scope="col">倒された</th></tr></thead>`;
  const body = t.createTBody();
  for (const { id, row } of rows) {
    const tr = body.insertRow();
    if (id === me) tr.className = 'me';
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = row.name;
    if (!row.connected) {
      const s = document.createElement('small');
      s.textContent = '切断中';
      th.append(' ', s);
    }
    tr.append(th);
    for (const n of [row.kills, row.deaths]) tr.insertCell().textContent = String(n);
  }
  return t;
}

let shown = '';
/** 毎フレーム:出すかどうかと、中身(変わったときだけ描き直す) */
export function updateBoard() {
  const r = world.round;
  const result = !!r && r.phase === 'matchEnd' && !G.rulesOpen && !G.settingsOpen;
  const tab = !!r && !result && G.locked && !!G.keys.Tab;
  $('board').hidden = !result && !tab;
  $('board').classList.toggle('result', result);
  if (!result && !tab) {
    shown = '';
    return;
  }
  const rows: { id: string; row: ScoreRow }[] = [];
  world.scores?.forEach((row, id) => rows.push({ id, row }));
  const humans = rows.filter((o) => !o.row.isBot && o.row.connected);
  const again = humans.filter((o) => o.row.again).length;
  const me = rows.find((o) => o.id === myId())?.row;
  const sec = Math.ceil(r.timeLeft);
  const key = JSON.stringify([result, G.locked, sec * +result, world.lobby, world.group, r.matchWinner, rows.map((o) => [o.id, o.row.name, o.row.group, o.row.kills, o.row.deaths, o.row.connected, o.row.again])]); // prettier-ignore
  if (key === shown) return;
  shown = key;
  $('boardT').textContent = result ? (r.matchWinner === world.group ? '試合に勝利' : '試合に敗北') : '';
  $('boardRows').replaceChildren(
    teamTable('味方', 'al', sortRows(rows, world.group), myId()),
    teamTable('敵', 'en', sortRows(rows, 1 - world.group), myId()),
  );
  const voted = !!me?.again;
  $('boardAct').hidden = !result || (voted && G.locked);
  $('again').hidden = voted;
  $('teams').hidden = !world.lobby;
  $('boardMsg').textContent = !result
    ? ''
    : voted && humans.length > again
      ? `ほかの人を待っています(${again} / ${humans.length}人)。あと${sec}秒で始まります`
      : `あと${sec}秒で、次の試合が始まります`;
}

export function initBoard() {
  $('again').addEventListener('click', () => {
    voteAgain();
    // 押した操作でそのままマウスを固定し、次の試合をすぐ始められるようにする
    lock();
  });
  $('teams').addEventListener('click', voteTeams);
}
