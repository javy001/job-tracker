import type { ReactNode } from 'react';
import { BriefcaseBusiness } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth';

// Better Auth sends people back with ?error=... when sign-in fails,
// e.g. a Google account that isn't on the allowlist
const signInError = new URLSearchParams(window.location.search).get('error');

const signIn = () =>
  authClient.signIn.social({ provider: 'google', callbackURL: '/', errorCallbackURL: '/' });

// Renders the app only for a signed-in user; otherwise a sign-in screen
export function AuthGate({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) return null;
  if (session) return children;

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <div className="flex w-full max-w-xs flex-col items-center gap-4 text-center">
        <span className="inline-flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <BriefcaseBusiness className="size-5" />
        </span>
        <h1 className="text-lg font-semibold">Job Tracker</h1>
        {signInError && (
          <p className="text-sm text-destructive">
            That account can't sign in here. Try a different Google account.
          </p>
        )}
        <Button className="w-full" onClick={signIn}>
          Sign in with Google
        </Button>
      </div>
    </main>
  );
}
