import { AppError } from '../errors';

/** A state machine is data: every allowed transition is listed, everything else is refused (§8). */
export interface Transition<S extends string, A extends string> {
  from: S;
  to: S;
  actors: readonly A[];
}

export interface Machine<S extends string, A extends string> {
  name: string;
  transitions: readonly Transition<S, A>[];
  terminal: ReadonlySet<S>;
  can(from: S, to: S, actor: A): boolean;
  /** Returns the target state or throws ILLEGAL_TRANSITION. */
  transition(from: S, to: S, actor: A): S;
}

export function defineMachine<S extends string, A extends string>(name: string, terminal: readonly S[], list: readonly (readonly [S | readonly S[], S, readonly A[]])[]): Machine<S, A> {
  const transitions: Transition<S, A>[] = list.flatMap(([from, to, actors]) => (Array.isArray(from) ? (from as S[]) : [from as S]).map((f) => ({ from: f, to, actors })));
  const can = (from: S, to: S, actor: A) => transitions.some((t) => t.from === from && t.to === to && t.actors.includes(actor));
  return {
    name,
    transitions,
    terminal: new Set(terminal),
    can,
    transition(from, to, actor) {
      if (!can(from, to, actor)) throw new AppError('ILLEGAL_TRANSITION', `${name}: ${from} → ${to} is not allowed for ${actor}`, { from, to });
      return to;
    },
  };
}
