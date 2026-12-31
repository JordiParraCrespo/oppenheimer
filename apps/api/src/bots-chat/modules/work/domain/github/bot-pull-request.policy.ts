/** Whether a pull request is open: a merged or closed one can be neither merged nor watched. */
export function isOpenPull(pull: { readonly state: string }): boolean {
  return pull.state === 'open';
}
