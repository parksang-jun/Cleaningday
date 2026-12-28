export type SceneFrom = 'start' | 'end' | number;
export function fromError(from: unknown): string | null;
export function sceneCut(o: { recorded: number; want: number; speed?: number; from?: SceneFrom }): { ss: number; src: number; len: number; sp: number };
export const END_RETAKES: number;
export function shouldRetake(o: { from?: SceneFrom; finished: boolean; stars: number; tries: number; retakes?: number }): boolean;
export function bestTake<T extends { finished: boolean; stars?: number }>(takes: T[]): T;
