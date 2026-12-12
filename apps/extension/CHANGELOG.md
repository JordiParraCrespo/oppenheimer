# @oppenheimer/extension

## 0.2.0

### Minor Changes

- b295c27: A Claude Code cloud session's chat reads in the console the way it reads in
  the Claude apps, your messages included, for every cloud session, not only the
  ones the console launched, and a reply typed in the console reaches the
  session at once.

  - `@oppenheimer/extension`: connected to Oppenheimer, it reads each moving
    session's event log from claude.ai with the sign-in in Chrome and sends it
    to the console, and posts the replies typed there on claude.ai as the
    person's message.
  - `@oppenheimer/api`: `POST /v1/sessions/cloud-events` (adopts a session it
    did not start), `POST /v1/sessions/cloud-replies/claim` and
    `…/{replyId}/release`; replies gain the `browser` delivery, and
    `GET /v1/sessions/{id}/cloud-chat` says which source it serves.
  - `@oppenheimer/shared`: the schemas for both.
  - `@oppenheimer/frontend-consumer`: the cloud chat reads again from its first
    line when the extension's lines replace the hook's, and shows a reply the
    extension posted as sent until it is back.
  - `@oppenheimer/web`: the repository hooks the setup panel hands out run from
    the project root, and the privacy page says what the extension now carries.

- 8baff58: Sessions in Claude Code's cloud. New session's Where offers _Claude Code
  cloud_ on a host: that host's runner fetches the repository with a token
  sealed into the create, runs `claude --cloud <task>` in a scratch checkout,
  reports the cloud session's id and keeps nothing. The session's pane has no
  terminal: its state, _Open in claude.ai_ and `claude --teleport <id>`. Its
  state comes from the Chrome extension, which, connected with a personal token
  pinned to the workspace, posts what it sees on claude.ai to
  `POST /sessions/cloud-status`; the API records it for the sessions the
  workspace launched (`place: cloud`, `cloudSessionId`, runner capability
  `session.cloud`, errors `SESSIONS_037` and `SESS_008`).
- 8baff58: A Chrome extension that tracks your Claude Code cloud sessions (claude.ai/code,
  `claude --cloud`, scheduled tasks): a badge with how many need you, a
  notification when one comes to need you, fails or finishes, and a popup — the
  Inbox cut down to sessions — that opens a session or copies
  `claude --teleport <id>`. No sign-in of its own; it reads with the claude.ai
  sign-in already in Chrome.
- 227389c: Connected to Oppenheimer, the extension also tells you about the sessions on your own hosts: a Chrome notification when one comes to wait on you (a question, a permission, a failure) or its agent sends a notice, counted on the badge, and a click opens it in the console. The popup's Oppenheimer section takes an optional console URL for that click.
- 9402a5a: Publish the extension on the Chrome Web Store (unlisted): merging a version bump builds, zips, uploads and submits it for review, and Chrome updates installs once Google approves it. The privacy policy gains a section on the extension, at `/privacy#extension`.
- 6372a63: No browser notifications anywhere: the console's "Notify me in this browser" is gone, along with its system notifications for waits, notices and finished turns, and the Chrome extension no longer raises Chrome notifications nor asks for the `notifications` permission (its optional console URL, used only by a notification's click, is gone too). The Inbox and the extension's badge and popup are how either tells you.

### Patch Changes

- 96a8a1b: The extension's popup reads at a glance. A session that needs you is a
  two-line Inbox row that says what it asks ("Wants to use Bash", "Failed ·
  tests are red") and its repository, instead of a name whose reason only
  showed on hover. The header says when sessions were last checked, the "You're
  clear" state no longer fills half the popup, a running session's name
  breathes like it does in the console, and the Oppenheimer connection folds
  behind "Connect to Oppenheimer" until you open it, with a state dot on its line
  once connected.
- aeeb48b: The product's mark is a white fedora on an ink tile, the same in both
  themes: `BrandMark` draws it (new `--brand-tile` and `--brand-hat` tokens).
  It is the rail's top, `RailMark`, a link home in the console, and stands
  beside the name on sign-in and the public pages; the console's and the
  docs' favicons and the extension's icons are the same drawing.

  A bot with no photo shows a drawn face instead of its initials: a round
  face in its avatar colour wearing a hat, cut out like a sticker on a darker
  shade of that colour. The hat, eyes and mouth are picked from the bot's id,
  so the face survives a rename. `BotAvatar` and `BotItem` take `face`
  (`{ color, seed }`, the bot's colour and id) in place of `color`, and
  `AvatarColorPicker` takes `seed`; without a `face` they draw the initials
  on the control fill.

  A bot's owner picks its face in Profile, under the colour: `BotFacePicker`
  offers a row each for the hat, the eyes and the mouth, drawn in the bot's
  colour, and Use its own face goes back to the id's. It is stored as
  `bot."avatarFace"` (`jsonb`, null until picked, held by
  `CHK_bot_avatar_face`), sent as `avatarFace` on `PATCH /v1/bots/:id` and
  answered on every bot; `BotFaceSpec` takes it as `parts`, and the
  consumer's `BotEntity.face` hands the three together.

  `Wordmark` is the name alone again; the console's rail carries the mark at
  its top (`RailMark`, now `BrandMark`, a link home with the `nav.home` name).

- Updated dependencies [83ef7f6]
- Updated dependencies [5fb9f31]
- Updated dependencies [6bc01b2]
- Updated dependencies [f5221ca]
- Updated dependencies [b295c27]
- Updated dependencies [e17a4c6]
- Updated dependencies [bfb4d0d]
- Updated dependencies [53c25da]
- Updated dependencies [de6ee5d]
- Updated dependencies [891e03b]
- Updated dependencies [404b018]
- Updated dependencies [00d1b78]
- Updated dependencies [6f1800c]
- Updated dependencies [4a72dba]
- Updated dependencies [e711f5c]
- Updated dependencies [a602949]
- Updated dependencies [7daf5b3]
- Updated dependencies [a357700]
- Updated dependencies [65239ad]
- Updated dependencies [fd6277d]
- Updated dependencies [27932b3]
- Updated dependencies [f514a3d]
- Updated dependencies [4893e54]
- Updated dependencies [9752641]
- Updated dependencies [db4efe1]
- Updated dependencies [566f850]
- Updated dependencies [7b5c7b3]
- Updated dependencies [c9aa79c]
- Updated dependencies [7b0e91d]
- Updated dependencies [1d57cbf]
- Updated dependencies [43193e4]
- Updated dependencies [6548ae9]
- Updated dependencies [a2d35a8]
- Updated dependencies [dfd07de]
- Updated dependencies [e75f5fd]
- Updated dependencies [bb76bed]
- Updated dependencies [50be89a]
- Updated dependencies [4c29edf]
- Updated dependencies [1df2b19]
- Updated dependencies [7944eae]
- Updated dependencies [172b7ab]
- Updated dependencies [db21b92]
- Updated dependencies [50429c4]
- Updated dependencies [1897c8a]
- Updated dependencies [4c75b47]
- Updated dependencies [344ce8c]
- Updated dependencies [d314623]
- Updated dependencies [d5d4fd4]
- Updated dependencies [c5c09d0]
- Updated dependencies [1819aa6]
- Updated dependencies [be15bdc]
- Updated dependencies [38ffaaf]
- Updated dependencies [e315b92]
- Updated dependencies [4fadd8f]
- Updated dependencies [b6576e2]
- Updated dependencies [a51a958]
- Updated dependencies [fb3681f]
- Updated dependencies [089b66c]
- Updated dependencies [b283349]
- Updated dependencies [cfa236a]
- Updated dependencies [434deea]
- Updated dependencies [0d83e40]
- Updated dependencies [08bb08b]
- Updated dependencies [9ccced3]
- Updated dependencies [6568fab]
- Updated dependencies [a7c8731]
- Updated dependencies [c4b0995]
- Updated dependencies [be941d8]
- Updated dependencies [b639f26]
- Updated dependencies [929db14]
- Updated dependencies [4faf606]
- Updated dependencies [4fb1e39]
- Updated dependencies [3d54930]
- Updated dependencies [8612fd8]
- Updated dependencies [18e4a35]
- Updated dependencies [7f18bbe]
- Updated dependencies [4201798]
- Updated dependencies [8fc6c25]
- Updated dependencies [39dbe36]
- Updated dependencies [f46ca03]
- Updated dependencies [12f7243]
- Updated dependencies [d2ff254]
- Updated dependencies [f1419bc]
- Updated dependencies [bd4e1af]
- Updated dependencies [201ee3a]
- Updated dependencies [502a40c]
- Updated dependencies [ac929fa]
- Updated dependencies [5dfebed]
- Updated dependencies [7cd821a]
- Updated dependencies [e338973]
- Updated dependencies [87d0f96]
- Updated dependencies [39d9703]
- Updated dependencies [59809f9]
- Updated dependencies [060dabb]
- Updated dependencies [a23f236]
- Updated dependencies [e0047a2]
- Updated dependencies [f09b6b3]
- Updated dependencies [3dbe5f1]
- Updated dependencies [24ca7aa]
- Updated dependencies [629ea1d]
- Updated dependencies [bc448db]
- Updated dependencies [581c202]
- Updated dependencies [c7a6f7a]
- Updated dependencies [6af341b]
- Updated dependencies [8278d9c]
- Updated dependencies [73ebf15]
- Updated dependencies [ad1c673]
- Updated dependencies [3ec2aec]
- Updated dependencies [fcb29f7]
- Updated dependencies [4d13159]
- Updated dependencies [0044013]
- Updated dependencies [9716225]
- Updated dependencies [300363e]
- Updated dependencies [0f9c3ca]
- Updated dependencies [5394ae9]
- Updated dependencies [d5ebd8d]
- Updated dependencies [419f41c]
- Updated dependencies [9ddd8a1]
- Updated dependencies [db2a91a]
- Updated dependencies [2128771]
- Updated dependencies [f93ffbe]
- Updated dependencies [3223f4b]
- Updated dependencies [8b529a9]
- Updated dependencies [c11f8a3]
- Updated dependencies [8baff58]
- Updated dependencies [9f858e0]
- Updated dependencies [b39d40f]
- Updated dependencies [33cb1d8]
- Updated dependencies [55acf65]
- Updated dependencies [3230edb]
- Updated dependencies [f6a81a2]
- Updated dependencies [7a8851a]
- Updated dependencies [61f1092]
- Updated dependencies [dc67559]
- Updated dependencies [0fed04c]
- Updated dependencies [340ec45]
- Updated dependencies [ca796db]
- Updated dependencies [a956535]
- Updated dependencies [6eb8d65]
- Updated dependencies [331d29f]
- Updated dependencies [ac2833a]
- Updated dependencies [d0d73b6]
- Updated dependencies [c7f6935]
- Updated dependencies [ee06c2c]
- Updated dependencies [73ce336]
- Updated dependencies [663e8ed]
- Updated dependencies [c1161c5]
- Updated dependencies [e8fd98c]
- Updated dependencies [3666563]
- Updated dependencies [47e4398]
- Updated dependencies [fc246b3]
- Updated dependencies [281c31e]
- Updated dependencies [96a8a1b]
- Updated dependencies [9402a5a]
- Updated dependencies [acb27dc]
- Updated dependencies [17e4cd5]
- Updated dependencies [170ce4c]
- Updated dependencies [caa731f]
- Updated dependencies [1144fea]
- Updated dependencies [d68e9c4]
- Updated dependencies [231fb59]
- Updated dependencies [d577bfe]
- Updated dependencies [f5b1118]
- Updated dependencies [bdc964b]
- Updated dependencies [5ea6f96]
- Updated dependencies [66dac20]
- Updated dependencies [500ddd1]
- Updated dependencies [33cb1d8]
- Updated dependencies [ab9a6f4]
- Updated dependencies [3e1fa7d]
- Updated dependencies [aeeb48b]
- Updated dependencies [af020b8]
- Updated dependencies [d264253]
- Updated dependencies [291469b]
- Updated dependencies [fda123f]
- Updated dependencies [a74c86a]
- Updated dependencies [fcd2202]
- Updated dependencies [966de10]
- Updated dependencies [85c11ad]
- Updated dependencies [48da240]
- Updated dependencies [1484bc6]
- Updated dependencies [02894e4]
- Updated dependencies [dd3acdd]
- Updated dependencies [b45eaa5]
- Updated dependencies [cca8cfb]
- Updated dependencies [60fe272]
- Updated dependencies [ce6374e]
- Updated dependencies [50c9d05]
- Updated dependencies [7c0a70c]
- Updated dependencies [7c0a70c]
- Updated dependencies [c33abbe]
- Updated dependencies [35f32be]
- Updated dependencies [c63402e]
- Updated dependencies [4bc2e95]
- Updated dependencies [2214b16]
- Updated dependencies [bdd804d]
- Updated dependencies [52f709b]
- Updated dependencies [276f5f1]
- Updated dependencies [be38e84]
- Updated dependencies [00bcee3]
- Updated dependencies [fdefa41]
- Updated dependencies [2d90527]
- Updated dependencies [008609b]
- Updated dependencies [db0659e]
- Updated dependencies [d2644b5]
- Updated dependencies [e7056a6]
- Updated dependencies [fa1a47b]
- Updated dependencies [6372a63]
- Updated dependencies [5a19d4e]
- Updated dependencies [9f1bb25]
- Updated dependencies [0ed584c]
- Updated dependencies [11265d7]
- Updated dependencies [74de34a]
- Updated dependencies [814aa6c]
- Updated dependencies [5b48b5e]
- Updated dependencies [9b0c57f]
- Updated dependencies [6bb3a80]
- Updated dependencies [a3cf769]
- Updated dependencies [a3a780b]
- Updated dependencies [a176e15]
- Updated dependencies [1496a5f]
- Updated dependencies [749cf21]
- Updated dependencies [da6226c]
- Updated dependencies [ea1c999]
- Updated dependencies [3b5d381]
- Updated dependencies [2530f25]
- Updated dependencies [a6d67d7]
- Updated dependencies [f358ebc]
- Updated dependencies [723089c]
- Updated dependencies [88f61b5]
- Updated dependencies [9871b11]
- Updated dependencies [bf71f50]
- Updated dependencies [250c8d6]
- Updated dependencies [0079b26]
- Updated dependencies [67df985]
- Updated dependencies [5c8b948]
- Updated dependencies [0f2f802]
- Updated dependencies [52d7e8c]
- Updated dependencies [a80436f]
- Updated dependencies [146d7d1]
- Updated dependencies [fa85016]
- Updated dependencies [d4606c6]
- Updated dependencies [0b173cc]
- Updated dependencies [0a0c8a4]
- Updated dependencies [50cbfa3]
- Updated dependencies [19d77e6]
- Updated dependencies [4f9afb3]
- Updated dependencies [1dbae54]
- Updated dependencies [ce53664]
- Updated dependencies [6917f62]
- Updated dependencies [473a7f5]
- Updated dependencies [6168d0e]
- Updated dependencies [71d4e51]
- Updated dependencies [8b772b8]
- Updated dependencies [d69ddc4]
- Updated dependencies [cc7635b]
- Updated dependencies [e511fb2]
- Updated dependencies [ecf6d14]
- Updated dependencies [d687bfd]
- Updated dependencies [b3b6805]
- Updated dependencies [45604ff]
- Updated dependencies [d687bfd]
- Updated dependencies [aa92290]
- Updated dependencies [2c0fbb5]
- Updated dependencies [ea93480]
- Updated dependencies [11fa44a]
- Updated dependencies [c461e78]
- Updated dependencies [758963a]
- Updated dependencies [dd942da]
- Updated dependencies [45d642b]
- Updated dependencies [fe61b51]
- Updated dependencies [ec96195]
- Updated dependencies [b77c9e0]
- Updated dependencies [af1ef4f]
- Updated dependencies [341cafa]
- Updated dependencies [1f7f57b]
- Updated dependencies [ac71ace]
- Updated dependencies [6125030]
- Updated dependencies [97f9547]
- Updated dependencies [04b0f76]
- Updated dependencies [b5a9490]
- Updated dependencies [2d8a637]
- Updated dependencies [0dc77eb]
- Updated dependencies [2e2e0f8]
- Updated dependencies [a276d29]
- Updated dependencies [dd40ea3]
- Updated dependencies [1fcf738]
- Updated dependencies [989529f]
- Updated dependencies [d2df32e]
- Updated dependencies [55f82ea]
- Updated dependencies [a58c432]
- Updated dependencies [f384b6a]
- Updated dependencies [514fce1]
- Updated dependencies [b589f09]
- Updated dependencies [db80935]
- Updated dependencies [4189871]
- Updated dependencies [15fa91e]
- Updated dependencies [0f41df1]
- Updated dependencies [c8c4f9b]
- Updated dependencies [48349c5]
- Updated dependencies [205d67a]
- Updated dependencies [019d67c]
- Updated dependencies [f8eda6e]
- Updated dependencies [db4ae58]
- Updated dependencies [1062c57]
- Updated dependencies [13374f0]
- Updated dependencies [a68c88c]
- Updated dependencies [f295579]
- Updated dependencies [8283986]
- Updated dependencies [a69aa94]
- Updated dependencies [d5cdd5e]
- Updated dependencies [ec55a80]
- Updated dependencies [cdbc3fc]
- Updated dependencies [cc244a1]
- Updated dependencies [828d404]
- Updated dependencies [2d187ed]
- Updated dependencies [f7fd8bc]
- Updated dependencies [8da03fc]
- Updated dependencies [cf50079]
- Updated dependencies [8fef0a2]
- Updated dependencies [a56308b]
- Updated dependencies [06b40ca]
- Updated dependencies [3da961d]
- Updated dependencies [a573d78]
- Updated dependencies [62bef8b]
- Updated dependencies [5b1c52a]
- Updated dependencies [2f80e64]
- Updated dependencies [4ee069d]
- Updated dependencies [1af8fa3]
- Updated dependencies [4ee069d]
- Updated dependencies [edcc92d]
- Updated dependencies [90cf44b]
- Updated dependencies [27f034a]
- Updated dependencies [718613c]
- Updated dependencies [3029900]
- Updated dependencies [8cbfa3c]
  - @oppenheimer/translations@0.4.0
  - @oppenheimer/shared@0.4.0
  - @oppenheimer/design-system-web@1.0.0
