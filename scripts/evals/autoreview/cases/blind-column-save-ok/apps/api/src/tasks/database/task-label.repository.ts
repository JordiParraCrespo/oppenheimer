import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import { TaskLabelEntity } from '../domain/task-label.entity';
import { TaskLabelOrmEntity } from './task-label.orm-entity';

/** A board's labels: a name, a colour and what the label is for. */
@Injectable()
export class TaskLabelRepository {
  constructor(
    @InjectRepository(TaskLabelOrmEntity)
    private readonly repository: Repository<TaskLabelOrmEntity>,
  ) {}

  async findOneById(scope: AccessScope, id: string): Promise<Option<TaskLabelEntity>> {
    const record = await this.repository.findOneBy({ id, organizationId: scope.organizationId });
    return record ? Some(TaskLabelEntity.reconstitute(record)) : None;
  }

  /** Saves the fields this edit changed, and no others. False when it was deleted meanwhile. */
  async save(label: TaskLabelEntity): Promise<boolean> {
    const where = { id: label.id, organizationId: label.organizationId };
    const changed = Object.fromEntries(
      [...label.editedFields].map((field) => [field, label[field]]),
    );
    if (Object.keys(changed).length === 0) return this.repository.existsBy(where);
    const { affected } = await this.repository.update(where, changed);
    return affected === 1;
  }
}
