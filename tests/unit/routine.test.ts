import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { secondsOf, turnsOf } from '../../src/domain/routine';
import { Routine, Technique } from '../../src/domain/schema';

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const routine = Routine.parse(read('data/routines.json')[0]);
const techniques = new Map((read('data/content/work/techniques.json') as unknown[]).map((t) => Technique.parse(t)).map((t) => [t.id, t]));

it('takes the left and then the right where a move has sides', () => {
  const turns = turnsOf(routine, techniques);
  expect(turns).toHaveLength(routine.moves.length + routine.moves.filter((m) => m.sides).length);
  expect(turns.slice(0, 3).map((t) => [t.number, t.side])).toEqual([[1, 'L'], [1, 'R'], [2, 'C']]);
});

it('is as long as the first screen says', () => {
  const minutes = Math.round(secondsOf(turnsOf(routine, techniques)) / 60);
  for (const lang of ['en', 'ko', 'ja']) expect(read(`locales/${lang}/ui.json`)['routine.card'].match(/\d+/g)).toEqual([String(routine.moves.length), String(minutes)]);
});
