import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './misdeclared-column.mjs';

const ENTITY = 'apps/api/src/hosts/database/host.orm-entity.ts';

/** The hits on an entity that declares a column with each of these, in the order they are given. */
const declaring = (decorators, type = 'string') => {
  const columns = decorators.map((decorator, at) => `${decorator} held${at}!: ${type};`);
  return linesIn(practice, ENTITY, `class HostOrmEntity {\n${columns.join('\n')}\n}`);
};

test('a date whose type is typed by hand is a hit, wherever the type is given', () => {
  const byHand = [
    "@Column({ type: 'timestamptz', nullable: true })",
    "@Column('timestamptz', { nullable: true })",
    "@CreateDateColumn({ type: 'timestamp with time zone' })",
    "@UpdateDateColumn({ type: 'TIMESTAMP' })",
  ];
  assert.deepEqual(declaring(byHand), [2, 3, 4, 5]);
});

// TypeORM then makes it a `timestamp`, which goes out with no zone.
test('a date with no type at all is a hit, and what is no date needs none', () => {
  const untyped = [
    '@CreateDateColumn()',
    '@Column({ nullable: true })',
    '@Column()',
    '@Column({ ...NULLABLE })',
  ];
  assert.deepEqual(declaring(untyped, 'Date'), [2, 3, 4, 5]);
  assert.deepEqual(declaring(untyped, 'Date | null'), [2, 3, 4, 5]);
  assert.deepEqual(declaring(untyped, 'string'), []);
  const typed = ["@Column({ type: 'date' })", '@Column(TIMESTAMP_COLUMN_TYPE)', '@Column(HELD_AT)'];
  assert.deepEqual(declaring(typed, 'Date'), []);
});

// `string | null` reflects as `Object`. Two words reflect as `String`, until one that is no word joins them.
test('a union with no type is a hit, whatever its members are', () => {
  const untyped = [
    '@Column()',
    '@Column({ nullable: true })',
    "@Column({ length: 16, default: 'a' })",
  ];
  assert.deepEqual(declaring(untyped, 'string | null'), [2, 3, 4]);
  assert.deepEqual(declaring(untyped, "'manual' | 'automation'"), [2, 3, 4]);
  const typed = ["@Column({ type: 'varchar' })", "@Column('varchar')", '@Column({ ...SHORT })'];
  assert.deepEqual(declaring(typed, "'a' | 'b'"), []);
  assert.deepEqual(linesIn(practice, ENTITY, 'class HostOrmEntity {\n@Column() tries = 0;\n}'), []);
});

test('a column with another name than its property is a hit', () => {
  const renamed = [
    "@Column({ name: 'held_at', type: TIMESTAMP_COLUMN_TYPE })",
    "@PrimaryColumn({ type: 'uuid', name: 'host_id' })",
    "@PrimaryGeneratedColumn('uuid', { name: 'host_id' })",
    '@Column({ name })',
  ];
  assert.deepEqual(declaring(renamed), [2, 3, 4, 5]);
});

test('the soft delete of TypeORM is a hit, however its type is given', () => {
  const soft = ['@DeleteDateColumn()', '@DeleteDateColumn({ type: TIMESTAMP_COLUMN_TYPE })'];
  assert.deepEqual(declaring(soft), [2, 3]);
});

test('the constant, a type that is no point in time, and a name that is no column’s are not', () => {
  const right = [
    '@Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })',
    '@CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })',
    "@Column({ type: 'date', nullable: true })",
    "@Column({ type: 'varchar', length: 80, default: 'timestamptz' })",
    "@PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_host' })",
    "@JoinColumn({ name: 'hostId' })",
    "@ApiProperty({ name: 'held', type: 'timestamptz' })",
    '@Column()',
    '@IsoDate',
  ];
  assert.deepEqual(declaring(right), []);
});

test('an entity that a spec makes for itself is not read', () => {
  const text = "class Row { @Column('timestamptz') heldAt!: Date; }";
  assert.deepEqual(linesIn(practice, ENTITY, text), [1]);
  const spec = 'apps/api/src/hosts/__tests__/rows.spec-support.ts';
  assert.deepEqual(linesIn(practice, spec, text), []);
});
