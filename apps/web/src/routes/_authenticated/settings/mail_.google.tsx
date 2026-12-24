import { createFileRoute } from '@tanstack/react-router';
import { GmailReturnScreen } from '@/mail/screens/gmail-return/gmail-return';
import { gmailReturnSearchSchema } from '@/mail/screens/gmail-return/lib/gmail-return-search';

/**
 * Where Google's consent screen sends the browser back (`MAIL_*` in
 * `.env.example`: the redirect URI is `${FRONTEND_URL}/settings/mail/google`).
 * Un-nested from Settings → Mail, which renders no outlet.
 */
export const Route = createFileRoute('/_authenticated/settings/mail_/google')({
  validateSearch: gmailReturnSearchSchema,
  component: GmailReturnScreen,
});
