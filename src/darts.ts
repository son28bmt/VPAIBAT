import type { DartsParticipant } from './types';

export function randomDartScore(random = Math.random): number {
  const value = Math.max(0, Math.min(0.999999, random()));
  return Math.floor(value * 101);
}

export function dartsWinnerIds(participants: ReadonlyArray<DartsParticipant>): string[] {
  const scored = participants.filter(
    (participant): participant is DartsParticipant & { score: number } =>
      typeof participant.score === 'number',
  );
  if (!scored.length) return [];
  const highest = Math.max(...scored.map((participant) => participant.score));
  return scored
    .filter((participant) => participant.score === highest)
    .map((participant) => participant.sessionId);
}
