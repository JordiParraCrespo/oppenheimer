import { createFileRoute } from '@tanstack/react-router';
import { registerSearchSchema } from '@/auth/lib/search';
import { RegisterScreen } from '@/auth/screens/register/register';

export const Route = createFileRoute('/_auth/_public/register')({
  validateSearch: registerSearchSchema,
  component: RegisterPage,
});

function RegisterPage() {
  const { error, add } = Route.useSearch();

  return <RegisterScreen oauthError={error} adding={add === true} />;
}
