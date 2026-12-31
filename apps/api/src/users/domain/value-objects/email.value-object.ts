import {
  ArgumentInvalidException,
  type DomainPrimitive,
  ValueObject,
} from '@oppenheimer/backend-ddd/domain';

export class Email extends ValueObject<string> {
  // Pragmatic RFC 5322-ish check — good enough to reject obvious garbage.
  // allow(repeated-pattern): an account's address; what a bot's form takes for one may stay looser than this
  private static readonly EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  get value(): string {
    return this.props.value;
  }

  protected validate({ value }: DomainPrimitive<string>): void {
    if (!Email.EMAIL_REGEX.test(value)) {
      throw new ArgumentInvalidException(`Invalid email address: ${value}`);
    }
  }
}
