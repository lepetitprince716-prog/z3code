import { useCommitOnBlur } from "~/hooks/useCommitOnBlur";
import { Input, type InputProps } from "./input";
import { Textarea, type TextareaProps } from "./textarea";

interface DraftProps {
  readonly value: string;
  readonly onCommit: (next: string) => void;
  readonly normalizeDraft?: (previous: string, next: string) => string;
}

export type DraftInputProps = Omit<InputProps, "value" | "onChange" | "defaultValue"> & DraftProps;

/**
 * Commit drafts without settings-wide rerenders or server round trips per keystroke. Esc gives the
 * saved value back.
 */
export function DraftInput({ value, onCommit, normalizeDraft, ...rest }: DraftInputProps) {
  const bag = useCommitOnBlur(value, onCommit, normalizeDraft);
  return <Input {...rest} {...bag} />;
}

export type DraftTextareaProps = Omit<TextareaProps, "value" | "onChange" | "defaultValue"> &
  Omit<DraftProps, "normalizeDraft">;

export function DraftTextarea({ value, onCommit, ...rest }: DraftTextareaProps) {
  const bag = useCommitOnBlur(value, onCommit);
  return <Textarea {...rest} {...bag} />;
}
