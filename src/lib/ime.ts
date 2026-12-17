/**
 * True while a key press belongs to an input method (a Japanese kana→kanji conversion,
 * say): Enter then confirms the conversion and the arrows move through its candidates,
 * so a key handler should leave them alone.
 *
 * Chrome and Firefox flag those keydowns with isComposing. Safari ends the composition
 * just before the keydown, so isComposing is already false there and only the
 * IME's keyCode 229 shows it.
 */
export function isComposing(e: { nativeEvent: { isComposing?: boolean }; keyCode?: number }): boolean {
  return e.nativeEvent.isComposing === true || e.keyCode === 229;
}
