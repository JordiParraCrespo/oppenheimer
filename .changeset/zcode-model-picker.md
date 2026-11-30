---
"@oppenheimer/shared": minor
"@oppenheimer/runner": minor
---

ZCode gets a model picker: GLM-5.4, GLM-5.3, GLM-5.3 Flash and GLM-5.2, each with its
reasoning levels.

- `@oppenheimer/shared`: ZCode's catalog entry lists the models its plans
  serve, and `launch.modelFile` says a model goes in an agent's own settings
  file rather than on its command line.
- `@oppenheimer/runner`: before ZCode starts, the session's model and level
  are written to `defaultModelSelection` in `~/.zcode/v2/provider_config.json`,
  under the plan provider already saved there, when ZCode's own catalog says
  that provider serves the model; otherwise the host keeps the model it had.
