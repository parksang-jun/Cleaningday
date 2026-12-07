export type SceneFrom = 'start' | 'end' | number;
export function fromError(from: unknown): string | null;
export function sceneCut(o: { recorded: number; want: number; speed?: number; from?: SceneFrom }): { ss: number; src: number; len: number; sp: number };
