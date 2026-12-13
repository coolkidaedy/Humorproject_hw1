import { LoginButton } from "./login-button";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-12 text-center">
      <h1 className="text-4xl font-bold tracking-tight">Sign in</h1>
      <LoginButton />
      {error && (
        <p role="alert" className="max-w-xs text-sm text-red-800">
          Sign-in didn’t finish. Please try again.
        </p>
      )}
    </main>
  );
}
