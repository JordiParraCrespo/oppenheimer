import { type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import { storableText } from '../database/storable-text';

/** A field named for a password (`password`, `newPassword`), which is hashed and never stored as text. */
const PASSWORD_KEY = /password$/i;

/**
 * Makes the text a client sent storable, and changes nothing else in it: a
 * NUL is dropped and a lone surrogate half replaced (`storableText`), since
 * Postgres refuses both and the request would answer a 500.
 *
 * Markup is kept. `a < b` and `<Button>` are what the person typed, and
 * whoever writes text into HTML escapes it there. A password is left alone
 * altogether: signing in compares what was typed, so any change here would
 * set a password the person does not know.
 *
 * Only a body, a query string and a route parameter are walked. A custom
 * parameter (the caller's ability, access scope or session, read off the
 * request by a `createParamDecorator`) did not come off the wire, and
 * rebuilding it would lose its class.
 */
@Injectable()
export class SanitizePipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    return metadata.type === 'custom' ? value : storable(value);
  }
}

function storable(value: unknown): unknown {
  if (typeof value === 'string') return storableText(value);
  if (Array.isArray(value)) return value.map(storable);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      storableText(key),
      typeof item === 'string' && PASSWORD_KEY.test(key) ? item : storable(item),
    ]),
  );
}

/** JSON's objects, and the prototype-less ones a parsed query string or multipart form is. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
