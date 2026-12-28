import { createFileRoute } from '@tanstack/react-router';
import { DevicesScreen } from '@/profile/screens/devices/devices';

export const Route = createFileRoute('/_authenticated/devices')({
  component: () => <DevicesScreen />,
});
