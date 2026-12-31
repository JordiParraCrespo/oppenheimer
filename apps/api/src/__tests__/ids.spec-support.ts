/**
 * A readable id for a spec, `testId('user-1')`, as the kind of id the place it
 * goes to expects. Where nothing says which, name it: `testId<UserId>('user-1')`.
 */
export function testId<Id extends string = string>(value: string): Id {
  return value as Id;
}
