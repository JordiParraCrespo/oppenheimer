import { createFileRoute } from '@tanstack/react-router';
import { forgotPasswordSearchSchema } from '@/features/auth/lib/search';
import { ForgotPasswordScreen } from '@/features/auth/screens/forgot-password';

export const Route = createFileRoute('/_auth/_public/forgot-password')({
  validateSearch: forgotPasswordSearchSchema,
  component: ForgotPasswordPage,
  staticData: { legalNoteKey: 'auth.forgotPassword.legal' },
});

function ForgotPasswordPage() {
  const { add } = Route.useSearch();

  return <ForgotPasswordScreen adding={add === true} />;
}
