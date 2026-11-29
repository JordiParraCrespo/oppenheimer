---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/translations': patch
---

Bots can look up local businesses on Google Places (issue #1140).
`places_search` finds the branches of a name with their addresses, and
`place_details` reads the branch the bot resolved: its hours on the date
asked, special hours included. Typed hours such as `PICKUP` stay a separate
schedule, and a named service inside a shop (a carrier's counter) is reported
as unknown until the operator's own page says otherwise. Searches go only
where the person said or shared. Both tools need `BOTS_GOOGLE_PLACES_KEY` (the
`places_lookup` capability); a rate limit is `BOTS_051`.
