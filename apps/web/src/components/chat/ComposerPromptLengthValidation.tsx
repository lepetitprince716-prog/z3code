export function ComposerPromptLengthValidation({ message }: { message: string | null }) {
  if (!message) return null;

  return (
    <p
      role="alert"
      className="px-4 pb-2 text-error-foreground text-sm"
      data-chat-composer-validation="prompt-length"
    >
      {message}
    </p>
  );
}
