import { Injectable } from '@nestjs/common';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import {
  BOT_FORM_STATUSES,
  type BotFormSpec,
  type BotFormStatus,
  type BotFormValues,
  botFormSpecSchema,
  botFormValueSchema,
  SCOPES,
  type Scope,
} from '@oppenheimer/shared';
import { BotFormEntity } from '../domain/questions/bot-form.entity';
import { BotFormOrmEntity } from './bot-form.orm-entity';

function copySpec(spec: BotFormSpec): BotFormSpec {
  return {
    ...spec,
    fields: spec.fields.map((field) =>
      field.kind === 'select' ? { ...field, options: [...field.options] } : { ...field },
    ),
  };
}

/** The stored form, narrowed once; one that no longer reads keeps its title and a single blank line. */
function asSpec(raw: unknown, summary: string): BotFormSpec {
  const parsed = botFormSpecSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return {
    title: summary,
    description: null,
    submitLabel: null,
    fields: [
      {
        id: 'answer',
        kind: 'textarea',
        label: summary,
        placeholder: null,
        required: false,
        default: null,
      },
    ],
  };
}

/** The stored status, narrowed once; an unknown one reads as expired, never as waiting. */
function asStatus(raw: string): BotFormStatus {
  return BOT_FORM_STATUSES.find((known) => known === raw) ?? 'expired';
}

/** The stored values, narrowed once; a value that does not read as one is dropped. */
function asValues(raw: unknown): BotFormValues | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const values: BotFormValues = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = botFormValueSchema.safeParse(value);
    if (parsed.success) values[key] = parsed.data;
  }
  return values;
}

/** The stored scopes, narrowed once; an unknown one is dropped, never widened to all. */
function asScopes(raw: unknown): Scope[] | null {
  if (raw === null || raw === undefined) return null;
  return Array.isArray(raw)
    ? raw.filter((scope): scope is Scope => SCOPES.includes(scope as Scope))
    : [];
}

@Injectable()
export class BotFormMapper implements PersistenceMapper<BotFormEntity, BotFormOrmEntity> {
  toPersistence(entity: BotFormEntity): BotFormOrmEntity {
    const record = new BotFormOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.turnId = entity.turnId;
    // Postgres refuses NUL in jsonb and text: what the model or the person wrote is made storable.
    record.spec = storableJson(copySpec(entity.spec));
    record.summary = storableText(entity.summary);
    record.status = entity.status;
    record.values = entity.values ? storableJson({ ...entity.values }) : null;
    record.note = entity.note === null ? null : storableText(entity.note);
    record.decidedByUserId = entity.decidedByUserId;
    record.decidedWithScopes = entity.decidedWithScopes ? [...entity.decidedWithScopes] : null;
    record.decidedAt = entity.decidedAt;
    return record;
  }

  toDomain(record: BotFormOrmEntity): BotFormEntity {
    return BotFormEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        turnId: record.turnId,
        spec: asSpec(record.spec, record.summary),
        status: asStatus(record.status),
        values: asValues(record.values),
        note: record.note,
        decidedByUserId: record.decidedByUserId,
        decidedWithScopes: asScopes(record.decidedWithScopes),
        decidedAt: record.decidedAt,
      },
    });
  }
}
