/**
 * The translate function a pure module asks for, so it can build a sentence
 * without importing React or i18next.
 *
 * Two signatures on purpose. Since i18next 27 the `t` of `useTranslation` no
 * longer fits `(key, options?) => string`: its own overloads tell a key alone
 * from a key with options, and an optional second parameter matches neither.
 * Written as two calls, `t` fits, and so does any hand-made stand-in of a test.
 */
export interface Translate {
  (key: string): string;
  (key: string, options: Record<string, unknown>): string;
}
