import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import type { TaskLabelEntity } from '../domain/task-label.entity';
import { TaskLabelMapper } from '../task-label.mapper';
import { TaskResource } from '../tasks.resource';
import { TaskLabelOrmEntity } from './task-label.orm-entity';
import type { TaskLabelRepositoryPort } from './task-label.repository.port';

/** A board's labels: a name, a colour and what the label is for. */
@Injectable()
export class TaskLabelRepository
  extends ScopedRepositoryBase<TaskLabelOrmEntity>
  implements TaskLabelRepositoryPort
{
  protected readonly resource = TaskResource;
  protected readonly alias = 'label';

  constructor(
    @InjectRepository(TaskLabelOrmEntity)
    protected readonly repository: Repository<TaskLabelOrmEntity>,
    private readonly mapper: TaskLabelMapper,
  ) {
    super();
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<TaskLabelEntity>> {
    const record = await this.scopedQuery(scope).andWhere('label.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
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
