## Myself

- Understand the Hexagonal Architecture
- Comments in the interfaces?

# General

- Dependencies loops
- Are all the ApiProperties equally defined?
- Hardcoded types. How the types should be handled
- Hardcoded constants (Ex: SESSION_PAGE) I would like that this has a config?
- Review use of any and quality of the types and uniform. Compare it with Claude Code leaked source code.
- Code duplicated campaign round4 is repeated
- Can we make more abstractions are the DTOs and reuse them? Examples from to timeZone
- Review the safety of the timestamps
- Campaign of that each module is using the proper ownership of the things
- Test coverage. Investigate CI/CD again
- Is the application directory properly organized
- I do not like how mappers are organized they can grow and fill the inital module a lot
- Question. How big companies manage events
- SafeMath. When we are using count as Number is safe?
- How is the Scopes/Policies scalling?
- Logger audit. Which are the policies when writing or not writing logs
- I love how commands and queries are organized I would love this kind of super restricted way
- Are we using oxide enough?
- Maybe I would like policies instead of utils to be like somehow the guards no? With the canActivate and be classes
- How we can be sure we have no 500

## Database

- I want a matrix of all the tables and evaluate the indexes, test the perfomance, test edge cases, test that the style of the database is correct

## Modules

### Admin

- We have hardcoded types like AdminRole. Same for utils
- Is this mapAdminError properly mapped? We are missing any edge case?

### Analytics

- This round2, round4 utils are in the proper place? Are we using safe Math? Should we have a package for it?
- analytics.mapper is a bit hard to read with the ternaries and more. Can be refactored
- round4 is repeated
- In general maybe the code can be more clean.
- Are we doing the queries optimally enough

### Api Tokens

- Is ApiTokens emmiting the proper events? Should api tokens emit the event of password reset?
- All the generateApiTokens can we have a lib about cryptography? createHash is repeated plenty of times

### Artifacts

- Avoid hardcoding values like SHARE_SLUG_BYTES
- randomBytes repeate crypto generation

### Automations

- Things like DEFAULT_PLATFORM_LIMITS should be in config no?
- Domain should be splitted into directories
- We have only 2 events. How should events be organized. I seem them in a similar way as logs
- Could things be paralelized more. Example:

```
    await this.plan.assertProject(scope, input.projectId);
    await this.plan.assertWhere(scope, input);
```

- Should we have dates utils similar to the safe math utils?

```
if (run.availableAt.getTime() > Date.now() + 1_000) return 'not-yet';
```

or

```
  const cutoff = new Date(Date.now() - retention.automationRunDays * 86_400_000);
```

- From the clean and abstract way we have to build errors we should have a similar pattern for logs no?

```
      this.logger.warn({
        message: 'An automation run was refused at dispatch',
        runId: run.id,
        target,
        code: (error as { code?: string }).code,
      });
```

- I want database to be grouped in directories
- We have constants in shared we should somehow unify this. I like the idea to have a central point that if the api changes automatically changes the frontend.
- How we should schedule jobs?

```
    // 04:41 UTC, away from the other purges.
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { pattern: '41 4 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
```

### Bots

- We have in policy like hardcoded `BotLooserThanCreatorException` this is how errors should be defined?
- They are using hardcoded new Error()
- utils like:

```
loosenessOf or others are only for this?
```

- Should we have packages for this?
  `OpenAiChatgptAuthAdapter` I meant for all the auth logic in a package or sdk and this way could potentially be easier to port to another project
- This defines its custom transport logic should be abstracted all the transport logic of http, websocket etc. Does not make sense to rewrite it
- I want a way to map error when integrating providers more in a general point of view
- Should we have abstractions around this:

```
  return {
      data: page.items.map((revision) => this.revisionToResponse(revision)),
      meta: {
        limit,
        nextCursor: page.next === null ? null : encodeBotRevisionCursor(name, page.next),
      },
    };
```

- I would like to see if the castings of as could be refactored somehow to avoid them

```
props: {
        organizationId: record.organizationId,
        botId: record.botId,
        name: record.name as BotDocumentName,
        content: record.content,
        revision: record.revision,
        updatedBy: record.updatedBy as BotAuthor,
        updatedByUserId: record.updatedByUserId ?? null,
      },
```

### Bots Chat

- This is the crazies module we have. What is scalling and what not. Should it deserve to be another microservice?
- I like the factories and this kind of patterns but we define the schema in the createBot and maybe we can have a package or any kind of abstraction to make it more clean?
- Files likes `bot-bots-tools.factory.ts` are difficult to read. And we have hardcoded variables
- This kind of comments are a code smell:

```
/** `"Web" (id)`, or `ungrouped`. */
function groupLabelOf(bot: BotEntity, groups: readonly BotGroupEntity[]): string {
  if (!bot.groupId) return 'ungrouped';
  const group = groups.find((candidate) => candidate.id === bot.groupId);
  return group ? `"${group.name}" (${group.id})` : bot.groupId;
}

/** Why a write failed, in the words its error carries. */
function reasonOf(error: unknown): string {
  if (error instanceof AppError) return error.detail ?? error.title;
  return error instanceof Error ? error.message : 'it could not be saved';
}
```

In the first function the comment is a bit wdf and in the second this function is a bit xD and the comment is
a bit bad. We should have better a better name for the function

- In general here the Application can be written in a cleaner way like lot of ternaries and hardcoded variables.
  As you might have seen in this point I want a code that is easy to read and understand
- Are we dealing with files the proper way?

```
const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.slice('image/'.length);
```

- Should we have an errors factory or something similar to the style we normally build errors in go. And have like a class for this

````
      throw new AppError(BotErrors.FOLLOW_UP_NOT_FOUND, {
        detail: `The bot has no follow-up ${followUpId}`,
        extensions: { followUpId },
      });
      ```
````

Where you `throw new FollowUpNotFoundError(followUpId)`

- Mappers clearly does not scale I want them to be organized somewhere
- Mappers are a bit spaguetti no? Like we have hardcoded regex, ColumnNames is a bit wdf hardcoded here or is okey?
- Should we have enums?
- Some hardcoded new Error(`...`) we should not allow this kind of plain errors no?
- Are the events okey?
- In general I feel like we should abstract this module heavily. Imagine tomorrow we want to build a cli with sql lite like right now is super attached to nest and the backend. Maybe we should have an sdk and something in order to make this more clean and scale.
- Same feedback as similar. Repeated handleing of dates, hardcoded constants
