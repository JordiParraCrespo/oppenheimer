import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindFlagSegmentsPageQuery extends QueryBase {
  readonly page: ListPageParams;

  constructor(props: { page: ListPageParams }) {
    super();
    this.page = props.page;
  }
}
