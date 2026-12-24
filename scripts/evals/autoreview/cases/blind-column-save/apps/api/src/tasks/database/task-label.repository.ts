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

  /** Saves an edited label. False when it was deleted meanwhile. */
  async save(label: TaskLabelEntity): Promise<boolean> {
    const { affected } = await this.repository.update(
      { id: label.id, organizationId: label.organizationId },
      { name: label.name, color: label.color, description: label.description },
    );
    return affected === 1;
  }
}
