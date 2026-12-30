# API

## Metareview

- How are the files being organized?
- Is it easy and pleasant to read the structure of the directories?
- Is it easy to understand
- Are we hardcoding things
- Does all the modules follow the same conventions?
- Is the database designed properly
- Are we thinking long term
- Search for code that is not simply and looks like heavily vibecoded

## Questions

- Review the hexagonal architecture
- What are the resourcesbetter-auth-secondary-storage.adapter
- Create a task to study to code offline and focused
- What are the resolvers
- What is an entity?
- What is an aggregate port?
- Is the code in the correct place?

## GENERAL

- Make a calm session about taking care of the product directory
- Is there any query that can return a 500?
- Some directories in command does not have a test
- Some responses does not have descriptions
- Hardcoded variables:
- Encapsulate the infraestructure in directories
- Build some kind of build in type system like asRecord should nove be in auth
- The logger should be better like the error handling system this.logger.log(`...`);
- Instead of requireFound I perfer the assert naming
- The application directory should be splitted into directories
- Check hardcoded `throw new Error()` + lint rule and needs justification
- Important again to avoid hardcoding vars like this one (HOOK_ROW_CAP)
- I would like a readme per module <--> Related to the feature map
- Make an audi of how many prefixes do we have right now
- Is findAndCount a bit repeated in the repositories?
- Are all the **.errors.ts in the same place?
- Some DTOs with descriptions other not, is not only about the descr
- Event handlers are in a directory? Is this the way it should be?
- Which are the things that are not thinking in the long term
- Check the indexes of the database
- The mappers feels like extremely vibecoded
- Check the best practices in types: Time, SafeMath etc
- Check how are the tests organized
- Check the packages as well for hardcoded staff
- Are all integrations provider agnostics and have useful abstractions
- How can we keep iteration in the use of oxide.ts -> related to avoid the 500
- Do we have dead code or types?

## Pluguins

- Think on a way we can expand the core with pluguins for people (openclaw + wp)

## SECURITY

- Make a security audit with some issues like with GLM
- Are the credentials properly encrypted. Which ways we have to have safe vaults.
- Add 1Password integration

## ADMIN

- const SESSION_PAGE = 500;
- AdminRole is an inline type does it makes sense?
- Review what does invokeAdminApi does

## AUTH

- Auth has things that are not related to the auth no? This interface should not go in auth `AfterHookCall`
- better-auth-secondary-storage.adapter and more are a bit spaguetti
- config has sql on it? This is a bit ugly xD
- email-queue.util in auth?
- Check that the guardrails for accessing the resources are properly build

## Automations

- It has has logic of bots (bot-target.policy.ts)
- The dtos are weird and plenty on the same file is okey?

## Bots

- This probably needs a package the same way the agent has. This way can be ported to other projects
- Avoid hardcoded vars like this one 86_400_000
- Make a tour to understand how the bots are
- Should we have more modules?
- AutomationRepository is hard to read
- The repositories are maybe one of the things that are more hard to read but probably the most difficult one

## Bots Chat

- Seems a good idea to have a separate module -> Check how grok bot organizes the modules
- Plenty of mapppers in the root is okey? Can we organize them better? Will this scale to more functionalities

## Organization

- Check organization scopes are properly defined

## Calendar

- I want to check if this will scale with different calendar providers? Notion, Apple -> Check others

## Feature flags

- I want them to be enabled by default
- We should have like an admin panel or something to enable them

## Github

- I want to have a package or something that can be useful for other projects to avoid duplicate the logic

## Inbound events

- The module has hardcoded errors

## Mail

- This has to scale to several providers
- Can the types be abstracted?

## Organizations

- Is critical that a user can not access the another resourc from a foreign organization.
- Do we have organization member and more?
- Will this module scale as this api was for a company like Stripe?

## Outbox

- Which is the aim of this module? Can be placed in a package

## Relay

- How can the infra be organized? I love to have the code super organized

## Roles

- authz-version.repository why is this code here?

## Sessions

- This is another monster module: should be split into several modules?
- What are not or yes scaling properly?
- I like commands queries etc

# Voice

- Which improments on the UX can we bring to this module
- Is it easy to switch to a new provider?

# Workspace - events

- Should we have more modules like this? Is this module a bit overkill

# PR and github

- Can we have a bit abstract that in the future we can have a different git provider?
