export interface Near { own: number; other: number }
export const SKIP_BELOW: number;
export const LIFT_BELOW: number;
export function worthRubbing(near: Near, careful?: boolean): boolean;
export function shouldLift(near: Near, careful?: boolean): boolean;
export const SPRAY_MOVES: number;
export function touchPlan(o?: { spray?: boolean; mixed?: boolean; careful?: boolean; dwell?: number }): { tap: boolean; moves: number };
export function rubbedOut(near: Near): boolean;
