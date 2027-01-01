import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './service-only-forwards.mjs';

const SERVICE = 'packages/frontend/consumer/src/modules/hosts/hosts.service.ts';

/** How many hits a client service with these members has. */
const hits = (members, path = SERVICE) =>
  linesIn(
    practice,
    path,
    `export class HostsService {
  constructor(private readonly hostsRepository: HostsRepository) {}
  ${members}
}`,
  ).length;

const LIST = 'async list(): Promise<Host[]> { return this.hostsRepository.list(); }';

test('a service whose every method only calls the repository is a hit', () => {
  assert.equal(hits(LIST), 1);
  assert.equal(hits(`${LIST} remove(id: string) { return this.hostsRepository.remove(id); }`), 1);
  assert.equal(hits('async stop(id: string) { await this.hostsRepository.stop(id); }'), 1);
});

test('arguments the formatter broke over several lines are handed on all the same', () => {
  const broken = `rename(id: string, name: string) {
    return this.hostsRepository.rename(
      id,
      name,
    );
  }`;
  assert.equal(hits(broken), 1);
});

test('one method with a use case is enough to keep the service', () => {
  const dial =
    'async dial(id: string) { const host = await this.hostsRepository.get(id); return open(host); }';
  assert.equal(hits(`${LIST} ${dial}`), 0);
});

test('a method that settles what the repository is asked holds something', () => {
  assert.equal(hits('list() { return this.hostsRepository.list({ archived: false }); }'), 0);
  assert.equal(hits('list(page?: string) { return this.hostsRepository.list(page ?? FIRST); }'), 0);
});

test('a service that keeps something beside the calls is not one that forwards', () => {
  assert.equal(hits(`readonly changes = new Subject<string>(); ${LIST}`), 0);
});
