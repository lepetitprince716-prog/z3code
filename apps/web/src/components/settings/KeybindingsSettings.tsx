import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m as resolveMessage } from "~/i18n/messages";
import { useEnvironmentScope } from "../../state/session";
import { useEnvironmentsWithScope, readEnvironmentScope } from "../../state/session";
import {
  ChevronDownIcon,
  EllipsisIcon,
  FileJsonIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useLocation } from "@tanstack/react-router";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useDeferredValue,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { T, useGT, useMessages } from "gt-react";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type KeybindingCommand,
  type KeybindingShortcut,
  type KeybindingWhenNode,
  type ServerRemoveKeybindingInput,
  type ServerUpsertKeybindingInput,
} from "@t3tools/contracts";
import {
  mergeWithDefaultKeybindings,
  parseKeybindingShortcut,
  parseKeybindingWhenExpression,
} from "@t3tools/shared/keybindings";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { useOpenInPreferredEditor } from "../../editorPreferences";
import {
  formatShortcutKeyParts,
  formatShortcutLabel,
  isShortcutKeptByBrowser,
} from "../../keybindings";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useSettingsScope } from "./SettingsScopeContext";
import { useClientSettings } from "../../hooks/useSettings";
import { Skeleton } from "../ui/skeleton";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Kbd, KbdGroup } from "../ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxEmpty,
  ComboboxList,
  ComboboxItem,
} from "../ui/combobox";
import {
  SelectButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Toggle } from "../ui/toggle";
import { toastManager } from "../ui/toast";
import {
  buildKeybindingRows,
  filterKeybindingRows,
  KEYBINDING_SOURCE_LABELS,
  buildKeybindingCommandOptions,
  buildWhenVariableOptions,
  commandLabel,
  commandMatchesQuery,
  DEFAULT_WHEN_VARIABLE,
  isKnownWhenVariable,
  keybindingRowId,
  keybindingConflictLabels,
  keybindingFromKeyboardEvent,
  parseWhenExpressionDraft,
  groupKeybindingRows,
  type KeybindingCommandOption,
  type KeybindingGroup,
  type KeybindingRow,
  type WhenVariableOption,
  unknownWhenVariables,
  whenAstToExpression,
  whenNodeRemoveLabel,
} from "./KeybindingsSettings.logic";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsEmpty } from "./SettingsEmpty";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSearchTarget,
  SettingsSection,
} from "./settingsLayout";
import { keybindingSearchAnchorId, useSearchableSetting } from "./settingsSearch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useAtomCommand } from "../../state/use-atom-command";

function KeybindingPill({ shortcut }: { shortcut: KeybindingShortcut }) {
  const parts = formatShortcutKeyParts(shortcut);
  return (
    <KbdGroup>
      {parts.map((part, index) => (
        <Kbd key={index === parts.length - 1 ? "key" : part}>{part}</Kbd>
      ))}
    </KbdGroup>
  );
}

function KeybindingsSearchInput({
  query,
  onChange,
  inputRef,
}: {
  query: string;
  onChange: (next: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const gt = useGT();
  return (
    <InputGroup className="w-full">
      <InputGroupAddon>
        <SearchIcon aria-hidden />
      </InputGroupAddon>
      {/* Native search inputs clear on Escape even during IME composition. */}
      <InputGroupInput
        ref={inputRef}
        type="text"
        role="searchbox"
        enterKeyHint="search"
        value={query}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (!isBareEscape(event) || event.nativeEvent.isComposing || event.keyCode === 229)
            return;
          event.preventDefault();
          if (query.length > 0 || event.repeat) {
            event.stopPropagation();
            onChange("");
          } else event.currentTarget.blur();
        }}
        placeholder={gt`Search keybindings`}
        aria-label={gt`Search keybindings`}
        size="sm"
      />
    </InputGroup>
  );
}

type BooleanOperator = "and" | "or";

function flattenWhenChildren(
  node: KeybindingWhenNode,
  operator: BooleanOperator,
): KeybindingWhenNode[] {
  if (node.type !== operator) return [node];
  return [
    ...flattenWhenChildren(node.left, operator),
    ...flattenWhenChildren(node.right, operator),
  ];
}

function buildWhenExpressionGroup(
  children: readonly KeybindingWhenNode[],
  operator: BooleanOperator,
): KeybindingWhenNode | undefined {
  const first = children[0];
  if (!first) return undefined;
  return children.slice(1).reduce<KeybindingWhenNode>(
    (left, right) => ({
      type: operator,
      left,
      right,
    }),
    first,
  );
}

function conditionParts(node: KeybindingWhenNode): { identifier: string; negated: boolean } | null {
  if (node.type === "identifier") return { identifier: node.name, negated: false };
  if (node.type === "not" && node.node.type === "identifier") {
    return { identifier: node.node.name, negated: true };
  }
  return null;
}

function setConditionIdentifier(node: KeybindingWhenNode, identifier: string): KeybindingWhenNode {
  const parts = conditionParts(node);
  if (!parts) return node;
  const next: KeybindingWhenNode = { type: "identifier", name: identifier };
  return parts.negated ? { type: "not", node: next } : next;
}

function setConditionNegated(node: KeybindingWhenNode, negated: boolean): KeybindingWhenNode {
  const parts = conditionParts(node);
  if (!parts) return negated ? { type: "not", node } : node;
  const identifier: KeybindingWhenNode = { type: "identifier", name: parts.identifier };
  return negated ? { type: "not", node: identifier } : identifier;
}

function defaultWhenCondition(): KeybindingWhenNode {
  return { type: "identifier", name: DEFAULT_WHEN_VARIABLE };
}

function defaultWhenGroup(operator: BooleanOperator = "and"): KeybindingWhenNode {
  return {
    type: operator,
    left: defaultWhenCondition(),
    right: { type: "not", node: defaultWhenCondition() },
  };
}

function WarningTooltipIcon({
  label,
  focusable = true,
  className,
  children,
}: {
  label: string;
  focusable?: boolean;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <span
          tabIndex={focusable ? 0 : undefined}
          aria-label={label}
          className={cn(
            "inline-flex size-5 shrink-0 items-center justify-center rounded-sm focus-ring text-warning transition-colors hover:bg-accent",
            className,
          )}
        />
      }
      label={children}
    >
      <TriangleAlertIcon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function UnknownWhenVariableWarning({
  identifiers,
  focusable = true,
}: {
  identifiers: ReadonlyArray<string>;
  focusable?: boolean;
}) {
  const gt = useGT();
  if (identifiers.length === 0) return null;
  const label =
    identifiers.length === 1
      ? gt`Unknown condition: ${{ condition: identifiers[0] }}`
      : gt`Unknown conditions: ${{ conditions: identifiers.join(", ") }}`;

  return (
    <WarningTooltipIcon label={label} focusable={focusable} className="size-4.5">
      <T>z3code does not know this condition. You can save it, but it may never match.</T>
    </WarningTooltipIcon>
  );
}

function useKeybindingStatus(key: string, conflictLabels: ReadonlyArray<string>): ReactNode {
  const gt = useGT();
  if (conflictLabels.length > 0) {
    const commands = conflictLabels.slice(0, 3).join(", ");
    return (
      <span className="text-warning-foreground">
        {conflictLabels.length > 3
          ? gt`Also used by ${{ commands }}, and more. The one added last wins.`
          : gt`Also used by ${{ commands }}. The one added last wins.`}
      </span>
    );
  }
  const shortcut = parseKeybindingShortcut(key);
  return shortcut !== null && isShortcutKeptByBrowser(shortcut)
    ? gt`A browser tab keeps this one. It works once z3code is installed as an app.`
    : null;
}

function WhenVariableSelect({
  value,
  variables,
  unknownIdentifiers,
  onChange,
}: {
  value: string;
  variables: ReadonlyArray<WhenVariableOption>;
  unknownIdentifiers?: ReadonlyArray<string>;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  const selected = variables.find((option) => option === value);
  const options =
    selected || variables.some((option) => option === value) ? variables : [value, ...variables];

  return (
    <Select value={value} onValueChange={(nextValue) => nextValue && onChange(nextValue)}>
      <SelectTrigger size="sm" className="min-w-0 flex-1">
        <SelectValue placeholder={gt`Condition`} />
        {unknownIdentifiers && unknownIdentifiers.length > 0 ? (
          <UnknownWhenVariableWarning identifiers={unknownIdentifiers} focusable={false} />
        ) : null}
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} matchTriggerWidth={false} className="max-h-72">
        {options.map((option) => (
          <SelectItem key={option} value={option} className="w-full">
            <span className="truncate">{option}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function WhenExpressionRemoveButton({
  label,
  className,
  onRemove,
}: {
  label: string;
  className?: string | undefined;
  onRemove: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={200}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn("size-7", className)}
            aria-label={label}
            onClick={onRemove}
          />
        }
      >
        <MinusIcon aria-hidden className="size-3.5" />
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

function WhenExpressionNodeEditor({
  node,
  variables,
  depth = 0,
  onChange,
  onRemove,
}: {
  node: KeybindingWhenNode;
  variables: ReadonlyArray<WhenVariableOption>;
  depth?: number;
  onChange: (node: KeybindingWhenNode) => void;
  onRemove?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const condition = conditionParts(node);

  if (condition) {
    const unknownIdentifiers = isKnownWhenVariable(condition.identifier)
      ? []
      : [condition.identifier];

    return (
      <div className="flex items-center gap-2">
        <Toggle
          pressed={condition.negated}
          onPressedChange={(pressed) => onChange(setConditionNegated(node, pressed))}
          aria-label={gt`Negate ${{ condition: condition.identifier }}`}
          variant="outline"
          size="sm"
          className="min-w-10"
        >
          {gt({ context: "logical negation toggle" })`Not`}
        </Toggle>
        <WhenVariableSelect
          value={condition.identifier}
          variables={variables}
          unknownIdentifiers={unknownIdentifiers}
          onChange={(value) => onChange(setConditionIdentifier(node, value))}
        />
        {onRemove ? (
          <WhenExpressionRemoveButton
            label={whenNodeRemoveLabel(node, depth, m)}
            onRemove={onRemove}
          />
        ) : null}
      </div>
    );
  }

  if (node.type === "not") {
    return (
      <div className={cn("space-y-2 rounded-lg p-2", depth % 2 === 0 ? "bg-muted" : "bg-accent")}>
        <div className="flex items-center gap-2">
          <Toggle
            pressed
            onPressedChange={(pressed) => onChange(pressed ? node : node.node)}
            aria-label={gt`Negate group`}
            variant="outline"
            size="sm"
            className="min-w-10"
          >
            {gt({ context: "logical negation toggle" })`Not`}
          </Toggle>
          {onRemove ? (
            <WhenExpressionRemoveButton
              label={whenNodeRemoveLabel(node, depth, m)}
              className="ml-auto"
              onRemove={onRemove}
            />
          ) : null}
        </div>
        <WhenExpressionNodeEditor
          node={node.node}
          variables={variables}
          depth={depth + 1}
          onChange={(next) => onChange({ type: "not", node: next })}
        />
      </div>
    );
  }

  const operator: BooleanOperator = node.type === "or" ? "or" : "and";
  const children = flattenWhenChildren(node, operator);
  const childKeyCounts = new Map<string, number>();
  const childEntries = children.map((child) => {
    const baseKey = `${child.type}-${whenAstToExpression(child)}`;
    const count = childKeyCounts.get(baseKey) ?? 0;
    childKeyCounts.set(baseKey, count + 1);
    return { child, key: count === 0 ? baseKey : `${baseKey}-${count}` };
  });

  const updateChild = (target: KeybindingWhenNode, next: KeybindingWhenNode) => {
    let didUpdate = false;
    const nextChildren = children.map((child) => {
      if (!didUpdate && child === target) {
        didUpdate = true;
        return next;
      }
      return child;
    });
    const nextNode = buildWhenExpressionGroup(nextChildren, operator);
    if (nextNode) onChange(nextNode);
  };

  const removeChild = (target: KeybindingWhenNode) => {
    let didRemove = false;
    const nextChildren = children.filter((child) => {
      if (!didRemove && child === target) {
        didRemove = true;
        return false;
      }
      return true;
    });
    const nextNode = buildWhenExpressionGroup(nextChildren, operator);
    if (nextNode) {
      onChange(nextNode);
    } else {
      onChange(defaultWhenCondition());
    }
  };

  const setOperator = (nextOperator: BooleanOperator) => {
    if (nextOperator === operator) return;
    const nextNode = buildWhenExpressionGroup(children, nextOperator);
    if (nextNode) onChange(nextNode);
  };

  const addCondition = () => {
    const nextNode = buildWhenExpressionGroup([...children, defaultWhenCondition()], operator);
    if (nextNode) onChange(nextNode);
  };

  const addGroup = () => {
    const nestedOperator: BooleanOperator = operator === "and" ? "or" : "and";
    const group: KeybindingWhenNode = {
      type: nestedOperator,
      left: defaultWhenCondition(),
      right: { type: "not", node: defaultWhenCondition() },
    };
    const nextNode = buildWhenExpressionGroup([...children, group], operator);
    if (nextNode) onChange(nextNode);
  };

  return (
    <div className={cn("space-y-2 rounded-lg p-2", depth % 2 === 0 ? "bg-muted" : "bg-accent")}>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={operator} onValueChange={(value) => setOperator(value as BooleanOperator)}>
          <SelectTrigger size="sm" className="w-24 min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} matchTriggerWidth={false}>
            <SelectItem value="and">
              {gt({ context: "logical operator in a when clause" })`and`}
            </SelectItem>
            <SelectItem value="or">
              {gt({ context: "logical operator in a when clause" })`or`}
            </SelectItem>
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" onClick={addCondition}>
          <PlusIcon className="size-3.5" />
          {gt({ context: "button, adds a when-clause condition" })`Condition`}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={addGroup}>
          <PlusIcon className="size-3.5" />
          {gt({ context: "button, adds a group of when-clause conditions" })`Group`}
        </Button>
        {onRemove ? (
          <WhenExpressionRemoveButton
            label={whenNodeRemoveLabel(node, depth, m)}
            className="ml-auto"
            onRemove={onRemove}
          />
        ) : null}
      </div>
      <div className="space-y-2">
        {childEntries.map(({ child, key }) => (
          <WhenExpressionNodeEditor
            key={key}
            node={child}
            variables={variables}
            depth={depth + 1}
            onChange={(next) => updateChild(child, next)}
            onRemove={() => removeChild(child)}
          />
        ))}
      </div>
    </div>
  );
}

function WhenExpressionBuilder({
  value,
  variables,
  onChange,
  onValidityChange,
}: {
  value: KeybindingWhenNode | undefined;
  variables: ReadonlyArray<WhenVariableOption>;
  onChange: (value: KeybindingWhenNode | undefined) => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const expression = whenAstToExpression(value);
  const [expressionDraft, setExpressionDraft] = useState(expression);
  const parseResult = parseWhenExpressionDraft(expressionDraft, m);
  const parseError = parseResult.ok ? null : parseResult.message;
  const hasParseError = parseError !== null;
  const unknownIdentifiers = parseResult.ok ? unknownWhenVariables(parseResult.value) : [];

  const updateExpressionDraft = (nextExpression: string) => {
    setExpressionDraft(nextExpression);
    const nextResult = parseWhenExpressionDraft(nextExpression, m);
    onValidityChange?.(nextResult.ok);
    if (nextResult.ok) {
      onChange(nextResult.value);
    }
  };

  const updateExpressionValue = (nextValue: KeybindingWhenNode | undefined) => {
    setExpressionDraft(whenAstToExpression(nextValue));
    onValidityChange?.(true);
    onChange(nextValue);
  };

  const addRootCondition = () => {
    if (!value) {
      updateExpressionValue(defaultWhenCondition());
      return;
    }
    updateExpressionValue({ type: "and", left: value, right: defaultWhenCondition() });
  };

  const addRootGroup = () => {
    const group = defaultWhenGroup("or");
    if (!value) {
      updateExpressionValue(group);
      return;
    }
    updateExpressionValue({ type: "and", left: value, right: group });
  };

  return (
    <div className="w-[min(34rem,calc(100vw-2.75rem))] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground">
            {gt({ context: "heading for keybinding conditions" })`When`}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={hasParseError}
            onClick={addRootCondition}
          >
            <PlusIcon className="size-3.5" />
            {gt({ context: "button, adds a when-clause condition" })`Condition`}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={hasParseError}
            onClick={addRootGroup}
          >
            <PlusIcon className="size-3.5" />
            {gt({ context: "button, adds a group of when-clause conditions" })`Group`}
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <InputGroup>
          <InputGroupInput
            value={expressionDraft}
            onChange={(event) => updateExpressionDraft(event.currentTarget.value)}
            placeholder={gt`Always`}
            aria-invalid={hasParseError}
            aria-label={gt`When expression`}
            size="sm"
            font="mono"
          />
          {unknownIdentifiers.length > 0 ? (
            <InputGroupAddon align="inline-end">
              <UnknownWhenVariableWarning identifiers={unknownIdentifiers} />
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        {parseError ? (
          <p role="alert" className="text-xs text-destructive">
            {parseError}
          </p>
        ) : null}
      </div>

      {value ? (
        <div inert={hasParseError} className={cn(hasParseError && "opacity-50")}>
          <WhenExpressionNodeEditor
            node={value}
            variables={variables}
            onChange={updateExpressionValue}
            onRemove={() => updateExpressionValue(undefined)}
          />
        </div>
      ) : null}
    </div>
  );
}

type KeybindingRowDraftState = {
  keyDraft: string;
  whenDraft: KeybindingWhenNode | undefined;
  isRecording: boolean;
  isWhenDraftValid: boolean;
};

function createKeybindingRowDraft(row: KeybindingRow): KeybindingRowDraftState {
  return {
    keyDraft: row.key,
    whenDraft: row.binding.whenAst,
    isRecording: false,
    isWhenDraftValid: true,
  };
}

function keybindingRowDraftReducer(
  state: KeybindingRowDraftState,
  patch: Partial<KeybindingRowDraftState>,
): KeybindingRowDraftState {
  return { ...state, ...patch };
}

function rowKeybindingTarget(row: KeybindingRow): ServerRemoveKeybindingInput {
  return {
    command: row.command,
    key: row.key,
    ...(row.when.trim().length > 0 ? { when: row.when } : {}),
  };
}

// Esc with a modifier is not a cancel.
function isBareEscape(event: KeyboardEvent) {
  return (
    event.key === "Escape" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
  );
}

function useKeybindingRowEditor({
  row,
  allRows,
  onSave,
}: {
  row: KeybindingRow;
  allRows: ReadonlyArray<KeybindingRow>;
  onSave: (input: ServerUpsertKeybindingInput) => void;
}) {
  const m = useMessages();
  const [draft, setDraft] = useReducer(keybindingRowDraftReducer, row, createKeybindingRowDraft);
  const pillRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const { keyDraft, whenDraft, isRecording, isWhenDraftValid } = draft;
  const whenDraftExpression = whenAstToExpression(whenDraft);
  const isDirty = keyDraft !== row.key || whenDraftExpression !== row.when;
  const conflictLabels = keybindingConflictLabels(
    allRows,
    {
      rowId: row.id,
      key: keyDraft,
      when: whenDraftExpression,
    },
    navigator.platform,
    m,
  );

  // Giving an unassigned row a shortcut brings back its default condition.
  const setKeyDraft = (next: string, patch: Partial<KeybindingRowDraftState> = {}) =>
    setDraft({
      ...patch,
      keyDraft: next,
      ...(row.isUnassigned && whenDraftExpression === "false"
        ? { whenDraft: parseKeybindingWhenExpression(row.defaultWhen) ?? undefined }
        : {}),
    });

  const save = () => {
    onSave({
      command: row.command,
      key: keyDraft,
      when: whenDraftExpression.trim().length > 0 ? whenDraftExpression : undefined,
      replace: rowKeybindingTarget(row),
    });
  };

  // What the row shows changes with the draft, so focus moves once the new control is there.
  const record = (key: string) => {
    flushSync(() => setKeyDraft(key, { isRecording: false }));
    (saveRef.current ?? pillRef.current)?.focus();
  };

  const cancel = () => {
    flushSync(() => setDraft(createKeybindingRowDraft(row)));
    pillRef.current?.focus();
  };

  return {
    keyDraft,
    whenDraft,
    isRecording,
    isWhenDraftValid,
    whenDraftExpression,
    isDirty,
    conflictLabels,
    setDraft,
    save,
    record,
    cancel,
    pillRef,
    saveRef,
  };
}

type KeybindingRowEditor = ReturnType<typeof useKeybindingRowEditor>;

interface KeybindingRowActions {
  /** This connection may look but not change, so rows show their keys without offering anything. */
  readOnly: boolean;
  allRows: ReadonlyArray<KeybindingRow>;
  variables: ReadonlyArray<WhenVariableOption>;
  onSave: (input: ServerUpsertKeybindingInput) => void;
  onReset: (row: KeybindingRow) => void;
  onUnassign: (row: KeybindingRow) => void;
  onRemove: (row: KeybindingRow) => void;
}

type KeybindingRowProps = KeybindingRowActions & {
  row: KeybindingRow;
  isSaving: boolean;
  anchorId?: string | undefined;
};

function ShortcutRecordField({
  label,
  isRecording,
  placeholder,
  className,
  onRecordingChange,
  onRecord,
  onCancel,
}: {
  label: string;
  isRecording: boolean;
  placeholder: string;
  className?: string;
  onRecordingChange: (isRecording: boolean) => void;
  onRecord: (key: string) => void;
  onCancel: () => void;
}) {
  return (
    <Input
      data-keybinding-capture=""
      autoFocus={isRecording}
      aria-label={label}
      value=""
      placeholder={placeholder}
      size="sm"
      className={className}
      onFocus={() => onRecordingChange(true)}
      onBlur={() => onRecordingChange(false)}
      onChange={(event) => onRecord(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Tab" && !isRecording) return;
        event.preventDefault();
        // An unhandled Escape closes the settings page.
        if (event.key === "Escape") event.stopPropagation();
        if (isBareEscape(event)) {
          onCancel();
          return;
        }
        const next = keybindingFromKeyboardEvent(event.nativeEvent, navigator.platform, {
          layoutCharacter: true,
        });
        if (next) onRecord(next);
      }}
    />
  );
}

function ShortcutPillButton({
  shortcut,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children" | "type"> & {
  shortcut: KeybindingShortcut | null;
}) {
  return (
    <button
      {...props}
      type="button"
      data-keybinding-shortcut=""
      className={cn(
        "focus-ring inline-flex h-7 min-w-0 cursor-pointer items-center justify-end rounded-md px-1.5 transition-colors duration-120 hover:bg-accent pointer-coarse:h-10 pointer-coarse:min-w-10",
        className,
      )}
    >
      <ShortcutKeys shortcut={shortcut} />
    </button>
  );
}

function ShortcutKeys({ shortcut }: { shortcut: KeybindingShortcut | null }) {
  return shortcut === null ? (
    <span className="text-sm text-muted-foreground">
      <T context="keyboard shortcut with no key assigned">Unassigned</T>
    </span>
  ) : (
    <KeybindingPill shortcut={shortcut} />
  );
}

/** Save and Cancel for a draft. Enter saves and Esc cancels while either has focus. */
function ShortcutDraftActions({
  saveRef,
  isSaving,
  canSave,
  cancelLabel,
  onSave,
  onCancel,
}: {
  saveRef: RefObject<HTMLButtonElement | null>;
  isSaving: boolean;
  canSave: boolean;
  cancelLabel: string;
  onSave: () => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    // The key that was just recorded may still be held.
    if (event.repeat) event.preventDefault();
    if (!isBareEscape(event)) return;
    event.stopPropagation();
    onCancel();
  };
  return (
    <>
      <Button
        ref={saveRef}
        size="sm"
        disabled={!canSave}
        aria-disabled={isSaving}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (!isSaving) onSave();
        }}
      >
        {isSaving ? gt`Saving` : gt({ context: "verb" })`Save`}
      </Button>
      <SharedTooltipTrigger
        render={
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={cancelLabel}
            onKeyDown={onKeyDown}
            onClick={onCancel}
          />
        }
        label={<T>Cancel</T>}
      >
        <XIcon />
      </SharedTooltipTrigger>
    </>
  );
}

function KeybindingKeyControl({
  row,
  editor,
  isSaving,
  menu,
}: {
  row: KeybindingRow;
  editor: KeybindingRowEditor;
  isSaving: boolean;
  menu: ReactNode;
}) {
  const {
    keyDraft,
    isRecording,
    isDirty,
    isWhenDraftValid,
    pillRef,
    saveRef,
    setDraft,
    record,
    save,
    cancel,
  } = editor;
  const gt = useGT();
  const m = useMessages();
  const command = commandLabel(row.command, m);
  const shortcut = row.isUnassigned && !isDirty ? null : parseKeybindingShortcut(keyDraft);

  return (
    <>
      {isRecording ? (
        <ShortcutRecordField
          label={gt`Shortcut for ${{ command }}`}
          isRecording
          placeholder={gt`Press shortcut`}
          className="@min-[32rem]/settings-row:w-44"
          onRecordingChange={(next) => setDraft({ isRecording: next })}
          onRecord={record}
          onCancel={cancel}
        />
      ) : (
        <ShortcutPillButton
          ref={pillRef}
          shortcut={shortcut}
          onClick={() => setDraft({ isRecording: true })}
          onKeyDown={(event) => {
            if (!isDirty || !isBareEscape(event)) return;
            event.stopPropagation();
            cancel();
          }}
          aria-label={gt`Edit shortcut for ${{ command }}: ${{
            shortcut: shortcut
              ? formatShortcutLabel(shortcut)
              : gt({ context: "keyboard shortcut with no key assigned" })`Unassigned`,
          }}`}
          className={isDirty ? "max-sm:me-auto" : undefined}
        />
      )}
      {isDirty ? (
        <ShortcutDraftActions
          saveRef={saveRef}
          isSaving={isSaving}
          canSave={isWhenDraftValid}
          cancelLabel={gt`Cancel changes to ${{ command }}`}
          onSave={save}
          onCancel={cancel}
        />
      ) : (
        menu
      )}
    </>
  );
}

function WhenClauseControl({
  editLabel,
  expression,
  value,
  variables,
  onChange,
  onValidityChange,
  defaultOpen = false,
}: {
  editLabel: string;
  expression: string;
  value: KeybindingWhenNode | undefined;
  variables: ReadonlyArray<WhenVariableOption>;
  onChange: (value: KeybindingWhenNode | undefined) => void;
  onValidityChange: (valid: boolean) => void;
  defaultOpen?: boolean;
}) {
  const gt = useGT();
  const [openCount, setOpenCount] = useState(0);
  const handleOpenChange = (open: boolean) => {
    if (open) setOpenCount((count) => count + 1);
    else onValidityChange(true);
  };

  return (
    <Popover defaultOpen={defaultOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant={expression ? "ghost" : "ghost-muted"}
            size="micro"
            className="min-w-0 shrink"
          />
        }
        aria-label={editLabel}
      >
        <span className="truncate font-mono">{expression || gt`Always`}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-secondary-label" />
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6}>
        <WhenExpressionBuilder
          key={openCount}
          value={value}
          variables={variables}
          onChange={onChange}
          onValidityChange={onValidityChange}
        />
      </PopoverContent>
    </Popover>
  );
}

function KeybindingRowMenu({
  row,
  isSaving,
  onEditWhen,
  onReset,
  onUnassign,
  onRemove,
}: {
  row: KeybindingRow;
  isSaving: boolean;
  onEditWhen: (() => void) | undefined;
  onReset: (row: KeybindingRow) => void;
  onUnassign: (row: KeybindingRow) => void;
  onRemove: (row: KeybindingRow) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  // A row that took a default's place can go back to it or give up its key. An extra one just goes.
  const canReset = row.source === "Custom" && row.replacesDefault;
  const canUnassign = row.source === "Default" || (canReset && !row.isUnassigned);
  const canRemove = row.source !== "Default" && !row.replacesDefault;

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-sm"
            disabled={isSaving}
            aria-label={gt`Actions for ${{ command: commandLabel(row.command, m) }}`}
          />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {onEditWhen ? (
          <MenuItem disabled={isSaving} onClick={onEditWhen}>
            {gt({ context: "menu item, edits when a keyboard shortcut applies" })`Edit condition…`}
          </MenuItem>
        ) : null}
        {canReset ? (
          <MenuItem disabled={isSaving} onClick={() => onReset(row)}>
            <T>Reset to default</T>
          </MenuItem>
        ) : null}
        {canUnassign ? (
          <MenuItem variant="destructive" disabled={isSaving} onClick={() => onUnassign(row)}>
            {gt({ context: "verb, removes the key from a keyboard shortcut" })`Unassign`}
          </MenuItem>
        ) : null}
        {canRemove ? (
          <MenuItem variant="destructive" disabled={isSaving} onClick={() => onRemove(row)}>
            {gt({ context: "verb, removes a keybinding" })`Remove`}
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

function KeybindingRowTitle({ row }: { row: KeybindingRow }) {
  const m = useMessages();
  return (
    <SharedTooltipTrigger
      render={<span className="flex items-baseline gap-2" />}
      label={row.command}
    >
      {commandLabel(row.command, m)}
      {row.source === "Default" ? null : (
        <span className="shrink-0 text-xs font-normal whitespace-nowrap text-muted-foreground">
          {m(KEYBINDING_SOURCE_LABELS[row.source])}
        </span>
      )}
    </SharedTooltipTrigger>
  );
}

function KeybindingRowWhen({
  row,
  editor,
  variables,
  defaultOpen,
  readOnly,
}: {
  row: KeybindingRow;
  editor: KeybindingRowEditor;
  readOnly: boolean;
  variables: ReadonlyArray<WhenVariableOption>;
  defaultOpen: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <span className="flex h-6 items-center gap-1.5">
      <span className="shrink-0 text-xs leading-none whitespace-nowrap text-muted-foreground">
        {gt({ context: "heading for keybinding conditions" })`When`}
      </span>
      {readOnly ? (
        <span className="min-w-0 truncate font-mono text-xs">{row.when || gt`Always`}</span>
      ) : (
        <WhenClauseControl
          editLabel={gt`Edit when clause for ${{ command: commandLabel(row.command, m) }}`}
          expression={editor.whenDraftExpression}
          value={editor.whenDraft}
          variables={variables}
          onChange={(whenDraft) => editor.setDraft({ whenDraft })}
          onValidityChange={(isWhenDraftValid) => editor.setDraft({ isWhenDraftValid })}
          defaultOpen={defaultOpen}
        />
      )}
    </span>
  );
}

function KeybindingSettingsRow(props: KeybindingRowProps) {
  const {
    row,
    isSaving,
    anchorId,
    allRows,
    variables,
    readOnly,
    onSave,
    onReset,
    onUnassign,
    onRemove,
  } = props;
  const editor = useKeybindingRowEditor({ row, allRows, onSave });
  const status = useKeybindingStatus(
    row.isUnassigned && !editor.isDirty ? "" : editor.keyDraft,
    editor.conflictLabels,
  );
  // A default applies where it makes sense, so its row spells the condition out only when nothing
  // else tells it from another row.
  const [isEditingWhen, setIsEditingWhen] = useState(false);
  const showsWhen =
    isEditingWhen ||
    editor.isDirty ||
    row.differsByCondition ||
    (row.source !== "Default" && !row.isUnassigned);

  return (
    <SettingsRow
      id={anchorId}
      data-keybinding-row={row.id}
      wide={editor.isRecording || editor.isDirty}
      title={<KeybindingRowTitle row={row} />}
      description={
        showsWhen ? (
          <KeybindingRowWhen
            row={row}
            editor={editor}
            variables={variables}
            defaultOpen={isEditingWhen}
            readOnly={readOnly}
          />
        ) : null
      }
      status={status}
      control={
        readOnly ? (
          <ShortcutKeys shortcut={row.isUnassigned ? null : parseKeybindingShortcut(row.key)} />
        ) : (
          <KeybindingKeyControl
            row={row}
            editor={editor}
            isSaving={isSaving}
            menu={
              <KeybindingRowMenu
                row={row}
                isSaving={isSaving}
                onEditWhen={
                  showsWhen || row.isUnassigned ? undefined : () => setIsEditingWhen(true)
                }
                onReset={onReset}
                onUnassign={onUnassign}
                onRemove={onRemove}
              />
            }
          />
        )
      }
    />
  );
}

function useNewKeybindingDraft({
  allRows,
  onSave,
}: {
  allRows: ReadonlyArray<KeybindingRow>;
  onSave: (input: ServerUpsertKeybindingInput) => void;
}) {
  const m = useMessages();
  const [commandDraft, setCommandDraft] = useState<KeybindingCommand | "">("");
  const [draft, setDraft] = useReducer(keybindingRowDraftReducer, {
    keyDraft: "",
    whenDraft: undefined,
    isRecording: false,
    isWhenDraftValid: true,
  });
  const { keyDraft, whenDraft, isRecording, isWhenDraftValid } = draft;
  const whenDraftExpression = whenAstToExpression(whenDraft);
  const conflictLabels = keybindingConflictLabels(
    allRows,
    {
      rowId: "new",
      key: keyDraft,
      when: whenDraftExpression,
    },
    navigator.platform,
    m,
  );
  const commandLabelText = commandDraft ? commandLabel(commandDraft, m) : null;
  const canSave = Boolean(commandDraft) && keyDraft.length > 0 && isWhenDraftValid;

  const save = () => {
    if (!commandDraft) return;
    onSave({
      command: commandDraft,
      key: keyDraft,
      ...(whenDraftExpression.trim().length > 0 ? { when: whenDraftExpression } : {}),
    });
  };

  return {
    commandDraft,
    setCommandDraft,
    keyDraft,
    whenDraft,
    whenDraftExpression,
    isRecording,
    conflictLabels,
    commandLabelText,
    canSave,
    setDraft,
    save,
  };
}

type NewKeybindingDraft = ReturnType<typeof useNewKeybindingDraft>;

interface NewKeybindingProps {
  commandOptions: ReadonlyArray<KeybindingCommandOption>;
  allRows: ReadonlyArray<KeybindingRow>;
  variables: ReadonlyArray<WhenVariableOption>;
  isSaving: boolean;
  onSave: (input: ServerUpsertKeybindingInput) => void;
  onCancel: () => void;
}

function NewKeybindingCommandSelect({
  draft,
  commandOptions,
  allRows,
  className,
}: {
  draft: NewKeybindingDraft;
  commandOptions: ReadonlyArray<KeybindingCommandOption>;
  allRows: ReadonlyArray<KeybindingRow>;
  className?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const shortcutsByCommand = new Map<
    KeybindingCommand,
    Array<{ id: string; label: string; when: string }>
  >();
  for (const row of allRows) {
    for (const label of row.previewLabels) {
      const shortcuts = shortcutsByCommand.get(row.command) ?? [];
      shortcuts.push({ id: `${row.id}:${label}`, label, when: row.when });
      shortcutsByCommand.set(row.command, shortcuts);
    }
  }
  return (
    <Combobox
      items={commandOptions}
      defaultOpen
      itemToStringLabel={(command) => commandLabel(command, m)}
      filter={(command, query) => commandMatchesQuery(command, query, m)}
      autoHighlight
      value={draft.commandDraft || null}
      onValueChange={(value) => value && draft.setCommandDraft(value)}
    >
      <ComboboxTrigger
        aria-label={gt`Command`}
        render={<SelectButton size="sm" />}
        className={className}
      >
        {draft.commandDraft ? commandLabel(draft.commandDraft, m) : gt`Command`}
      </ComboboxTrigger>
      <ComboboxPopup aria-label={gt`Command`} className="w-96">
        <ComboboxSearchInput
          autoFocus
          placeholder={gt({ context: "search field placeholder" })`Search`}
          aria-label={gt({ context: "search field placeholder" })`Search`}
        />
        <ComboboxEmpty>{gt`No results found.`}</ComboboxEmpty>
        <ComboboxList>
          {(command: KeybindingCommandOption) => {
            const shortcuts = shortcutsByCommand.get(command);
            return (
              <ComboboxItem key={command} value={command}>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                  <span>{commandLabel(command, m)}</span>
                  {shortcuts && (
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      {shortcuts.map((shortcut) => (
                        <Kbd key={shortcut.id} title={shortcut.when || undefined}>
                          {shortcut.label}
                        </Kbd>
                      ))}
                    </span>
                  )}
                </div>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

function NewKeybindingKey({
  draft,
  saveRef,
}: {
  draft: NewKeybindingDraft;
  saveRef: RefObject<HTMLButtonElement | null>;
}) {
  const gt = useGT();
  const pillRef = useRef<HTMLButtonElement>(null);
  const label =
    draft.commandLabelText === null
      ? gt`Shortcut for the new keybinding`
      : gt`Shortcut for ${{ command: draft.commandLabelText }}`;
  const shortcut = parseKeybindingShortcut(draft.keyDraft);

  if (draft.isRecording || shortcut === null) {
    return (
      <ShortcutRecordField
        label={label}
        isRecording={draft.isRecording}
        placeholder={gt`Press shortcut`}
        className="flex-1"
        onRecordingChange={(isRecording) => draft.setDraft({ isRecording })}
        onRecord={(keyDraft) => {
          flushSync(() => draft.setDraft({ keyDraft, isRecording: false }));
          (saveRef.current?.disabled ? pillRef : saveRef).current?.focus();
        }}
        onCancel={() => {
          flushSync(() => draft.setDraft({ isRecording: false }));
          pillRef.current?.focus();
        }}
      />
    );
  }
  return (
    <span className="flex min-w-0 flex-1">
      <ShortcutPillButton
        ref={pillRef}
        shortcut={shortcut}
        aria-label={`${label}: ${formatShortcutLabel(shortcut)}`}
        onClick={() => draft.setDraft({ isRecording: true })}
      />
    </span>
  );
}

function NewKeybindingWhen({
  draft,
  variables,
}: {
  draft: NewKeybindingDraft;
  variables: ReadonlyArray<WhenVariableOption>;
}) {
  const gt = useGT();
  return (
    <WhenClauseControl
      editLabel={
        draft.commandLabelText === null
          ? gt`Edit when clause for new keybinding`
          : gt`Edit when clause for ${{ command: draft.commandLabelText }}`
      }
      expression={draft.whenDraftExpression}
      value={draft.whenDraft}
      variables={variables}
      onChange={(whenDraft) => draft.setDraft({ whenDraft })}
      onValidityChange={(isWhenDraftValid) => draft.setDraft({ isWhenDraftValid })}
    />
  );
}

function NewKeybindingSettingsRow(props: NewKeybindingProps) {
  const { commandOptions, allRows, variables, isSaving, onSave, onCancel } = props;
  const draft = useNewKeybindingDraft({ allRows, onSave });
  const status = useKeybindingStatus(draft.keyDraft, draft.conflictLabels);
  const saveRef = useRef<HTMLButtonElement>(null);
  const gt = useGT();

  return (
    <SettingsRow
      wide
      title={gt`New keybinding`}
      status={status}
      description={
        <span className="flex h-6 items-center gap-1.5">
          <span className="shrink-0 text-xs leading-none whitespace-nowrap text-muted-foreground">
            {gt({ context: "heading for keybinding conditions" })`When`}
          </span>
          <NewKeybindingWhen draft={draft} variables={variables} />
        </span>
      }
      control={
        <div className="flex w-full flex-wrap items-center gap-2 @min-[32rem]/settings-row:w-120 @min-[32rem]/settings-row:max-w-full @min-[32rem]/settings-row:flex-nowrap">
          <NewKeybindingCommandSelect
            draft={draft}
            commandOptions={commandOptions}
            allRows={allRows}
            className="@min-[32rem]/settings-row:w-56 @min-[32rem]/settings-row:shrink"
          />
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <NewKeybindingKey draft={draft} saveRef={saveRef} />
            <ShortcutDraftActions
              saveRef={saveRef}
              isSaving={isSaving}
              canSave={draft.canSave}
              cancelLabel={gt`Cancel new keybinding`}
              onSave={draft.save}
              onCancel={onCancel}
            />
          </div>
        </div>
      }
    />
  );
}

interface KeybindingsGroupsProps extends KeybindingRowActions {
  groups: ReadonlyArray<KeybindingGroup>;
  anchorIds: ReadonlyMap<string, string>;
  savingCommand: KeybindingCommand | null;
}

function KeybindingsGroups(props: KeybindingsGroupsProps) {
  const { groups, anchorIds, savingCommand, ...rowActions } = props;
  const m = useMessages();
  return groups.map((group) => (
    <SettingsSection key={group.id} id={`keybindings-${group.id}`} title={m(group.title)}>
      {group.rows.map((row) => (
        <KeybindingSettingsRow
          key={row.id}
          row={row}
          anchorId={anchorIds.get(row.id)}
          isSaving={savingCommand === row.command}
          {...rowActions}
        />
      ))}
    </SettingsSection>
  ));
}

// The list usually takes a few frames, too short for a placeholder to do more than flash.
function KeybindingsGroupsSkeleton() {
  return (
    <div
      aria-hidden
      className="flex flex-col gap-8 transition-opacity delay-150 duration-160 starting:opacity-0"
    >
      <div className="space-y-2">
        <Skeleton shape="pill" className="h-3 w-24" />
        <Skeleton shape="card" className="h-96" />
      </div>
      <div className="space-y-2">
        <Skeleton shape="pill" className="h-3 w-24" />
        <Skeleton shape="card" className="h-72" />
      </div>
    </div>
  );
}

function keybindingAnchorIds(rows: ReturnType<typeof buildKeybindingRows>) {
  const ids = new Map<string, string>();
  const seen = new Set<KeybindingCommand>();
  for (const row of rows) {
    if (seen.has(row.command)) continue;
    seen.add(row.command);
    ids.set(row.id, keybindingSearchAnchorId(row.command));
  }
  return ids;
}

// Cache rows in a separate hook so the compiler does not rebuild them per search keystroke.
function useKeybindingCatalog() {
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const serverKeybindings = useSettingsScope().settingsEnvironments[0]?.serverConfig?.keybindings;
  const merged = mergeWithDefaultKeybindings(serverKeybindings ?? []);
  const m = useMessages();
  return {
    commandOptions: buildKeybindingCommandOptions(merged, m),
    allRows: buildKeybindingRows(merged, navigator.platform, sendShortcut, m),
  };
}

export function KeybindingsSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const { environment: primaryEnvironment, connectedEnvironments } = useSettingsScope();
  const canOpenKeybindingsFile = useEnvironmentScope(
    primaryEnvironment?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const writableIds = useEnvironmentsWithScope(connectedEnvironments, AuthSettingsWriteScope);
  const canWriteSettings =
    connectedEnvironments.length > 0 &&
    connectedEnvironments.every((target) => writableIds.has(target.environmentId));
  const isOffline = connectedEnvironments.length === 0;
  const readOnly = !canWriteSettings && !isOffline;
  const keybindingsConfigPath = primaryEnvironment?.serverConfig?.keybindingsConfigPath ?? null;
  const availableEditors = primaryEnvironment?.serverConfig?.availableEditors ?? [];
  const upsertKeybinding = useAtomCommand(serverEnvironment.upsertKeybinding, {
    reportFailure: false,
  });
  const removeKeybindingMutation = useAtomCommand(serverEnvironment.removeKeybinding, {
    reportFailure: false,
  });
  const openInPreferredEditor = useOpenInPreferredEditor(
    primaryEnvironment?.environmentId ?? null,
    availableEditors,
  );
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [savingCommand, setSavingCommand] = useState<KeybindingCommand | null>(null);
  const [isAddingBinding, setIsAddingBinding] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusRowIdRef = useRef<string | null>(null);
  const searchTargetId = useLocation({ select: (location) => location.hash.replace(/^#/, "") });
  const [handledSearchTargetId, setHandledSearchTargetId] = useState(searchTargetId);

  if (searchTargetId !== handledSearchTargetId) {
    setHandledSearchTargetId(searchTargetId);
    if (searchTargetId.startsWith("keybinding-")) setQuery("");
  }
  const whenVariables = buildWhenVariableOptions();
  const { commandOptions, allRows } = useKeybindingCatalog();
  const rows = filterKeybindingRows(allRows, query, m);
  const groups = groupKeybindingRows(rows);
  // Building every row takes a long frame, so the page opens at once and the list fills in
  // without blocking input. A search the user types renders the same way.
  const shownGroups = useDeferredValue(groups, null);
  const anchorIds = keybindingAnchorIds(rows);

  // A changed row is a new one: it mounts when the server's next config arrives, some time after
  // the save, and the control that had focus is gone by then.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves browser focus to a row that a server push mounts
  useLayoutEffect(() => {
    if (focusRowIdRef.current === null) return;
    const row = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-keybinding-row]") ?? [],
    ).find((element) => element.dataset.keybindingRow === focusRowIdRef.current);
    if (!row) return;
    focusRowIdRef.current = null;
    row.querySelector<HTMLElement>("[data-keybinding-shortcut]")?.focus();
  });

  const openKeybindingsFile = () => {
    if (
      !keybindingsConfigPath ||
      !primaryEnvironment ||
      !readEnvironmentScope(primaryEnvironment.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    void (async () => {
      const result = await openInPreferredEditor(keybindingsConfigPath);
      if (result._tag === "Success" || isAtomCommandInterrupted(result)) {
        return;
      }
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        title: gt`Couldn't open keybindings file`,
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
            : gt`The keybindings file was not opened.`,
        type: "error",
      });
    })();
  };

  // Only the new keybinding row's own save closes it; saving another row keeps its draft.
  const saveKeybinding = (input: ServerUpsertKeybindingInput, closesNewRow = false) => {
    if (
      !primaryEnvironment ||
      !connectedEnvironments.every((target) =>
        readEnvironmentScope(target.environmentId, AuthSettingsWriteScope),
      )
    )
      return;
    setSavingCommand(input.command);
    focusRowIdRef.current = keybindingRowId(input.command, input.key, input.when ?? "");
    const payload: ServerUpsertKeybindingInput = {
      command: input.command,
      key: input.key.trim(),
      ...(input.when?.trim() ? { when: input.when.trim() } : {}),
      ...(input.replace ? { replace: input.replace } : {}),
    };
    void (async () => {
      const results = await Promise.all(
        connectedEnvironments.map((target) =>
          upsertKeybinding({ environmentId: target.environmentId, input: payload }),
        ),
      );
      setSavingCommand(null);
      const failed = results.find((result) => result._tag === "Failure");
      if (failed) focusRowIdRef.current = null;
      if (!failed) {
        if (closesNewRow) setIsAddingBinding(false);
        return;
      }
      if (!isAtomCommandInterrupted(failed)) {
        const error = squashAtomCommandFailure(failed);
        toastManager.add({
          title: gt`Couldn't save keybinding`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
              : gt`The keybinding was not saved.`,
          type: "error",
        });
      }
    })();
  };

  const removeKeybinding = (row: KeybindingRow) => {
    if (
      !primaryEnvironment ||
      !connectedEnvironments.every((target) =>
        readEnvironmentScope(target.environmentId, AuthSettingsWriteScope),
      )
    )
      return;
    setSavingCommand(row.command);
    const index = rows.indexOf(row);
    focusRowIdRef.current = (rows[index + 1] ?? rows[index - 1])?.id ?? null;
    void (async () => {
      const results = await Promise.all(
        connectedEnvironments.map((target) =>
          removeKeybindingMutation({
            environmentId: target.environmentId,
            input: rowKeybindingTarget(row),
          }),
        ),
      );
      setSavingCommand(null);
      const result = results.find((entry) => entry._tag === "Failure") ?? results[0];
      if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          title: gt`Couldn't remove keybinding`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
              : gt`The keybinding was not removed.`,
          type: "error",
        });
      }
    })();
  };

  const unassignKeybinding = (row: KeybindingRow) => {
    saveKeybinding({
      command: row.command,
      key: row.source === "Default" ? row.key : (row.defaultKey ?? row.key),
      when: "false",
      replace: rowKeybindingTarget(row),
    });
  };

  const resetKeybinding = (row: KeybindingRow) => {
    if (!row.defaultKey) return;
    saveKeybinding({
      command: row.command,
      key: row.defaultKey,
      when: row.defaultWhen.trim().length > 0 ? row.defaultWhen : undefined,
      replace: {
        command: row.command,
        key: row.key,
        ...(row.when.trim().length > 0 ? { when: row.when } : {}),
      },
    });
  };

  const cancelAdd = () => {
    flushSync(() => setIsAddingBinding(false));
    addButtonRef.current?.focus();
  };

  const rowActions: KeybindingRowActions = {
    readOnly,
    allRows,
    variables: whenVariables,
    onSave: saveKeybinding,
    onReset: resetKeybinding,
    onUnassign: unassignKeybinding,
    onRemove: removeKeybinding,
  };

  return (
    <SettingsPageContainer
      actions={
        <>
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                disabled={!keybindingsConfigPath || !canOpenKeybindingsFile}
                onClick={openKeybindingsFile}
                aria-label={gt`Open keybindings.json`}
              >
                <FileJsonIcon aria-hidden />
              </Button>
            }
            label={gt`Open keybindings.json`}
          />
          <Button
            ref={addButtonRef}
            type="button"
            size="sm"
            variant="outline"
            aria-label={gt`Add keybinding`}
            disabled={isAddingBinding || !canWriteSettings}
            onClick={() => setIsAddingBinding(true)}
          >
            <PlusIcon aria-hidden />
            <span className="max-sm:sr-only">
              <T>Add keybinding</T>
            </span>
          </Button>
        </>
      }
    >
      <SettingsSearchTarget
        {...searchableSetting("keybindings")}
        className="grid gap-2 outline-none"
      >
        <KeybindingsSearchInput
          query={query}
          onChange={(next) => {
            focusRowIdRef.current = null;
            setQuery(next);
          }}
          inputRef={searchInputRef}
        />
        {readOnly ? (
          <p className="px-3 text-xs text-muted-foreground">
            {gt`This connection can view keybindings but cannot change them.`}
          </p>
        ) : null}
      </SettingsSearchTarget>
      <div ref={listRef} inert={isOffline} className="flex flex-col gap-8">
        {isAddingBinding ? (
          // The button that opens it stays in reach however far down the page is.
          <SettingsGroup ref={(group) => group?.scrollIntoView({ block: "center" })}>
            <NewKeybindingSettingsRow
              commandOptions={commandOptions}
              allRows={allRows}
              variables={whenVariables}
              isSaving={savingCommand !== null}
              onSave={(input) => saveKeybinding(input, true)}
              onCancel={cancelAdd}
            />
          </SettingsGroup>
        ) : null}

        {shownGroups === null ? (
          <KeybindingsGroupsSkeleton />
        ) : shownGroups.length > 0 ? (
          <KeybindingsGroups
            groups={shownGroups}
            anchorIds={anchorIds}
            savingCommand={savingCommand}
            {...rowActions}
          />
        ) : (
          <SettingsGroup>
            <SettingsEmpty title={gt`No keybindings match your search.`} />
          </SettingsGroup>
        )}
      </div>
    </SettingsPageContainer>
  );
}
