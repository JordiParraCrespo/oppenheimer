import analytics from './en/analytics.json';
import artifacts from './en/artifacts.json';
import auth from './en/auth.json';
import automations from './en/automations.json';
import bots from './en/bots.json';
import calendar from './en/calendar.json';
import common from './en/common.json';
import consent from './en/consent.json';
import emails from './en/emails.json';
import errors from './en/errors.json';
import hosts from './en/hosts.json';
import inbox from './en/inbox.json';
import language from './en/language.json';
import nav from './en/nav.json';
import onboarding from './en/onboarding.json';
import projects from './en/projects.json';
import publicCopy from './en/public.json';
import pullRequests from './en/pullRequests.json';
import sessions from './en/sessions.json';
import settings from './en/settings.json';
import tasks from './en/tasks.json';
import theme from './en/theme.json';
import toasts from './en/toasts.json';
import validation from './en/validation.json';

/** Merged English catalog — the shape `t('auth.login')` reads. */
const en = {
  common,
  validation,
  errors,
  auth,
  nav,
  language,
  consent,
  onboarding,
  public: publicCopy,
  projects,
  sessions,
  bots,
  automations,
  pullRequests,
  tasks,
  calendar,
  hosts,
  inbox,
  analytics,
  artifacts,
  settings,
  theme,
  toasts,
  emails,
} as const;

export default en;
