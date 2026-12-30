import { createFileRoute } from '@tanstack/react-router';
import { resetPasswordSearchSchema } from '@/auth/lib/search';
import { ResetPasswordScreen } from '@/auth/screens/reset-password/reset-password';

export const Route = createFileRoute('/_auth/_public/reset-password')({
  validateSearch: resetPasswordSearchSchema,
  component: ResetPasswordPage,
  staticData: { legalNoteKey: 'auth.resetPassword.legal' },
});

function ResetPasswordPage() {
  const { token, error, email } = Route.useSearch();

  return <ResetPasswordScreen token={token} linkError={error} email={email} />;
}
