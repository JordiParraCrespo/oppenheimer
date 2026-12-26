/** Maps a domain entity to the record a repository writes, and back: all a repository asks of a mapper. */
export interface PersistenceMapper<DomainEntity, DbRecord> {
  toPersistence(entity: DomainEntity): DbRecord;
  toDomain(record: DbRecord): DomainEntity;
}

/** Maps a domain entity to what a client is shown, for a mapper that stores nothing. */
export interface ResponseMapper<DomainEntity, Response> {
  toResponse(entity: DomainEntity): Response;
}

/** Maps a domain entity between the three representations that cross the hexagon's boundaries. */
export interface Mapper<DomainEntity, DbRecord, Response = unknown>
  extends PersistenceMapper<DomainEntity, DbRecord>,
    ResponseMapper<DomainEntity, Response> {}
