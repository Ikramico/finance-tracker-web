import type { ChangeEvent, Dispatch, SetStateAction } from 'react';

export type InputEvt = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;
/** `const u = bind(setS)` then `onChange={u('field')}` keeps one field of a form state in step with its input. */
export const bind =
  <S extends object>(set: Dispatch<SetStateAction<S>>) =>
  (k: keyof S) =>
  (e: InputEvt): void =>
    set((o) => ({ ...o, [k]: e.target.value }));
